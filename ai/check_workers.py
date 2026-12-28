"""Exercise the bundled pilots in an offline file:// Chromium page."""

import os
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright


def check_workers():
    bundle = subprocess.check_output(
        ["node", "--input-type=module", "-e", """
          import { build } from 'vite'
          const [result] = await build({
            configFile: false,
            logLevel: 'silent',
            build: {
              lib: { entry: 'src/pilot.js', name: 'Pilots', formats: ['iife'] },
              write: false,
            },
          })
          process.stdout.write(result.output[0].code)
        """],
        cwd=Path(__file__).resolve().parents[1],
        text=True,
    )
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
        path = Path(folder) / 'pilot.html'
        path.write_text(f'<!doctype html><script>{bundle}</script>', encoding='utf-8')
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        page = browser.new_page(offline=True)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(path.as_uri())
        page.evaluate("""() => {
          window.input = {
            time: 10, age: 8, wave: 1, slot: 0, position: [0, 104, 115], velocity: [0, 0, -71],
            target: [0, 104, 0], targetVelocity: [0, 0, -68], threat: false, floor: 0
          }
          window.pilots = [0, 1, 2].map(id => new Pilots.Pilot(id))
          pilots.forEach((p, i) => p.decide({...input, threat: i === 1, floor: i === 2 ? 99 : 0}))
        }""")
        page.wait_for_function('pilots.every(p => p.pendingSince === null)', timeout=5000)
        assert len(page.workers) == 3
        assert page.evaluate('pilots.map(p => p.command.mode)') == ['attack', 'evade', 'climb']
        page.evaluate('pilots.forEach(p => p.dispose())')
        page.evaluate('window.Worker = undefined')
        assert page.evaluate('new Pilots.Pilot(4).decide(input).mode') == 'attack'
        assert not errors, errors
        browser.close()
        print('Offline pilot workers and local fallback passed.')


if __name__ == '__main__':
    check_workers()
