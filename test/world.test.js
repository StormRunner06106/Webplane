import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import config from '../backend/world.json' with { type: 'json' }
import { Valley } from '../src/world.js'
import { Mission } from '../src/mission.js'
import definition from '../backend/mission.json' with { type: 'json' }

test('clouds stay at a fixed altitude and visibility returns above and below them', () => {
  const scene = new Scene()
  const world = new Valley(scene, config)
  const { base, top } = config.clouds.overhead
  const middle = (base + top) / 2
  const sky = world.sky.material.uniforms
  world.stream(0, 0, 100)
  assert.equal(sky.altitude.value, 0)
  assert.equal(world.mist, 0)
  world.stream(0, 0, middle)
  assert.ok(world.mist > 0 && scene.fog.density > config.sky.fogDensity)
  assert.equal(world.mist, sky.mist.value)
  const shade = sky.altitude.value
  assert.ok(shade > 0)
  world.stream(125, 110, definition.flight.ceiling)
  assert.ok(sky.altitude.value > shade)
  assert.equal(world.clouds.position.y, middle)
  assert.equal(world.peaks.position.y, 0)
  assert.equal(world.mist, 0)
  assert.equal(scene.fog.density, config.sky.fogDensity)
  world.stream(125, 110, base - 1)
  assert.equal(world.mist, 0)
})

test('carrier and airfields have level, unobstructed runways', () => {
  const world = new Valley(new Scene(), config)
  for (const site of [config.carrier, ...config.airfields.locations]) {
    world.stream(site.s, site.x, site.height)
    for (let s = site.s - 155; s <= site.s + 155; s += 5) {
      for (const dx of [-10, 0, 10]) {
        assert.equal(world.floor(site.x + dx, s), site.height)
        assert.ok(world.terrain(site.x + dx, s) < site.height)
        assert.equal(world.obstacle(new Vector3(site.x + dx, site.height + 1, -s)), null)
      }
    }
  }
})

test('aircraft fly through treetops while projectiles still strike the foliage', () => {
  const world = new Valley(new Scene(), config)
  world.stream(500, 0, 55)
  const tree = [...world.sections.values()]
    .flatMap(({ mesh }) => mesh.userData.solids)
    .find((b) => b.name === 'Tree' && b.top - b.bottom > 9)
  const center = new Vector3(tree.x, tree.top - 1, tree.z)
  assert.equal(world.obstacle(center), 'Tree')
  for (const modern of [false, true]) {
    const m = new Mission(new Scene(), definition, null, world.floor, undefined, modern, world, true)
    m.player.position.copy(center)
    m.player.position.z += 2
    m.update(0.06, { turn: 0, pitch: 0, throttle: 0 })
    assert.ok(m.player.position.z < tree.z)
    assert.equal(m.player.health, 100)
    assert.equal(m.crash, '')
    m.player.position.copy(center)
    m.player.position.y = tree.bottom
    assert.equal(m.collision(m.player), 'Terrain')
  }
})

test('a wing strike on solid scenery ends the flight even with damage protection', () => {
  const world = new Valley(new Scene(), config)
  world.stream(500, 0, 55)
  const solids = [...world.sections.values()].flatMap(({ mesh }) => mesh.userData.solids)
  for (const name of ['Smokestack', 'Parasol', 'Carrier tower']) {
    const b = solids.find((item) => item.name === name)
    assert.ok(b)
    const m = new Mission(
      new Scene(),
      definition,
      () => ({}),
      world.floor,
      () => {},
      false,
      world
    )
    m.player.position.set(b.x - 5.6, b.top - 0.2, b.z)
    m.player.protection = 1
    m.update(0.012, { turn: 0, pitch: 0, throttle: 0 })
    assert.equal(m.player.health, 0)
    assert.ok(m.crash)
  }
})

test('indexed contacts match an ordered scan at row edges and after streaming', () => {
  const world = new Valley(new Scene(), config)
  for (const s of [500, -500, 500]) {
    world.stream(s, 0, 55)
    const sections = [...world.sections].filter(([key]) => key.startsWith('0/'))
    const solids = new Map(sections.map(([key, { mesh }]) => [Number(key.slice(2)), mesh.userData.solids]))
    let probes = 0
    for (const objects of solids.values()) {
      for (const b of objects) {
        // Choose probes that reach the solid from across a ten-meter row edge.
        const z = Math.round(b.z / 10) * 10
        if (Math.abs(z - b.z) > b.rz + 0.12) continue
        const section = Math.floor(-z / 160)
        const nearby = [section - 1, section, section + 1].flatMap(i => solids.get(i) || [])
        const p = new Vector3(b.x, (b.top + b.bottom) / 2, z)
        for (const [radius, ignore] of [[0.12, null], [0.2, 'Tree'], [2, null]]) {
          const hit = nearby.find(o => o.name !== ignore &&
            p.y <= o.top + radius && p.y >= o.bottom - radius &&
            Math.abs(p.x - o.x) <= o.rx + radius && Math.abs(p.z - o.z) <= o.rz + radius)
          assert.equal(world.obstacle(p, radius, ignore), hit?.name ?? null)
          probes++
        }
      }
    }
    assert.ok(probes > 100)
  }
})

test('contact rows expire when trees stream out or a new mission takes over', () => {
  const world = new Valley(new Scene(), config)
  world.stream(500, 0, 55)
  const tree = world.sections.get('0/3').mesh.userData.solids.find(b => b.name === 'Tree')
  const point = new Vector3(tree.x, tree.top - 0.2, tree.z)
  assert.equal(world.obstacle(point), 'Tree')
  world.stream(500, 0, 1200)
  assert.equal(world.obstacle(point), null)
  world.stream(500, 0, 55)
  assert.equal(world.obstacle(point), 'Tree')
  world.setEscort(true)
  assert.equal(world.obstacle(point), null)
})

test('terrain row slots never reuse the wrong valley or flight distance', () => {
  const world = new Valley(new Scene(), config)
  const samples = [[310, -3], [-310, -3], [2310, -3], [310, 10237], [-310, -10243]]
  const heights = samples.map(([x, s]) => world.terrain(x, s))
  assert.equal(new Set(heights).size, samples.length)
  for (const [i, [x, s]] of samples.entries()) assert.equal(world.terrain(x, s), heights[i])
})

test('section visibility follows each camera pass without unloading the ground', () => {
  const scene = new Scene()
  const world = new Valley(scene, config)
  world.setEscort(true)
  world.stream(0, 0, 100)
  const camera = new PerspectiveCamera(59, 1, 0.5, 4000)
  const visible = (pitch, yaw) => {
    camera.position.set(0, 100, 0)
    camera.rotation.set(pitch, yaw, 0)
    camera.updateMatrixWorld()
    world.cull(camera)
    return [4, -5, 0].map(i => world.sections.get('0/' + i).mesh.visible)
  }
  assert.deepEqual(visible(0, 0), [true, false, true])
  assert.deepEqual(visible(-Math.PI / 2, 0), [false, false, true])
  assert.deepEqual(visible(0, Math.PI), [false, true, true])
  assert.deepEqual(visible(0, 0), [true, false, true])
})

test('the water stays level and adjacent valleys join at the crest', () => {
  const { terrain, river } = new Valley(new Scene(), config)
  assert.equal(terrain(0, 0), 0)
  for (let s = -1500; s < 1500; s += 13.75) {
    assert.equal(terrain(river(s), s), 0)
    for (const crest of [-1.5, -0.5, 0.5, 1.5].map((i) => i * config.valleySpacing)) {
      const left = terrain(crest - 0.0001, s)
      const right = terrain(crest + 0.0001, s)
      assert.ok(Math.abs(left - right) < 0.001, `ridge split at ${crest}, ${s}`)
    }
  }
})

test('terrain matches the triangles under the plane through turns and reversals', () => {
  const scene = new Scene()
  const world = new Valley(scene, config)
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  const ground = () => scene.children.filter((obj) => obj.isMesh && obj.material.fog)
  function check(x, s) {
    const height = world.terrain(x, s)
    ray.ray.origin.set(x, 500, -s)
    // There can also be a boulder or a sun fleck in front of the terrain.
    const hits = ray.intersectObjects(ground(), false)
    assert.ok(
      hits.some(({ point }) => Math.abs(point.y - height) < 0.002),
      `ground at ${x}, ${s}`
    )
  }
  world.stream(0, 0, 104)
  const initial = ground()
  let disposed = 0
  for (const mesh of initial) mesh.geometry.addEventListener('dispose', () => disposed++)
  for (const [x, s] of [
    [0, 0],
    [3467, -2079],
    [-2450, 2177],
    [0, 0],
  ]) {
    world.stream(s, x, 330)
    scene.updateMatrixWorld()
    assert.ok(ground().length <= 48)
    check(x, s)
    for (let i = 0; i < 24; i++) {
      const angle = (Math.PI * i) / 12
      for (const r of [83.3, 417.5, 921.7]) {
        check(x + Math.cos(angle) * r, s + Math.sin(angle) * r)
      }
    }
  }
  assert.equal(disposed, initial.length)
})

test('valleys isolate mission seeds, elevations, rivers and scene settings', () => {
  const original = new Valley(new Scene(), config)
  const start = original.terrain(345, 25)
  const scaled = structuredClone(config)
  scaled.terrain.heightScale = 1.5
  const higher = new Valley(new Scene(), scaled)
  assert.ok(Math.abs(higher.terrain(345, 25) - start * 1.5) < 1e-6)

  const custom = structuredClone(config)
  custom.seed++
  custom.valleySpacing = 800
  custom.river.offsetX += 80
  custom.forest.density = 0
  custom.sky.fogDensity = 0.002
  custom.colors.haze = '#fedcba'
  const scene = new Scene()
  const world = new Valley(scene, custom)
  assert.notEqual(world.terrain(345, 25), start)
  assert.ok(Math.abs(world.river(70) - original.river(70) - 80) < 1e-6)
  assert.equal(world.terrain(world.river(70), 70), 0)
  assert.equal(scene.fog.density, 0.002)
  assert.equal(scene.fog.color.getHex(), 0xfedcba)
  assert.equal(original.terrain(345, 25), start)
  world.stream(0, 0, 104)
  assert.ok(scene.children.filter((m) => m.isMesh && m.material.fog).every((m) => !m.children.length))
})
