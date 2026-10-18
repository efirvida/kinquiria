"""Frozen-criteria comparator for the UniMERNet base probe output (M5 front 1).

Applies only the normalizations listed in protocol.md ("Formula: exact bounded AST
plus annotation/layout checks"); no tolerance, no repair. Reads the reference only
here, never in the extractor. Output: results/unimernet-base-comparison.json.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / 'private/unimernet-base-probe/work/raw-latex.txt'
V2 = '--reference-v2' in sys.argv
REF = ROOT / ('reference-v2.json' if V2 else 'reference.json')
OUT = ROOT / ('results/unimernet-base-comparison-v2.json' if V2 else 'results/unimernet-base-comparison.json')
NAMES = {'\\theta': 'theta', '\\Gamma': 'Gamma', '\\pi': 'pi', '\\epsilon': 'epsilon',
         '\\varepsilon': 'epsilon'}
SPACING = ('\\displaystyle', '\\;', '\\,', '\\!', '\\qquad', '\\quad')
TOKEN = re.compile(r'\\\\|\\[A-Za-z]+|[A-Za-z0-9]|[{}()^_=,.+\-&]')


def toks(text):
    return TOKEN.findall(text)


def group(t, i):
    assert t[i] == '{', t[i:i + 3]
    depth, j = 0, i
    while True:
        depth += t[j] == '{'
        depth -= t[j] == '}'
        j += 1
        if depth == 0:
            return t[i + 1:j - 1], j


class Parser:
    def __init__(self, t):
        self.t, self.i = t, 0

    def more(self):
        return self.i < len(self.t)

    def expr(self):
        neg = self.more() and self.t[self.i] == '-' and not self.__setattr__('i', self.i + 1)
        factors = []
        while self.more() and self.t[self.i] not in ')=':
            factors.append(self.factor())
        node = factors[0] if len(factors) == 1 else ['mul', *factors]
        return ['neg', node] if neg else node

    def factor(self, call=True):
        tok = self.t[self.i]
        self.i += 1
        if tok == '{':
            self.i -= 1
            inner, self.i = group(self.t, self.i)
            node = Parser(inner).expr()
        elif tok == '\\Delta':
            node = ['delta', self.factor(call=False)]
        elif tok == '\\frac':
            a, self.i = group(self.t, self.i)
            b, self.i = group(self.t, self.i)
            node = ['frac', Parser(a).expr(), Parser(b).expr()]
        elif tok == '\\exp':
            self.i += 1
            node = ['exp', self.expr()]
            self.i += 1
        elif tok == '(':
            node = self.expr()
            self.i += 1
        else:
            node = NAMES.get(tok, tok)
        while self.more() and self.t[self.i] in '_^':
            op = self.t[self.i]
            g, self.i = group(self.t, self.i + 1)
            sub = Parser(g).expr()
            node = ['sub' if op == '_' else 'pow', node, sub]
        if call and self.more() and self.t[self.i] == '(' and node != '2':
            self.i += 1
            node = ['call', node, self.expr()]
            self.i += 1
        return node


def parse_eq(text):
    t = toks(text)
    k = t.index('=')
    return ['eq', Parser(t[:k]).expr(), Parser(t[k + 1:]).expr()]


def mathrm_word(text):
    m = re.fullmatch(r'\\mathrm\s*\{([^{}]*)\}', text.strip())
    return m.group(1).replace(' ', '') if m else None


def extract(raw):
    for cmd in SPACING:
        raw = raw.replace(cmd, ' ')
    body = re.search(r'\\begin\{array\}\s*\{[^}]*\}(.*)\\end\{array\}', raw, re.S).group(1)
    rows = [r for r in re.split(r'\\\\', body)]
    equations, lines, punct, annotations, label, connector = [], [], [], [], None, None
    for row in rows:
        cells = [c.strip() for c in row.split('&') if c.strip()]
        line = []
        for cell in cells:
            inner = cell[1:-1].strip() if cell.startswith('{') and cell.endswith('}') else cell
            m = re.fullmatch(r'\(\s*(\d+)\s*\)', inner)
            if m:
                label = f'({m.group(1)})'
                continue
            segments = re.split(r'\\mathrm\s*\{\s*w\s*i\s*t\s*h\s*\}', inner)
            if len(segments) > 1:
                connector = 'with'
            for segment in segments:
                parts = re.split(r'(?<=[,.])\s*(?=[^\s])', segment.strip()) if False else [segment]
                chunk = parts[0].strip()
                # split on terminal punctuation that separates equations
                pieces = re.split(r'\s([,.])(?=\s|$)', chunk)
                eqs = []
                for idx in range(0, len(pieces) - 1, 2):
                    eqs.append((pieces[idx], pieces[idx + 1]))
                if len(pieces) % 2:
                    if pieces[-1].strip():
                        eqs.append((pieces[-1], ''))
                for text, mark in eqs:
                    text = text.strip()
                    for pos in ('overbrace', 'underbrace'):
                        pat = re.compile(r'\\' + pos + r'\s*(\{.*?\})\s*[\^_]\s*(\{\s*\\mathrm.*?\}\s*\})')
                        while True:
                            mm = pat.search(text)
                            if not mm:
                                break
                            word = mathrm_word(mm.group(2)[1:-1])
                            annotations.append({'position': pos, 'text': word,
                                                'group': toks(mm.group(1)[1:-1])})
                            text = text[:mm.start()] + mm.group(1)[1:-1] + text[mm.end():]
                    equations.append(parse_eq(text))
                    punct.append(mark)
                    line.append(len(equations) - 1)
        if line:
            lines.append(line)
    return equations, lines, punct, annotations, label, connector


def main():
    raw = RAW.read_text()
    ref = json.loads(REF.read_text())
    ref = ref.get('formula', ref)
    equations, lines, punct, ann, label, connector = extract(raw)
    rhs0 = equations[0][2]
    targets = []
    for a in ann:
        node = Parser(a['group']).expr()
        idx = rhs0.index(node) - 1 if rhs0[0] == 'mul' and node in rhs0 else None
        targets.append({'equation_index': 0, 'target': f'rhs.mul[{idx}]',
                        'position': a['position'], 'text': a['text']})
    actual = {'ast': equations, 'annotations': targets, 'lines': lines,
              'connector': connector, 'punctuation': punct, 'label': label}
    items = {
        'ast_exact': equations == ref['ast'],
        'annotations_exact': targets == ref['annotations'],
        'line_assignment': lines == ref['layout']['lines'],
        'connector': connector == ref['layout']['connector_after_equation_0'],
        'terminal_punctuation': punct == ref['layout']['terminal_punctuation'],
        'label': label == ref['label_raw'],
    }
    result = {'status': 'pass' if all(items.values()) else 'fail', 'items': items,
              'actual': actual,
              'reference_terminal_punctuation': ref['layout']['terminal_punctuation'],
              'note': ('Frozen criteria applied unchanged. If terminal_punctuation is the only failing '
                       'item, the crop shows no comma after the underbrace annotation, so the frozen '
                       'reference may itself be defective; a correction needs a new reference version '
                       'with before/after and author (protocol.md) and was NOT made here.'),
              'render_syntax': 'not_run', 'mathematical_validity': 'not_run'}
    OUT.write_text(json.dumps(result, indent=2) + '\n')
    print(result['status'], items)
    return 0 if result['status'] == 'pass' else 1


if __name__ == '__main__':
    sys.exit(main())
