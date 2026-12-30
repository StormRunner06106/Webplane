"""Replay a fixed 30 vs 30 escort in two offline builds and graph the difference."""

import argparse
import json
import subprocess
from pathlib import Path
from statistics import mean, median
from tempfile import TemporaryDirectory
from xml.sax.saxutils import escape

from playwright.sync_api import sync_playwright
from webgl import launch_browser, report_renderer


ROOT = Path(__file__).resolve().parents[1]
PHASES = {'Launch': 4, 'Flight': 27, 'Combat': 35, 'Late': 44}

# Drive the same 60 Hz inputs regardless of display refresh or rendering speed.
# Keep readbacks, screenshots and GPU timer polling outside the timed loop.
REPLAY = """async start => {
  const g = window.bench, m = g.mission, gl = g.renderer.getContext()
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
  function advance() {
    const up = m.escort.cleared && m.player.grounded
    m.update(1/60, {pitch:+up, turn:0, throttle:+up, gun:m.time>22})
    g.time = m.time
  }
  while (g.time < start) {
    if (m.escort.result || !m.player.health) throw Error('Mission ended early')
    advance()
    const p = m.player.position
    if (Math.round(g.time*60)%12 === 0) g.world.stream(-p.z, p.x, p.y)
  }
  g.draw()
  const frames = [], queries = [], n = 150
  let sim = 0, draw = 0, calls = 0, triangles = 0, previous, rounds = 0
  if (ext) gl.getParameter(ext.GPU_DISJOINT_EXT)
  for (let i = -12; i < n; i++) {
    await tick()
    const now = performance.now()
    advance()
    const t = performance.now()
    if (i >= 0 && ext) {
      const q = gl.createQuery()
      queries.push(q)
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
    }
    g.draw()
    if (i >= 0) {
      if (ext) gl.endQuery(ext.TIME_ELAPSED_EXT)
      sim += t - now
      draw += performance.now() - t
      calls += g.renderer.info.render.calls
      triangles += g.renderer.info.render.triangles
      rounds += m.combat.rounds.length
      frames.push(now - previous)
    }
    previous = now
  }
  let gpu = null
  if (ext) {
    const last = queries.at(-1)
    for (let i = 0; i < 120 && !gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE); i++)
      await tick()
    if (gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT))
      gpu = queries.reduce((sum, q) => sum + gl.getQueryParameter(q, gl.QUERY_RESULT), 0) / n / 1e6
    for (const q of queries) gl.deleteQuery(q)
  }
  const aircraft = [m.player, ...m.escort.friends, ...m.enemies]
  return {
    state: [m.time, m.score, m.kills, m.gunRounds, m.escort.carrierHealth, m.escort.hits, rounds,
            aircraft.map(p => [p.id, p.health, ...p.position.toArray(), ...p.velocity.toArray()]),
            m.combat.rounds.map(r => [r.kind, ...r.mesh.position.toArray()])],
    sim: sim/n, draw: draw/n, calls: calls/n, triangles: triangles/n, gpu,
    frame: frames.reduce((a,b) => a+b)/n, p95: frames.sort((a,b) => a-b)[Math.ceil(.95*n)-1]
  }
}"""


def instrument(ref, path):
    # Patch only temporary copies. Neither release needs a debug API or a server.
    if ref:
        ref = subprocess.check_output(
            ['git', 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], cwd=ROOT, text=True
        ).strip()
        html = subprocess.check_output(['git', 'show', ref + ':index.html'], cwd=ROOT).decode()
    else:
        html = (ROOT / 'index.html').read_text(encoding='utf-8')
    path.write_bytes(instrument_source(html).encode())
    return ref[:8] if ref else 'local build'


def instrument_source(source):
    hook = 'this.renderer.setAnimationLoop('
    if source.count(hook) != 1:
        raise ValueError('Cannot locate game animation loop')
    return source.replace(hook, '(window.menuTime=performance.now(),window.bench=this).renderer.setAnimationLoop(')


def replay(browser, path, output, states, device, capture):
    page = browser.new_page(offline=True, viewport={'width': 1280, 'height': 720})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.goto(path.as_uri())
    rows = measure(page, path.stem, output, states, device, capture, errors)
    page.close()
    return rows


def measure(page, build, output, states, device, capture, errors):
    renderer = report_renderer(page)
    if device.setdefault('renderer', renderer) != renderer:
        raise ValueError('WebGL renderer changed between runs')
    page.evaluate("""() => {
      bench.renderer.setAnimationLoop(null)
      for (const id of ['friendly','enemy']) document.getElementById(id).value = 30
      bench.start(true)
      let seed = 1978
      Math.random = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296)
    }""")
    rows = {}
    for name, start in PHASES.items():
        row = page.evaluate(REPLAY, start)
        if errors:
            raise RuntimeError(errors)
        state = row.pop('state')
        if states.setdefault(name, state) != state:
            raise ValueError(f'Mission state diverged at {name}')
        rows[name] = row
        print(build, name, {k: round(v, 3) if v is not None else None for k, v in row.items()}, flush=True)
        if capture:
            page.screenshot(path=output / f'{build}-{name}.png', animations='disabled')
    return rows


def summarize(runs):
    # Give each equally long phase the same weight, even on slower devices.
    result = {}
    for key in runs[0]['Launch']:
        phases = [[r[p][key] for r in runs] for p in PHASES]
        if all(None not in samples for samples in phases):
            result[key] = mean(median(samples) for samples in phases)
    return result


def graph(labels, before, after, repeats):
    metrics = {'sim': 'Simulation CPU · ms', 'draw': 'Draw submission · ms',
               'gpu': 'GPU elapsed · ms', 'calls': 'Draw calls', 'triangles': 'Triangles',
               'frame': 'Frame interval · ms'}
    svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 552" role="img">',
           '<title>Webplane performance per frame</title>',
           '<rect width="900" height="552" fill="#f7fafc"/>',
           '<g font-family="Segoe UI, sans-serif" font-size="16" fill="#142e47">']

    def label(x, y, text, attrs=''):
        svg.append(f'<text x="{x}" y="{y}" {attrs}>{escape(text)}</text>')

    label(32, 45, 'Webplane performance per frame', 'font-size="28" font-weight="bold"')
    label(32, 76, '30 vs 30 escort  /  1280 × 720  /  Lower is better for each measure')
    colors = ['#597490', '#008473']
    for i, version in enumerate(labels):
        x = 247 + i * 220
        svg.append(f'<rect x="{x}" y="102" width="16" height="16" fill="{colors[i]}"/>')
        label(x + 24, 116, ('Before  ' if i == 0 else 'After  ') + version)
    label(865, 116, 'Change', 'text-anchor="end"')
    for i, (key, name) in enumerate(metrics.items()):
        y = 155 + i * 60
        label(32, y + 6, name)
        if key not in before or key not in after:
            label(247, y + 6, 'Timer unavailable')
            continue
        a, b = before[key], after[key]
        for j, value in enumerate([a, b]):
            width = value * 395 / max(a, b, 0.001)
            top = y - 17 + j * 20
            svg.append(f'<rect x="247" y="{top}" width="{width:.1f}" height="15" fill="{colors[j]}"/>')
            label(654, top + 13, f'{value:,.0f}' if value >= 100 else f'{value:.2f}')
        if a:
            change = b / a - 1
            label(865, y + 6, f'{change:+.1%}' if abs(change) >= 0.0005 else '0.0%',
                  'text-anchor="end" font-weight="bold"')
    count = '1 run' if repeats == 1 else f'{repeats} runs'
    label(32, 512, f'Mean of four phase medians  ·  {count} per build  ·  150 measured frames per phase')
    label(32, 534, 'Bars start at zero and scale independently by row. CPU and GPU work can overlap.')
    return '\n'.join(svg + ['</g></svg>'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', help='Git revision containing the original index.html')
    parser.add_argument('after', nargs='?', help='Second revision (defaults to the local index.html)')
    parser.add_argument('--runs', type=int, default=4)
    parser.add_argument('--output', type=Path, default=ROOT / '.test' / 'performance')
    args = parser.parse_args()
    if args.runs < 1:
        parser.error('Need at least one run')
    args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        paths = [Path(tmp) / f'{name}.html' for name in ['before', 'after']]
        labels = [instrument(ref, path) for ref, path in zip([args.before, args.after], paths)]
        browser = launch_browser(pw)
        device = {'chromium': browser.version}
        runs = [[], []]
        states = {}
        for i in range(args.runs):
            for side in (i % 2, 1 - i % 2):
                runs[side].append(replay(browser, paths[side], args.output, states, device, i == 0))
        browser.close()
    summary = list(map(summarize, runs))
    data = dict(builds=labels, device=device, runs=runs, summary=summary)
    (args.output / 'results.json').write_text(json.dumps(data, indent=2), encoding='utf-8')
    chart = args.output / 'performance.svg'
    chart.write_text(graph(labels, *summary, args.runs), encoding='utf-8')
    print(*summary, chart, sep='\n')


if __name__ == '__main__':
    main()
