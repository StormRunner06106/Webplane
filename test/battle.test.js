import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Battle } from '../src/battle.js'
import { Valley } from '../src/world.js'
import { gearHeight } from '../src/plane.js'

function duel(modern = true) {
  const world = new Valley(new Scene(), config)
  const match = new Battle({ ...definition, world: config }, world, modern)
  assert.equal(match.join('1', 'SkyHunter', 'A'), null)
  match.update(3)
  assert.equal(match.time, 0)
  assert.equal(match.join('2', 'skyhunter', 'B'), 'Callsign taken')
  assert.equal(match.join('2', 'Falcon', 'B'), null)
  const [a, b] = match.pilots.values()
  return { world, match, a, b }
}

test('opposite bases, real weapon hits, three lives, frozen countdown and final score', () => {
  const { match, a, b, world } = duel()
  const carrier = world.config.carrier
  const base = world.config.airfields.locations[0]
  assert.equal(a.sortie.player.strip, carrier)
  assert.equal(b.sortie.player.strip, base)
  assert.ok(b.sortie.player.forward.z > 0.99 && a.sortie.player.forward.z < -0.99)
  for (let i = 0; i < 260 && !b.respawn; i++) {
    for (const p of [a, b])
      match.controls(
        p.id,
        p.sortie.player.grounded ? { pitch: 1, throttle: 1 } : { fire: p === a, gun: p === a },
      )
    match.update(0.1)
  }
  assert.equal(a.kills, 1)
  assert.equal(b.lives, 2)
  assert.equal(match.winner, null)
  const delay = b.respawn - match.time
  assert.ok(delay > 19.8 && delay <= 20)
  match.setPaused(true)
  const still = match.snapshot()
  match.update(100)
  assert.deepEqual(match.snapshot(), still)
  match.setPaused(false)
  match.update(delay - 0.02)
  assert.equal(b.sortie.player.health, 0)
  match.update(0.04)
  assert.equal(b.sortie.player.health, 100)
  assert.equal(b.sortie.player.strip, base)
  assert.equal(b.sortie.player.speed, 0)
  match.damage('1', '2', 100)
  assert.equal(b.lives, 2)
  match.update(5.1)
  match.damage('1', '2', 100)
  match.down('2', 'Terrain')
  assert.equal(b.lives, 1)
  assert.equal(a.kills, 2)
  match.update(25.2)
  match.damage('1', '2', 100)
  match.update(1)
  assert.equal(match.winner, 'A')
  assert.equal(a.kills, 3)
  assert.equal(b.lives, 0)
  assert.equal(b.respawn, 0)
  assert.ok(match.join('3', 'Late', 'B'))
})

test('a surviving wingman keeps a team in play and friendly hits are ignored', () => {
  const { match, a, b } = duel(false)
  assert.equal(match.join('3', 'Wing', 'B'), null)
  match.update(6)
  match.damage('3', '2', 100)
  assert.equal(b.sortie.player.health, 100)
  b.lives = 1
  match.down('2', 'Sea')
  match.update(21)
  assert.equal(match.winner, null)
  assert.equal(a.kills, 0)
  assert.equal(b.sortie.player.health, 0)
  match.remove('3')
  assert.equal(match.winner, 'A')
})

test('the final weapon determines the death view and kills count before the wreck lands', () => {
  for (const kind of ['gun', 'missile', 'bomb']) {
    const { match, a, b } = duel()
    match.update(6)
    const p = b.sortie.player
    p.grounded = false
    p.position.y = 350
    p.speed = 95
    p.sync()
    match.damage(a.id, b.id, 90, kind === 'gun' ? 'missile' : 'gun')
    match.damage(a.id, b.id, 10, kind)
    const death = match.snapshot().pilots[1]
    assert.equal(death.reason, { gun: 'Shot down', missile: 'Missile impact', bomb: 'Bomb blast' }[kind])
    assert.equal(death.hp, 0)
    assert.equal(death.wait, 20)
    assert.equal(a.kills, 1)
    match.controls(b.id, { pitch: 1, throttle: 1, fire: true })
    match.update(1)
    assert.deepEqual(match.snapshot().pilots[1].pos, death.pos)
    assert.equal(b.sortie.combat.rounds.length, 0)
    assert.equal(a.kills, 1)
  }
})

test('repair requires a controlled touchdown and slow roll on the central field', () => {
  const { world, match, a } = duel()
  const strip = world.config.airfields.locations[1]
  const p = a.sortie.player
  p.grounded = false
  p.position.set(strip.x, strip.height + gearHeight + 0.1, -strip.s + 120)
  p.throttle = p.speed = 41
  p.health = 45
  p.sync()
  match.update(2)
  assert.ok(p.landed && p.grounded && p.strip.repair)
  assert.equal(p.health, 45)
  match.update(5)
  assert.ok(p.health > 45 && p.health <= 100)
  match.update(4)
  assert.equal(p.health, 100)
})

test('leaving never restores three lives or erases a pilot from the final standings', () => {
  const { match } = duel()
  match.join('3', 'Wing', 'B')
  match.update(6)
  match.damage('2', '1', 40)
  match.remove('2')
  assert.equal(match.winner, null)
  assert.ok(match.join('4', 'falcon', 'B'))
  match.down('1', 'Terrain')
  match.remove('3')
  assert.equal(match.winner, 'A')
  assert.deepEqual(match.snapshot().departed[0], {
    name: 'Falcon',
    team: 'B',
    kills: 1,
    deaths: 0,
    lives: 0,
    left: true,
  })
})

test('a bomb creates a short-lived surface impact for both clients', () => {
  const { match, a } = duel()
  const p = a.sortie.player
  p.grounded = false
  p.position.set(0, 80, -1100)
  p.speed = p.throttle = 90
  p.sync()
  match.controls('1', { bomb: true })
  for (let i = 0; i < 60 && !match.impacts.length; i++) match.update(0.1)
  const [hit] = match.snapshot().impacts
  assert.ok(hit.heavy)
  assert.match(hit.key, /^1\//)
  assert.ok(hit.point.every(Number.isFinite))
  match.update(0.4)
  assert.deepEqual(match.snapshot().impacts, [])
})

test('arch and cave have flyable centers and lethal walls, including outside streamed sections', () => {
  for (const pass of config.arena.passes) {
    const { world, match, a } = duel(false)
    const p = a.sortie.player
    p.grounded = false
    p.position.set(pass.x, pass.height + 8, -pass.s + pass.length / 2 + 20)
    p.speed = p.throttle = 90
    p.sync()
    match.update((pass.length + 40) / 90)
    assert.equal(a.lives, 3)
    assert.ok(-p.position.z > pass.s + pass.length / 2)
    world.stream(pass.s, pass.x, 40)
    p.position.set(pass.x + pass.radius - 4, pass.height + 8, -pass.s)
    match.update(0.05)
    assert.equal(a.reason, pass.name)
    assert.equal(a.lives, 2)
  }
})
