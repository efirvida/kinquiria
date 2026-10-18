"""Public preflight rejection tests; never import ML or consume a probe."""
import hashlib
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNNER = ROOT / 'formula_unimernet.py'
CROP = ROOT / 'private/equation2.png'
OUT = ROOT / 'private/unimernet-probe'


class PreflightTests(unittest.TestCase):
    def reject(self, args, message):
        before = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                  for p in OUT.rglob('*') if p.is_file()} if OUT.exists() else {}
        crop = CROP.read_bytes()
        result = subprocess.run([sys.executable, '-I', '-B', str(RUNNER), '--check', *args],
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, '')
        self.assertEqual(result.stderr, 'error: ' + message + '\n')
        self.assertEqual(CROP.read_bytes(), crop)
        after = {str(p): hashlib.sha256(p.read_bytes()).hexdigest()
                 for p in OUT.rglob('*') if p.is_file()} if OUT.exists() else {}
        self.assertEqual(after, before)

    def test_missing_hash(self):
        self.reject([], 'sha256 required')

    def test_malformed_hash(self):
        self.reject(['--sha256', 'bad'], 'sha256 must be 64 lowercase hexadecimal characters')

    def test_wrong_hash(self):
        self.reject(['--sha256', '0' * 64], 'crop hash differs from frozen input')

    def test_unsafe_crop(self):
        self.reject(['--sha256', '0' * 64, '--crop', '../outside.png'],
                    'only the frozen equation2.png path is allowed')

    def test_preserve_valid_check_without_attempt(self):
        before = (OUT / 'attempt.json').read_bytes() if OUT.exists() else None
        result = subprocess.run([sys.executable, '-I', '-B', str(RUNNER), '--check',
                                 '--sha256', hashlib.sha256(CROP.read_bytes()).hexdigest()],
                                capture_output=True, text=True, timeout=10)
        self.assertEqual((result.returncode, result.stdout, result.stderr),
                         (0, 'input verified; no attempt consumed\n', ''))
        self.assertEqual((OUT / 'attempt.json').read_bytes() if OUT.exists() else None, before)


if __name__ == '__main__':
    unittest.main()
