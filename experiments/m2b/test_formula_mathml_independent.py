"""Synthetic B1–B3 regressions through the CLI; no publisher/reference reads."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

from test_formula_mathml import article

HERE = Path(__file__).resolve().parent


def annotated(over, under, exp):
    # Invented algebra in the publisher's row/label/annotation structure.
    return f'''<mtable><mlabeledtr><mtd><mtext>(2)</mtext></mtd><mtd><mrow>
      <mi>x</mi><mo>=</mo>
      <mover><mover><mi>y</mi><mo>{over}</mo></mover><mtext>upper</mtext></mover>
      <munder><munder><mrow><mi>{exp}</mi><mo>(</mo><mo>−</mo>
      <msup><mi>r</mi><mn>2</mn></msup><mo>)</mo></mrow><mo>{under}</mo></munder>
      <mtext>lower</mtext></munder><mo>,</mo></mrow></mtd>
      <mtd><mtext>with</mtext></mtd></mlabeledtr>
      <mtr><mtd><mrow><mi>r</mi><mo>=</mo><mn>7</mn><mo>.</mo></mrow></mtd></mtr></mtable>'''


class PublisherSpellingsCLI(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='mathml-independent-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.xml = self.work / 'input.xml'
        self.out = self.work / 'output.json'

    def invoke(self, data):
        self.xml.write_bytes(data)
        self.out.write_bytes(b'unchanged output\n')
        p = subprocess.run([sys.executable, '-B', str(HERE / 'formula_mathml.py'),
                            '--xml', str(self.xml), '--equation-id', 'Q', '--output', str(self.out)],
                           capture_output=True, text=True, timeout=10)
        self.assertEqual(self.xml.read_bytes(), data)
        return p

    def assert_annotation_case(self, over, under, exp):
        data = article(annotated(over, under, exp)).replace(b'(9)', b'(2)')
        p = self.invoke(data)
        self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
        a = json.loads(self.out.read_bytes())
        self.assertEqual(a['ast'], [
            ['eq', 'x', ['mul', 'y', ['exp', ['neg', ['pow', 'r', '2']]]]],
            ['eq', 'r', '7']])
        self.assertEqual(a['normalized_latex'], r'x=y\exp(-r^{2});r=7')
        self.assertEqual(a['annotations'], [
            {'equation_index': 0, 'target': 'rhs.mul[0]', 'position': 'overbrace', 'text': 'upper'},
            {'equation_index': 0, 'target': 'rhs.mul[1]', 'position': 'underbrace', 'text': 'lower'}])
        self.assertEqual(a['layout'], {'lines': [[0], [1]], 'connector_after_equation_0': 'with',
                                       'terminal_punctuation': [',', '.']})
        self.assertEqual(a['label_raw'], '(2)')
        self.assertEqual(a['raw_latex'],
            r'x=\overbrace{y}^{\mathrm{upper}}\underbrace{\exp(-r^{2})}_{\mathrm{lower}}, \mathrm{with} \\ r=7.')
        self.assertEqual(a['raw_input_utf8'].encode(), data)
        self.assertEqual(a['input_sha256'], hashlib.sha256(data).hexdigest())
        for observed in (over, under, exp):
            self.assertIn(observed, a['raw_mathml'])
        math = next(n for n in ET.fromstring(data).iter() if n.tag.endswith('}math'))
        source_nodes = list(math.iter())
        self.assertIs(a['coverage_complete'], True)
        self.assertEqual(a['coverage'], {
            'total_nodes': len(source_nodes), 'consumed_nodes': len(source_nodes),
            'nodes': [{'index': i, 'tag': n.tag.rsplit('}', 1)[-1], 'attributes': dict(n.attrib)}
                      for i, n in enumerate(source_nodes)]})

    def test_b1_publisher_braces_plain_exp(self):
        self.assert_annotation_case('︷', '︸', 'exp')

    def test_b2_old_braces_function_application_exp(self):
        self.assert_annotation_case('⏞', '⏟', 'exp\u2061')

    def test_b1_b2_publisher_braces_and_function_application_exp(self):
        self.assert_annotation_case('︷', '︸', 'exp\u2061')

    def test_preserve_old_braces_plain_exp(self):
        self.assert_annotation_case('⏞', '⏟', 'exp')

    def test_b2_does_not_strip_other_unicode(self):
        for spelling in ('x\u2061', 'exp\u2062', 'exp\u2061\u2061'):
            with self.subTest(spelling=spelling):
                p = self.invoke(article(annotated('⏞', '⏟', spelling)))
                self.assertEqual((p.returncode, p.stdout, p.stderr),
                                 (2, '', 'error: unsupported equation content\n'))
                self.assertEqual(self.out.read_bytes(), b'unchanged output\n')

    def test_b3_conflicting_encoding_declarations_preserve_files(self):
        for declaration in ('encoding="iso-8859-1"', 'encoding = "iso-8859-1"',
                            "encoding\t=\t'iso-8859-1'"):
            with self.subTest(declaration=declaration):
                data = article().replace(b'<?xml version="1.0"?>',
                    f'<?xml version="1.0" {declaration}?>'.encode()).replace(b'<volume>9', '<volume>café'.encode())
                p = self.invoke(data)
                self.assertEqual((p.returncode, p.stdout, p.stderr),
                                 (2, '', 'error: input must be UTF-8 XML\n'))
                self.assertEqual(self.out.read_bytes(), b'unchanged output\n')

    def test_preserve_utf8_metadata_with_declaration_whitespace(self):
        for declaration in ('encoding="UTF-8"', 'encoding = "UTF-8"', "encoding\t=\t'UTF-8'"):
            with self.subTest(declaration=declaration):
                data = article().replace(b'<?xml version="1.0"?>',
                    f'<?xml version="1.0" {declaration}?>'.encode()).replace(b'<volume>9', '<volume>café'.encode())
                p = self.invoke(data)
                self.assertEqual((p.returncode, p.stdout, p.stderr), (0, 'extracted\n', ''))
                self.assertEqual(json.loads(self.out.read_bytes())['metadata']['volume'], ['café'])


if __name__ == '__main__':
    unittest.main()
