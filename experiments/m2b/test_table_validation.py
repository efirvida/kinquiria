"""Bounded public-CLI shape rejection; synthetic inputs and system-temp scratch."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().with_name('table.py')


class TableValidationCLI(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='m2b-validation-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name)

    def invoke(self, *args):
        return subprocess.run([sys.executable, '-B', str(CLI), *map(str, args)],
                              capture_output=True, text=True, timeout=10)

    def assert_rejected_unchanged(self, args, message):
        before = {p.name: p.read_bytes() for p in self.work.iterdir()}
        result = self.invoke(*args)
        self.assertEqual((result.returncode, result.stdout, result.stderr),
                         (2, '', 'error: ' + message + '\n'))
        self.assertEqual({p.name: p.read_bytes() for p in self.work.iterdir()}, before)

    def test_missing_native_width_rejects_atomically(self):
        xml = self.work / 'input.xml'
        layout = self.work / 'layout.json'
        output = self.work / 'output.json'
        xml.write_text('<pdf2xml><page number="10"><text left="1" top="11" height="2">1</text></page></pdf2xml>')
        layout.write_text(json.dumps({
            'region': [0, 0, 30, 30], 'caption_region': [0, 30, 30, 40],
            'columns': [0, 10, 20, 30], 'rows': [10, 20, 30],
            'header_split': 5, 'offset': [0, 0]}))
        output.write_text('existing output\n')
        self.assert_rejected_unchanged(
            ['extract', '--xml', xml, '--layout', layout, '--output', output],
            'invalid native geometry')

    def test_list_reference_rejects_atomically(self):
        actual = self.work / 'actual.json'
        reference = self.work / 'reference.json'
        output = self.work / 'output.json'
        actual.write_text('{}')
        reference.write_text('[]')
        output.write_text('existing output\n')
        self.assert_rejected_unchanged(
            ['compare', '--actual', actual, '--reference', reference, '--output', output],
            'comparison inputs must be JSON objects')

    def test_existing_resource_rejection_preserved_for_shared_commands(self):
        # Reject before reading inputs or entering the fixed-case attempt path.
        for command, flags in [
                ('extract', ['--xml', 'absent.xml', '--layout', 'absent.json', '--output', 'unused.json']),
                ('compare', ['--actual', 'absent.json', '--reference', 'absent.json', '--output', 'unused.json']),
                ('run', [])]:
            with self.subTest(command=command):
                self.assert_rejected_unchanged(
                    [command, *flags, '--cpu-seconds', '0'], 'invalid case resource budget')


if __name__ == '__main__':
    unittest.main()
