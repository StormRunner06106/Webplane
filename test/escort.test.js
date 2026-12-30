import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import mission from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { Valley } from '../src/world.js'
import { stripAt } from '../src/sites.js'
import { gearHeight } from '../src/plane.js'
import { controller } from '../src/pilot-worker.js'

const wasm = new WebAssembly.Module(readFileSync(new URL('../src/pilot.wasm', import.meta.url)))
const neutral = { turn: 0, pitch: 0, throttle: 0 }
const launch = { ...neutral, pitch: 1, throttle: 1 }

function sortie(friendly = 6, enemy = 6, modern = true) {
  const scene = new Scene()
  const map = new Valley(scene, config)
  return new Mission(
    scene,
    { ...mission, world: config },
    () => ({ decide: controller(wasm), dispose() {} }),
    map.floor,
    undefined,
    modern,
    map,
    false,
    { friendly, enemy },
  )
}

test('a disabled bomber falls before the loss screen timer runs', () => {
  const m = sortie(2, 1)
  const e = m.escort
  m.update(12, neutral)
  const bomber = e.bomber
  assert.ok(!bomber.grounded)
  e.hit(bomber, bomber.health)
  assert.equal(e.result.reason, 'Bomber lost')
  assert.ok(e.debris.falling && !e.debris.blast)
  e.aftermath(0.2)
  assert.equal(e.result.time, 0)
  for (let i = 0; i < 300 && e.debris.falling; i++) e.aftermath(0.05)
  assert.ok(!e.debris.falling && e.debris.blast)
  e.aftermath(0.5)
  assert.equal(e.result.time, 0.5)
  m.clear()
  assert.ok(!e.debris.parent)
})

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
  wing.position.copy(fighter.position).addScaledVector(fighter.forward, 345)
  wing.velocity.copy(fighter.forward).multiplyScalar(85)
  for (let i = 0; i < 6; i++) {
    m.time += 0.2
    e.scan(fighter)
    e.flyEnemy(fighter, 1 / 90)
  }
  assert.equal(fighter.target, wing)
  assert.equal(fighter.command.mode, 'attack')
  e.shoot(fighter)
  assert.equal(m.combat.rounds.at(-1).victim, wing)
  wing.position.x += 1000
  m.time += 0.2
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

test('both eras search, accelerate to intercept, fire and make a slower return turn', () => {
  for (const modern of [true, false]) {
    const m = sortie(2, 1, modern)
    const fighter = m.enemies[0]
    m.update(10, neutral)
    assert.equal(fighter.command.mode, 'patrol')
    assert.equal(fighter.patrol.contact, false)
    const cruise = fighter.speed
    let fastest = cruise,
      slowest = Infinity,
      fired = false,
      extended = false
    while (m.time < 39) {
      m.update(0.1, neutral)
      if (!fired) fastest = Math.max(fastest, fighter.speed)
      fired ||= m.combat.rounds.some((shot) => shot.victim === m.escort.bomber)
      extended ||= fired && fighter.command.mode === 'extend'
      if (extended) slowest = Math.min(slowest, fighter.speed)
    }
    assert.ok(fastest > cruise + 12)
    assert.ok(fired && extended && slowest < fastest - 15)
  }
})

// Keep both aircraft alive to measure repeated counterattacks in isolation.
for (const modern of [false, true]) {
  for (const ambush of [false, true]) {
    const scenario = ambush ? 'a surprise hit from behind' : 'a head-on pass'
    test(`${modern ? 'jet' : 'propeller'} turns back after ${scenario} and stays in the duel`, () => {
      const m = sortie(2, 1, modern)
      m.ground = () => 0
      const e = m.escort,
        p = m.enemies[0],
        a = m.player
      m.time = 12
      p.launchAt = p.nextScan = p.nextDecision = 0
      function place(plane, z, yaw) {
        plane.grounded = plane.waiting = plane.climbing = plane.gear.visible = false
        plane.position.set(0, 240, z)
        plane.yaw = yaw
        plane.pitch = plane.bank = plane.pitchRate = plane.yawRate = 0
        plane.attitude.setFromAxisAngle(new Vector3(0, 1, 0), yaw)
        plane.speed = plane.throttle = modern ? 100 : 68
        plane.sync()
      }
      place(p, -1200, ambush ? 0 : Math.PI)
      place(a, ambush ? -1000 : -830, 0)
      if (ambush) e.hit(p, 5, true)
      const shots = []
      for (let i = 0; i < 40 * 90; i++) {
        m.time += 1 / 90
        a.position.addScaledVector(a.velocity, 1 / 90)
        if (m.time >= p.nextScan) e.scan(p)
        e.flyEnemy(p, 1 / 90)
        e.shoot(p)
        for (const shot of m.combat.rounds) {
          if (shot.victim === a) {
            assert.ok(p.patrol.contact && p.command.fire)
            shots.push(i / 90)
          }
        }
        m.combat.clear()
        assert.ok(p.position.distanceTo(a.position) > 14)
      }
      assert.ok(shots[0] < 12 && shots.at(-1) > 35)
      assert.equal(p.target, a)
      m.ground = () => 400
      m.time += 1
      e.scan(p)
      e.shoot(p)
      assert.equal(p.target, a)
      assert.equal(p.patrol.contact, false)
      assert.equal(m.combat.rounds.length, 0)
      a.health = 0
      m.time += 0.25
      e.scan(p)
      assert.notEqual(p.target, a)
      m.clear()
    })
  }
}

test('a closing missile provokes only its current target, without exposing an unseen attacker', () => {
  const m = sortie(2, 2)
  m.update(9, neutral)
  const [fighter, other] = m.enemies
  m.combat.launch(m.player, fighter, 'missile')
  const shot = m.combat.rounds.at(-1)
  shot.position.copy(other.position).addScaledVector(other.forward, -480)
  shot.velocity.copy(other.forward).multiplyScalar(shot.speed)
  shot.mesh.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), other.forward)
  shot.target = other
  m.update(0.2, neutral)
  assert.equal(other.command.mode, 'evade')
  assert.equal(other.patrol.contact, false)
  assert.equal(fighter.command.mode, 'patrol')
  assert.ok(!other.command.fire)
  m.escort.hit(fighter, 10, true)
  m.update(0.2, neutral)
  assert.equal(fighter.command.mode, 'evade')
})

test('a covering jet can launch from range while its leader stays on the bomber', () => {
  const m = sortie(3, 2)
  while (!m.combat.incoming && m.time < 35) m.update(0.1, m.player.grounded ? launch : neutral)
  const shot = m.combat.nearestThreat(m.player)
  assert.ok(shot && shot.position.distanceTo(m.player.position) > 800)
  assert.equal(m.enemies[0].target, m.escort.bomber)
  assert.equal(m.enemies[1].target, m.player)
})

test('a flight shares only observed bomber positions and each fighter still needs its own sighting', () => {
  const m = sortie(2, 5)
  m.update(12, neutral)
  const [lead, wing, , , next] = m.enemies
  const { bomber } = m.escort
  assert.equal(lead.flight, wing.flight)
  assert.notEqual(lead.flight, next.flight)
  bomber.position.copy(lead.position).addScaledVector(lead.forward, 720)
  for (let i = 0; i < 6; i++) {
    m.time += 0.2
    m.escort.scan(lead)
  }
  assert.ok(lead.patrol.contact && !wing.patrol.contact)
  const point = wing.flight.goal(wing, m.time).clone()
  assert.ok(point.distanceTo(bomber.position) < 250)
  assert.equal(next.flight.lastSeen, -Infinity)
  bomber.position.x += 900
  assert.deepEqual(wing.flight.goal(wing, m.time), point)
  m.escort.flyEnemy(wing, 1 / 90)
  assert.equal(wing.command.mode, 'patrol')
  assert.ok(!wing.command.fire)
  assert.deepEqual(wing.flight.goal(wing, m.time + 7), wing.patrol.route[0])
})

test('wingmen split nearby escorts and release assignments on destruction', () => {
  const m = sortie(4, 2)
  m.update(10, neutral)
  const [lead, wing] = m.enemies
  const [, left, right] = m.escort.friends
  wing.position.copy(lead.position).addScaledVector(lead.forward, -45)
  left.position.copy(lead.position).addScaledVector(lead.forward, 250)
  right.position.copy(lead.position).addScaledVector(lead.forward, 310)
  m.time += 0.2
  m.escort.scan(lead)
  m.escort.scan(wing)
  assert.equal(lead.target, left)
  assert.equal(wing.target, right)
  m.escort.hit(lead, lead.health)
  assert.deepEqual([...wing.flight.members], [wing])
})

test('a heavily damaged fighter breaks off, trades excess speed for height and rejoins', () => {
  const m = sortie(2, 2)
  m.update(9, neutral)
  const [fast, slow] = m.enemies
  for (const p of [fast, slow]) {
    p.position.y = 155
    p.speed = p === fast ? 140 : 65
    p.sync()
    m.escort.hit(p, 70)
  }
  assert.ok(fast.rejoin.y > slow.rejoin.y + 50)
  m.update(2, neutral)
  assert.ok(fast.recoverUntil > m.time && !fast.command.fire)
  assert.equal(fast.flight.goal(fast, m.time), fast.rejoin)
  m.update(4, neutral)
  assert.ok(fast.recoverUntil < m.time)
  assert.notEqual(fast.flight.goal(fast, m.time), fast.rejoin)
  assert.equal(fast.health, 30)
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
    const runwayMarks = e.scars.filter(
      (mark) => stripAt(m.world.config, mark.position.x, -mark.position.z) === e.field,
    )
    assert.equal(runwayMarks.length, 3)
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
