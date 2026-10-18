"""Bounded native PPTX extraction (M5 demand case: a .pptx the PDF pipeline cannot read).

Python standard library only. Reads slide text, tables, picture references and notes
with slide/shape locators. It never interprets pictures: a chart image is a pointer
(part name, SHA-256, alt text) for the calibrated-figure path, not extracted data.
"""
import hashlib
import posixpath
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
P = '{http://schemas.openxmlformats.org/presentationml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
REL = '{http://schemas.openxmlformats.org/package/2006/relationships}'
LIMITS = [
    'Text, tables and notes are read from the OOXML parts; pictures are referenced by part name and hash, not OCR\'d or digitized.',
    'Charts embedded as OOXML chart parts, SmartArt, equations (OMML) and animations are not extracted.',
    'Reading order is XML z-order within a slide, not necessarily visual order.',
    'Slide masters and layouts are not read, so inherited placeholder text is absent.',
]


class ExtractError(ValueError):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(data, name):
    if b'<!DOCTYPE' in data or b'<!ENTITY' in data:
        raise ExtractError(f'{name}: DOCTYPE/entities prohibited')
    return ET.fromstring(data)


def rels_of(z, part):
    folder, base = posixpath.split(part)
    path = posixpath.join(folder, '_rels', base + '.rels')
    if path not in z.namelist():
        return {}
    out = {}
    for rel in parse(z.read(path), path).findall(REL + 'Relationship'):
        target = rel.get('Target')
        resolved = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join(folder, target))
        out[rel.get('Id')] = (rel.get('Type').rsplit('/', 1)[-1], resolved)
    return out


def paragraph(p):
    parts = []
    for node in p:
        if node.tag == A + 'r':
            parts.append(''.join(t.text or '' for t in node.findall(A + 't')))
        elif node.tag == A + 'br':
            parts.append('\n')
        elif node.tag == A + 'fld':
            parts.append(''.join(t.text or '' for t in node.findall(A + 't')))
    return ''.join(parts)


def bbox(el):
    xfrm = el.find(f'.//{A}xfrm')
    if xfrm is None:
        return None
    off, ext = xfrm.find(A + 'off'), xfrm.find(A + 'ext')
    if off is None or ext is None:
        return None
    x, y, w, h = int(off.get('x')), int(off.get('y')), int(ext.get('cx')), int(ext.get('cy'))
    return [x, y, x + w, y + h]


def table(frame):
    rows = []
    for tr in frame.iter(A + 'tr'):
        row = []
        for tc in tr.findall(A + 'tc'):
            paras = [paragraph(p) for p in tc.iter(A + 'p')]
            row.append({'text': '\n'.join(x for x in paras if x) if any(paras) else '',
                        'col_span': int(tc.get('gridSpan', 1)), 'row_span': int(tc.get('rowSpan', 1)),
                        'merged': tc.get('hMerge') == '1' or tc.get('vMerge') == '1'})
        rows.append(row)
    return rows


def shapes(z, tree, rels, slide_no, counter):
    out = []
    for el in tree:
        tag = el.tag
        if tag == P + 'grpSp':
            out.extend(shapes(z, el, rels, slide_no, counter))
            continue
        if tag not in (P + 'sp', P + 'pic', P + 'graphicFrame'):
            continue
        counter[0] += 1
        meta = next((c for c in el.iter() if c.tag == P + 'cNvPr'), None)
        base = {'locator': f'slide{slide_no}/shape{counter[0]}',
                'shape_id': meta.get('id') if meta is not None else None,
                'name': meta.get('name') if meta is not None else None, 'bbox_emu': bbox(el)}
        if tag == P + 'pic':
            blip = el.find(f'.//{A}blip')
            target = rels.get(blip.get(R + 'embed'), (None, None))[1] if blip is not None else None
            sha = digest(z.read(target)) if target in z.namelist() else None
            out.append({**base, 'kind': 'picture', 'alt': meta.get('descr') if meta is not None else None,
                        'media': target, 'media_sha256': sha})
        elif tag == P + 'graphicFrame' and el.find(f'.//{A}tbl') is not None:
            out.append({**base, 'kind': 'table', 'rows': table(el)})
        elif tag == P + 'sp':
            ph = el.find(f'.//{P}ph')
            paras = [paragraph(p) for p in el.iter(A + 'p')]
            paras = [x for x in paras if x]
            if paras:
                out.append({**base, 'kind': 'text', 'placeholder': ph.get('type') if ph is not None else None,
                            'paragraphs': paras})
        else:
            out.append({**base, 'kind': 'unsupported'})
    return out


def extract(path, max_uncompressed=200 * 1024 * 1024, max_entries=5000):
    path = Path(path)
    raw = path.read_bytes()
    with zipfile.ZipFile(path) as z:
        infos = z.infolist()
        if len(infos) > max_entries or sum(i.file_size for i in infos) > max_uncompressed:
            raise ExtractError('archive exceeds bounds')
        names = set(z.namelist())
        pres = parse(z.read('ppt/presentation.xml'), 'presentation.xml')
        prels = rels_of(z, 'ppt/presentation.xml')
        slides = []
        for n, sid in enumerate(pres.iter(P + 'sldId'), 1):
            part = prels[sid.get(R + 'id')][1]
            if part not in names:
                raise ExtractError(f'missing slide part {part}')
            root = parse(z.read(part), part)
            srels = rels_of(z, part)
            tree = root.find(f'{P}cSld/{P}spTree')
            notes = []
            for kind, target in srels.values():
                if kind == 'notesSlide' and target in names:
                    notes = [x for x in (paragraph(p) for p in parse(z.read(target), target).iter(A + 'p')) if x]
            slides.append({'number': n, 'part': part, 'shapes': shapes(z, tree, srels, n, [0]), 'notes': notes})
    return {'source': {'path': path.name, 'sha256': digest(raw), 'bytes': len(raw)},
            'slides': slides, 'limits': LIMITS}


if __name__ == '__main__':
    import json
    json.dump(extract(sys.argv[1]), sys.stdout, indent=1, ensure_ascii=False)
    print()
