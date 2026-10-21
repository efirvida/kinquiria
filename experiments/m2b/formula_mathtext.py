#!/usr/bin/env python3
"""Bounded composite MathText renderer; no reference access or scientific verdict."""
import argparse
import json
import os
from pathlib import Path
import re
import resource
import signal
import stat
import subprocess
import sys
import sysconfig
import tempfile

from formula_mathml import latex, require

CAP = 1024**2
NAMES = {'eq': ['lhs', 'rhs'], 'call': ['function', 'arg'],
         'sub': ['base', 'index'], 'pow': ['base', 'exponent'],
         'frac': ['numerator', 'denominator'], 'delta': ['delta'],
         'neg': ['neg'], 'exp': ['exp']}


def children(node, path):
    for i, child in enumerate(node[1:]):
        part = f'mul[{i}]' if node[0] == 'mul' else NAMES[node[0]][i]
        yield child, (path + '.' if path else '') + part


def validate(value):
    require(isinstance(value, dict), 'invalid display')
    ast = value.get('ast')
    require(isinstance(ast, list) and 1 <= len(ast) <= 16, 'invalid AST')
    paths, count = {}, 0

    def walk(node, equation, path='', depth=0, exposed=True):
        nonlocal count
        count += 1
        require(count <= 512 and depth <= 32, 'invalid AST')
        paths[equation, path] = exposed
        if isinstance(node, str):
            require(bool(re.fullmatch(r'[A-Za-z]|theta|Gamma|pi|epsilon|Delta|[0-9]{1,8}', node)), 'invalid AST')
            return
        require(isinstance(node, list) and len(node) >= 2 and isinstance(node[0], str), 'invalid AST')
        op = node[0]
        require(op in NAMES or op == 'mul', 'invalid AST')
        require((3 <= len(node) <= 17) if op == 'mul' else len(node) == len(NAMES[op]) + 1, 'invalid AST')
        require((op == 'eq') == (depth == 0), 'invalid AST')
        for child, target in children(node, path):
            walk(child, equation, target, depth + 1, exposed and op in ('eq', 'mul'))

    for i, node in enumerate(ast):
        require(isinstance(node, list) and node and node[0] == 'eq', 'invalid AST')
        walk(node, i)
    layout = value.get('layout', {})
    require(isinstance(layout, dict), 'invalid layout')
    lines = layout.get('lines')
    punctuation = layout.get('terminal_punctuation')
    require(isinstance(lines, list) and 1 <= len(lines) <= 6 and
            all(isinstance(line, list) and line for line in lines), 'invalid layout')
    flat = [i for line in lines for i in line]
    require(all(type(i) is int for i in flat) and flat == list(range(len(ast))), 'invalid layout')
    require(isinstance(punctuation, list) and len(punctuation) == len(ast) and
            all(p in ('', ',', '.') for p in punctuation) and
            layout.get('connector_after_equation_0') in (None, 'with'), 'invalid layout')
    label = value.get('label_raw')
    require(label is None or isinstance(label, str) and re.fullmatch(r'\([0-9]{1,8}\)', label), 'invalid label')
    annotations = value.get('annotations')
    require(isinstance(annotations, list) and len(annotations) <= 16, 'invalid annotation')
    seen = []
    for a in annotations:
        require(isinstance(a, dict) and set(a) == {'equation_index', 'target', 'position', 'text'}, 'invalid annotation')
        i, target = a['equation_index'], a['target']
        require(type(i) is int and isinstance(target, str) and (i, target) in paths and
                a['position'] in ('overbrace', 'underbrace') and isinstance(a['text'], str) and
                re.fullmatch('[A-Za-z]{1,32}', a['text']), 'invalid annotation')
        require(paths[i, target], 'unsupported annotation placement')
        require(not any(i == j and (not target or not t or target == t or target.startswith(t + '.') or t.startswith(target + '.'))
                        for j, t in seen), 'unsupported annotation placement')
        seen.append((i, target))
    # Ignore converter provenance/raw TeX entirely; only this validated projection crosses the boundary.
    return {'ast': ast, 'annotations': annotations, 'layout': layout, 'label_raw': label}


def read_input(path):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        source = os.fstat(stream.fileno())
        require(stat.S_ISREG(source.st_mode), 'input must be a regular file')
        data = stream.read(2 * CAP + 1)
    require(len(data) <= 2 * CAP, 'input exceeds 2 MiB')
    try:
        value = json.loads(data)
    except (ValueError, UnicodeError, RecursionError):
        raise ValueError('invalid JSON') from None
    return validate(value), source


def check_output(path, source):
    if path.exists() or path.is_symlink():
        info = path.stat()
        require((info.st_dev, info.st_ino) != (source.st_dev, source.st_ino), 'output aliases input')
        require(not path.is_symlink() and stat.S_ISREG(info.st_mode), 'output must be a regular non-symlink file')


def render(value):
    import matplotlib
    matplotlib.use('Agg')
    matplotlib.rcParams.update({'text.usetex': False, 'font.family': 'DejaVu Sans', 'mathtext.fontset': 'dejavusans'})
    from matplotlib.figure import Figure
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.mathtext import MathTextParser
    from matplotlib.font_manager import FontProperties
    from matplotlib.patches import PathPatch
    from matplotlib.path import Path as MPath
    parser, font = MathTextParser('path'), FontProperties(size=16)
    annotations = {(a['equation_index'], a['target']): a for a in value['annotations']}

    def fragments(node, equation, path=''):
        descendants = [t for i, t in annotations if i == equation and t.startswith(path + '.' if path else '')]
        if (equation, path) in annotations or not descendants:
            return [(latex(node), annotations.get((equation, path)))]
        result = []
        for child, target in children(node, path):
            if result and node[0] == 'eq': result.append(('=', None))
            result.extend(fragments(child, equation, target))
        return result

    rows, widest = [], 0
    for line in value['layout']['lines']:
        pieces = []
        for i in line:
            pieces.extend(fragments(value['ast'][i], i))
            p = value['layout']['terminal_punctuation'][i]
            if p: pieces.append((p, None))
            if i == 0 and value['layout']['connector_after_equation_0']:
                pieces.append((r'\quad\mathrm{with}\quad', None))
            pieces.append((r'\quad', None))
        measured = [(text, a, parser.parse('$' + text + '$', dpi=144, prop=font)) for text, a in pieces]
        width = sum(box.width for _, _, box in measured)
        require(width <= 1420, 'display exceeds 1600 pixels')
        widest = max(widest, width)
        rows.append(measured)
    width, height = max(320, int(widest) + 180), len(rows) * 200 + 40
    fig = Figure(figsize=(width / 144, height / 144), dpi=144, facecolor='white')
    FigureCanvasAgg(fig)
    for row, pieces in enumerate(rows):
        x, baseline = 30, height - 120 - row * 200
        for text, a, box in pieces:
            fig.text(x / width, baseline / height, '$' + text + '$', fontsize=16, va='baseline')
            if a:
                sign = 1 if a['position'] == 'overbrace' else -1
                y = baseline + (box.height - box.depth + 9 if sign == 1 else -box.depth - 9)
                w = box.width
                # Renderer-owned curly brace, anchored to this observed fragment's measured box.
                points = [(x, y), (x, y + sign*8), (x+w*.25, y + sign*8), (x+w*.45, y + sign*8),
                          (x+w*.5, y + sign*16), (x+w*.55, y + sign*8),
                          (x+w*.75, y + sign*8), (x+w, y + sign*8), (x+w, y)]
                vertices = [(px / width, py / height) for px, py in points]
                fig.add_artist(PathPatch(MPath(vertices, [MPath.MOVETO] + [MPath.CURVE3]*8),
                                         transform=fig.transFigure, fill=False, linewidth=1))
                fig.text((x+w/2)/width, (y+sign*22)/height, a['text'], fontsize=11,
                         ha='center', va='bottom' if sign == 1 else 'top', parse_math=False)
            x += box.width
    if value['label_raw']:
        fig.text((width-15)/width, .5, value['label_raw'], ha='right', parse_math=False)
    # Check final pixel extents, not just algebra widths, before any PNG write.
    # Do not resize, crop, or drop content to turn a clipped display into a pass.
    fig.canvas.draw()
    renderer = fig.canvas.get_renderer()
    for artist in [*fig.texts, *fig.artists]:
        bounds = artist.get_window_extent(renderer)
        if isinstance(artist, PathPatch):
            bounds = bounds.padded(artist.get_linewidth() * fig.dpi / 144)
        require(bounds.x0 >= 0 and bounds.y0 >= 0 and
                bounds.x1 <= fig.bbox.width and bounds.y1 <= fig.bbox.height,
                'display content outside canvas')
    fig.savefig('/work/render.png', dpi=144)
    sys.stdout.buffer.write(Path('/work/render.png').read_bytes())


def child(probe, sentinel):
    # Applies before any third-party import; no external process is needed or allowed.
    for key, limit in ((resource.RLIMIT_CPU, 1 if probe == 'cpu' else 10),
                       (resource.RLIMIT_AS, 1024**3), (resource.RLIMIT_FSIZE, CAP),
                       (resource.RLIMIT_NPROC, 16), (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(key, (limit, limit))
    os.sched_setaffinity(0, {min(os.sched_getaffinity(0))})
    if probe == 'isolation':
        import socket
        try: socket.create_connection(('192.0.2.1', 9), timeout=.2)
        except OSError: pass
        else: raise ValueError('network unexpectedly available')
        require(not Path(sentinel).exists(), 'sentinel unexpectedly available')
        try: subprocess.run(['/bin/sh', '-c', 'exit 0'], check=True)
        except FileNotFoundError: pass
        else: raise ValueError('shell unexpectedly available')
    elif probe == 'cpu':
        while True: pass
    elif probe == 'wall':
        import time
        time.sleep(5)
    elif probe == 'memory':
        import mmap
        try: mmap.mmap(-1, 2 * 1024**3)
        except OSError: pass
        else: raise ValueError('memory limit absent')
    elif probe == 'output':
        try:
            with open('/work/large', 'wb') as stream: stream.write(b'x' * (CAP+1))
        except OSError: pass
        else: raise ValueError('file size limit absent')
        require(Path('/work/large').stat().st_size <= CAP, 'file size limit absent')
        # Each file is capped; the shared work/HOME/cache tmpfs also has a hard aggregate cap.
        try:
            for i in range(20): Path('/work/f' + str(i)).write_bytes(b'x' * CAP)
        except OSError: pass
        else: raise ValueError('aggregate disk limit absent')
    else:
        def deny(event, args):
            if event in ('subprocess.Popen', 'os.system', 'os.fork', 'os.posix_spawn', 'socket.connect', 'socket.bind'):
                raise PermissionError('process/network denied')
        sys.addaudithook(deny)
        render(validate(json.loads(Path('/input.json').read_bytes())))


def namespace(input_path, probe, sentinel):
    argv = ['/usr/bin/bwrap', '--die-with-parent', '--unshare-all', '--new-session',
            '--cap-drop', 'ALL', '--tmpfs', '/']
    def bind(source, target=None):
        argv.extend(['--ro-bind', str(source), str(target or source)])
    bind(Path(sys.executable).resolve(), '/runtime/bin/python')
    stdlib = Path(sysconfig.get_path('stdlib'))
    # Only stdlib and explicitly needed installed packages; never prefix/home/repository binds.
    for entry in sorted(stdlib.iterdir()):
        if entry.name not in ('site-packages', '__pycache__'):
            bind(entry, Path('/runtime/lib') / stdlib.name / entry.name)
    packages = Path(sysconfig.get_path('purelib'))
    # Figure imports the projection registry even for 2D figure-level artists.
    for name in ('matplotlib', 'mpl_toolkits/mplot3d', 'numpy', 'numpy.libs', 'PIL', 'pillow.libs', 'kiwisolver',
                 'contourpy', 'cycler', 'pyparsing', 'dateutil', 'packaging', 'fontTools', 'six.py'):
        if (packages / name).exists(): bind(packages / name, Path('/runtime/lib') / stdlib.name / 'site-packages' / name)
    for lib in sorted((Path(sys.prefix) / 'lib').glob('*.so*')):
        if lib.is_file(): bind(lib, Path('/runtime/lib') / lib.name)
    for directory in ('/usr/lib/x86_64-linux-gnu', '/lib64'):
        if Path(directory).exists(): bind(directory)
    bind(Path(__file__).resolve(), '/runner.py')
    bind(Path(__file__).with_name('formula_mathml.py').resolve(), '/formula_mathml.py')
    bind(input_path, '/input.json')
    argv += ['--size', str(16*CAP), '--tmpfs', '/work', '--dev', '/dev', '--proc', '/proc',
             '--remount-ro', '/', '--chdir', '/work', '--clearenv']
    for key, value in {'HOME': '/work', 'TMPDIR': '/work', 'MPLCONFIGDIR': '/work/mpl',
                       'XDG_CACHE_HOME': '/work/cache', 'OPENBLAS_NUM_THREADS': '1',
                       'OMP_NUM_THREADS': '1', 'PYTHONHOME': '/runtime', 'MPLBACKEND': 'Agg'}.items():
        argv += ['--setenv', key, value]
    return argv + ['/runtime/bin/python', '-B', '-s', '/runner.py', '--child', probe or 'render', sentinel or '/unmounted-sentinel']


def isolated(value, probe, sentinel):
    with tempfile.TemporaryDirectory(prefix='mathtext-') as scratch:
        root = Path(scratch)
        source = root / 'input.json'
        source.write_text(json.dumps(value))
        with (root / 'stdout').open('w+b') as out, (root / 'stderr').open('w+b') as err:
            # Limits also cover interpreter startup and bwrap diagnostics on regular-file FDs.
            def limits():
                resource.setrlimit(resource.RLIMIT_FSIZE, (CAP, CAP))
                resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
            process = subprocess.Popen(namespace(source, probe, sentinel), stdin=subprocess.DEVNULL,
                                       stdout=out, stderr=err, env={}, start_new_session=True, preexec_fn=limits)
            timed_out = False
            try: code = process.wait(timeout=2 if probe == 'wall' else 20)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                timed_out, code = True, -signal.SIGKILL
            out.seek(0); err.seek(0)
            data, errors = out.read(CAP+1), err.read(CAP+1)
        if probe == 'wall': require(timed_out, 'wall probe failed')
        elif probe == 'cpu': require(code in (-signal.SIGKILL, -signal.SIGXCPU, 128+signal.SIGKILL, 128+signal.SIGXCPU) and not timed_out, 'cpu probe failed')
        else: require(not timed_out and code == 0 and not errors, 'isolated child failed')
        if not probe: require(data.startswith(b'\x89PNG\r\n\x1a\n'), 'isolated child produced no PNG')
        return data


def main():
    p = argparse.ArgumentParser(description='2 MiB JSON; bounded composite MathText, usetex=False; no fidelity proof.')
    p.add_argument('--input', type=Path, required=True, help='regular converter JSON; raw TeX ignored')
    p.add_argument('--output', type=Path, required=True, help='PNG, <=1600x1600; no aliases/symlinks; validated before writes')
    p.add_argument('--probe', choices=('isolation', 'memory', 'output', 'cpu', 'wall'), help='synthetic sandbox proof only; no PNG write')
    p.add_argument('--sentinel', help='unmounted harmless synthetic sentinel for isolation probe')
    args = p.parse_args()
    try:
        value, source = read_input(args.input)
        check_output(args.output, source)
        data = isolated(value, args.probe, args.sentinel)
        if args.probe:
            print('probe passed: ' + args.probe)
        else:
            fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
            with os.fdopen(fd, 'wb') as stream:
                info = os.fstat(stream.fileno())
                require(stat.S_ISREG(info.st_mode), 'output must be a regular non-symlink file')
                require((info.st_dev, info.st_ino) != (source.st_dev, source.st_ino), 'output aliases input')
                stream.truncate(0); stream.write(data)
            print('rendered; fidelity=not_run; mathematical_validity=not_run')
        return 0
    except (ValueError, OSError, MemoryError, RecursionError, TypeError, KeyError) as exc:
        message = str(exc) if isinstance(exc, ValueError) else 'file access or resource failure'
        print('error: ' + message, file=sys.stderr)
        return 2


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--child':
        child(sys.argv[2], sys.argv[3])
    else:
        sys.exit(main())
