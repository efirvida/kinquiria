#!/usr/bin/env python3
"""Conservative bounded native formula probe, not a general equation backend."""
import argparse
from decimal import Decimal
import json
import math
import os
from pathlib import Path
import re
import resource
import signal
import sys
import time
import xml.etree.ElementTree as ET

from table import (HERE, ROOT, PRIVATE, SOURCE, SOURCE_HASH, FREEZE,
                   bounded_read, digest, dump, member, native, watchdog)

REGION = [44, 325, 290, 392.5]
SYMBOLS = {'θ': 'theta', 'Γ': 'Gamma', 'π': 'pi', 'ε': 'epsilon', 'ϵ': 'epsilon',
           'Δ': 'Delta', '−': '-'}
LEAVES = {'r', 'v', 'f', 'theta', 'Gamma', 'pi', 'epsilon'}


def fragments(xml_path, offset):
    data = bounded_read(xml_path)
    if b'<!ENTITY' in data or b'<!DOCTYPE' in data:
        raise ValueError('XML entities/DOCTYPE prohibited')
    root = ET.fromstring(data)
    pages = root.findall('page')
    if len(pages) != 1 or pages[0].get('number') != '2':
        raise ValueError('expected only PDF page 2')
    page = pages[0]
    fonts = {f.get('id'): dict(f.attrib) for f in page.findall('fontspec')}
    selected = []
    for index, node in enumerate(page.findall('text')):
        x, y, w, h = [float(node.get(k)) for k in ('left', 'top', 'width', 'height')]
        if not all(math.isfinite(v) for v in (x, y, w, h)) or w < 0 or h <= 0:
            raise ValueError('invalid native geometry')
        box = [x, y, x+w, y+h]
        translated = [v+offset[i % 2] for i, v in enumerate(box)]
        if member(translated, REGION):
            selected.append({'index': index, 'raw': ''.join(node.itertext()),
                             'native_bbox': box, 'bbox': translated, 'font': fonts.get(node.get('font')),
                             'xml': ET.tostring(node, encoding='unicode')})
    if not selected:
        raise ValueError('no native fragments in selected region')
    return {'xml_sha256': digest(data), 'native_page': dict(page.attrib), 'fragments': selected,
            'transform': {'offset': offset, 'scale': 1, 'quantization_per_edge': 1}}


class Parser:
    """Consumes observed tokens; no source/reference expression or expected positions."""
    def __init__(self, tokens):
        self.tokens = tokens
        self.pos = 0

    def peek(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def take(self):
        token = self.peek()
        if token is None:
            raise ValueError('missing operand')
        self.pos += 1
        return token

    def atom(self):
        token = self.take()
        if isinstance(token, list):
            value = token
        elif token in ('Delta', '-'):
            value = ['delta' if token == 'Delta' else 'neg', self.atom()]
        elif token == '(':
            value = self.expression()
            if self.take() != ')':
                raise ValueError('unclosed group')
        elif token in LEAVES or token.isdecimal():
            value = token
        else:
            raise ValueError('unexpected token: '+str(token))
        while self.peek() == '(':
            self.take()
            argument = self.expression()
            if self.take() != ')':
                raise ValueError('unclosed call')
            value = ['exp', argument] if value == 'exp' else ['call', value, argument]
        return value

    def expression(self):
        factors = [self.atom()]
        while self.peek() is not None and self.peek() not in ('=', ')', ',', '.'):
            factors.append(self.atom())
        return factors[0] if len(factors) == 1 else ['mul', *factors]

    def equation(self):
        lhs = self.expression()
        if self.take() != '=':
            raise ValueError('missing equality')
        rhs = self.expression()
        if self.peek() is not None:
            raise ValueError('unconsumed token: '+str(self.peek()))
        return ['eq', lhs, rhs]


def latex(node):
    if isinstance(node, str):
        return '\\'+node if node in ('theta', 'Gamma', 'pi', 'epsilon') else node
    op, *args = node
    text = [latex(a) for a in args]
    if op == 'eq':
        return '='.join(text)
    if op == 'mul':
        return ''.join(text)
    if op in ('sub', 'pow'):
        return text[0]+('_' if op == 'sub' else '^')+'{'+text[1]+'}'
    if op == 'call':
        return text[0]+'('+text[1]+')'
    if op in ('neg', 'delta'):
        return ('-' if op == 'neg' else '\\Delta ')+text[0]
    raise ValueError('unsupported AST node')


def parse_evidence(evidence):
    fs = evidence['fragments']
    # Aggregated native runs have no per-character bbox. Do not fabricate
    # equal-width glyph positions or assume empty runs have no source content.
    for f in fs:
        text = f['raw'].strip()
        if not text:
            raise ValueError('empty native run: source glyph coverage unknown')
        if len(text) != 1:
            raise ValueError('aggregated native run requires source glyph geometry: '+repr(text))
        token = SYMBOLS.get(text, text)
        if token not in LEAVES | {'Delta', '-', '=', '(', ')', ',', '.'} and not re.fullmatch('[0-9]', token):
            raise ValueError('unknown glyph: '+text)
        f['token'] = token
    # A probe can identify scripts only on an unambiguous single baseline.
    # Stacked x-overlap among non-script symbols is not evidence of a bar.
    height = max(f['bbox'][3]-f['bbox'][1] for f in fs)
    bases = [f for f in fs if f['bbox'][3]-f['bbox'][1] >= height*.85]
    baseline = sorted(f['bbox'][1] for f in bases)[len(bases)//2]
    if any(abs(f['bbox'][1]-baseline) > 3 for f in bases):
        raise ValueError('fraction bar evidence unavailable')
    scripts = [f for f in fs if f not in bases]
    if any(abs(a['bbox'][0]-b['bbox'][0]) <= 1 and abs(a['bbox'][1]-b['bbox'][1]) > 3
           for i, a in enumerate(scripts) for b in scripts[i+1:]):
        raise ValueError('fraction bar evidence unavailable')
    tokens = []
    used = set()
    for base in sorted(bases, key=lambda f: f['bbox'][0]):
        value = base['token']
        attached = [s for s in scripts if base['bbox'][2]-1 <= s['bbox'][0] <= base['bbox'][2]+4]
        for s in sorted(attached, key=lambda f: f['bbox'][1]):
            if s['index'] in used or not (s['token'] in LEAVES or s['token'].isdecimal()):
                raise ValueError('ambiguous script')
            dy = s['bbox'][1]-base['bbox'][1]
            if abs(dy) < 3 or value not in LEAVES and not isinstance(value, list):
                raise ValueError('ambiguous script')
            value = ['sub' if dy > 0 else 'pow', value, s['token']]
            used.add(s['index'])
        tokens.append(value)
        used.add(base['index'])
    if used != {f['index'] for f in fs}:
        raise ValueError('unassigned native script')
    ast = [Parser(tokens).equation()]
    normalized = ';'.join(latex(n) for n in ast)
    return {**evidence, 'schema': 'm2b-native-formula-probe-v1', 'page': 2, 'region': REGION,
            'ast': ast, 'raw_latex': normalized, 'normalized_latex': normalized,
            'normalization_rules': json.loads(bounded_read(HERE / 'formula-layout.json'))['normalization'],
            'raw_latex_limitation': 'Reconstructed from observed tokens and scripts; not author TeX. Raw XML order is retained separately.',
            'consumed_fragment_indices': sorted(used), 'coverage_complete': True,
            'annotations': [], 'layout': {'lines': [[0]], 'connector_after_equation_0': None,
                                          'terminal_punctuation': []}, 'label_raw': None,
            'glyph_corrections': []}


def compare(actual, ref):
    f = ref['formula']
    dimensions = {
        'source_locator': actual.get('source_sha256') == ref['source']['sha256'] and actual.get('id') == f['id'] and actual.get('page') == f['pdf_page'] and actual.get('region') == f['bbox_pt'],
        'ast': actual.get('ast') == f['ast'],
        'normalized_latex': actual.get('normalized_latex') == f['normalized_latex'],
        'annotations': actual.get('annotations') == f['annotations'],
        'layout': actual.get('layout') == f['layout'],
        'label': actual.get('label_raw') == f['label_raw'],
        'coverage': actual.get('coverage_complete') is True}
    return {k: 'pass' if v else 'fail' for k, v in dimensions.items()}


def frozen_reference():
    data = bounded_read(HERE / 'reference.json', 1024**2)
    if digest(data) != FREEZE:
        raise ValueError('reference freeze mismatch')
    return json.loads(data)


def run(start, cpu_start):
    ref = frozen_reference()
    source = bounded_read(SOURCE, 6*1024**2)
    if digest(source) != SOURCE_HASH:
        raise ValueError('source mismatch')
    result_path = HERE / 'results/formula.json'
    previous = json.loads(bounded_read(result_path)) if result_path.exists() else {'attempts': []}
    attempts = previous['attempts']
    directories = list(PRIVATE.glob('formula-attempt-*'))
    if len(attempts) != len(directories) or len(attempts) >= 2:
        raise ValueError('attempt budget exhausted or history inconsistent')
    correction = []
    if attempts:
        if attempts[-1].get('error') != 'layout does not match original source boxes':
            raise ValueError('diagnostic correction unavailable; previous failure preserved')
        correction = [{'author': 'T3 implementation agent',
                       'before': [-8.504, -8.504], 'after': [-8.50392, -8.50424],
                       'reason': 'Replace rounded transform with exact original PDF boxes from attempt1. No symbol/AST/reference change.',
                       'evidence': 'formula-attempt-1/record.json exact_boxes; original PDF MediaBox/CropBox literals'}]
    directory = PRIVATE / ('formula-attempt-'+str(len(attempts)+1))
    directory.mkdir()
    if result_path.exists():
        old = bounded_read(result_path)
        dump(directory / 'previous-public-results.json', {'sha256': digest(old), 'content': old.decode()})
    dump(directory / 'implementation.json', {'sha256': digest(bounded_read(Path(__file__))),
                                            'content': Path(__file__).read_text()})
    record = {'attempt': len(attempts)+1, 'status': 'inconclusive', 'source_sha256': SOURCE_HASH,
              'reference_sha256': FREEZE, 'page': 2, 'region': REGION,
              'commands': [], 'corrections': correction, 'dimensions': {k: 'not_run' for k in
                ('source_locator', 'ast', 'normalized_latex', 'annotations', 'layout', 'label', 'coverage')},
              'syntax_render': 'not_run', 'visual_corroboration': 'not_run', 'mathematical_validity': 'not_run',
              'compatible_source': 'No same-version TeX/MathML/JATS supplied or fetched; original PDF is admissible.',
              'render_limitation': 'Not attempted: full transcription unavailable; no isolation proof or MathText full-display fidelity claimed.',
              'token_cost_human_time': 'unknown', 'font_correction_provenance': [],
              'limits': {'case_cpu_s': 60, 'case_wall_s': 120, 'parent_cpu_s': 40,
                         'native_cpu_s': 10, 'native_wall_s': 20, 'native_address_space_mib': 512,
                         'native_processes_uid_wide': 16, 'native_cpus': 1, 'output_mib': 16,
                         'per_file_mib': 1, 'render_attempts_used': 0},
              'enforcement_limits': ['Python signal watchdog, not separate hard-kill supervisor',
                                     'native helper RLIMIT_NPROC is UID-wide, no native network isolation claimed',
                                     'No render process launched; no render isolation claim']}
    try:
        boxes = {}
        for key in ('MediaBox', 'CropBox'):
            matches = set(re.findall(rb'/'+key.encode()+rb'\s*\[([^]]+)\]', source))
            if len(matches) != 1:
                raise ValueError('ambiguous exact source boxes')
            boxes[key] = [Decimal(x.decode()) for x in next(iter(matches)).split()]
        m, c = boxes['MediaBox'], boxes['CropBox']
        offset = [float(m[0]-c[0]), float(c[3]-m[3])]
        if any(int(v) != 0 for v in re.findall(rb'/Rotate\s+(\d+)', source)):
            raise ValueError('unsupported rotation')
        record.update(exact_boxes={k: list(map(str, v)) for k, v in boxes.items()}, offset=offset)
        layout_bytes = bounded_read(HERE / 'formula-layout.json')
        layout = json.loads(layout_bytes)
        if offset != layout['offset'] or layout['region'] != REGION or layout['page'] != 2:
            raise ValueError('layout does not match original source boxes')
        record['layout_sha256'] = digest(layout_bytes)
        crop = next(i for i in ref['images'] if i['path'].endswith('/equation2.png'))
        crop_path = ROOT / crop['path']
        record['source_crop'] = {**crop, 'observed_sha256': digest(bounded_read(crop_path)),
                                  'provenance': 'Preserved T1 original-source crop; not rerendered'}
        record['source_crop_byte_check'] = 'pass' if record['source_crop']['observed_sha256'] == crop['sha256'] else 'fail'
        if record['source_crop_byte_check'] != 'pass':
            raise ValueError('preserved source crop mismatch')
        evidence = native(['/usr/bin/pdftohtml', '-xml', '-hidden', '-i', '-zoom', '1',
                           '-f', '2', '-l', '2', str(SOURCE), str(directory / 'native.xml')], directory, 'native')
        evidence['stdout'] = (directory / 'native.stdout').read_text()
        evidence['stderr'] = (directory / 'native.stderr').read_text()
        record['commands'].append(evidence)
        if evidence['exit'] or evidence['limit_failure']:
            raise ValueError('native subprocess failed')
        observed = fragments(directory / 'native.xml', offset)
        if any(abs(float(observed['native_page'][key])-float(m[i+2]-m[i])) > 1 for i, key in enumerate(('width', 'height'))):
            raise ValueError('native page scale mismatch')
        dump(directory / 'observed.json', observed)
        actual = parse_evidence(observed)
        actual.update(id='wes-equation2', source_sha256=SOURCE_HASH)
        dump(directory / 'extracted.json', actual)
        record['dimensions'] = compare(actual, ref)
        record['status'] = 'pass' if set(record['dimensions'].values()) == {'pass'} else 'fail'
    except (ValueError, KeyError, OSError, ET.ParseError) as exc:
        record['error'] = str(exc)
    record['elapsed_seconds'] = time.monotonic()-start
    usage = resource.getrusage(resource.RUSAGE_SELF)
    record['parent_cpu_seconds'] = usage.ru_utime+usage.ru_stime-cpu_start
    record['total_cpu_seconds'] = record['parent_cpu_seconds']+sum(c['cpu_seconds'] for c in record['commands'])
    record['artifacts'] = {str(f.relative_to(ROOT)): digest(bounded_read(f)) for f in directory.iterdir() if f.is_file()}
    dump(directory / 'record.json', record)
    public = json.loads(json.dumps(record))
    for command in public['commands']:
        command['exact_argv_sha256'] = digest(json.dumps(command['argv']).encode())
        command['argv'] = [s.replace(str(ROOT), '$PROJECT') for s in command['argv']]
    history = attempts+[public]
    dump(result_path, {'schema': 'm2b-formula-results-v1', 'attempts': history, 'attempt_budget': 2,
                       'attempts_used': len(history), 'renders_used': 0, 'stopped': True,
                       'budget_exhausted': len(history) >= 2,
                       'total_cpu_seconds': sum(a['total_cpu_seconds'] for a in history),
                       'total_machine_wall_seconds': sum(a['elapsed_seconds'] for a in history),
                       'stop_reason': 'No proven glyph/geometry recovery; no further case runs or backend switch.',
                       'scientific_validity': 'not_run'})
    print(record['status'])
    return 0 if record['status'] == 'pass' else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    p = sub.add_parser('extract', help='conservative single-baseline native XML probe; rejects aggregate/unknown glyphs and missing bars; no reference reads')
    p.add_argument('--xml', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    p = sub.add_parser('compare', help='frozen AST AND every annotation/layout/label dimension; no fuzzy matching')
    p.add_argument('--actual', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    sub.add_parser('run', help='original p2 only, initial+one proven diagnostic correction, 60CPU/120wall case; no render without isolation proof')
    args = parser.parse_args()
    start = time.monotonic()
    usage = resource.getrusage(resource.RUSAGE_SELF)
    cpu_start = usage.ru_utime+usage.ru_stime
    try:
        resource.setrlimit(resource.RLIMIT_AS, (512*1024**2, 512*1024**2))
        signal.signal(signal.SIGALRM, watchdog)
        signal.signal(signal.SIGPROF, watchdog)
        prior = []
        history_path = HERE / 'results/formula.json'
        if args.command == 'run' and history_path.exists():
            prior = json.loads(bounded_read(history_path))['attempts']
        wall_left = 120-sum(a['elapsed_seconds'] for a in prior)
        parent_cpu_left = 40-sum(a['parent_cpu_seconds'] for a in prior)
        if min(wall_left, parent_cpu_left) <= 0:
            raise ValueError('case budget exhausted')
        signal.setitimer(signal.ITIMER_REAL, wall_left)
        signal.setitimer(signal.ITIMER_PROF, parent_cpu_left)
        # Restrict all public writes to the authorized private tree, except the
        # fixed public case result. No arbitrary --output overwrite primitive.
        if hasattr(args, 'output') and not args.output.resolve().is_relative_to(PRIVATE.resolve()):
            raise ValueError('output must be inside experiments/m2b/private')
        if args.command == 'run':
            return run(start, cpu_start)
        if args.command == 'compare':
            dims = compare(json.loads(bounded_read(args.actual)), frozen_reference())
            dump(args.output, dims)
            passed = set(dims.values()) == {'pass'}
            print('pass' if passed else 'fail')
            return 0 if passed else 1
        actual = parse_evidence(fragments(args.xml, json.loads(bounded_read(HERE / 'formula-layout.json'))['offset']))
        dump(args.output, actual)
        print('extracted')
        return 0
    except (ValueError, KeyError, OSError, ET.ParseError, TimeoutError) as exc:
        print('error: '+str(exc), file=sys.stderr)
        return 2
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
        signal.setitimer(signal.ITIMER_PROF, 0)


if __name__ == '__main__':
    sys.exit(main())
