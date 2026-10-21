"""Synthetic CLI boundary tests; no publisher/reference inputs."""
import copy
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
MINIMAL = {'ast': [['eq', 'x', '7']], 'annotations': [],
           'layout': {'lines': [[0]], 'connector_after_equation_0': None,
                      'terminal_punctuation': ['']}, 'label_raw': '(8)', 'coverage_complete': True}


class MathTextCLI(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='mathtext-test-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)
        self.source, self.out = self.work / 'input.json', self.work / 'output.png'
        self.source.write_text(json.dumps(MINIMAL))

    def invoke(self, *extra):
        return subprocess.run([sys.executable, '-B', str(HERE / 'formula_mathtext.py'),
                               '--input', str(self.source), '--output', str(self.out), *extra],
                              capture_output=True, timeout=24)

    def result(self, p, code=0, stdout=b'rendered; fidelity=not_run; mathematical_validity=not_run\n', stderr=b''):
        self.assertEqual((p.returncode, p.stdout, p.stderr), (code, stdout, stderr))

    def reject(self, value, message):
        data = json.dumps(value).encode()
        self.source.write_bytes(data)
        self.out.write_bytes(b'unchanged')
        self.result(self.invoke(), 2, b'', ('error: ' + message + '\n').encode())
        self.assertEqual(self.source.read_bytes(), data)
        self.assertEqual(self.out.read_bytes(), b'unchanged')

    def test_invented_render(self):
        self.result(self.invoke())
        data = self.out.read_bytes()
        self.assertEqual(data[:8], b'\x89PNG\r\n\x1a\n')
        w, h = struct.unpack('!II', data[16:24])
        self.assertTrue(0 < w <= 1600 and 0 < h <= 1600)
        self.assertEqual(json.loads(self.source.read_bytes()), MINIMAL)

    def test_complete_synthetic_display(self):
        value = copy.deepcopy(MINIMAL)
        value['ast'] = [['eq', ['call', ['delta', ['sub', 'q', 'theta']], 's'],
                         ['mul', ['frac', 'a', ['mul', '3', 'pi', 's']],
                          ['exp', ['neg', ['pow', 's', '4']]]]],
                        ['eq', ['sub', 't', 'epsilon'], ['frac', 's', 'b']]]
        value['annotations'] = [
            {'equation_index': 0, 'target': 'rhs.mul[0]', 'position': 'overbrace', 'text': 'upper'},
            {'equation_index': 0, 'target': 'rhs.mul[1]', 'position': 'underbrace', 'text': 'lower'}]
        value['layout'] = {'lines': [[0], [1]], 'connector_after_equation_0': 'with',
                           'terminal_punctuation': [',', '.']}
        self.source.write_text(json.dumps(value))
        self.result(self.invoke())
        self.assertTrue(self.out.read_bytes().startswith(b'\x89PNG'))

    def test_root_and_descendant_annotations_rejected_in_both_orders(self):
        root = {'equation_index': 0, 'target': '', 'position': 'overbrace', 'text': 'whole'}
        part = {'equation_index': 0, 'target': 'rhs', 'position': 'underbrace', 'text': 'part'}
        for annotations in ([root, part], [part, root]):
            with self.subTest(annotations=annotations):
                value = copy.deepcopy(MINIMAL)
                value['annotations'] = annotations
                self.reject(value, 'unsupported annotation placement')

    def test_clipped_annotation_rejected_before_output_write(self):
        value = copy.deepcopy(MINIMAL)
        value['annotations'] = [{'equation_index': 0, 'target': 'lhs',
                                 'position': 'overbrace', 'text': 'electromagnetic'}]
        self.reject(value, 'isolated child failed')

    def test_root_only_annotation_preserved(self):
        value = copy.deepcopy(MINIMAL)
        value['annotations'] = [{'equation_index': 0, 'target': '',
                                 'position': 'overbrace', 'text': 'whole'}]
        self.source.write_text(json.dumps(value))
        self.result(self.invoke())
        self.assertTrue(self.out.read_bytes().startswith(b'\x89PNG'))
        self.assertEqual(json.loads(self.source.read_bytes()), value)

    def test_ast_annotation_and_command_rejection(self):
        for ast in ([['eq', 'x']], [['eq', 'x', r'\input{sentinel}']],
                    [['eq', 'unknown', '7']], [['eq', 'x', ['add', 'a', 'b']]]):
            v = copy.deepcopy(MINIMAL); v['ast'] = ast
            self.reject(v, 'invalid AST')
        for target, text in (('rhs.absent', 'word'), ('rhs', r'\write'), ('rhs', 'two words')):
            v = copy.deepcopy(MINIMAL)
            v['annotations'] = [{'equation_index': 0, 'target': target,
                                 'position': 'overbrace', 'text': text}]
            self.reject(v, 'invalid annotation')
        v = copy.deepcopy(MINIMAL); v['layout']['lines'] = [[1]]
        self.reject(v, 'invalid layout')

    def test_bounds_and_unsupported_placement(self):
        v = copy.deepcopy(MINIMAL)
        node = 'x'
        for _ in range(34): node = ['neg', node]
        v['ast'] = [['eq', 'x', node]]
        self.reject(v, 'invalid AST')
        v = copy.deepcopy(MINIMAL); v['ast'] = [['eq', 'x', ['frac', 'a', 'b']]]
        v['annotations'] = [{'equation_index': 0, 'target': 'rhs.numerator',
                             'position': 'overbrace', 'text': 'word'}]
        self.reject(v, 'unsupported annotation placement')
        self.source.write_bytes(b' ' * (2 * 1024**2 + 1))
        self.out.write_bytes(b'unchanged')
        self.result(self.invoke(), 2, b'', b'error: input exceeds 2 MiB\n')
        self.assertEqual(self.out.read_bytes(), b'unchanged')

    def test_files_and_malformed_json(self):
        self.source.write_bytes(b'{')
        self.result(self.invoke(), 2, b'', b'error: invalid JSON\n')
        self.source.write_text(json.dumps(MINIMAL))
        before = self.source.read_bytes()
        self.result(self.invoke('--output', str(self.source)), 2, b'', b'error: output aliases input\n')
        for kind in ('symlink', 'hardlink'):
            alias = self.work / kind
            if kind == 'symlink': alias.symlink_to(self.source)
            else: alias.hardlink_to(self.source)
            self.result(self.invoke('--output', str(alias)), 2, b'', b'error: output aliases input\n')
        self.assertEqual(self.source.read_bytes(), before)
        target = self.work / 'sentinel'; target.write_bytes(b'sentinel')
        self.out.symlink_to(target)
        self.result(self.invoke(), 2, b'', b'error: output must be a regular non-symlink file\n')
        self.assertEqual(target.read_bytes(), b'sentinel')
        fifo = self.work / 'fifo'; os.mkfifo(fifo)
        self.result(self.invoke('--input', str(fifo)), 2, b'', b'error: input must be a regular file\n')

    def test_isolated_synthetic_probes(self):
        # The file denial uses this harmless unmounted sentinel, never actual secrets.
        sentinel = self.work / 'sentinel'; sentinel.write_text('synthetic only')
        for probe in ('isolation', 'memory', 'output', 'cpu', 'wall'):
            self.result(self.invoke('--probe', probe, '--sentinel', str(sentinel)),
                        stdout=('probe passed: ' + probe + '\n').encode())
            self.assertFalse(self.out.exists())
        self.assertEqual(sentinel.read_text(), 'synthetic only')

    def test_help(self):
        p = self.invoke('--help')
        self.assertEqual((p.returncode, p.stderr), (0, b''))
        for word in (b'--input', b'--output', b'2 MiB', b'usetex=False', b'no fidelity proof'):
            self.assertIn(word, p.stdout)


if __name__ == '__main__':
    unittest.main()
