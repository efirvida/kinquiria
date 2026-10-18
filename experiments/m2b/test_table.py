"""Deterministic public CLI tests; scratch stays in the authorized private area."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
CLI = HERE / 'table.py'


class TableCLI(unittest.TestCase):
    def invoke(self, *args):
        return subprocess.run([sys.executable, str(CLI), *map(str, args)],
                              capture_output=True, text=True)

    def test_font_corrections_keep_raw_and_geometry(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'private') as tmp:
            d = Path(tmp)
            layout = {'region': [0, 0, 40, 30], 'caption_region': [0, 40, 40, 55],
                      'columns': [0, 10, 20, 30, 40], 'rows': [20, 30],
                      'header_split': 9, 'offset': [0, 0], 'header_gap': 3,
                      'glyph_rules': [
                          {'font_family': 'WUGVUW+MTMI', 'before': '1', 'after': 'Δ',
                           'regions': [[0, 0, 40, 20], [0, 40, 40, 55]],
                           'author': 'synthetic test', 'reason': 'fixture encoding code49 Delta1', 'evidence': 'synthetic'},
                          {'font_family': 'WUGVUW+MTMI', 'before': '/R', 'after': 'ϵ/R',
                           'regions': [[0, 0, 10, 9]], 'author': 'synthetic test',
                           'reason': 'fixture source code15 epsilon1 precedes slash', 'evidence': 'synthetic'}]}
            xml = '''<pdf2xml><page number="10" width="40" height="55">
              <fontspec id="3" family="WUGVUW+MTMI"/>
              <text left="1" top="1" width="6" height="4" font="3">/R</text>
              <text left="11" top="1" width="17" height="4" font="3">1T [%]</text>
              <text left="11" top="11" width="6" height="4">AL</text>
              <text left="21" top="11" width="6" height="4">LL</text>
              <text left="1" top="21" width="5" height="4" font="3">1</text>
              <text left="1" top="41" width="8" height="4" font="3">1t</text>
              </page></pdf2xml>'''
            (d / 'in.xml').write_text(xml)
            (d / 'layout.json').write_text(json.dumps(layout))
            p = self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
            a = json.loads((d / 'out.json').read_text())
            self.assertEqual([(h['raw'], h['normalized'], h['span']) for h in a['header_cells']],
                             [('/R', 'epsilon/R', [2, 1]), ('1T [%]', 'Delta T [%]', [1, 2]),
                              ('AL', 'AL', [1, 1]), ('LL', 'LL', [1, 1])])
            self.assertEqual((a['caption_backend_raw'], a['caption_raw']), ('1t', 'Δt'))
            self.assertEqual(a['rows_raw'], [['1', '', '', '']])
            self.assertEqual(len(a['glyph_corrections']), 3)
            self.assertEqual(a['all_fragments'][0]['native_bbox'], [1, 1, 7, 5])
            self.assertEqual(a['all_fragments'][0]['raw'], '/R')
            self.assertEqual(a['glyph_corrections'][0]['before'], '/R')
            # Neither unrelated fonts nor truly absent fragments may be filled.
            (d / 'in.xml').write_text(xml.replace('WUGVUW+MTMI', 'Other'))
            p = self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
            a = json.loads((d / 'out.json').read_text())
            self.assertEqual(a['header_cells'][0]['normalized'], '/R')
            self.assertEqual(a['glyph_corrections'], [])
            (d / 'in.xml').write_text(xml.replace('<text left="1" top="1" width="6" height="4" font="3">/R</text>', ''))
            p = self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
            a = json.loads((d / 'out.json').read_text())
            self.assertEqual(len(a['glyph_corrections']), 2)
            self.assertFalse(any('epsilon' in h['normalized'] for h in a['header_cells']))

    def test_region_and_resource_validation_no_changes(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'private') as tmp:
            d = Path(tmp)
            layout = {'region': [0, 0, 30, 30], 'caption_region': [0, 30, 30, 40],
                      'columns': [0, 10, 20, 30], 'rows': [10, 20, 30],
                      'header_split': 5, 'offset': [0, 0]}
            (d / 'layout.json').write_text(json.dumps(layout))
            (d / 'out.json').write_text('unchanged')
            def invoke(xml, *args):
                (d / 'in.xml').write_text(xml)
                return self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json', *args)
            for left, expected in [(-1, 0), (-2, 2)]:
                p = invoke(f'<pdf2xml><page number="10"><text left="{left}" top="11" width="8" height="2">1</text></page></pdf2xml>')
                self.assertEqual(p.returncode, expected)
                if expected:
                    self.assertEqual((p.stdout, p.stderr), ('', 'error: fragment exceeds region quantization allowance\n'))
            before = (d / 'out.json').read_bytes()
            for flag, value, message in [('--wall-seconds', '0', 'invalid case resource budget'),
                                          ('--cpu-seconds', '41', 'invalid case resource budget'),
                                          ('--wall-seconds', '0.000001', 'case wall budget exhausted')]:
                p = invoke('<pdf2xml><page number="10"/></pdf2xml>', flag, value)
                self.assertEqual((p.returncode, p.stdout, p.stderr), (2, '', 'error: '+message+'\n'))
                self.assertEqual((d / 'out.json').read_bytes(), before)
            p = invoke('<pdf2xml><page number="10"><text left="NaN" top="11" width="8" height="2">1</text></page></pdf2xml>')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (2, '', 'error: invalid native geometry\n'))
            self.assertEqual((d / 'out.json').read_bytes(), before)
            layout['columns'] = [0, 10, 10, 30]
            (d / 'layout.json').write_text(json.dumps(layout))
            p = invoke('<pdf2xml><page number="10"/></pdf2xml>')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (2, '', 'error: invalid layout geometry\n'))
            self.assertEqual((d / 'out.json').read_bytes(), before)

    def test_help(self):
        p = self.invoke('--help')
        self.assertEqual((p.returncode, p.stderr), (0, ''))
        self.assertIn('extract', p.stdout)
        self.assertIn('run', p.stdout)

    def test_comparator_rejects_changed_numeric_token(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'private') as tmp:
            d = Path(tmp)
            reference = {'source': {'sha256': 'source'}, 'table': {
                'id': 'synthetic', 'pdf_page': 10, 'bbox_pt': [0, 0, 13, 9],
                'rows_raw': [['1'] * 13 for _ in range(9)], 'header_cells': [],
                'body_groups': [], 'columns_units': [None] * 13,
                'columns_scale_decimal': ['1'] * 13, 'caption_raw': '',
                'notes_raw': [], 'footnotes_below_table': []}}
            actual = {'source_sha256': 'source', 'id': 'synthetic', 'page': 10,
                      'region': [0, 0, 13, 9], 'rows_raw': [['1'] * 13 for _ in range(9)],
                      'rows_normalized': [['1'] * 13 for _ in range(9)],
                      'header_cells': [], 'body_groups': [], 'columns_units': [None] * 13,
                      'columns_scale_decimal': ['1'] * 13, 'caption_raw': '', 'notes_raw': [],
                      'footnotes_below_table': [], 'unassigned_in_region': [],
                      'cells': [[{}] * 13 for _ in range(9)]}
            (d / 'ref.json').write_text(json.dumps(reference))
            for changed in (False, True):
                if changed:
                    actual['rows_normalized'][8][12] = '2'
                    actual['rows_raw'][8][12] = '2'
                (d / 'a.json').write_text(json.dumps(actual))
                p = self.invoke('compare', '--actual', d / 'a.json', '--reference', d / 'ref.json', '--output', d / 'result.json')
                self.assertEqual((p.returncode, p.stdout, p.stderr), (1, 'fail\n', '') if changed else (0, 'pass\n', ''))
                result = json.loads((d / 'result.json').read_text())
                self.assertEqual(result['values'], 'fail' if changed else 'pass')
                self.assertTrue(all(v == 'pass' for k, v in result.items() if k != 'values'))

    def test_structure_transform_and_unknown_glyph(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'private') as tmp:
            d = Path(tmp)
            layout = {'region': [0, 0, 40, 40], 'caption_region': [0, 40, 40, 55],
                      'notes_region': [0, 40, 40, 55],
                      'columns': [0, 10, 20, 30, 40], 'rows': [20, 30, 40],
                      'header_split': 10, 'offset': [-2, -3], 'header_gap': 3}
            fragments = [(3, 4, 5, 4, 'Ns'), (13, 4, 14, 4, 'T [N]'),
                         (13, 15, 5, 4, 'AL'), (23, 15, 5, 4, 'LL'),
                         (3, 24, 4, 4, '1'), (13, 24, 4, 4, '2'),
                         (23, 24, 4, 4, '3'), (33, 24, 4, 4, '4'),
                         (23, 34, 4, 4, '5')]
            xml = '<pdf2xml><page number="10" width="44" height="58">' + ''.join(
                f'<text left="{x}" top="{y}" width="{w}" height="{h}">{s}</text>'
                for x, y, w, h, s in fragments) + '</page></pdf2xml>'
            (d / 'in.xml').write_text(xml)
            (d / 'layout.json').write_text(json.dumps(layout))
            p = self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
            a = json.loads((d / 'out.json').read_text())
            self.assertEqual(a['header_cells'][1]['span'], [1, 2])
            self.assertEqual(a['columns_units'], [None, 'N', 'N', None])
            self.assertEqual(a['cells'][0][0]['fragments'][0]['bbox'], [1, 21, 5, 25])
            self.assertEqual(a['body_groups'], [{'start_row': 0, 'row_count': 2, 'label_columns': [0, 1]}])
            self.assertEqual(a['footnote_fragments'], [])
            before = (d / 'out.json').read_bytes()
            (d / 'in.xml').write_text(xml.replace('number="10"', 'number="9"'))
            p = self.invoke('extract', '--xml', d / 'in.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual((p.returncode, p.stdout, p.stderr), (2, '', 'error: expected only PDF page 10\n'))
            self.assertEqual((d / 'out.json').read_bytes(), before)

    def test_geometry_numeric_and_rejection(self):
        with tempfile.TemporaryDirectory(dir=HERE / 'private') as tmp:
            d = Path(tmp)
            layout = {'region': [0, 0, 30, 30], 'caption_region': [0, 30, 30, 40],
                      'columns': [0, 10, 20, 30], 'rows': [10, 20, 30],
                      'header_split': 5, 'offset': [0, 0]}
            (d / 'layout.json').write_text(json.dumps(layout))
            xml = '<pdf2xml><page number="10" width="30" height="40">{}<text top="1" left="1" width="8" height="2">N</text><text top="1" left="11" width="8" height="2">T [N]</text></page></pdf2xml>'
            def extract(token):
                (d / 'input.xml').write_text(xml.format(f'<text top="11" left="11" width="8" height="2">{token}</text>'))
                return self.invoke('extract', '--xml', d / 'input.xml', '--layout', d / 'layout.json', '--output', d / 'out.json')
            for token, normalized in [('0.00', '0'), ('12.340', '12.34'), ('999', '999')]:
                p = extract(token)
                self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
                result = json.loads((d / 'out.json').read_text())
                self.assertEqual(result['rows_normalized'], [[None, normalized, None], [None, None, None]])
                self.assertEqual(result['cells'][0][1]['fragments'][0]['raw'], token)
                self.assertEqual(result['cells'][0][1]['fragments'][0]['native_bbox'], [11, 11, 19, 13])
                self.assertEqual(result['cells'][0][1]['fragments'][0]['bbox'], [11, 11, 19, 13])
                self.assertEqual(result['rows_raw'][0][1], token)
            before = (d / 'out.json').read_bytes()
            for token in ['-1', '1e2', '1 2', 'NaN']:
                p = extract(token)
                self.assertEqual((p.returncode, p.stdout, p.stderr), (2, '', 'error: invalid decimal body cell\n'))
                self.assertEqual((d / 'out.json').read_bytes(), before)
            p = self.invoke('extract', '--xml', d / 'missing', '--layout', d / 'layout.json', '--output', d / 'out.json')
            self.assertEqual(p.returncode, 2)
            self.assertEqual(p.stdout, '')
            self.assertTrue(p.stderr.startswith('error: '))
            self.assertEqual((d / 'out.json').read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
