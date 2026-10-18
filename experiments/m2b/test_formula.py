"""Public CLI proofs with synthetic native XML; no reference-fed extraction."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


class FormulaCLI(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=HERE / 'private', prefix='formula-test-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.xml = self.work / 'input.xml'
        self.output = self.work / 'actual.json'

    def invoke(self, *args):
        return subprocess.run([sys.executable, '-B', str(HERE / 'formula.py'), *map(str, args)],
                              capture_output=True, text=True, timeout=10)

    def fixture(self, texts):
        # Crop-relative translated back to native MediaBox coordinates.
        from xml.sax.saxutils import escape
        body = ''.join(f'<text left="{x+8.50392}" top="{y+8.50424}" width="{w}" height="{h}" font="0">{escape(t)}</text>'
                       for x, y, w, h, t in texts)
        self.xml.write_text('<pdf2xml><page number="2" width="612" height="802">'
                            '<fontspec id="0" size="10" family="Test" color="#000000"/>' + body + '</page></pdf2xml>')

    def extract(self):
        return self.invoke('extract', '--xml', self.xml, '--output', self.output)

    def assert_result(self, p, code, stdout, stderr):
        self.assertEqual((p.returncode, p.stdout, p.stderr), (code, stdout, stderr))

    def test_observed_symbols_determine_ast_not_reference(self):
        for symbol in ('r', 'v'):
            self.fixture([(50, 345, 5, 10, symbol), (60, 345, 5, 10, '='), (70, 345, 5, 10, '2')])
            self.assert_result(self.extract(), 0, 'extracted\n', '')
            actual = json.loads(self.output.read_text())
            self.assertEqual(actual['ast'], [['eq', symbol, '2']])
            self.assertEqual(actual['normalized_latex'], symbol + '=2')
            self.assertEqual([f['raw'] for f in actual['fragments']], [symbol, '=', '2'])
            self.assertEqual(actual['consumed_fragment_indices'], [0, 1, 2])

    def test_missing_unknown_and_unconsumed_glyphs_reject_atomically(self):
        self.output.write_text('unchanged')
        for tokens, error in [(['r', '='], 'missing operand'), (['r', '=', '?'], 'unknown glyph: ?'),
                              (['r', '=', '2', ')'], 'unconsumed token: )')]:
            self.fixture([(50+10*i, 345, 5, 10, t) for i, t in enumerate(tokens)])
            self.assert_result(self.extract(), 2, '', 'error: '+error+'\n')
            self.assertEqual(self.output.read_text(), 'unchanged')

    def test_geometry_scripts_and_fraction_and_raw_order(self):
        # XML order deliberately differs from geometric order; raw is immutable.
        self.fixture([(95, 353, 5, 7, '2'), (50, 345, 5, 10, 'r'), (57, 352, 4, 7, 'θ'),
                      (70, 345, 5, 10, '='), (95, 336, 5, 7, 'Γ')])
        self.assert_result(self.extract(), 2, '', 'error: fraction bar evidence unavailable\n')
        self.assertFalse(self.output.exists())
        self.fixture([(70, 345, 5, 10, '='), (50, 345, 5, 10, 'r'), (57, 352, 4, 7, 'θ'),
                      (85, 345, 5, 10, '2')])
        self.assert_result(self.extract(), 0, 'extracted\n', '')
        actual = json.loads(self.output.read_text())
        self.assertEqual(actual['ast'], [['eq', ['sub', 'r', 'theta'], '2']])
        self.assertEqual([f['raw'] for f in actual['fragments']], ['=', 'r', 'θ', '2'])
        self.assertEqual(actual['consumed_fragment_indices'], [0, 1, 2, 3])

    def test_full_comparator_rejects_missing_annotations(self):
        actual = self.work / 'comparison-input.json'
        ref = json.loads((HERE / 'reference.json').read_text())
        f = ref['formula']
        data = {'source_sha256': ref['source']['sha256'], 'id': f['id'], 'page': 2, 'region': f['bbox_pt'],
                'ast': f['ast'], 'normalized_latex': f['normalized_latex'], 'annotations': [],
                'layout': f['layout'], 'label_raw': f['label_raw'], 'coverage_complete': True}
        actual.write_text(json.dumps(data))
        p = self.invoke('compare', '--actual', actual, '--output', self.output)
        self.assert_result(p, 1, 'fail\n', '')
        dims = json.loads(self.output.read_text())
        self.assertEqual(dims, {'source_locator': 'pass', 'ast': 'pass', 'normalized_latex': 'pass',
                               'annotations': 'fail', 'layout': 'pass', 'label': 'pass', 'coverage': 'pass'})

    def test_invalid_geometry_and_entities_reject(self):
        self.output.write_text('unchanged')
        self.xml.write_text('<!DOCTYPE x [<!ENTITY z "r">]><pdf2xml/>')
        self.assert_result(self.extract(), 2, '', 'error: XML entities/DOCTYPE prohibited\n')
        self.assertEqual(self.output.read_text(), 'unchanged')
        self.fixture([(43, 345, 5, 10, 'r'), (60, 345, 5, 10, '='), (70, 345, 5, 10, '2')])
        # Exactly one native quantization unit is permitted at a selected edge.
        self.assert_result(self.extract(), 0, 'extracted\n', '')
        self.fixture([(42, 345, 5, 10, 'r')])
        before = self.output.read_bytes()
        self.assert_result(self.extract(), 2, '', 'error: fragment exceeds region quantization allowance\n')
        self.assertEqual(self.output.read_bytes(), before)

    def test_aggregate_glyphs_never_invent_positions(self):
        self.output.write_text('unchanged')
        self.fixture([(50, 345, 30, 10, 'r=2')])
        self.assert_result(self.extract(), 2, '',
                           "error: aggregated native run requires source glyph geometry: 'r=2'\n")
        self.assertEqual(self.output.read_text(), 'unchanged')

    @unittest.skipUnless((HERE.parent.parent / '_tmp_/papers/wes-4-369-2019.pdf').exists(),
                         'optional original PDF absent; no real fixture assertion claimed')
    def test_original_identity_only_no_case_execution(self):
        import hashlib
        data = (HERE.parent.parent / '_tmp_/papers/wes-4-369-2019.pdf').read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(),
                         '3ed20dd2d466640b26fef219fbb96c40d8e04c048d4404b86d5188175a9b46a4')


if __name__ == '__main__':
    unittest.main()
