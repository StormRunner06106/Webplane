"""Check mission startup and live single-player tracking against the release server."""

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from queue import Queue
from threading import Thread
from urllib.request import ProxyHandler, build_opener

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
TARGET = Path(os.getenv('CARGO_TARGET_DIR', ROOT / 'backend' / 'target'))
BINARY = TARGET / 'release' / ('skystrike-socket.exe' if os.name == 'nt' else 'skystrike-socket')
LOCAL = build_opener(ProxyHandler({}))


def get(url):
    with LOCAL.open(url, timeout=3) as response:
        return json.load(response)


@contextmanager
def server(airborne=True):
    # Change only a private copy. The embedded fallback in index.html still
    # contains the normal defaults and would fail these assertions.
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        backend = root / 'backend'
        backend.mkdir()
        executable = backend / BINARY.name
        shutil.copy2(BINARY, executable)
        shutil.copy2(ROOT / 'index.html', root)
        shutil.copy2(ROOT / 'backend' / 'world.json', backend)
        mission = json.loads((ROOT / 'backend' / 'mission.json').read_text(encoding='utf-8'))
        if airborne:
            mission['player'].update(start='airborne', position=[7, 132, -8], speed=72)
            mission['waves']['initialCount'] = 2
            mission['enemies'][0].update(offset=[0, 0, -85], health=1)
        (backend / 'mission.json').write_text(json.dumps(mission), encoding='utf-8')

        with subprocess.Popen([str(executable), '0'], cwd=root, stdout=subprocess.PIPE, text=True) as child:
            try:
                banner = Queue()
                Thread(target=lambda: banner.put(child.stdout.readline()), daemon=True).start()
                line = banner.get(timeout=10)
                address = re.search(r'http://127\.0\.0\.1:\d+/', line)
                assert address, f'Expected the bound loopback URL, got {line!r}'
                url = address.group()
                config = get(url + 'mission.json')
                assert config['player'] == mission['player']
                assert config['waves'] == mission['waves']
                assert not get(url + 'state')['connected']
                yield url, config
            finally:
                if child.poll() is None:
                    child.terminate()
                    try:
                        child.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        child.kill()


def wait_for(url, description, predicate):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        result = get(url + 'state')
        if predicate(result):
            return result['state']
        time.sleep(0.05)
    raise AssertionError(f'Timed out waiting for {description}. Last update: {str(result)[:750]}')


def exercise(page, url, mission):
    def tracked(description, predicate):
        return wait_for(url, description, lambda r: r['connected'] and r['state'] and predicate(r['state']))

    def check_spawn(state):
        player, waves = mission['player'], mission['waves']
        assert 'players' not in state
        assert state['time'] == 0 and state['score'] == waves['initialScore']
        assert not state['camera']['inside']
        assert state['wave'] == waves['start'] and state['kills'] == 0
        for key in ('position', 'speed', 'health'):
            assert state['player'][key] == player[key]
        count = waves['initialCount']
        assert len(state['enemies']) == len({enemy['id'] for enemy in state['enemies']}) == count
        for enemy, template in zip(state['enemies'], mission['enemies']):
            assert enemy['health'] == template['health']
            assert enemy['position'] == [a + b for a, b in zip(player['position'], template['offset'])]
        expect(page.locator('#alt')).to_have_text(str(player['position'][1]))
        expect(page.locator('#speed')).to_have_text(str(round(player['speed'])))
        expect(page.locator('.marker')).to_have_count(count)

    page.goto(url)
    expect(page.locator('#versions')).to_be_visible()
    assert get(url + 'state')['state'] is None
    page.locator('#waves').click()
    page.locator('#classic').click()
    initial = tracked('mission ready', lambda s: s['status'] == 'ready')
    expect(page.locator('#link')).to_have_text('Tracking')
    check_spawn(initial)
    page.keyboard.press('c')
    cockpit = tracked('cockpit view', lambda s: s['camera']['inside'])
    assert cockpit['status'] == 'ready' and cockpit['camera']['fov'] == mission['camera']['cockpitFov']

    page.keyboard.down('Space')
    fired = tracked('gunfire', lambda s: s['status'] == 'flying' and s['rounds'])
    hit = tracked('enemy destroyed', lambda s: s['kills'] > 0)
    page.keyboard.up('Space')
    assert initial['seq'] < fired['seq'] <= hit['seq']
    assert hit['score'] > initial['score']
    assert hit['player']['position'][2] < initial['player']['position'][2]
    assert hit['enemies'][0]['position'] != initial['enemies'][1]['position']
    expect(page.locator('#score')).to_have_text(str(hit['score']).zfill(6))

    for key, side, label in [('a', -1, 'Left view'), ('d', 1, 'Right view')]:
        page.keyboard.down(key)
        tracked(label, lambda s: s['camera']['side'] == side)
        expect(page.locator('#look')).to_have_text(label)
        page.keyboard.up(key)
        tracked('return to cockpit', lambda s: s['camera']['side'] == 0 and s['camera']['inside'])

    page.keyboard.down('w')
    faster = tracked('acceleration', lambda s: s['player']['speed'] > 79)
    page.keyboard.up('w')
    assert faster['player']['throttle'] > initial['player']['throttle']
    page.keyboard.down('ArrowDown')
    climb = tracked('climb', lambda s: s['player']['position'][1] > 140)
    page.keyboard.up('ArrowDown')
    assert climb['player']['velocity'][1] > 0
    assert climb['player']['rotation'] != initial['player']['rotation']

    page.keyboard.press('Escape')
    paused = tracked('pause', lambda s: s['status'] == 'paused')
    expect(page.locator('#overlay')).to_be_visible()
    assert get(url + 'state')['state']['time'] == paused['time']
    page.keyboard.press('Escape')
    tracked('resume', lambda s: s['status'] == 'flying' and s['time'] > paused['time'])
    page.keyboard.press('Escape')
    page.locator('#restart').press('Enter')
    page.locator('#classic').click()
    reset = tracked('restart', lambda s: s['status'] == 'ready' and s['seq'] > paused['seq'])
    check_spawn(reset)
    assert reset['aircraft'] == 'classic'
    page.locator('#pause').click()
    page.locator('#restart').click()
    page.locator('#modern').click()
    jet = tracked('jet selection', lambda s: s['aircraft'] == 'modern')
    assert jet['player']['speed'] == mission['jet']['speed']
    assert jet['player']['position'] == mission['player']['position']
    page.keyboard.press('Space')
    launched = tracked('missile launch', lambda s: s['weapons']['reload']['missile'] > 0)
    assert any(r['kind'] == 'missile' for r in launched['rounds'])


def departure(page, url):
    page.goto(url)
    page.locator('#waves').click()
    page.locator('#modern').click()
    ready = wait_for(url, 'carrier', lambda r: r['connected'] and r['state'])
    assert ready['player']['grounded'] and ready['player']['speed'] == 0
    assert all(e['grounded'] and not e['speed'] for e in ready['enemies'])
    page.keyboard.down('ArrowDown')
    page.keyboard.down('w')
    airborne = wait_for(url, 'liftoff', lambda r: r['state']['player']['climbing'])
    page.keyboard.up('w')
    page.keyboard.up('ArrowDown')
    assert not airborne['player']['grounded']
    assert airborne['enemies'][0]['speed'] > airborne['enemies'][2]['speed'] > 0
    wait_for(url, 'squadron takeoff', lambda r: all(not e['grounded'] for e in r['state']['enemies']))
    page.keyboard.press('Escape')
    page.locator('#restart').click()
    page.locator('#single').click()
    page.locator('#friendly').fill('30')
    page.locator('#enemy').fill('30')
    page.locator('#classic').click()
    sortie = wait_for(url, 'full escort roster', lambda r: r['connected'] and r['state'].get('escort'))
    assert len(sortie['enemies']) == 30 and len(sortie['escort']['friends']) == 29
    assert sortie['escort']['friends'][0]['bomber'] and sortie['player']['grounded']
    assert not sortie['escort']['cleared'] and sortie['status'] == 'flying'


if __name__ == '__main__':
    with server() as (url, config), sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH'), args=['--enable-unsafe-swiftshader']
        )
        page = browser.new_page(viewport={'width': 1100, 'height': 680})
        errors, sockets = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('websocket', lambda ws: sockets.append(ws.url))
        try:
            exercise(page, url, config)
            assert sockets == [url.replace('http://', 'ws://') + 'mission'], sockets
            with server(airborne=False) as (default_url, _):
                departure(page, default_url)
            assert not errors, errors
        finally:
            browser.close()
        wait_for(url, 'browser disconnect', lambda result: not result['connected'])
        print('Carrier and squadron takeoff, custom mission, telemetry, restart and disconnect passed.')
