import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Scene, Vector3 } from 'three'
import base from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { gearHeight } from '../src/plane.js'
import { controller } from '../src/pilot-worker.js'
import { airfield, stripAt } from '../src/sites.js'
import { Valley } from '../src/world.js'

const wasm = new WebAssembly.Module(readFileSync(new URL('../src/pilot.wasm', import.meta.url)))
const neutral = { turn: 0, pitch: 0, throttle: 0 }
const takeoff = { ...neutral, pitch: 1, throttle: 1 }
function flight(modern = false) {
  const scene = new Scene()
  const world = new Valley(scene, config)
  const pilot = () => ({ decide: controller(wasm), dispose() {} })
  return new Mission(scene, { ...base, world: config }, pilot, world.floor, () => {}, modern, world)
}

function advance(m, seconds, controls = () => neutral) {
  const p = m.player
  for (let i = 0; i < seconds * 30 && p.health; i++) {
    if (i % 15 === 0) m.world.stream(-p.position.z, p.position.x, p.position.y)
    m.update(1 / 30, controls(p))
  }
}

for (const modern of [false, true]) {
  const mode = modern ? 'Modern' : 'Classic'
  test(mode + ' departs the carrier, meets runway traffic, lands on shore and takes off again', () => {
    const m = flight(modern)
    const p = m.player
    assert.equal(p.speed, 0)
    assert.equal(p.strip, config.carrier)
    assert.equal(p.position.y, config.carrier.height + gearHeight)
    const fields = new Set()
    for (const enemy of m.enemies) {
      assert.ok(enemy.grounded)
      assert.equal(enemy.speed, 0)
      const strip = stripAt(config, enemy.position.x, -enemy.position.z)
      assert.ok(strip && strip !== config.carrier)
      assert.ok(Math.abs(strip.s - config.carrier.s) > 3000)
      fields.add(strip.s)
    }
    assert.equal(fields.size, m.enemies.length)
    advance(m, 1, () => takeoff)
    assert.ok(p.grounded && p.speed > 0 && p.speed < m.definition.flight.rotationSpeed)
    assert.ok(m.enemies[0].speed > m.enemies[1].speed)
    assert.equal(m.enemies[2].speed, 0)
    advance(m, 6, () => (p.grounded ? takeoff : { ...neutral, intercept: true }))
    assert.ok(!p.grounded && !p.climbing && p.position.y > 50)
    assert.ok(m.enemies.every((e) => !e.grounded && e.position.y > e.strip.height + 20))
    assert.ok(m.enemies.every((e) => !e.patrol.contact))
    advance(m, modern ? 15 : 23, () => ({ ...neutral, intercept: true }))
    assert.ok(m.enemies.some((e) => e.patrol.lastSeen > 0))
    m.assistLanding()
    assert.equal(p.approach.strip.s, config.airfields.locations[0].s)
    advance(m, 48, () => ({ ...neutral, intercept: true }))
    assert.ok(p.health > 0, m.crash)
    assert.ok(p.landed && p.grounded && p.gear.visible)
    assert.equal(p.speed, 0)
    assert.equal(p.position.y, config.airfields.locations[0].height + gearHeight)
    advance(m, 3, () => (p.grounded ? takeoff : neutral))
    assert.ok(p.health && !p.grounded && !p.landed && p.climbing)
    m.spawn()
    const reinforcement = m.enemies.at(-1)
    assert.ok(reinforcement.grounded && reinforcement.strip !== config.carrier)
  })

  test(mode + ' can recover on the carrier from either direction', () => {
    const m = flight(modern)
    for (const reverse of [false, true]) {
      m.reset()
      m.nextAttack = m.nextMissile = Infinity
      const p = m.player
      p.grounded = false
      p.position.set(-20, 60, reverse ? -830 : 500)
      p.speed = p.throttle = p.spec.speed
      p.attitude.setFromAxisAngle(new Vector3(0, 1, 0), reverse ? Math.PI : 0)
      p.sync()
      m.assistLanding()
      assert.equal(p.approach.strip, config.carrier)
      advance(m, 27)
      assert.ok(p.health && p.grounded && p.landed)
      assert.equal(p.speed, 0)
      assert.equal(p.strip, config.carrier)
      assert.ok(Math.abs(p.position.x) < 1)
    }
  })
}

test('a slow, balanced approach settles on every strip from either end without landing assist', () => {
  const m = flight()
  const sites = [config.carrier, ...config.airfields.locations.map((_, i) => airfield(config, 0, 0, i))]
  for (const strip of sites) {
    m.world.stream(strip.s, strip.x, 60)
    for (const modern of [false, true]) {
      for (const direction of [-1, 1]) {
        m.reset(modern)
        m.clear()
        m.nextSpawn = Infinity
        const p = m.player
        const x = strip.x + 4
        p.grounded = false
        p.position.set(x, strip.height + 45, -strip.s + direction * (strip.length / 2 + 700))
        p.attitude.setFromAxisAngle(new Vector3(0, 1, 0), direction === 1 ? 0 : Math.PI)
        p.throttle = p.speed = m.definition.flight.landingSpeed
        p.sync()
        m.update(0.1, neutral)
        assert.equal(m.landingGuide.issue, '')
        let sink = 0
        for (let i = 0; i < 900 && !p.grounded && p.health; i++) {
          sink = Math.min(sink, p.velocity.y)
          m.update(1 / 30, neutral)
          assert.equal(p.approach, null)
        }
        assert.ok(p.landed && p.grounded && p.speed > 0, strip.s + ' ' + m.crash)
        assert.ok(sink < -2 && sink > -m.definition.flight.maxSink)
        assert.equal(p.health, p.spec.health)
        assert.ok(Math.abs(p.position.x - x) < 0.01)
        assert.equal(p.position.y, strip.height + gearHeight)
        m.update(15, neutral)
        assert.equal(p.speed, 0)
        assert.equal(m.crash, '')
        assert.equal(m.landingGuide, null)
      }
    }
  }
})

test('a 15 m/s landing rolls forward smoothly, brakes faster on command and can accelerate again', () => {
  for (const modern of [false, true]) {
    const m = flight(modern)
    for (const throttle of [0, -1, 1]) {
      m.reset(modern, true)
      const p = m.player
      p.grounded = false
      p.position.y += 6
      p.throttle = p.speed = 15
      p.sync()
      for (let i = 0; i < 360 && !p.landed; i++) m.update(1 / 90, neutral)
      assert.ok(p.landed && p.health)
      assert.equal(p.speed, 15)
      const z = p.position.z
      m.update(1, { ...neutral, throttle })
      if (throttle === 1) {
        assert.ok(p.speed > 15 && !p.landed)
        continue
      }
      assert.ok(p.speed > 7 && p.speed < 15)
      let last = p.speed
      for (let i = 0; i < 540 && p.speed; i++) {
        m.update(1 / 90, { ...neutral, throttle })
        assert.ok(p.speed < last && last - p.speed < 0.1)
        last = p.speed
      }
      const distance = z - p.position.z
      assert.ok(throttle ? distance > 12 && distance < 20 : distance > 34 && distance < 40)
      assert.equal(p.speed, 0)
      assert.ok(p.landed && p.grounded && p.health)
    }
  }
})

test('approach cues leave heading and throttle with the pilot, including a go-around', () => {
  const m = flight()
  const p = m.player
  p.grounded = false
  p.position.set(0, 39, 120)
  p.throttle = p.speed = 64
  p.sync()
  m.update(0.4, neutral)
  assert.equal(m.landingGuide.issue, 'Slow to 53 m/s')
  assert.equal(p.position.y, 39)
  m.update(1.1, { ...neutral, throttle: -1 })
  assert.equal(m.landingGuide.issue, '')
  assert.ok(p.velocity.y < -1)
  m.update(0.5, { ...neutral, turn: 1 })
  assert.equal(m.landingGuide.issue, 'Level wings')
  assert.equal(p.heading, 0)
  m.update(0.65, takeoff)
  assert.ok(p.velocity.y > 0 && !p.grounded && !p.approach)
})

test('manual landing accepts a gentle approach and rejects high speed, sink rate, misalignment or bank', () => {
  const m = flight()
  for (const condition of ['gentle', 'fast', 'steep', 'banked', 'crosswise', 'inverted']) {
    m.reset()
    const p = m.player
    p.grounded = false
    p.speed = p.throttle = condition === 'fast' ? 65 : 40
    p.bank = condition === 'banked' ? 0.45 : 0
    p.attitude.setFromAxisAngle(new Vector3(1, 0, 0), condition === 'steep' ? -0.22 : -0.055)
    if (condition === 'crosswise') p.attitude.setFromEuler(new Euler(-0.055, 1.3, 0, 'YXZ'))
    if (condition === 'inverted') p.bank = Math.PI
    p.sync()
    p.position.y += 0.1
    m.update(0.1, neutral)
    if (condition === 'gentle') assert.ok(p.landed && p.health)
    else {
      assert.equal(p.health, 0)
      // A low wing can hit the deck before the wheels touch.
      assert.equal(m.crash, condition === 'banked' ? 'Terrain' : 'Hard landing')
    }
  }
})

test('an aborted carrier launch falls beyond the bow before the sea impact', () => {
  for (const modern of [false, true]) {
    const m = flight(modern)
    const p = m.player
    const bow = config.carrier.s + config.carrier.length / 2
    p.position.z = -bow + 1
    p.speed = p.throttle = 15
    p.sync()
    m.update(0.65, { ...neutral, pitch: 1 })
    assert.ok(p.offDeck && !p.grounded && p.health && !m.wreckage)
    assert.ok(p.position.y < 16 && p.position.y > 10 && p.velocity.y < 0)
    assert.ok(-p.position.z > bow + 7)
    m.update(2, takeoff)
    assert.equal(m.crash, 'Sea')
    assert.ok(m.wreckage.position.y <= gearHeight && -m.wreckage.position.z > bow + 20)
    m.reset()
    assert.ok(!p.offDeck && p.grounded)
  }
})
