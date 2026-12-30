import { test } from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Scene, Vector3 } from 'three'
import { Mission } from '../src/mission.js'
import { readFileSync } from 'node:fs'
import { controller } from '../src/pilot-worker.js'

const wasm = new WebAssembly.Module(readFileSync(new URL('../src/pilot.wasm', import.meta.url)))
const input = { turn: 0, pitch: 0, throttle: 0, fire: false }
function setup() {
  const pilots = new Set()
  const mission = new Mission(
    new Scene(),
    definition,
    (id) => {
      pilots.add(id)
      return {
        decide: controller(wasm),
        dispose() {
          pilots.delete(id)
        },
      }
    },
    () => 0
  )
  return { mission, pilots }
}
for (const modern of [false, true]) {
  test(`${modern ? 'jet' : 'propeller'} loses power at the ceiling and needs fresh throttle to recover`, () => {
    const m = new Mission(new Scene(), definition, null, () => 0, undefined, modern, null, true)
    const p = m.player
    const power = { ...input, throttle: 1 }
    const { ceiling, restartBelow } = definition.flight
    m.update(1.45, { ...power, pitch: 1 })
    while (m.time < 40 && !p.engineOut && p.health) m.update(1 / 90, power)
    assert.equal(p.position.y, ceiling)
    assert.equal(p.speed, 0)
    assert.equal(p.throttle, 0)
    assert.equal(p.velocity.length(), 0)
    const peak = p.position.clone()
    p.animateEngine(1)
    const stopped = p.propeller?.rotation.z
    m.update(12, power)
    p.animateEngine(2)
    if (modern) assert.equal(p.exhaust.visible, false)
    else assert.equal(p.propeller.rotation.z, stopped)
    assert.equal(p.engineOut, true)
    assert.equal(p.speed, 0)
    assert.equal(p.position.x, peak.x)
    assert.equal(p.position.z, peak.z)
    assert.ok(p.velocity.y < -50 && p.position.y < restartBelow)
    m.update(0.1, input)
    if (modern) {
      m.update(0.0001, { ...input, restart: true })
      m.update(0.1, input)
    } else m.update(0.1, power)
    assert.ok(p.speed > 50 && p.recovering && !p.engineOut)
    m.update(4, input)
    p.animateEngine(3)
    if (modern) assert.equal(p.exhaust.visible, true)
    else assert.notEqual(p.propeller.rotation.z, stopped)
    assert.ok(!p.recovering && p.speed > 50 && Math.abs(p.velocity.y) < 0.1)
    assert.equal(p.health, definition.player.health)
  })
}

test('throttle above restart altitude cannot prevent an unpowered fall to the terrain', () => {
  const m = new Mission(new Scene(), definition, null, () => 0, undefined, true, null, true)
  const p = m.player
  p.position.y = definition.flight.ceiling - 1
  m.update(1, { ...input, pitch: 1 })
  m.update(2, { ...input, throttle: 1 })
  assert.ok(p.engineOut && p.position.y > definition.flight.restartBelow)
  m.update(40, input)
  assert.equal(p.health, 0)
  assert.equal(m.crash, 'Terrain')
  m.reset()
  assert.ok(!p.engineOut && !p.recovering && p.speed > 0)
})

test('releasing a slide cancels the input even between physics ticks', () => {
  const { mission: m } = setup()
  m.reset(false, true)
  m.update(8.5 / 90, { ...input, strafe: -1 })
  const bank = Math.abs(m.player.roll)
  const speed = Math.abs(m.player.velocity.x)
  assert.ok(bank > 0 && speed > 0)
  m.update(0.002, { ...input, strafe: -1 })
  m.update(1 / 90, input)
  assert.equal(m.player.strafe, 0)
  assert.ok(Math.abs(m.player.roll) < bank)
  assert.ok(Math.abs(m.player.velocity.x) < speed)
  m.update(1, input)
  assert.ok(m.player.position.x < 0 && m.player.position.x > -2)
  assert.ok(Math.abs(m.player.roll) < 0.001)
})

test('test flight never starts pilots or waves, even after switching modes', () => {
  let pilots = 0
  const m = new Mission(new Scene(), definition, () => {
    pilots++
    return { decide: controller(wasm), dispose() { pilots-- } }
  }, () => 0, undefined, false, null, true)
  for (const modern of [false, true]) {
    m.reset(modern)
    m.update(60, input)
    assert.equal(pilots, 0)
    assert.equal(m.enemies.length, 0)
    assert.equal(m.wave, 0)
    assert.equal(m.score, 0)
    m.update(0.02, { ...input, fire: true, intercept: true, gun: true })
    assert.equal(m.gunRounds, 299)
    const missiles = m.combat.rounds.filter((r) => r.kind !== 'gun')
    assert.deepEqual(missiles.map((r) => r.kind), modern ? ['missile', 'interceptor'] : [])
    for (const shot of missiles) {
      assert.equal(shot.target, null)
      assert.ok(shot.velocity.angleTo(m.player.forward) < 1e-6)
    }
  }
  m.reset(true, false)
  assert.equal(pilots, 3)
  assert.equal(m.wave, 1)
  assert.equal(m.combat.rounds.length, 0)
  m.reset(true, true)
  assert.equal(pilots, 0)
})

test('live Rust steering, burst fire, and mission restart clean up pilots and rounds', () => {
  const { mission, pilots } = setup()
  assert.equal(pilots.size, 3)
  const original = [...mission.enemies]
  for (let i = 0; i < 90; i++) mission.update(1 / 30, { ...input, fire: true })
  assert.ok(mission.score > 0)
  assert.ok(original.some((e) => !e.mesh.parent))
  assert.ok(original.some((e) => e.velocity.x !== 0))
  assert.equal(pilots.size, mission.enemies.length)
  mission.reset()
  assert.equal(mission.score, 0)
  assert.equal(pilots.size, 3)
  assert.equal(mission.combat.rounds.length, 0)
  assert.ok(original.every((e) => !e.mesh.parent))
  assert.equal(mission.scene.children.length, 4)
})
test('a target behind the original spawn is hittable after turning around', () => {
  const { mission } = setup()
  const p = mission.player
  p.attitude.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)
  p.sync()
  const enemy = mission.enemies[0]
  enemy.position.copy(p.position).addScaledVector(p.forward, 100)
  enemy.velocity.set(0, 0, 0)
  assert.equal(mission.target(), enemy)
  mission.combat.fire(p, enemy)
  for (let i = 0; i < 36; i++) mission.combat.advance(1 / 90, mission)
  assert.equal(enemy.health, 90)
  assert.equal(enemy.healthPercent, 90)
})
test('terrain must touch the airframe and bypasses damage protection', () => {
  const { mission } = setup()
  for (const modern of [false, true]) {
    mission.reset(modern, true)
    const p = mission.player
    p.position.y = 1
    p.protection = 2
    mission.update(0.1, input)
    assert.equal(p.health, 100)
    p.position.y = 0.65
    mission.update(0.02, input)
    assert.equal(p.health, 0)
    assert.equal(mission.crash, 'Terrain')
  }
})

test('a terrain crash emits a single explosion, even through damage protection', () => {
  const { mission: m } = setup()
  const sounds = []
  m.sound = (name) => sounds.push(name)
  m.player.position.y = 0.5
  m.player.protection = 2
  m.update(0.1, input)
  const wreck = m.wreckage
  assert.ok(wreck.blast.geometry.instanceCount > 0)
  assert.equal(m.player.mesh.visible, false)
  m.wreck('Terrain')
  assert.equal(m.wreckage, wreck)
  assert.deepEqual(sounds, ['boom'])
  assert.equal(m.crashDescription, 'Terrain impact')
})

test('a fatal gun hit leaves an uncontrolled smoking aircraft until impact, a missile breaks it up at once', () => {
  const { mission: m } = setup()
  const sounds = []
  m.sound = (name) => sounds.push(name)
  for (const modern of [false, true]) {
    m.reset(modern, true)
    const p = m.player
    m.damage(100 - (modern ? m.rules.enemyMissileDamage : m.rules.enemyGunDamage))
    m.update(0.05, input)
    assert.ok(p.damage && p.mesh.visible && !m.wreckage)
    p.protection = 0
    const source = { ...p, position: p.position.clone() }
    source.position.z += 20
    sounds.length = 0
    if (modern) m.combat.launch(source, p, 'hostile')
    else m.combat.fire(source, p, true)
    m.update(1, input)
    assert.equal(p.health, 0)
    assert.equal(m.crashDescription, modern ? 'Missile impact' : 'Shot down')
    assert.ok(!p.mesh.visible && !p.damage)
    const wreck = m.wreckage
    if (!modern) {
      assert.ok(wreck.falling.mesh.visible && wreck.falling.damage.critical)
      assert.ok(!wreck.blast && !sounds.includes('boom'))
      const start = wreck.focus.clone()
      const trail = wreck.falling.damage.trail
      m.update(1, { ...input, throttle: 1, pitch: 1, fire: true })
      assert.equal(wreck.focus.distanceTo(start), 0)
      for (let i = 0; i < 30; i++) wreck.advance(1 / 30)
      assert.ok(wreck.focus.y < start.y - 4 && wreck.focus.z < start.z - 50)
      assert.ok(trail.geometry.drawRange.count > 0)
      for (let i = 0; i < 300 && wreck.falling; i++) wreck.advance(1 / 30)
      assert.ok(!wreck.falling && !trail.parent && wreck.focus.y < 7)
    } else assert.ok(!wreck.falling && wreck.focus.y > 20)
    assert.equal(sounds.filter((sound) => sound === 'boom').length, 1)
    assert.ok(wreck.parts.length >= 5)
    const first = wreck.parts[0].mesh
    const initial = first.position.clone()
    const rotation = first.quaternion.clone()
    wreck.advance(0.2)
    assert.ok(first.position.distanceTo(initial) > 0)
    assert.ok(first.quaternion.angleTo(rotation) > 0)
    assert.equal(wreck.blast.material.uniforms.time.value, 0.2)
    const stopped = m.time
    m.update(2, input)
    assert.equal(m.time, stopped)
    m.reset()
    assert.ok(!wreck.parent && !wreck.blast.parent && !m.wreckage)
    assert.ok(p.mesh.visible && p.health === 100)
  }
})

test('a gun kill immediately retires an enemy from combat but its aircraft keeps falling', () => {
  const { mission: m } = setup()
  const enemy = m.enemies[0]
  m.hit(enemy, enemy.health, 'gun')
  assert.equal(m.kills, 1)
  assert.ok(!m.enemies.includes(enemy))
  const [wreck] = m.downed
  assert.ok(wreck.falling && wreck.parent)
  const y = wreck.focus.y
  m.update(0.8, input)
  assert.ok(wreck.focus.y < y)
  m.update(12, input)
  assert.ok(!wreck.parent && !m.downed.size)
})

test('a stall accelerates downward and adding power keeps the dive until the pilot pulls', () => {
  const { mission: m } = setup()
  for (const jet of [false, true]) {
    m.reset(jet, true)
    const p = m.player
    p.position.y = 1200
    for (let i = 0; i < 150 && !p.stalled; i++) m.update(0.1, { ...input, throttle: -1 })
    assert.ok(p.stalled && p.health === 100 && !m.crash && !p.engineOut)
    assert.equal(p.speed, 0)
    const y = p.position.y
    const entry = p.velocity.y
    m.update(1.5, input)
    assert.ok(p.position.y < y && p.velocity.y < entry - 10 && p.forward.y < -0.99)
    const before = p.velocity.clone()
    m.update(1 / 90, { ...input, throttle: 1 })
    assert.ok(p.velocity.distanceTo(before) < 0.5)
    m.update(2, { ...input, throttle: 1 })
    assert.ok(p.stalled && p.speed > 15 && p.velocity.y < before.y - 24)
    assert.ok(p.velocity.angleTo(before) < 0.001)
    const dive = p.velocity.clone()
    m.update(1 / 90, { ...input, pitch: 1 })
    assert.ok(p.velocity.distanceTo(dive) < 1)
    for (let i = 0; i < 70 && p.velocity.y < 0; i++) m.update(0.1, { ...input, pitch: 1 })
    assert.ok(!p.stalled && p.health && p.velocity.y >= 0)
  }
})

test('power applied at the start of a stall does not save an unsteered plane from terrain', () => {
  const { mission: m } = setup()
  for (const jet of [false, true]) {
    m.reset(jet, true)
    const p = m.player
    p.position.y = 450
    p.speed = 0
    p.sync()
    m.update(0.8, { ...input, throttle: 1 })
    assert.ok(p.health && p.stalled && p.velocity.y < -10 && p.speed > 0)
    m.update(20, { ...input, throttle: 1 })
    assert.equal(m.crash, 'Terrain')
    assert.ok(m.wreckage && p.position.y < 8)
  }
})

test('clearing a wave repairs 25 points of hull damage', () => {
  const { mission } = setup()
  mission.damage(40)
  assert.equal(mission.player.health, 60)
  for (let i = 0; i < 5; i++) {
    const e = mission.enemies[0]
    for (let k = 0; k < 19; k++) mission.hit(e)
    assert.equal(e.health, 5)
    mission.hit(e)
    mission.update(1.4, input)
  }
  assert.equal(mission.enemies.length, 0)
  assert.equal(mission.score, 1000)
  mission.update(1.4, input)
  assert.equal(mission.wave, 2)
  assert.equal(mission.kills, 0)
  assert.equal(mission.player.health, 85)
})

test('both airframes show escalating damage and clean up smoke after repair, destruction or restart', () => {
  const { mission: m } = setup()
  for (const jet of [false, true]) {
    m.reset(jet)
    const p = m.player
    const enemy = m.enemies[0]
    m.damage()
    m.hit(enemy)
    m.update(0.1, input)
    const light = p.damage
    assert.ok(light.trail.geometry.drawRange.count > 0 && !light.critical)
    assert.equal(light.scars.parent, p.mesh)
    assert.equal(enemy.damage.scars.parent, enemy.mesh)
    p.protection = 0
    m.damage(55)
    m.hit(enemy, 60)
    m.update(0.1, input)
    assert.ok(!light.trail.parent && !light.scars.parent)
    assert.ok(p.damage.critical && enemy.damage.critical && p.damage.scars.children.length > 0)
    const smoke = enemy.damage.trail
    m.hit(enemy, 55)
    assert.equal(smoke.parent, null)
    p.health++
    m.update(0.1, input)
    assert.equal(p.damage.critical, false)
    const repaired = p.damage
    m.reset()
    assert.ok(!p.damage && !repaired.trail.parent && !repaired.scars.parent)
  }
})
test('an enemy can lead and hit the player from behind', () => {
  const { mission } = setup()
  const e = mission.enemies[0]
  e.position.copy(mission.player.position)
  e.position.z += 80
  e.command = { fire: true }
  e.patrol.contact = true
  mission.nextAttack = 0
  mission.attack(e)
  assert.equal(mission.combat.rounds.length, 1)
  for (let i = 0; i < 100; i++) {
    mission.player.fly(1 / 90, input)
    mission.combat.advance(1 / 90, mission)
  }
  assert.equal(mission.player.health, 90)
  assert.ok(mission.player.gunHits.length > 0)
})

test('gun punctures follow a rolled wing, build up through critical damage and clear on repair', () => {
  for (const jet of [false, true]) {
    const m = new Mission(new Scene(), definition, null, () => 0, undefined, jet, null, true)
    const p = m.player
    p.bank = Math.PI / 3
    p.sync()
    const hit = (x) => {
      const position = new Vector3(x, 2, 0).applyQuaternion(p.mesh.quaternion).add(p.position)
      const velocity = new Vector3(0, -260, 0).applyQuaternion(p.mesh.quaternion).add(p.velocity)
      m.damage(10, 'Shot down', { kind: 'gun', mesh: { position }, velocity })
      p.updateDamage(m.time)
    }
    hit(-2.3)
    assert.equal(p.gunHits[0][0], -2300)
    assert.ok(p.gunHits[0][4] > 950)
    assert.equal(p.damage.scars.parent, p.mesh)
    assert.equal(p.damage.scars.count, 1)
    hit(2)
    assert.equal(p.damage.scars.count, 1)
    for (let i = 0; i < 6; i++) {
      p.protection = 0
      hit(1.6 + i * 0.26)
    }
    assert.ok(p.damage.critical)
    assert.equal(p.damage.scars.count, 7)
    const marks = p.damage.scars
    p.health = p.spec.health
    p.updateDamage(1)
    assert.equal(p.gunHits, undefined)
    assert.equal(marks.parent, null)
    p.protection = 0
    hit(2.8)
    m.damage(90)
    p.protection = 0
    m.damage(90)
    assert.equal(m.wreckage.falling.damage.scars.count, 1)
    m.reset()
    assert.equal(m.player.gunHits, undefined)
  }
})

test('crash flashes fade in under half a second while debris continues to tumble', () => {
  const { mission: m } = setup()
  m.wreck('Terrain')
  const wreck = m.wreckage
  const { shape, motion } = wreck.blast.geometry.attributes
  const times = []
  for (let i = 0; i < wreck.blast.geometry.instanceCount; i++)
    if (shape.getX(i) === 7) times.push(motion.getW(i))
  assert.ok(times.length > 1 && Math.max(...times) < 0.5)
  wreck.advance(0.55)
  assert.ok(wreck.blast.material.uniforms.time.value > Math.max(...times))
  assert.ok(wreck.parts.some((p) => p.mesh.visible))
})

test('enemy bursts track the player, stop at cover and respect the cooldown', () => {
  const { mission: m } = setup()
  const e = m.enemies[0]
  e.position.copy(m.player.position)
  e.position.z += 380
  e.command = { fire: true, mode: 'attack' }
  e.patrol.contact = true
  m.time = 10
  m.attack(e)
  const first = m.combat.rounds[0]
  assert.ok(first.hostile && first.velocity.length() > 200)
  m.player.position.x += 20
  m.time += 0.12
  m.attack(e)
  assert.ok(m.combat.rounds[1].velocity.x > first.velocity.x)
  m.ground = () => 200
  m.time += 0.12
  m.attack(e)
  assert.equal(e.burstLeft, 0)
  m.ground = () => 0
  m.time += 0.6
  m.attack(e)
  assert.equal(m.combat.rounds.length, 2)
  m.time += m.rules.enemyCooldown
  for (let i = 0; i < 60; i++) {
    m.attack(e)
    m.time += 1 / 90
  }
  assert.equal(m.combat.rounds.length, 2 + m.rules.enemyBurst)
  assert.equal(e.burstLeft, 0)
})

test('a pilot reversing its command must first unwind its current turn', () => {
  const { mission } = setup()
  const enemy = mission.enemies[0]
  const command = { direction: [1, 0, 0], speed: 105 }
  enemy.pilot.decide = () => command
  mission.update(0.8, input)
  assert.ok(enemy.yawRate < -0.4)
  assert.ok(enemy.speed < enemy.spec.speed)
  command.direction = [-1, 0, 0]
  const heading = enemy.heading
  mission.update(0.15, input)
  assert.ok(enemy.heading > heading)
  mission.update(1, input)
  assert.ok(enemy.heading < heading)
})

test('Classic ignores jet triggers and both guns reload after 300 pairs', () => {
  const { mission: m } = setup()
  m.update(0.1, { ...input, gun: true, intercept: true })
  assert.equal(m.combat.rounds.length, 0)
  for (const modern of [false, true]) {
    m.reset(modern, true)
    const trigger = { ...input, fire: !modern, gun: modern }
    const start = m.combat.nextId
    assert.equal(m.gunRounds, 300)
    m.update(33.3, trigger)
    assert.equal(m.gunRounds, 0)
    assert.equal(m.combat.nextId - start, 600)
    assert.ok(m.reload.gun > 2)
    m.update(1.9, trigger)
    assert.equal(m.combat.nextId - start, 600)
    m.update(0.5, input)
    assert.equal(m.gunRounds, 300)
  }
})

test('jet missiles track a lock and recharge independently of guns and defense', () => {
  const { mission: m } = setup()
  m.reset(true)
  const target = m.target()
  assert.ok(target)
  m.update(0.02, { ...input, fire: true, intercept: true })
  const [missile] = m.combat.rounds
  assert.equal(missile.kind, 'missile')
  assert.equal(missile.target, target)
  assert.ok(m.reload.missile > 2)
  assert.equal(m.reload.interceptor, 0)
  m.update(0.3, { ...input, gun: true, fire: true })
  assert.ok(m.combat.rounds.some((r) => r.kind === 'gun'))
  assert.ok(missile.velocity.y > 0)
  m.update(1, { ...input, fire: true })
  assert.ok(target.health < 100 && target.health > 0)
  assert.equal(m.score, 0)
  m.update(1.4, { ...input, fire: true })
  assert.ok(m.reload.missile > 2)
  m.reset(false)
  assert.equal(m.player.speed, definition.player.speed)
  assert.equal(m.reload.missile, 0)
  assert.equal(m.combat.rounds.length, 0)
})

function incoming() {
  const { mission: m } = setup()
  m.reset(true)
  const e = m.enemies[0]
  e.position.copy(m.player.position)
  e.position.z += 200
  e.age = 4
  e.patrol.contact = true
  m.time = 6
  m.attack(e)
  assert.ok(m.combat.incoming)
  return m
}

test('a missile predicts crossings and can acquire a better reachable target after launch', () => {
  const { mission: m } = setup()
  m.reset(true)
  const [a, b, c] = m.enemies
  a.position.set(0, 104, -500)
  a.velocity.set(70, 0, 0)
  b.position.set(-100, 104, -500)
  b.velocity.set(53, 0, 0)
  c.position.set(10, 104, 150)
  assert.equal(m.target(), b)
  m.combat.launch(m.player, b, 'missile')
  const [shot] = m.combat.rounds
  a.velocity.setScalar(0)
  b.velocity.setScalar(0)
  m.combat.advance(1 / 90, m)
  assert.equal(shot.target, a)
  for (const enemy of m.enemies) enemy.position.z = 100
  m.update(0.02, { ...input, fire: true })
  assert.equal(m.reload.missile, 0)
})

test('player missiles follow hard horizontal and vertical turns but can still be evaded', () => {
  const dt = 1 / 90
  for (const axis of ['x', 'y']) {
    for (const rate of [0, 0.2, 0.7, 0.85, 1.1]) {
      const { mission: m } = setup()
      m.reset(true)
      const [target, ...others] = m.enemies
      for (const e of others) e.position.z = 800
      target.position.set(0, 104, rate === 1.1 ? -500 : -730)
      target.velocity.set(0, 0, 98)
      m.weapons({ fire: true })
      const [shot] = m.combat.rounds
      assert.equal(shot.target, target)
      let elapsed = 0
      while (shot.mesh.parent && elapsed < 8) {
        elapsed += dt
        const angle = rate * elapsed
        target.velocity.set(0, 0, 98 * Math.cos(angle))
        target.velocity[axis] = 98 * Math.sin(angle)
        target.position.addScaledVector(target.velocity, dt)
        m.player.position.addScaledVector(m.player.velocity, dt)
        const previous = shot.velocity.clone()
        m.combat.advance(dt, m)
        assert.ok(previous.angleTo(shot.velocity) <= dt * definition.jet.seeker.playerTurnRate + 1e-8)
      }
      assert.ok(!shot.mesh.parent)
      if (rate === 1.1) {
        assert.ok(elapsed > 1 && elapsed < 7)
        assert.equal(m.message, 'Missile lost lock')
        assert.equal(target.health, target.spec.health)
        assert.equal(m.kills, 0)
      } else {
        assert.equal(target.health, 45)
        assert.equal(m.kills, 0)
        m.hit(target, m.rules.missileDamage)
        assert.equal(m.kills, 1)
      }
    }
  }
})

test('a brief tracking error recovers, but a target outside the view cone breaks lock', () => {
  const m = incoming()
  const [shot] = m.combat.rounds
  assert.equal(shot.turnRate, definition.jet.seeker.turnRate)
  assert.ok(shot.turnRate < definition.jet.seeker.playerTurnRate)
  const advance = (frames) => {
    for (let i = 0; i < frames; i++) m.combat.advance(1 / 90, m)
  }
  m.player.position.x = 480
  advance(12)
  assert.ok(shot.lostTime > 0 && m.combat.incoming)
  m.player.position.x = 0
  advance(8)
  assert.equal(shot.lostTime, 0)
  m.player.position.x = 480
  advance(15)
  assert.ok(m.combat.incoming)
  advance(30)
  assert.ok(!m.combat.incoming)
  assert.equal(m.message, 'Missile evaded')
  assert.equal(m.player.health, 100)
})

test('distance and timing decide whether the same hard turn works', () => {
  function chase(distance, delay, behind) {
    const { mission: m } = setup()
    m.reset(true)
    const e = m.enemies[0]
    const p = m.player
    e.position.copy(p.position)
    e.position.z += behind ? distance : -distance
    e.forward.set(0, 0, behind ? -1 : 1)
    m.combat.launch(e, p, 'hostile')
    const [shot] = m.combat.rounds
    for (let i = 0; i < 90 * 15 && m.combat.incoming; i++) {
      if (i === delay * 90) p.bank = -Math.PI / 2
      p.fly(1 / 90, { ...input, pitch: i >= delay * 90 ? 1 : 0 })
      m.combat.advance(1 / 90, m)
    }
    assert.ok(!m.combat.incoming && !shot.mesh.parent)
    return p.health
  }
  for (const behind of [false, true]) {
    assert.equal(chase(750, 0, behind), 100)
    assert.equal(chase(75, 0, behind), 60)
    assert.equal(chase(750, Infinity, behind), 60)
  }
  assert.equal(chase(750, 2, false), 60)
})

test('exhaust stays on the flown path, fades after impact and is released on restart', () => {
  const m = incoming()
  const [shot] = m.combat.rounds
  const trail = shot.trail
  const samples = trail.geometry.attributes.position
  m.combat.advance(1 / 90, m)
  const start = new Vector3().fromBufferAttribute(samples, 0)
  m.update(1.5, input)
  assert.ok(trail.geometry.drawRange.count > 100)
  assert.ok(start.distanceTo(shot.position) > 200)
  assert.ok(start.equals(new Vector3().fromBufferAttribute(samples, 0)))
  m.update(1.5, input)
  assert.ok(!shot.mesh.parent && trail.parent)
  m.update(2.2, input)
  assert.ok(!trail.parent)
  m.combat.launch(m.enemies[0], m.player, 'hostile')
  const fresh = m.combat.rounds.at(-1).trail
  m.reset()
  assert.ok(!fresh.parent && !m.combat.trails.size)
})

test('pilots scan independently, investigate the last sighting and cannot fire through a ridge', () => {
  const { mission: m } = setup()
  m.reset(true)
  const [enemy, other] = m.enemies
  enemy.position.set(0, 104, 1400)
  enemy.age = 12
  let observation
  enemy.pilot.decide = (value) => {
    observation = value
    return { direction: [0, 0, -1], speed: 98, mode: 'regroup' }
  }
  const scan = () => {
    m.time += 0.2
    enemy.fly(1 / 90, m)
  }
  m.time = 10
  scan()
  assert.ok(observation.searching)
  assert.notDeepEqual(observation.target, m.player.position.toArray())
  assert.deepEqual(observation.targetVelocity, [0, 0, 0])
  m.attack(enemy)
  assert.ok(!m.combat.incoming)
  for (let i = 0; i < 9; i++) scan()
  assert.ok(enemy.patrol.contact && !other.patrol.contact)
  assert.deepEqual(observation.target, m.player.position.toArray())
  m.ground = (x, s) => s < -600 && s > -750 ? 250 : 0
  m.attack(enemy)
  assert.ok(!m.combat.incoming)
  scan()
  assert.ok(observation.searching)
  const search = observation.target
  m.player.position.x += 520
  scan()
  assert.deepEqual(observation.target, search)
  assert.deepEqual(observation.targetVelocity, [0, 0, 0])
  m.ground = () => 0
  for (let i = 0; i < 10; i++) scan()
  m.attack(enemy)
  assert.ok(m.combat.incoming)
  assert.ok(m.combat.rounds[0].position.distanceTo(m.player.position) > 1400)
})

test('the approaching jet fires from beyond the old radar limit', () => {
  const { mission: m } = setup()
  m.reset(true)
  m.update(5.1, input)
  const incoming = m.combat.rounds.find((r) => r.kind === 'hostile')
  assert.ok(incoming.position.distanceTo(m.player.position) > 600)
  assert.equal(incoming.target, m.player)
})

test('switching versions replaces every airframe and disposes the previous squadron', () => {
  const { mission: m, pilots } = setup()
  for (const modern of [true, false, true]) {
    const previous = [m.player, ...m.enemies]
    m.reset(modern)
    assert.ok(previous.every((p) => !p.mesh.parent))
    assert.equal(pilots.size, m.enemies.length)
    for (const p of [m.player, ...m.enemies]) {
      assert.equal(!!p.propeller, !modern)
      assert.equal(!!p.exhaust, modern)
      p.animateEngine(1)
      assert.ok(modern ? p.exhaust.scale.z > 0 : p.propeller.rotation.z !== 0)
    }
  }
})

test('a rear missile is drawn to the interceptor until impact, with no player damage', () => {
  const m = incoming()
  const [threat] = m.combat.rounds
  m.update(0.02, { ...input, intercept: true })
  assert.equal(threat.target.kind, 'interceptor')
  assert.equal(threat.target.target, threat)
  assert.ok(m.combat.incoming)
  m.update(0.6, input)
  assert.ok(!m.combat.incoming)
  assert.ok(m.reload.interceptor > 4)
  assert.equal(m.message, 'Missile intercepted')
  assert.equal(m.player.health, 100)
  m.reset()
  assert.ok(m.modern)
  assert.equal(m.reload.interceptor, 0)
  assert.ok(!m.combat.incoming)
})

test('a ridge stops a pursuing missile and the alert lasts until the final threat is gone', () => {
  const m = incoming()
  const [first] = m.combat.rounds
  m.enemies[0].position.z += 120
  m.combat.launch(m.enemies[0], m.player, 'hostile')
  assert.equal(m.combat.incomingCount, 2)
  m.ground = (x, s) => s < -98 && s > -112 ? 180 : 0
  for (let i = 0; i < 55; i++) m.combat.advance(1 / 90, m)
  assert.ok(!first.mesh.parent)
  assert.equal(m.combat.incomingCount, 1)
  assert.ok(m.combat.incoming)
  for (let i = 0; i < 60; i++) m.combat.advance(1 / 90, m)
  assert.ok(!m.combat.incoming)
  assert.equal(m.combat.incomingCount, 0)
  assert.equal(m.player.health, 100)
})

test('an unopposed missile can hit, and expired seekers and resets clear the alert', () => {
  const m = incoming()
  m.update(2.8, input)
  assert.equal(m.player.health, 60)
  assert.ok(!m.combat.incoming)
  m.combat.launch(m.enemies[0], m.player, 'hostile')
  m.combat.rounds.at(-1).ttl = 0.001
  m.update(0.02, input)
  assert.ok(!m.combat.incoming)
  m.combat.launch(m.enemies[0], m.player, 'hostile')
  m.reset()
  assert.ok(!m.combat.incoming)
})
