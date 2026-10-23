#!/usr/bin/env python3
"""Narrow publisher MathML conversion, not PDF extraction or a general JATS engine."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import stat
import sys
import xml.etree.ElementTree as ET

MATH = '{http://www.w3.org/1998/Math/MathML}'
XLINK = '{http://www.w3.org/1999/xlink}'
SYMBOLS = {'θ': 'theta', 'Γ': 'Gamma', 'π': 'pi', 'ε': 'epsilon', 'ϵ': 'epsilon',
           'Δ': 'Delta', '−': '-'}
TAGS = {'math', 'mtable', 'mtr', 'mlabeledtr', 'mtd', 'mrow', 'mstyle', 'mspace',
        'mi', 'mn', 'mo', 'mtext', 'msub', 'msup', 'msubsup', 'mfrac', 'mover', 'munder'}


def require(condition, message='invalid equation shape'):
    if not condition:
        raise ValueError(message)


def local(node):
    return node.tag.rsplit('}', 1)[-1]


class BoundedTree(ET.TreeBuilder):
    """Expat never resolves external entities; reject internal subsets before parsing."""
    def __init__(self):
        super().__init__()
        self.depth = self.count = self.math_depth = 0

    def start(self, tag, attrs):
        self.depth += 1
        self.count += 1
        require(self.depth <= 64, 'XML depth exceeds 64')
        require(self.count <= 50000, 'XML exceeds 50000 nodes')
        if tag == MATH + 'math':
            self.math_depth += 1
        return super().start(tag, attrs)

    def end(self, tag):
        if tag == MATH + 'math':
            self.math_depth -= 1
        self.depth -= 1
        return super().end(tag)

    def pi(self, target, text):
        require(not self.math_depth, 'unsupported equation content')

    def comment(self, text):
        require(not self.math_depth, 'unsupported equation content')


def read_xml(path):
    # Open nonblocking and verify regular-file identity before reading (no FIFO hang).
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        require(stat.S_ISREG(os.fstat(stream.fileno()).st_mode), 'input must be a regular file')
        data = stream.read(2 * 1024**2 + 1)
    require(len(data) <= 2 * 1024**2, 'input exceeds 2 MiB')
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        raise ValueError('input must be UTF-8 XML') from None
    require('\x00' not in text, 'input must be UTF-8 XML')
    encoding = re.search(r'<\?xml\s[^?]*encoding[ \t\r\n]*=[ \t\r\n]*[\"\']([^\"\']+)', text)
    require(not encoding or encoding[1].lower() in ('utf-8', 'utf8'), 'input must be UTF-8 XML')
    # Conservative lexical precheck includes comments/PIs: false rejections are safe.
    require('<!ENTITY' not in text and not re.search(r'<!DOCTYPE[^>]*\[', text),
            'XML entities/internal subsets prohibited')
    try:
        root = ET.fromstring(data, parser=ET.XMLParser(target=BoundedTree()))
    except ET.ParseError:
        raise ValueError('malformed XML') from None
    require(local(root) == 'article', 'invalid article schema')
    return data, root


class Expression:
    """Ordered juxtaposition with explicit scripts/fractions already made into atoms."""
    def __init__(self, tokens):
        self.tokens, self.pos = tokens, 0

    def peek(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else None

    def take(self):
        value = self.peek()
        require(value is not None)
        self.pos += 1
        return value

    def atom(self):
        t = self.take()
        if t == '-':
            return ['neg', self.atom()]
        if t == 'Delta':
            # Delta decorates the following symbol/script, before a call applies.
            base = self.take()
            require(isinstance(base, list) or isinstance(base, str) and
                    bool(re.fullmatch('[A-Za-z]+', base)))
            value = ['delta', base]
        elif t == '(':
            value = self.expr()
            require(self.take() == ')')
        else:
            require(isinstance(t, list) or isinstance(t, str) and
                    bool(re.fullmatch(r'[A-Za-z]+|[0-9]+', t)))
            value = t
        while self.peek() == '(':
            self.take()
            arg = self.expr()
            require(self.take() == ')')
            value = ['exp', arg] if value == 'exp' else ['call', value, arg]
        require(value != 'exp')
        return value

    def expr(self):
        factors = [self.atom()]
        while self.peek() is not None and self.peek() not in (')', '=', ',', '.', 'with'):
            factors.append(self.atom())
        return factors[0] if len(factors) == 1 else ['mul', *factors]

    def whole(self):
        value = self.expr()
        require(self.peek() is None)
        return value


def latex(node, annotated=False):
    """Separate fixed serialization; no legacy helper or executable TeX commands."""
    if isinstance(node, str):
        return '\\' + node + (' ' if node == 'pi' else '') if node in SYMBOLS.values() and node != '-' else node
    op, *args = node
    if op == '@annotation':
        base, position, word = args
        raw = latex(base, annotated)
        return '\\' + position + '{' + raw + '}' + ('^' if position == 'overbrace' else '_') + '{\\mathrm{' + word + '}}' if annotated else raw
    text = [latex(a, annotated) for a in args]
    if op == 'eq':
        return '='.join(text)
    if op == 'mul':
        return ''.join(text)
    if op in ('sub', 'pow'):
        return text[0] + ('_' if op == 'sub' else '^') + '{' + text[1] + '}'
    if op == 'frac':
        return '\\frac{' + text[0] + '}{' + text[1] + '}'
    if op in ('call', 'exp'):
        return (text[0] + '(' + text[1] + ')') if op == 'call' else '\\exp(' + text[0] + ')'
    if op in ('delta', 'neg'):
        return ('\\Delta ' if op == 'delta' else '-') + text[0]
    raise ValueError('unsupported equation content')


class Converter:
    def __init__(self, math):
        self.math = math
        self.nodes = list(math.iter())
        require(len(self.nodes) <= 4096, 'equation exceeds 4096 nodes')
        self.used = set()
        for n in self.nodes:
            require(n.tag in {MATH + t for t in TAGS}, 'unsupported equation content')
            require(not n.tail or not n.tail.strip())
            if local(n) not in ('mi', 'mn', 'mo', 'mtext'):
                require(not n.text or not n.text.strip())
        self.equations, self.lines, self.punctuation = [], [], []
        self.annotations, self.labels, self.connector = [], [], None
        self.label_observed = []

    def use(self, node):
        require(node not in self.used)
        self.used.add(node)
        return local(node)

    def word(self, node):
        tag = self.use(node)
        if tag in ('mrow', 'mstyle'):
            return ''.join(self.word(c) for c in node)
        require(tag in ('mtext', 'mi') and not len(node))
        text = ''.join(node.itertext()).strip()
        require(bool(re.fullmatch('[A-Za-z]+', text)), 'unsupported equation content')
        return text

    def tokens(self, node):
        tag = self.use(node)
        if tag in ('math', 'mrow', 'mstyle', 'mtd'):
            return [t for c in node for t in self.tokens(c)]
        if tag == 'mspace':
            require(not len(node))
            return []
        if tag in ('mi', 'mn', 'mo', 'mtext'):
            require(not len(node))
            text = (node.text or '').strip()
            token = SYMBOLS.get(text, text)
            if tag == 'mi' and text == 'exp\u2061':
                token = 'exp'
            valid = (tag == 'mi' and bool(re.fullmatch('[A-Za-z]|theta|Gamma|pi|epsilon|Delta|exp', token)) or
                     tag == 'mn' and bool(re.fullmatch('[0-9]+', token)) or
                     tag == 'mo' and token in ('-', '(', ')', '=', ',', '.') or
                     tag == 'mtext' and token == 'with')
            require(valid, 'unsupported equation content')
            return [token]
        if tag in ('msub', 'msup', 'msubsup', 'mfrac'):
            require(len(node) == (3 if tag == 'msubsup' else 2))
            args = [Expression(self.tokens(c)).whole() for c in node]
            if tag == 'msubsup':
                return [['pow', ['sub', args[0], args[1]], args[2]]]
            return [[{'msub': 'sub', 'msup': 'pow', 'mfrac': 'frac'}[tag], *args]]
        if tag in ('mover', 'munder'):
            require(len(node) == 2 and local(node[0]) == tag and len(node[0]) == 2)
            inner = node[0]
            self.use(inner)
            brace = inner[1]
            require(self.use(brace) == 'mo' and not len(brace) and
                    (brace.text or '').strip() in (('⏞', '︷') if tag == 'mover' else ('⏟', '︸')))
            base = Expression(self.tokens(inner[0])).whole()
            word = self.word(node[1])
            return [['@annotation', base, 'overbrace' if tag == 'mover' else 'underbrace', word]]
        raise ValueError('invalid equation shape')

    def clean(self, node, equation, path=''):
        if isinstance(node, str):
            return node
        op, *args = node
        if op == '@annotation':
            self.annotations.append({'equation_index': equation, 'target': path,
                                     'position': args[1], 'text': args[2]})
            return self.clean(args[0], equation, path)
        names = {'eq': ['lhs', 'rhs'], 'frac': ['numerator', 'denominator'],
                 'call': ['function', 'arg'], 'sub': ['base', 'index'], 'pow': ['base', 'exponent']}
        result = [op]
        for i, child in enumerate(args):
            suffix = names[op][i] if op in names else f'mul[{i}]' if op == 'mul' else op
            result.append(self.clean(child, equation, (path + '.' if path else '') + suffix))
        return result

    def segment(self, tokens, line):
        if not tokens:
            return
        parser = Expression(tokens)
        left = parser.expr()
        require(parser.take() == '=')
        while True:
            right = parser.expr()
            index = len(self.equations)
            self.equations.append(['eq', left, right])
            self.punctuation.append('')
            line.append(index)
            if parser.peek() != '=':
                break
            parser.take()
            left = right
        if parser.peek() in (',', '.'):
            self.punctuation[-1] = parser.take()
        if parser.peek() == 'with':
            parser.take()
            require(self.connector is None and len(self.equations) == 1)
            self.connector = 'with'
        require(parser.peek() is None)

    def run(self):
        # The sole table can be wrapped by grouping-only publisher containers.
        node = self.math
        while len(node) == 1 and local(node[0]) in ('mrow', 'mstyle', 'mtable'):
            self.use(node)
            node = node[0]
        rows = []
        if local(node) == 'mtable':
            self.use(node)
            require(len(node) > 0)
            for row in node:
                tag = self.use(row)
                require(tag in ('mtr', 'mlabeledtr') and len(row) > (1 if tag == 'mlabeledtr' else 0))
                cells = list(row)
                require(all(local(c) == 'mtd' for c in cells))
                if tag == 'mlabeledtr':
                    label = cells.pop(0)
                    for n in label.iter():
                        self.use(n)
                        require(local(n) in ('mtd', 'mrow', 'mstyle', 'mtext', 'mn', 'mo'))
                    text = ''.join(label.itertext()).strip()
                    if re.fullmatch('[0-9]+', text):
                        # Publisher label cells carry the bare number; the display adds parentheses.
                        self.label_observed.append(text)
                        text = f'({text})'
                    self.labels.append(text)
                rows.append(cells)
        else:
            rows = [[node]]
        for cells in rows:
            tokens = [t for c in cells for t in self.tokens(c)]
            # A connector belongs to its preceding equation, not an inferred PDF position.
            line, segment = [], []
            for token in tokens:
                segment.append(token)
                if token in (',', '.', 'with'):
                    if token == 'with' and segment == ['with']:
                        require(self.connector is None and len(self.equations) == 1)
                        self.connector = 'with'
                    else:
                        self.segment(segment, line)
                    segment = []
            self.segment(segment, line)
            require(bool(line))
            self.lines.append(line)
        require(self.used == set(self.nodes))
        raw = []
        for line in self.lines:
            pieces = []
            for index in line:
                pieces.append(latex(self.equations[index], True) + self.punctuation[index])
                if index == 0 and self.connector:
                    pieces.append('\\mathrm{with}')
            raw.append(' '.join(pieces))
        ast = [self.clean(eq, i) for i, eq in enumerate(self.equations)]
        return {'ast': ast, 'normalized_latex': ';'.join(latex(eq) for eq in ast),
                'raw_latex': ' \\\\ '.join(raw), 'annotations': self.annotations,
                'layout': {'lines': self.lines, 'connector_after_equation_0': self.connector,
                           'terminal_punctuation': self.punctuation}, 'coverage_complete': True,
                'coverage': {'total_nodes': len(self.nodes), 'consumed_nodes': len(self.used),
                             'nodes': [{'index': i, 'tag': local(n), 'attributes': dict(n.attrib)}
                                       for i, n in enumerate(self.nodes)]}}


def extract(data, root, equation_id):
    parents = {c: p for p in root.iter() for c in p}
    matches = [n for n in root.iter() if n.get('id') == equation_id]
    require(len(matches) == 1 and matches[0].tag == MATH + 'math',
            'equation ID must select exactly one math node')
    math = matches[0]
    converter = Converter(math)
    result = converter.run()
    chain, current = [], math
    while current is not root:
        parent = parents[current]
        siblings = [c for c in parent if c.tag == current.tag]
        chain.append(f'{local(current)}[{siblings.index(current) + 1}]')
        current = parent
    path = '/' + local(root) + '[1]/' + '/'.join(reversed(chain))
    container = parents.get(math)
    while container is not None and local(container) != 'disp-formula':
        container = parents.get(container)
    labels = converter.labels[:]
    if container is not None:
        labels += [''.join(n.itertext()).strip() for n in container if local(n) == 'label']
    require(not labels or all(label == labels[0] for label in labels))
    require(all(re.fullmatch(r'\([0-9]+\)', label) for label in labels))
    metas = [n for n in root.iter() if local(n) == 'article-meta']
    require(len(metas) <= 1, 'ambiguous publication metadata')
    meta = list(metas[0].iter()) if metas else []
    values = lambda tag: [''.join(n.itertext()).strip() for n in meta if local(n) == tag]
    metadata = {tag: values(tag) for tag in ('volume', 'fpage', 'lpage')}
    metadata.update(doi=[''.join(n.itertext()).strip() for n in meta if local(n) == 'article-id' and n.get('pub-id-type') == 'doi'],
                    pub_dates=[{'attributes': dict(n.attrib), **{local(c): ''.join(c.itertext()).strip() for c in n}}
                               for n in meta if local(n) == 'pub-date'],
                    self_uri_pdf=[n.get(XLINK + 'href', '') for n in meta if local(n) == 'self-uri' and n.get('content-type') == 'pdf'])
    return {**result, 'schema': 'm2b-source-mathml-v1', 'input_sha256': hashlib.sha256(data).hexdigest(),
            'raw_input_utf8': data.decode('utf-8'), 'metadata': metadata,
            'locator': {'equation_id': equation_id, 'container_id': container.get('id') if container is not None else None, 'path': path},
            'raw_mathml': ET.tostring(math, encoding='unicode'), 'label_raw': labels[0] if labels else None,
            'label_observed_raw': converter.label_observed[0] if converter.label_observed else None,
            'raw_latex_limitation': 'Derived presentation, not publisher TeX; raw XML/input are retained. No PDF equivalence proof.'}


def main():
    p = argparse.ArgumentParser(formatter_class=argparse.RawDescriptionHelpFormatter,
        description='Deterministic narrow publisher MathML: 2 MiB UTF-8 input, 16 MiB output;\nno PDF equivalence proof or overall case deadline.')
    p.add_argument('--xml', type=Path, required=True, help='regular publisher JATS XML file; external DTD not fetched')
    p.add_argument('--equation-id', required=True, help='unique MathML math/@id (not an expected expression)')
    p.add_argument('--output', type=Path, required=True, help='JSON file; never aliases input; validated before writing')
    args = p.parse_args()
    try:
        resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2, 512 * 1024**2))
        require(args.xml.resolve() != args.output.resolve() and
                not (args.output.exists() and os.path.samefile(args.xml, args.output)), 'output aliases input')
        data, root = read_xml(args.xml)
        result = extract(data, root, args.equation_id)
        output = bytearray()
        for chunk in json.JSONEncoder(ensure_ascii=False, indent=2).iterencode(result):
            encoded = chunk.encode('utf-8')
            require(len(output) + len(encoded) + 1 <= 16 * 1024**2, 'output exceeds 16 MiB')
            output.extend(encoded)
        output.extend(b'\n')
        # Do not follow output symlinks or block on special files. Recheck identity
        # on the opened descriptors before truncation, including hard-link aliases.
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_NONBLOCK | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, 'wb') as stream:
            info = os.fstat(stream.fileno())
            require(stat.S_ISREG(info.st_mode), 'output must be a regular file')
            source = args.xml.stat()
            require((info.st_dev, info.st_ino) != (source.st_dev, source.st_ino), 'output aliases input')
            stream.truncate(0)
            stream.write(output)
        print('extracted')
        return 0
    except (ValueError, OSError, MemoryError, RecursionError) as exc:
        message = str(exc) if isinstance(exc, ValueError) else 'file access or resource failure'
        print('error: ' + message, file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
