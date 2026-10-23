#!/usr/bin/env python3
"""Bounded WES Table 3 proof. Extractor has no reference dependency."""
import argparse
from decimal import Decimal
import hashlib
import json
import math
import os
from pathlib import Path
import re
import resource
import signal
import subprocess
import sys
import time
import unicodedata
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PRIVATE = HERE / 'private'
FREEZE = 'eb818ff00ef332933098f1c5a0d5fd830b51fb25568bde3db9ac1f98cf1cea82'
SOURCE = ROOT / '_tmp_/papers/wes-4-369-2019.pdf'
SOURCE_HASH = '3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def dump(path, data):
    text = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    if len(text.encode()) > 16*1024**2:
        raise ValueError('derived output exceeds bound')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def bounded_read(path, limit=16*1024**2):
    with path.open('rb') as stream:
        data = stream.read(limit+1)
    if len(data) > limit:
        raise ValueError('input exceeds bound')
    return data


def validate_layout(layout):
    def box(b):
        return len(b) == 4 and all(math.isfinite(v) for v in b) and b[0] < b[2] and b[1] < b[3]
    try:
        valid = all(box(layout[k]) for k in ('region', 'caption_region'))
        valid &= 'notes_region' not in layout or box(layout['notes_region'])
        valid &= len(layout['offset']) == 2 and all(math.isfinite(v) for v in layout['offset'])
        for name in ('columns', 'rows'):
            values = layout[name]
            valid &= 2 <= len(values) <= 65 and all(math.isfinite(v) for v in values)
            valid &= all(a < b for a, b in zip(values, values[1:]))
        valid &= math.isfinite(layout['header_split']) and math.isfinite(layout.get('header_gap', 10))
        valid &= layout.get('header_gap', 10) > 0
        valid &= layout['columns'][0] == layout['region'][0] and layout['columns'][-1] == layout['region'][2]
        valid &= layout['region'][1] <= layout['rows'][0] < layout['rows'][-1] <= layout['region'][3]
        rules = layout.get('glyph_rules', [])
        valid &= len(rules) <= 8
        for rule in rules:
            valid &= all(isinstance(rule[k], str) and rule[k] for k in ('font_family', 'before', 'after', 'author', 'reason', 'evidence'))
            valid &= 1 <= len(rule['before']) <= 16 and len(rule['after']) <= 16
            valid &= 1 <= len(rule['regions']) <= 3 and all(box(b) for b in rule['regions'])
        if not valid:
            raise ValueError('invalid layout geometry')
    except (KeyError, TypeError, IndexError):
        raise ValueError('invalid layout geometry') from None


def watchdog(signum, frame):
    kind = 'wall' if signum == signal.SIGALRM else 'CPU'
    raise TimeoutError('case '+kind+' budget exhausted')


def space(text):
    return ' '.join(unicodedata.normalize('NFC', text).split())


def decimal(text):
    if not text:
        return None
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', text):
        raise ValueError('invalid decimal body cell')
    return format(Decimal(text), 'f').rstrip('0').rstrip('.') if '.' in text else text.lstrip('0') or '0'


def header(text):
    # Source/font corrections are explicit per-fragment; aliases only here.
    text = space(text)
    for old, new in [('Δ', 'Delta '), ('ϵ', 'epsilon'), ('ε', 'epsilon'), ('∗', '*'),
                     ('∞', 'infinity'), ('×', 'x'), ('−', '-')]:
        text = text.replace(old, new)
    text = re.sub(r'10(-?[0-9]+)', r'10^\1', text)
    text = text.replace('s-1', 's^-1')
    text = re.sub(r'\bNs\b', 'N_s', text)
    text = text.replace('Vinfinity', 'V_infinity')
    return space(text)


def inside(box, region):
    return region[0] <= (box[0] + box[2]) / 2 < region[2] and region[1] <= (box[1] + box[3]) / 2 < region[3]


def member(box, region):
    # Any overlap must respect every edge, even when its center is outside.
    if box[2] <= region[0] or box[0] >= region[2] or box[3] <= region[1] or box[1] >= region[3]:
        return False
    if any(box[i] < region[i]-1 for i in (0, 1)) or any(box[i] > region[i]+1 for i in (2, 3)):
        raise ValueError('fragment exceeds region quantization allowance')
    return True


def join(fragments, decoded=True):
    # Preserve ordering and infer only inter-fragment whitespace, not characters.
    ordered = sorted(fragments, key=lambda f: (f['bbox'][0], f['index']))
    text, right = '', None
    for f in ordered:
        if right is not None and f['bbox'][0] - right > 1:
            text += ' '
        text += f.get('decoded', f['raw']) if decoded else f['raw']
        right = f['bbox'][2]
    return text


def lines(fragments):
    result = []
    for f in sorted(fragments, key=lambda f: (f['bbox'][1], f['bbox'][0])):
        line = next((s for s in result if abs(s[0]['bbox'][1]-f['bbox'][1]) <= 3), None)
        if line is None:
            result.append([f])
        else:
            line.append(f)
    return result


def extract(xml_path, layout):
    validate_layout(layout)
    data = bounded_read(xml_path)
    if len(data) > 16 * 1024**2 or b'<!ENTITY' in data:
        raise ValueError('XML exceeds bound or contains entities')
    root = ET.fromstring(data)
    pages = root.findall('page')
    if len(pages) != 1 or pages[0].get('number') != '10':
        raise ValueError('expected only PDF page 10')
    page = pages[0]
    offset = layout['offset']
    fragments, corrections = [], []
    fonts = {f.get('id'): f.get('family') for f in page.findall('fontspec')}
    for index, node in enumerate(page.findall('text')):
        coordinates = [node.get(k) for k in ('left', 'top', 'width', 'height')]
        if any(value is None for value in coordinates):
            raise ValueError('invalid native geometry')
        x, y, w, h = [float(value) for value in coordinates]
        if not all(math.isfinite(v) for v in (x, y, w, h)) or w < 0 or h <= 0:
            raise ValueError('invalid native geometry')
        native = [x, y, x + w, y + h]
        fragments.append({'index': index, 'raw': ''.join(node.itertext()),
                          'xml': ET.tostring(node, encoding='unicode'), 'font': node.get('font'),
                          'native_bbox': native,
                          'bbox': [native[i] + offset[i % 2] for i in range(4)]})
        f = fragments[-1]
        f['decoded'] = f['raw']
        # Correction regions are measured header/caption regions, never body.
        eligible = inside(f['bbox'], layout['caption_region']) or (inside(f['bbox'], layout['region']) and (f['bbox'][1]+f['bbox'][3])/2 < layout['rows'][0])
        for number, rule in enumerate(layout.get('glyph_rules', [])):
            if eligible and fonts.get(f['font']) == rule['font_family'] and any(inside(f['bbox'], b) for b in rule['regions']):
                before = f['decoded']
                if rule.get('exact', False) and before != rule['before']:
                    continue
                after = before.replace(rule['before'], rule['after'])
                if before != after:
                    corrections.append({'fragment_index': index, 'rule': number, 'before': before, 'after': after,
                                        'native_bbox': native, 'bbox': f['bbox'], 'font_family': fonts[f['font']],
                                        **{k: rule[k] for k in ('author', 'reason', 'evidence')}})
                    f['decoded'] = after
    cols, rows = layout['columns'], layout['rows']
    cells = [[{'fragments': [], 'at': [r, c], 'slot_bbox': [cols[c], rows[r], cols[c+1], rows[r+1]]}
              for c in range(len(cols)-1)] for r in range(len(rows)-1)]
    top, bottom, caption, unassigned = [], [], [], []
    for f in fragments:
        b = f['bbox']
        if member(b, layout['caption_region']):
            caption.append(f)
        if not member(b, layout['region']):
            continue
        x, y = (b[0]+b[2])/2, (b[1]+b[3])/2
        c = next((i for i in range(len(cols)-1) if cols[i] <= x < cols[i+1]), None)
        r = next((i for i in range(len(rows)-1) if rows[i] <= y < rows[i+1]), None)
        if c is None:
            unassigned.append(f['index'])
        elif r is not None:
            member(b, cells[r][c]['slot_bbox'])
            cells[r][c]['fragments'].append(f)
        else:
            (bottom if y >= layout['header_split'] else top).append(f)
    # Upper clusters are separated by measured gaps. Their observed lower
    # children establish colspan; lone anchors span both levels, not filled text.
    headers = []
    clusters = []
    for f in sorted(top, key=lambda f: f['bbox'][0]):
        if not clusters or f['bbox'][0] - max(s['bbox'][2] for s in clusters[-1]) > layout.get('header_gap', 10):
            clusters.append([f])
        else:
            clusters[-1].append(f)
    for fs in clusters:
        left, right = min(f['bbox'][0] for f in fs), max(f['bbox'][2] for f in fs)
        children = [f for f in bottom if left-1 <= (f['bbox'][0]+f['bbox'][2])/2 <= right+1]
        center = (left+right)/2
        c = next(i for i in range(len(cols)-1) if cols[i] <= center < cols[i+1])
        child_cols = sorted({i for f in children for i in range(len(cols)-1)
                             if cols[i] <= (f['bbox'][0]+f['bbox'][2])/2 < cols[i+1]})
        if child_cols:
            c = child_cols[0]
        headers.append((0, c, [1, child_cols[-1]-c+1] if child_cols else [2, 1], fs))
    for c in range(len(cols)-1):
        fs = [f for f in bottom if cols[c] <= (f['bbox'][0]+f['bbox'][2])/2 < cols[c+1]]
        if fs:
            headers.append((1, c, [1, 1], fs))
    raw = [[space(join(c['fragments'])) for c in row] for row in cells]
    normalized = [[decimal(c) for c in row] for row in raw]
    anchors = []
    units, scales = [None]*(len(cols)-1), ['1']*(len(cols)-1)
    for level, c, span, fs in sorted(headers, key=lambda h: (h[0], h[1])):
        text = header(join(fs))
        anchors.append({'at': [level, c], 'span': span, 'raw': join(fs, decoded=False), 'normalized': text, 'fragments': fs})
        unit = re.search(r'\[([^]]+)\]', text)
        exponent = re.search(r'x\s*10\^(-?\d+)', text)
        for col in range(c, min(c+span[1], len(units))):
            if unit:
                units[col] = unit[1]
            if exponent:
                scales[col] = format(Decimal(10) ** int(exponent[1]), 'f')
    starts = [i for i, row in enumerate(raw) if row[0] and row[1]]
    groups = [{'start_row': r, 'row_count': (starts[i+1] if i+1 < len(starts) else len(raw))-r,
               'label_columns': [0, 1]} for i, r in enumerate(starts)]
    # Caption lines are geometric, unlike header script runs.
    caption_text = space(' '.join(join(fs) for fs in lines(caption))).replace('∗', '*')
    note_match = re.search(r'Note that (.+?), and (.+)\.$', caption_text)
    notes = list(note_match.groups()) if note_match else []
    footnotes = [f for f in fragments if 'notes_region' in layout and member(f['bbox'], layout['notes_region'])]
    return {'schema': 'm2b-native-table-v1', 'xml_sha256': digest(data),
            'page': 10, 'region': layout['region'], 'transform': {'offset': offset, 'scale': 1, 'quantization_per_edge': 1},
            'native_page': dict(page.attrib), 'fonts': [dict(f.attrib) for f in page.findall('fontspec')],
            'all_fragments': fragments, 'glyph_corrections': corrections, 'unassigned_in_region': unassigned,
            'cells': cells, 'rows_raw': raw, 'rows_normalized': normalized,
            'header_cells': anchors, 'body_groups': groups,
            'columns_units': units, 'columns_scale_decimal': scales,
            'caption_raw': caption_text, 'caption_backend_raw': space(' '.join(join(fs, decoded=False) for fs in lines(caption))),
            'caption_fragments': caption, 'notes_raw': notes,
            'footnote_fragments': footnotes,
            'footnotes_below_table': [space(join(fs)) for fs in lines(footnotes)]}


def compare(actual, ref):
    if not isinstance(actual, dict) or not isinstance(ref, dict):
        raise ValueError('comparison inputs must be JSON objects')
    t = ref['table']
    def caption(s):
        return re.sub(r'AL\s*\*', 'AL*', space(s))
    dimensions = {
        'source_locator': actual.get('source_sha256') == ref['source']['sha256'] and actual['page'] == t['pdf_page'] and actual['region'] == t['bbox_pt'] and actual.get('id') == t['id'],
        'values': actual['rows_normalized'] == [[decimal(c) for c in row] for row in t['rows_raw']],
        'blanks': [[not c for c in row] for row in actual['rows_raw']] == [[not c for c in row] for row in t['rows_raw']],
        'headers_spans': [{k: h[k] for k in ('at', 'span', 'normalized')} for h in actual['header_cells']] == [{k: h[k] for k in ('at', 'span', 'normalized')} for h in t['header_cells']],
        'groups': actual['body_groups'] == t['body_groups'],
        'units': actual['columns_units'] == t['columns_units'],
        'scales': actual['columns_scale_decimal'] == t['columns_scale_decimal'],
        'caption': caption(actual['caption_raw']) == caption(t['caption_raw']),
        'notes': [caption(s) for s in actual['notes_raw']] == [caption(s) for s in t['notes_raw']],
        'footnotes': actual['footnotes_below_table'] == t['footnotes_below_table'],
        'coverage': not actual['unassigned_in_region'] and len(actual['cells']) == 9 and all(len(r) == 13 for r in actual['cells'])}
    return {k: 'pass' if v else 'fail' for k, v in dimensions.items()}


def limits():
    os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    for key, value in [(resource.RLIMIT_CPU, 10), (resource.RLIMIT_AS, 512*1024**2),
                       (resource.RLIMIT_NPROC, 16), (resource.RLIMIT_FSIZE, 1024**2),
                       (resource.RLIMIT_CORE, 0)]:
        resource.setrlimit(key, (value, value))
    os.umask(0o077)


def native(argv, directory, label):
    start = time.monotonic()
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    out, err = directory / (label+'.stdout'), directory / (label+'.stderr')
    with out.open('wb') as stdout, err.open('wb') as stderr:
        p = subprocess.Popen(argv, stdout=stdout, stderr=stderr, cwd=directory,
                             env={'PATH': '/usr/bin:/bin', 'HOME': str(directory), 'TMPDIR': str(directory)},
                             preexec_fn=limits)
        reason = None
        try:
            while p.poll() is None:
                sizes = [f.stat().st_size for f in directory.iterdir() if f.is_file()]
                if time.monotonic()-start > 20 or out.stat().st_size > 1024**2 or err.stat().st_size > 1024**2 or sum(sizes) > 16*1024**2:
                    reason = 'wall/output budget exhausted'
                    p.kill()
                    break
                time.sleep(0.01)
            p.wait()
        finally:
            if p.poll() is None:
                p.kill()
            p.wait()
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    return {'argv': argv, 'exit': p.returncode, 'limit_failure': reason,
            'elapsed_seconds': time.monotonic()-start,
            'cpu_seconds': after.ru_utime+after.ru_stime-before.ru_utime-before.ru_stime,
            'peak_rss_kib_cumulative_children': after.ru_maxrss,
            'stdout_sha256': digest(out.read_bytes()), 'stderr_sha256': digest(err.read_bytes()),
            'stdout_bytes': out.stat().st_size, 'stderr_bytes': err.stat().st_size}


def run(start, parent_cpu_start):
    ref_bytes = bounded_read(HERE / 'reference.json', 1024**2)
    if digest(ref_bytes) != FREEZE:
        raise ValueError('reference freeze mismatch')
    source = bounded_read(SOURCE, 6*1024**2)
    if len(source) >= 6*1024**2 or digest(source) != SOURCE_HASH:
        raise ValueError('source mismatch')
    # Minimal metadata probe: accept this single globally identical box pair only.
    boxes = {}
    for key in ('MediaBox', 'CropBox'):
        matches = set(re.findall(rb'/' + key.encode() + rb'\s*\[([^]]+)\]', source))
        if len(matches) != 1:
            raise ValueError('ambiguous exact page bounds')
        boxes[key] = [str(Decimal(v.decode())) for v in next(iter(matches)).split()]
    media, crop = [[Decimal(v) for v in boxes[k]] for k in ('MediaBox', 'CropBox')]
    offset = [float(media[0]-crop[0]), float(crop[3]-media[3])]
    if any(int(v) != 0 for v in re.findall(rb'/Rotate\s+(\d+)', source)):
        raise ValueError('nonzero PDF rotation')
    attempts = sorted(PRIVATE.glob('table-attempt-*'))
    if len(attempts) >= 3:
        raise ValueError('table attempt budget exhausted')
    directory = PRIVATE / f'table-attempt-{len(attempts)+1}'
    directory.mkdir()
    previous_public = bounded_read(HERE / 'results/table.json')
    dump(directory / 'previous-public-results-snapshot.json', {'sha256': digest(previous_public), 'content': previous_public.decode()})
    implementation = bounded_read(Path(__file__))
    dump(directory / 'implementation-snapshot.json', {'sha256': digest(implementation), 'content': implementation.decode()})
    record = {'attempt': len(attempts)+1, 'reference_sha256': FREEZE, 'source_sha256': SOURCE_HASH,
              'exact_boxes': boxes, 'offset': offset, 'commands': [], 'corrections': [],
              'status': 'inconclusive', 'mathematical_validity': 'not_run',
              'implementation_sha256': digest(Path(__file__).read_bytes()),
              'versions': {'python': sys.version.split()[0], 'poppler': 'see version.stderr and XML producer'},
              'owner_authorization': 'One additional local correction unit and attempt after attempts 1-2; unchanged comparator; 60 CPU seconds / 120 machine wall seconds',
              'enforcement_notes': ['Parent ITIMER_PROF <=40 CPU seconds plus two sequential native calls <=10 CPU seconds each; total <=60 CPU seconds for this owner-authorized attempt', 'Parent ITIMER_REAL covers preflight, parsing and comparison at <=120 wall seconds; signal errors stop work and child finally kills/reaps an active backend', 'Parent 512 MiB address-space limit; bounded reads and <=65 row/column edges', 'RLIMIT_FSIZE conservatively 1 MiB per native file, below 16 MiB total', 'RLIMIT_NPROC per real UID, not a PID namespace', 'No native network calls requested; no network namespace isolation claimed', 'Prior attempts retain their original enforcement claims; agent work time/token cost/human time unknown'],
              'dimensions': {k: 'not_run' for k in ('source_locator', 'values', 'blanks', 'headers_spans', 'groups', 'units', 'scales', 'caption', 'notes', 'footnotes', 'coverage')},
              'source_crop_byte_check': 'not_run', 'visual_corroboration': 'not_run',
              'token_cost_human_time': 'unknown', 'backend': 'pdftohtml XML, no raster'}
    try:
        for label, argv in [('version', ['/usr/bin/pdftohtml', '-v']),
                            ('native', ['/usr/bin/pdftohtml', '-xml', '-hidden', '-i', '-zoom', '1', '-f', '10', '-l', '10', str(SOURCE), str(directory / 'native.xml')])]:
            evidence = native(argv, directory, label)
            record['commands'].append(evidence)
            if evidence['exit'] or evidence['limit_failure']:
                raise ValueError('native subprocess failed')
        layout = json.loads(bounded_read(HERE / 'table-layout.json', 65536))
        evidence = bounded_read(PRIVATE / 'font-evidence.json', 65536)
        if digest(evidence) != layout['font_evidence_sha256']:
            raise ValueError('font evidence mismatch')
        record['font_evidence_sha256'] = digest(evidence)
        dump(directory / 'font-evidence.json', json.loads(evidence))
        record['corrections'] = [layout['owner_correction']]
        layout['offset'] = offset
        record['layout_sha256'] = digest((HERE / 'table-layout.json').read_bytes())
        dump(directory / 'layout.json', layout)
        actual = extract(directory / 'native.xml', layout)
        dims = [float(actual['native_page'][k]) for k in ('width', 'height')]
        if any(abs(dims[i]-float(media[i+2]-media[i])) > 1 for i in range(2)):
            raise ValueError('XML dimensions not unit-scale MediaBox')
        actual.update(source_sha256=SOURCE_HASH, id='wes-table3')
        dump(directory / 'extracted.json', actual)
        record['dimensions'] = compare(actual, json.loads(ref_bytes))
        record['glyph_corrections'] = actual['glyph_corrections']
        record['comparison_implementation_sha256'] = digest(Path(__file__).read_text().split('def compare(', 1)[1].split('\ndef limits(', 1)[0].encode())
        record['trace'] = {'values_blanks': 'extracted.json cells[r][c].fragments and slot_bbox; 117 positions',
                           'headers_spans_units_scales': 'header_cells fragments clustered by x gaps; child centers establish spans; bracket/exponent text establishes units/scales',
                           'groups': 'nonblank first two body positions mark starts, blanks are never filled',
                           'caption_notes': 'caption_fragments; geometric lines; Note that clause split',
                           'footnotes': 'footnote_fragments inside disclosed empty notes_region',
                           'locator': 'source hash, minimal exact box probe, XML page/dimensions, unit-scale translation'}
        record['status'] = 'pass' if set(record['dimensions'].values()) == {'pass'} else 'fail'
    except (ValueError, OSError, ET.ParseError) as exc:
        record['error'] = str(exc)
    record['elapsed_seconds'] = time.monotonic()-start
    usage = resource.getrusage(resource.RUSAGE_SELF)
    record['parent_cpu_seconds'] = usage.ru_utime + usage.ru_stime - parent_cpu_start
    record['total_cpu_seconds'] = record['parent_cpu_seconds'] + sum(c['cpu_seconds'] for c in record['commands'])
    record['artifacts'] = {str(f.relative_to(ROOT)): digest(f.read_bytes()) for f in directory.iterdir() if f.is_file()}
    record['limits'] = {'cpu_per_process_s': 10, 'wall_per_process_s': 20, 'address_space_mib': 512, 'cpus': 1, 'processes': 16, 'output_mib': 16, 'stdout_stderr_mib_each': 1, 'case_cpu_s': 60, 'case_wall_s': 120}
    dump(directory / 'record.json', record)
    public_record = json.loads(json.dumps(record))
    for command in public_record['commands']:
        command['exact_argv_sha256'] = digest(json.dumps(command['argv']).encode())
        command['argv'] = [s.replace(str(ROOT), '$PROJECT') for s in command['argv']]
    # Keep prior public attempt objects byte-equivalent as JSON values.
    records = json.loads(previous_public)['attempts'] + [public_record]
    dump(HERE / 'results/table.json', {'schema': 'm2b-table-results-v1', 'attempts': records,
         'prior_public_results_sha256': digest(previous_public), 'attempt_budget': 3,
         'owner_additional_attempts': 1, 'budget_exhausted': len(records) >= 3,
         'scientific_validity': 'not_run'})
    print(record['status'])
    return 0 if record['status'] == 'pass' else 1


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog='Invalid input exits 2 with error: on stderr. Missing native text coordinates: '
               'invalid native geometry; non-object comparison inputs: '
               'comparison inputs must be JSON objects.')
    sub = parser.add_subparsers(dest='command', required=True)
    cmd = sub.add_parser('extract', help='derive table from native page-10 XML and disclosed layout; no reference reads')
    for flag in ('xml', 'layout', 'output'):
        cmd.add_argument('--'+flag, type=Path, required=True)
    cmd = sub.add_parser('compare', help='compare all frozen dimensions; reference is read only here and in run comparator')
    for flag in ('actual', 'reference', 'output'):
        cmd.add_argument('--'+flag, type=Path, required=True)
    sub.add_parser('run', help='fixed case; two prior attempts plus ONE owner-authorized correction attempt; no fourth')
    for cmd in sub.choices.values():
        cmd.add_argument('--wall-seconds', type=float, default=120, help='positive case wall watchdog, maximum 120 seconds')
        cmd.add_argument('--cpu-seconds', type=float, default=40, help='positive parent CPU watchdog, maximum 40 seconds; native CPU reserve 20 seconds')
    args = parser.parse_args()
    try:
        if not (math.isfinite(args.wall_seconds) and 0 < args.wall_seconds <= 120 and math.isfinite(args.cpu_seconds) and 0 < args.cpu_seconds <= 40):
            raise ValueError('invalid case resource budget')
        resource.setrlimit(resource.RLIMIT_AS, (512*1024**2, 512*1024**2))
        signal.signal(signal.SIGALRM, watchdog)
        signal.signal(signal.SIGPROF, watchdog)
        case_start = time.monotonic()
        usage = resource.getrusage(resource.RUSAGE_SELF)
        parent_cpu_start = usage.ru_utime + usage.ru_stime
        signal.setitimer(signal.ITIMER_REAL, args.wall_seconds)
        signal.setitimer(signal.ITIMER_PROF, args.cpu_seconds)
        if args.command == 'run':
            return run(case_start, parent_cpu_start)
        if args.command == 'compare':
            dimensions = compare(json.loads(bounded_read(args.actual)), json.loads(bounded_read(args.reference)))
            dump(args.output, dimensions)
            passed = set(dimensions.values()) == {'pass'}
            print('pass' if passed else 'fail')
            return 0 if passed else 1
        actual = extract(args.xml, json.loads(bounded_read(args.layout, 65536)))
        dump(args.output, actual)
        print('extracted')
        return 0
    except (OSError, ValueError, KeyError, ET.ParseError) as exc:
        print('error: '+str(exc), file=sys.stderr)
        return 2
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.setitimer(signal.ITIMER_PROF, 0)


if __name__ == '__main__':
    sys.exit(main())
