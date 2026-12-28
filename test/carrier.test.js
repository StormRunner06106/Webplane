import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import base from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { gearHeight } from '../src/plane.js'
import { controller } from '../src/pilot-worker.js'
import { stripAt } from '../src/sites.js'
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
    advance(m, 40, () => ({ ...neutral, intercept: true }))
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
      advance(m, 20)
      assert.ok(p.health && p.grounded && p.landed)
      assert.equal(p.speed, 0)
      assert.equal(p.strip, config.carrier)
      assert.ok(Math.abs(p.position.x) < 1)
    }
  })
}

test('manual landing accepts a gentle approach and rejects high speed, sink rate or bank', () => {
  const m = flight()
  for (const condition of ['gentle', 'fast', 'steep', 'banked']) {
    m.reset()
    const p = m.player
    p.grounded = false
    p.speed = p.throttle = condition === 'fast' ? 65 : 40
    p.bank = condition === 'banked' ? 0.45 : 0
    p.attitude.setFromAxisAngle(new Vector3(1, 0, 0), condition === 'steep' ? -0.22 : -0.055)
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

test('accelerating off the end of the deck without pulling up ends the flight', () => {
  const m = flight()
  advance(m, 7, () => ({ ...neutral, throttle: 1 }))
  assert.equal(m.player.health, 0)
  assert.equal(m.crash, 'Runway overrun')
})
