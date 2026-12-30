"""Measure release startup, transfers and flight on the same loopback server."""

import argparse
import gzip
import json
import shutil
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from performance import ROOT, instrument, instrument_source, measure, summarize
from web_release import serve
from webgl import launch_browser

BUILDS = ('before', 'offline', 'web')


def prepare(root, before):
    # Use the exact release files except for the temporary menu timer and replay hook.
    revision = instrument(before, root / 'before.html')
    instrument(None, root / 'offline.html')
    web = root / 'web'
    shutil.copytree(ROOT / 'dist' / 'web', web)
    game, = (web / 'assets').glob('index-*.js')
    game.write_bytes(instrument_source(game.read_text(encoding='utf-8')).encode())
    for path in root.rglob('*'):
        if path.suffix in ('.html', '.css', '.js'):
            path.write_bytes(gzip.compress(path.read_bytes(), compresslevel=6))
    return revision


def compare(browser, host, output, runs):
    device = {'chromium': browser.version}
    data = {name: {'cold': [], 'warm': [], 'runs': []} for name in BUILDS}
    states = {}
    # Rotate the starting build and reverse the order on the second pass.
    for i in range(runs * 2):
        for j in range(len(BUILDS)):
            name = BUILDS[(i + (j if i < runs else -j)) % len(BUILDS)]
            url = host + ('web/index.html' if name == 'web' else name + '.html')
            page = browser.new_page(viewport={'width': 1280, 'height': 720})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            for mode in ('cold', 'warm'):
                # Request fresh HTML on both visits. Only unchanged assets can be reused.
                page.goto(url + '?load=' + mode)
                page.wait_for_function('window.bench !== undefined')
                entry = page.evaluate("""async () => {
                  bench.renderer.setAnimationLoop(null)
                  await document.fonts.ready
                  const entries = [...performance.getEntriesByType('navigation'),
                                   ...performance.getEntriesByType('resource')]
                  const fetched = entries.filter(e => e.transferSize)
                  return {ms: menuTime, bytes: fetched.reduce((n,e) => n + e.encodedBodySize, 0)}
                }""")
                if errors:
                    raise RuntimeError(errors)
                data[name][mode].append(entry)
            print(i + 1, name, 'cold', data[name]['cold'][-1], 'warm', entry, flush=True)
            if i >= runs:
                rows = measure(page, name, output, states, device, i == runs, errors)
                data[name]['runs'].append(rows)
            page.close()
    summary = {}
    for name, samples in data.items():
        summary[name] = {'flight': summarize(samples['runs'])}
        for mode in ('cold', 'warm'):
            summary[name][mode] = {k: median(s[k] for s in samples[mode]) for k in ('ms', 'bytes')}
    return {'device': device, 'measurements': data, 'summary': summary}


def graph(result):
    rows = [
        ('First menu · ms', 'cold', 'ms', 1, 0),
        ('Repeat menu · ms', 'warm', 'ms', 1, 0),
        ('First transfer · kB', 'cold', 'bytes', 1000, 1),
        ('Repeat transfer · kB', 'warm', 'bytes', 1000, 1),
        ('Draw calls', 'flight', 'calls', 1, 1),
        ('Triangles', 'flight', 'triangles', 1, 0),
        ('Simulation CPU · ms', 'flight', 'sim', 1, 2),
        ('Draw submission · ms', 'flight', 'draw', 1, 2),
        ('GPU elapsed · ms', 'flight', 'gpu', 1, 2),
        ('Frame interval · ms', 'flight', 'frame', 1, 2),
    ]
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 746" role="img">',
        '<title>Webplane startup and flight performance</title>',
        '<rect width="1040" height="746" fill="#f6f9fc"/>',
        '<g font-family="Segoe UI, Arial, sans-serif" font-size="17" fill="#16334b">',
    ]

    def label(x, y, text, attrs=''):
        svg.append(f'<text x="{x}" y="{y}" {attrs}>{text}</text>')

    label(30, 47, 'Webplane   /   Release comparison', 'font-size="29" font-weight="bold"')
    label(30, 80, '30 vs 30 jet escort   ·   1280 × 720   ·   Lower is better   ·   Each row has its own zero-based scale')
    colors = ('#60778d', '#2774bd', '#008371')
    headings = ('Before  ' + result['before'], 'New offline', 'New web')
    for col, name in enumerate(headings):
        label(255 + col * 203, 126, name, f'fill="{colors[col]}" font-weight="bold"')
    right = 'text-anchor="end"'
    label(1008, 126, 'Web vs before', right)
    for i, (title, phase, key, unit, decimals) in enumerate(rows):
        y = 197 + 44 * i + (42 if i >= 4 else 0)
        if i in (0, 4):
            svg.append(f'<rect x="22" y="{y-51}" width="996" height="30" fill="#e4eef7"/>')
            label(31, y-30, 'STARTUP' if i == 0 else 'PER FRAME', 'font-size="15" font-weight="bold"')
        label(31, y+6, title)
        values = [result['summary'][b][phase].get(key) for b in BUILDS]
        if None in values:
            label(255, y+6, 'Timer unavailable')
            continue
        for col, value in enumerate(values):
            x = 255 + col * 203
            width = 108 * value / max(0.001, *values)
            svg.append(f'<rect x="{x}" y="{y-8}" width="{width:.2f}" height="16" rx="2" fill="{colors[col]}"/>')
            label(x+176, y+6, f'{value/unit:,.{decimals}f}', right)
        if values[0]:
            change = values[2] / values[0] - 1
            color = '#166658' if change < -.005 else '#a64a17' if change > .005 else '#52687c'
            label(1008, y+6, f'{change:+.1%}' if abs(change) >= .0005 else '0.0%',
                  right + f' fill="{color}" font-weight="bold"')
    n = len(result['measurements']['web']['runs'])
    label(30, 680, f'Median of {2*n} local loads per cache state. Both visits fetch HTML. Unchanged assets can stay cached.',
          'font-size="16"')
    label(30, 707, f'Flight averages four phase medians across {n} runs per build, with 150 measured frames per phase.',
          'font-size="16"')
    label(30, 730, 'CPU and GPU work can overlap. Timings depend on the browser and hardware.', 'font-size="16"')
    return '\n'.join(svg + ['</g></svg>'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', help='Git revision with the original standalone release')
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--output', type=Path, default=ROOT / '.test' / 'releases')
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('Need at least one run')
    args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp:
        revision = prepare(Path(tmp), args.before)
        with serve(tmp, compressed=True) as host, sync_playwright() as pw:
            browser = launch_browser(pw)
            result = compare(browser, host, args.output, args.runs)
            browser.close()
    result['before'] = revision
    (args.output / 'results.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    (args.output / 'releases.svg').write_text(graph(result), encoding='utf-8')
    print(json.dumps(result['summary'], indent=2))


if __name__ == '__main__':
    main()
