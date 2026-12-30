import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { AircraftContacts } from '../src/aircraft-contacts.js'
import { Battle } from '../src/battle.js'
import { Mission } from '../src/mission.js'
import { Replica } from '../src/replica.js'
import { Valley } from '../src/world.js'

const step = 1 / 90
const neutral = { pitch: 0, turn: 0, throttle: 0 }
const pilot = () => ({ dispose() {} })

function place(plane, x, y, z, yaw = 0) {
  plane.grounded = plane.waiting = plane.climbing = plane.gear.visible = plane.shade.visible = false
  plane.mesh.visible = true
  plane.position.set(x, y, z)
  plane.attitude.setFromAxisAngle(new Vector3(0, 1, 0), yaw)
  plane.yaw = yaw
  plane.pitch = 0
  plane.bank = 0
  plane.speed = plane.throttle = 100
  plane.sync()
}

for (const jet of [false, true]) {
  const era = jet ? 'jet' : 'propeller'
  test(era + ' wing clips, banking, high-speed crossings and close passes', () => {
    const m = new Mission(new Scene(), definition, pilot, () => 0, undefined, jet)
    const a = m.player,
      b = m.enemies[0]
    const contacts = new AircraftContacts()
    function testPass(dy = 0) {
      contacts.track(a)
      contacts.track(b)
      b.position.y += dy
      return contacts.detect()
    }
    place(a, 0, 100, 0)
    place(b, 11, 100, 0)
    assert.equal(testPass().length, 1)
    b.position.x = 12
    assert.equal(testPass().length, 0)
    b.position.x = 11
    b.position.y = 101
    assert.equal(testPass().length, 0)
    const [hit] = testPass(-2)
    assert.ok(hit.time > 0 && hit.time < 1)
    assert.ok(hit.point.x > 5 && hit.point.x < 6)
    assert.equal(testPass().length, 0)
    place(b, 11, 100, 0)
    b.bank = Math.PI / 2
    b.sync()
    assert.equal(testPass().length, 0)
    place(b, 0, 105, 0)
    b.bank = Math.PI / 2
    b.sync()
    assert.equal(testPass().length, 1)
    b.waiting = true
    assert.equal(testPass().length, 0)
    b.waiting = false
    b.health = 0
    assert.equal(testPass().length, 0)
  })

  test(era + ' head-on impact destroys both aircraft immediately in waves', () => {
    const sounds = []
    const m = new Mission(
      new Scene(),
      definition,
      pilot,
      () => 0,
      (s) => sounds.push(s),
      jet,
    )
    const a = m.player,
      b = m.enemies[0]
    place(a, 0, 155, 0)
    place(b, 0, 155, jet ? -14 : -9, Math.PI)
    a.protection = 10
    for (const enemy of m.enemies) {
      enemy.nextScan = 100
      enemy.command = { direction: enemy.forward.toArray(), speed: enemy.speed }
    }
    m.update(step, neutral)
    assert.equal(a.health, 0)
    assert.equal(b.health, 0)
    assert.equal(m.crashDescription, 'Aircraft collision')
    assert.ok(!m.enemies.includes(b) && !b.mesh.parent)
    assert.ok(m.wreckage.blast && !m.wreckage.falling)
    assert.ok(m.wreckage.parts.some((p) => p.mesh.material === a.mesh.material))
    assert.ok(m.wreckage.parts.some((p) => p.mesh.material === b.mesh.material))
    assert.ok(Math.abs(m.wreckage.position.z + (jet ? 7 : 4.5)) < 0.15)
    m.update(1, neutral)
    assert.deepEqual(sounds, ['boom'])
  })
}

test('a bomber wing strike ends escort at the shared blast and removes both pilots', () => {
  const scene = new Scene(),
    world = new Valley(scene, config)
  const m = new Mission(
    scene,
    { ...definition, world: config },
    pilot,
    world.floor,
    undefined,
    true,
    world,
    false,
    { friendly: 2, enemy: 1 },
  )
  const bomber = m.escort.bomber,
    attacker = m.enemies[0]
  place(bomber, 0, 150, -900)
  place(attacker, 13, 150, -898)
  m.contacts.track(bomber)
  m.contacts.track(attacker)
  m.resolveContacts()
  assert.equal(m.escort.result.reason, 'Bomber lost')
  assert.equal(m.escort.friends.length + m.enemies.length, 0)
  assert.equal(bomber.health + attacker.health, 0)
  assert.ok(m.escort.debris.blast && !m.escort.debris.falling)
  assert.ok(m.escort.debris.position.x > 7)
  assert.equal(m.kills, 0)
  assert.ok(m.player.health > 0)
})

test('only confirmed gun hits leave marks on the replica and respawn clears them', () => {
  const world = new Valley(new Scene(), config)
  const rules = { ...definition, world: config }
  const match = new Battle(rules, world, true)
  match.join('a', 'Alpha', 'A')
  match.join('b', 'Bravo', 'B')
  const b = match.pilots.get('b')
  const plane = b.sortie.player
  const view = new Replica(
    new Mission(new Scene(), rules, null, world.floor, undefined, true, world, false, { arena: true }),
    'b',
  )
  const shot = {
    kind: 'gun',
    mesh: { position: plane.position.clone().add(new Vector3(2, 2, 0)) },
    velocity: new Vector3(0, -260, 0),
  }
  match.damage('a', 'b', 5, 'gun', shot)
  assert.equal(plane.gunHits, undefined)
  match.time = 6
  match.damage('a', 'b', 5, 'gun', shot)
  const snapshot = () => view.apply(JSON.parse(JSON.stringify(match.snapshot())))
  snapshot()
  view.animate(0)
  assert.deepEqual(view.m.player.gunHits, plane.gunHits)
  assert.equal(view.m.player.damage.scars.count, 1)
  match.down('b', 'Test')
  match.spawn(b)
  snapshot()
  view.animate(0)
  assert.equal(view.m.player.gunHits, undefined)
  assert.ok(!view.m.player.damage)
})

test('multiplayer collisions cost one heart each and both cockpits see the same explosion', () => {
  const scene = new Scene(),
    world = new Valley(scene, config)
  const rules = { ...definition, world: config }
  const match = new Battle(rules, world, true)
  match.join('a', 'Alpha', 'A')
  match.join('b', 'Bravo', 'B')
  const [a, b] = match.pilots.values()
  const views = [a, b].map(({ id }) => {
    const m = new Mission(new Scene(), rules, null, world.floor, undefined, true, world, false, {
      arena: true,
    })
    return new Replica(m, id)
  })
  for (let n = 2; n >= 0; n--) {
    place(a.sortie.player, 0, 185, -900)
    place(b.sortie.player, 0, 185, -914, Math.PI)
    for (const view of views) view.apply(match.snapshot())
    match.update(step)
    const state = match.snapshot()
    assert.deepEqual(state.pilots[0].pos, state.pilots[1].pos)
    for (const p of state.pilots) {
      assert.equal(p.lives, n)
      assert.equal(p.hp, 0)
      assert.equal(p.kills, 0)
      assert.equal(p.wait, n ? 20 : 0)
      assert.equal(p.reason, 'Aircraft collision')
    }
    for (const view of views) {
      view.apply(state)
      const wreck = view.m.wreckage
      assert.ok(wreck.blast && !wreck.falling)
      assert.deepEqual(wreck.position.toArray(), state.pilots[0].pos)
      view.apply(state)
      assert.equal(view.m.wreckage, wreck)
    }
    assert.equal(match.winner, n ? null : 'Draw')
    if (n) match.update(20.1)
  }
})

test('friendly collisions are fatal and a surviving teammate keeps the match open', () => {
  const world = new Valley(new Scene(), config)
  const match = new Battle({ ...definition, world: config }, world, false)
  match.join('a', 'Alpha', 'A')
  match.join('b', 'Bravo', 'A')
  match.join('c', 'Charlie', 'A')
  match.join('d', 'Delta', 'B')
  const [a, b, c] = match.pilots.values()
  a.lives = b.lives = 1
  place(a.sortie.player, 0, 120, -700)
  place(b.sortie.player, 10, 120, -700)
  match.update(0.1)
  assert.equal(a.lives + b.lives, 0)
  assert.equal(c.lives, 3)
  assert.equal(match.winner, null)
})
