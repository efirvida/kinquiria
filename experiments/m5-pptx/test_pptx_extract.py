import hashlib
import io
import tempfile
import unittest
import zipfile
from pathlib import Path

from pptx_extract import ExtractError, extract

NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"')
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PNG = b'\x89PNG\r\n\x1a\nfake'


def rels(items):
    body = ''.join(f'<Relationship Id="{i}" Type="{REL}/{t}" Target="{g}"/>' for i, t, g in items)
    return f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{body}</Relationships>'


def slide(shapes):
    return f'<p:sld {NS}><p:cSld><p:spTree>{shapes}</p:spTree></p:cSld></p:sld>'


TEXT = ('<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>'
        '<p:spPr><a:xfrm><a:off x="100" y="200"/><a:ext cx="300" cy="400"/></a:xfrm></p:spPr>'
        '<p:txBody><a:p><a:r><a:t>Lift </a:t></a:r><a:r><a:t>curve</a:t></a:r></a:p>'
        '<a:p><a:r><a:t>second</a:t></a:r><a:br/><a:r><a:t>line</a:t></a:r></a:p></p:txBody></p:sp>')
TABLE = ('<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Table 2"/></p:nvGraphicFramePr>'
         '<a:graphic><a:graphicData><a:tbl><a:tr><a:tc gridSpan="2"><a:txBody><a:p><a:r><a:t>Head</a:t></a:r></a:p></a:txBody></a:tc>'
         '<a:tc hMerge="1"><a:txBody><a:p/></a:txBody></a:tc></a:tr>'
         '<a:tr><a:tc><a:txBody><a:p><a:r><a:t>1.5</a:t></a:r></a:p></a:txBody></a:tc>'
         '<a:tc><a:txBody><a:p/></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>')
PIC = ('<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3" descr="CL vs alpha"/></p:nvPicPr>'
       '<p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>')


def build(path, slide_order=("slide2.xml", "slide1.xml"), extra=None, doctype=False):
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('ppt/presentation.xml',
                   f'<p:presentation {NS}><p:sldIdLst>'
                   + ''.join(f'<p:sldId id="{256 + i}" r:id="rId{i + 1}"/>' for i in range(len(slide_order)))
                   + '</p:sldIdLst></p:presentation>')
        z.writestr('ppt/_rels/presentation.xml.rels',
                   rels([(f'rId{i + 1}', 'slide', f'slides/{n}') for i, n in enumerate(slide_order)]))
        head = '<!DOCTYPE x [<!ENTITY e "boom">]>' if doctype else ''
        z.writestr('ppt/slides/slide1.xml', head + slide(TEXT + TABLE))
        z.writestr('ppt/slides/slide2.xml', slide(PIC))
        z.writestr('ppt/slides/_rels/slide2.xml.rels', rels([('rId2', 'image', '../media/image1.png')]))
        z.writestr('ppt/slides/_rels/slide1.xml.rels', rels([('rId9', 'notesSlide', '../notesSlides/notesSlide1.xml')]))
        z.writestr('ppt/notesSlides/notesSlide1.xml',
                   f'<p:notes {NS}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>speaker note</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>')
        z.writestr('ppt/media/image1.png', PNG)
        for name, data in (extra or {}).items():
            z.writestr(name, data)


class ExtractTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / 'deck.pptx'

    def tearDown(self):
        self.tmp.cleanup()

    def test_slide_order_follows_presentation_not_file_names(self):
        build(self.path)
        out = extract(self.path)
        self.assertEqual([s['part'] for s in out['slides']], ['ppt/slides/slide2.xml', 'ppt/slides/slide1.xml'])
        self.assertEqual([s['number'] for s in out['slides']], [1, 2])

    def test_text_keeps_paragraphs_runs_and_native_bbox(self):
        build(self.path)
        shape = extract(self.path)['slides'][1]['shapes'][0]
        self.assertEqual(shape['kind'], 'text')
        self.assertEqual(shape['paragraphs'], ['Lift curve', 'second\nline'])
        self.assertEqual(shape['bbox_emu'], [100, 200, 400, 600])
        self.assertEqual(shape['placeholder'], 'title')

    def test_table_preserves_spans_and_empty_cells_raw(self):
        build(self.path)
        table = extract(self.path)['slides'][1]['shapes'][1]
        self.assertEqual(table['kind'], 'table')
        self.assertEqual(table['rows'][0][0], {'text': 'Head', 'col_span': 2, 'row_span': 1, 'merged': False})
        self.assertTrue(table['rows'][0][1]['merged'])
        self.assertEqual(table['rows'][1][1]['text'], '')

    def test_picture_is_referenced_with_hash_and_alt_never_interpreted(self):
        build(self.path)
        pic = extract(self.path)['slides'][0]['shapes'][0]
        self.assertEqual(pic['kind'], 'picture')
        self.assertEqual(pic['media'], 'ppt/media/image1.png')
        self.assertEqual(pic['media_sha256'], hashlib.sha256(PNG).hexdigest())
        self.assertEqual(pic['alt'], 'CL vs alpha')
        self.assertNotIn('data', pic)

    def test_notes_are_attached_to_their_slide(self):
        build(self.path)
        self.assertEqual(extract(self.path)['slides'][1]['notes'], ['speaker note'])
        self.assertEqual(extract(self.path)['slides'][0]['notes'], [])

    def test_source_hash_and_declared_limits(self):
        build(self.path)
        out = extract(self.path)
        self.assertEqual(out['source']['sha256'], hashlib.sha256(self.path.read_bytes()).hexdigest())
        self.assertTrue(any('not OCR' in x or 'pictures' in x for x in out['limits']))

    def test_refuses_doctype_and_oversized_archives(self):
        build(self.path, doctype=True)
        with self.assertRaises(ExtractError):
            extract(self.path)
        build(self.path, extra={'ppt/media/huge.bin': b'0' * 2048})
        with self.assertRaises(ExtractError):
            extract(self.path, max_uncompressed=1024)

    def test_is_deterministic(self):
        build(self.path)
        self.assertEqual(extract(self.path), extract(self.path))


if __name__ == '__main__':
    unittest.main()
