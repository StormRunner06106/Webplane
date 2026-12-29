import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import mission from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { Valley } from '../src/world.js'
import { stripAt } from '../src/sites.js'
import { gearHeight } from '../src/plane.js'

const neutral = { turn: 0, pitch: 0, throttle: 0 }
const launch = { ...neutral, pitch: 1, throttle: 1 }

function sortie(friendly = 6, enemy = 6, modern = true) {
  const scene = new Scene()
  const map = new Valley(scene, config)
  return new Mission(
    scene,
    { ...mission, world: config },
    null,
    map.floor,
    undefined,
    modern,
    map,
    false,
    { friendly, enemy },
  )
}

test('both forces use a single launch queue per side and the pilot is last', () => {
  const m = sortie(56, 42)
  const e = m.escort
  assert.equal(e.friends.length + 1, 30)
  assert.equal(m.enemies.length, 30)
  assert.ok(e.friends.every((p) => p.grounded && p.strip === config.carrier))
  assert.ok(m.enemies.every((p) => p.grounded && p.strip === e.field))
  m.update(2.5, launch)
  assert.ok(!e.bomber.grounded && !m.enemies[0].grounded && m.enemies.at(-1).grounded)
  assert.equal(m.player.speed, 0)
  while (!e.cleared && m.time < 24) {
    assert.equal(m.player.speed, 0)
    m.update(0.1, launch)
  }
  assert.ok(e.cleared && e.friends.every((p) => !p.grounded))
  m.update(2.5, launch)
  assert.ok(!m.player.grounded)
  assert.ok(m.enemies.every((p) => !p.grounded))
  m.reset(false, true)
  assert.ok(!m.world.config.airfields.single && !m.enemies.length && !e.bomber.mesh.parent)
})

test('an escort draws fire from the bomber until it breaks contact', () => {
  const m = sortie(3, 1)
  m.update(10, neutral)
  const e = m.escort,
    fighter = m.enemies[0],
    wing = e.friends[1]
  e.scan(fighter)
  assert.equal(fighter.target, e.bomber)
  wing.position.copy(fighter.position).addScaledVector(fighter.forward, 220)
  e.scan(fighter)
  assert.equal(fighter.target, wing)
  e.shoot(fighter)
  assert.equal(m.combat.rounds.at(-1).victim, wing)
  wing.position.x += 1000
  e.scan(fighter)
  assert.equal(fighter.target, e.bomber)
  fighter.position.copy(e.bomber.position).addScaledVector(e.bomber.forward, -220)
  e.scan(e.bomber)
  e.shoot(e.bomber)
  assert.equal(m.combat.rounds.at(-1).victim, fighter)
  e.hit(e.bomber, e.bomber.health)
  assert.equal(e.result.reason, 'Bomber lost')
  assert.ok(!e.result.won)
})

test('three physical bombing runs destroy the runway and end the mission in either era', () => {
  for (const modern of [true, false]) {
    const m = sortie(2, 1, modern)
    const e = m.escort
    m.update(80, neutral)
    assert.equal(e.hits, 1)
    m.update(35, neutral)
    assert.equal(e.hits, 2)
    m.update(60, neutral)
    assert.equal(e.hits, 3)
    assert.ok(e.result.won && e.carrierHealth > 0 && e.bomber.health > 0)
    assert.equal(e.scars.length, 3)
    m.clear()
    assert.ok(e.scars.every((s) => !s.parent))
  }
})

test('an unopposed strike pilot makes repeated attacks on the carrier', () => {
  const m = sortie(2, 3)
  const e = m.escort
  for (const p of [...m.enemies].slice(0, 2)) e.hit(p, 100)
  m.update(48, neutral)
  assert.ok(e.carrierHealth > 0 && e.carrierHealth < e.rules.carrierHealth)
  m.update(80, neutral)
  assert.equal(e.result.reason, 'Carrier destroyed')
  assert.ok(!e.result.won && e.bomber.health > 0)
  const deckMarks = e.scars.filter(
    (mark) => stripAt(m.world.config, mark.position.x, -mark.position.z) === e.carrier,
  )
  assert.equal(deckMarks.length, 4)
  for (const mark of deckMarks) {
    assert.ok(Math.abs(mark.position.x - e.carrier.x) + mark.scale.x <= e.carrier.width / 2)
    assert.ok(Math.abs(mark.position.z + e.carrier.s) + mark.scale.z <= e.carrier.length / 2)
  }
})

test('one land strip, three batteries, a broad plain, farms, houses and factory buildings', () => {
  const m = sortie()
  const { world: w, escort: e } = m
  const cfg = w.config
  const { x, s, width, length, height } = e.field
  assert.equal(stripAt(cfg, x, s), e.field)
  assert.equal(stripAt(cfg, x, s + cfg.airfields.interval), null)
  assert.equal(stripAt(cfg, x + cfg.valleySpacing, s), null)
  for (let offset = -length / 2; offset <= length / 2; offset += 5) {
    for (const dx of [-width / 2, 0, width / 2]) assert.ok(w.terrain(x + dx, s + offset) < height)
  }
  assert.ok(w.terrain(800, 1750) < 50)
  w.stream(2550, 0, 70)
  const objects = [...w.sections.values()].flatMap((c) => c.mesh.userData.solids.map((b) => b.name))
  for (const name of ['House', 'Barn', 'Silo', 'Smokestack']) assert.ok(objects.includes(name), name)
  m.update(8, neutral)
  assert.equal(m.defenses.active.length, 3)
  m.player.grounded = false
  m.player.position.set(0, height + 95, -s)
  m.defenses.update(m)
  assert.ok(m.defenses.active.every((g) => g.tracking))
  m.player.position.y = height + 200
  m.defenses.update(m)
  assert.ok(m.defenses.active.every((g) => !g.tracking))
})

test('a controlled landing succeeds on the defended runway from either direction', () => {
  for (const side of [-1, 1]) {
    const m = sortie(2, 1)
    m.update(6, neutral)
    const p = m.player,
      strip = m.escort.field
    p.grounded = false
    p.attitude.setFromAxisAngle(new Vector3(0, 1, 0), side === 1 ? 0 : Math.PI)
    p.position.set(strip.x, strip.height + gearHeight + 0.2, -strip.s + side * 100)
    p.throttle = p.speed = 40
    p.sync()
    m.update(2, neutral)
    assert.ok(p.landed && p.health && p.grounded)
    assert.equal(p.strip, strip)
  }
})
