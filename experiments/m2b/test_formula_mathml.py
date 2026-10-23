"""Synthetic public CLI tests: never load source, reference, or historical results."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
NS = 'http://www.w3.org/1998/Math/MathML'
MINIMAL = '<mrow><mi>x</mi><mo>=</mo><mn>7</mn></mrow>'


def article(body=MINIMAL):
    return (f'<?xml version="1.0"?>\n<!DOCTYPE article SYSTEM "https://invalid.invalid/jats.dtd">'
            f'<?xmltex harmless?><article xmlns:m="{NS}" xmlns:xlink="http://www.w3.org/1999/xlink">'
            '<front><article-meta><article-id pub-id-type="doi">10.test/synthetic</article-id>'
            '<pub-date publication-format="electronic"><year>2020</year><month>3</month></pub-date>'
            '<volume>9</volume><fpage>11</fpage><lpage>19</lpage>'
            '<self-uri content-type="pdf" xlink:href="paper.pdf"/></article-meta></front>'
            f'<body><disp-formula id="E"><label>(9)</label><math xmlns="{NS}" id="Q">{body}</math>'
            '</disp-formula></body></article>').encode()


class MathMLCLI(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='mathml-test-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.xml = self.work / 'input.xml'
        self.out = self.work / 'output.json'
        self.xml.write_bytes(article())

    def invoke(self, *extra):
        return subprocess.run([sys.executable, '-B', str(HERE / 'formula_mathml.py'),
                               '--xml', str(self.xml), '--equation-id', 'Q',
                               '--output', str(self.out), *extra],
                              capture_output=True, text=True, timeout=10)

    def result(self, p, code=0, stdout='extracted\n', stderr=''):
        self.assertEqual((p.returncode, p.stdout, p.stderr), (code, stdout, stderr))

    def reject(self, data, error, *extra):
        self.xml.write_bytes(data)
        self.out.write_bytes(b'unchanged')
        self.result(self.invoke(*extra), 2, '', 'error: ' + error + '\n')
        self.assertEqual(self.xml.read_bytes(), data)
        self.assertEqual(self.out.read_bytes(), b'unchanged')

    def test_minimal_provenance_and_no_fabricated_pdf_proof(self):
        self.result(self.invoke())
        a = json.loads(self.out.read_bytes())
        self.assertEqual(a['ast'], [['eq', 'x', '7']])
        self.assertEqual(a['normalized_latex'], 'x=7')
        self.assertEqual(a['input_sha256'], hashlib.sha256(self.xml.read_bytes()).hexdigest())
        self.assertEqual(a['raw_input_utf8'].encode(), self.xml.read_bytes())
        self.assertEqual(a['locator'], {'equation_id': 'Q', 'container_id': 'E',
                                        'path': '/article[1]/body[1]/disp-formula[1]/math[1]'})
        self.assertEqual(a['metadata'], {'doi': ['10.test/synthetic'],
            'pub_dates': [{'attributes': {'publication-format': 'electronic'}, 'year': '2020', 'month': '3'}],
            'volume': ['9'], 'fpage': ['11'], 'lpage': ['19'], 'self_uri_pdf': ['paper.pdf']})
        self.assertEqual(a['annotations'], [])
        self.assertEqual(a['layout'], {'lines': [[0]], 'connector_after_equation_0': None,
                                       'terminal_punctuation': ['']})
        self.assertEqual(a['label_raw'], '(9)')
        self.assertTrue(a['coverage_complete'])
        self.assertEqual(a['coverage']['consumed_nodes'], a['coverage']['total_nodes'])
        self.assertEqual(len(a['coverage']['nodes']), a['coverage']['total_nodes'])
        self.assertIn('math', a['raw_mathml'])
        for key in ('page', 'region', 'source_sha256'):
            self.assertNotIn(key, a)

    def test_rows_annotations_scripts_fraction_exp_and_independent_ast(self):
        body = '''<mtable><mlabeledtr><mtd><mtext>(9)</mtext></mtd><mtd>
          <mrow><mi>Δ</mi><msub><mi>v</mi><mi>θ</mi></msub><mo>(</mo><mi>r</mi><mo>)</mo><mo>=</mo>
          <mover><mover><mfrac><mi>Γ</mi><mrow><mn>2</mn><mi>π</mi><mi>r</mi></mrow></mfrac>
          <mo>⏞</mo></mover><mtext>inviscid</mtext></mover>
          <munder><munder><mrow><mi>exp</mi><mo>(</mo><mo>−</mo><msubsup><mi>r</mi><mi>ε</mi><mn>2</mn></msubsup><mo>)</mo></mrow>
          <mo>⏟</mo></munder><mtext>smearing</mtext></munder><mo>,</mo></mrow></mtd>
          <mtd><mtext>with</mtext></mtd></mlabeledtr>
          <mtr><mtd><mstyle><mrow><msub><mi>r</mi><mi>ϵ</mi></msub><mo>=</mo>
          <mfrac><mi>r</mi><mi>ε</mi></mfrac><mo>.</mo><mspace width="thinmathspace"/></mrow></mstyle></mtd></mtr></mtable>'''
        self.xml.write_bytes(article(body))
        self.result(self.invoke())
        a = json.loads(self.out.read_bytes())
        self.assertEqual(a['ast'], [
            ['eq', ['call', ['delta', ['sub', 'v', 'theta']], 'r'],
             ['mul', ['frac', 'Gamma', ['mul', '2', 'pi', 'r']],
              ['exp', ['neg', ['pow', ['sub', 'r', 'epsilon'], '2']]]]],
            ['eq', ['sub', 'r', 'epsilon'], ['frac', 'r', 'epsilon']]])
        self.assertEqual(a['normalized_latex'],
            r'\Delta v_{\theta}(r)=\frac{\Gamma}{2\pi r}\exp(-r_{\epsilon}^{2});r_{\epsilon}=\frac{r}{\epsilon}')
        self.assertEqual(a['annotations'], [
            {'equation_index': 0, 'target': 'rhs.mul[0]', 'position': 'overbrace', 'text': 'inviscid'},
            {'equation_index': 0, 'target': 'rhs.mul[1]', 'position': 'underbrace', 'text': 'smearing'}])
        self.assertEqual(a['layout'], {'lines': [[0], [1]], 'connector_after_equation_0': 'with',
                                       'terminal_punctuation': [',', '.']})
        self.assertEqual(a['label_raw'], '(9)')
        self.assertIn(r'\overbrace{', a['raw_latex'])
        self.assertIn(r'\underbrace{', a['raw_latex'])
        self.assertTrue(a['coverage_complete'])

    def test_bare_integer_label_and_empty_leading_cells(self):
        # Publisher shape: no container <label>, bare integer label cell, empty spacer cells.
        body = ('<mtable><mtr><mtd><mstyle/></mtd><mtd><mrow><mstyle/><mi>a</mi><mo>=</mo><mn>1</mn>'
                '<mo>,</mo></mrow></mtd></mtr><mlabeledtr id="R"><mtd><mtext>5</mtext></mtd>'
                '<mtd><mstyle/></mtd><mtd><mrow><mstyle/><mi>b</mi><mo>=</mo><mn>2</mn><mo>.</mo>'
                '</mrow></mtd></mlabeledtr></mtable>')
        self.xml.write_bytes(article(body).replace(b'<label>(9)</label>', b''))
        self.result(self.invoke())
        a = json.loads(self.out.read_bytes())
        self.assertEqual(a['label_raw'], '(5)')
        self.assertEqual(a['label_observed_raw'], '5')
        self.assertEqual(a['ast'], [['eq', 'a', '1'], ['eq', 'b', '2']])
        self.assertTrue(a['coverage_complete'])
        # Conflicting container label still rejected.
        self.reject(article(body), 'invalid equation shape')

    def test_multiple_equalities_and_superscript(self):
        self.xml.write_bytes(article('<mrow><mi>a</mi><mo>=</mo><msup><mi>b</mi><mn>3</mn></msup>'
                                     '<mo>=</mo><mi>c</mi></mrow>'))
        self.result(self.invoke())
        self.assertEqual(json.loads(self.out.read_bytes())['ast'],
                         [['eq', 'a', ['pow', 'b', '3']], ['eq', ['pow', 'b', '3'], 'c']])

    def test_missing_and_ambiguous_ids(self):
        self.reject(article().replace(b'id="Q"', b'id="other"'), 'equation ID must select exactly one math node')
        self.reject(article().replace(b'</body>', f'<math xmlns="{NS}" id="Q">{MINIMAL}</math></body>'.encode()),
                    'equation ID must select exactly one math node')

    def test_malformed_xml_and_schema(self):
        self.reject(b'<article>', 'malformed XML')
        for body in ('<mfrac><mi>x</mi></mfrac>', '<mrow><mi>x</mi><mo>=</mo></mrow>',
                     '<mtable><mi>x</mi></mtable>', '<mi>x<mi>y</mi></mi>',
                     '<mrow>lost<mi>x</mi><mo>=</mo><mn>1</mn></mrow>'):
            self.reject(article(body), 'invalid equation shape')

    def test_unknown_nodes_commands_and_processing_instructions(self):
        for body in ('<maction/>', '<mi>\\input</mi>', '<mo>+</mo>',
                     '<?xmltex hidden?>' + MINIMAL, '<mrow xmlns="urn:other"/>'):
            self.reject(article(body), 'unsupported equation content')

    def test_entities_internal_subset_and_encoding(self):
        self.reject(b'<!DOCTYPE article [<!ENTITY a "x">]><article/>', 'XML entities/internal subsets prohibited')
        self.reject(b'<!DOCTYPE article []><article/>', 'XML entities/internal subsets prohibited')
        self.reject(b'\xff<article/>', 'input must be UTF-8 XML')
        self.reject('<article/>'.encode('utf-16'), 'input must be UTF-8 XML')

    def test_byte_depth_and_node_bounds(self):
        self.reject(b' ' * (2 * 1024**2 + 1), 'input exceeds 2 MiB')
        self.reject(article('<mrow>' * 70 + MINIMAL + '</mrow>' * 70), 'XML depth exceeds 64')
        self.reject(article('<mrow>' + '<mspace/>' * 4096 + '</mrow>'), 'equation exceeds 4096 nodes')

    def test_output_bound_preserves_existing_files(self):
        # Bounded source can expand when nested publication fields are retained.
        data = article().replace(b'<volume>9</volume>',
            b'<volume>' * 45 + b'x' * 400000 + b'</volume>' * 45)
        self.reject(data, 'output exceeds 16 MiB')

    def test_output_aliases_input(self):
        before = self.xml.read_bytes()
        self.result(self.invoke('--output', str(self.xml)), 2, '', 'error: output aliases input\n')
        self.assertEqual(self.xml.read_bytes(), before)
        for mode in ('symlink', 'hardlink'):
            alias = self.work / mode
            if mode == 'symlink':
                alias.symlink_to(self.xml)
            else:
                alias.hardlink_to(self.xml)
            self.result(self.invoke('--output', str(alias)), 2, '', 'error: output aliases input\n')
            self.assertEqual(self.xml.read_bytes(), before)

    def test_help_documents_boundaries(self):
        p = subprocess.run([sys.executable, '-B', str(HERE / 'formula_mathml.py'), '--help'],
                           capture_output=True, text=True, timeout=10)
        self.assertEqual((p.returncode, p.stderr), (0, ''))
        for text in ('--xml', '--equation-id', '--output', '2 MiB', '16 MiB', 'no PDF equivalence'):
            self.assertIn(text, p.stdout)


if __name__ == '__main__':
    unittest.main()
