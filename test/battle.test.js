import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Battle, matchResult } from '../src/battle.js'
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
  assert.equal(match.winner, null)
  assert.equal(match.waitingFor, 'B')
})

test('two survivors, an eliminated host and an entire team respawning cannot end a match', () => {
  for (const eliminated of ['A', 'B']) {
    const { match } = duel()
    for (const [id, team] of [
      ['3', 'A'],
      ['4', 'B'],
      ['5', 'A'],
      ['6', 'B'],
    ])
      assert.equal(match.join(id, 'Pilot' + id, team), null)
    const side = [...match.pilots.values()].filter((p) => p.team === eliminated)
    const [first, second, last] = side
    const opposing = eliminated === 'A' ? 'B' : 'A'
    const enemy = [...match.pilots.values()].find((p) => p.team === opposing)
    match.update(6)
    function loseLife(pilots) {
      for (const p of pilots) {
        const before = p.lives
        match.damage(enemy.id, p.id, 100)
        match.down(p.id, 'Terrain')
        assert.equal(p.lives, before - 1)
      }
      match.update(0.02)
    }
    for (let i = 0; i < 3; i++) {
      loseLife([first])
      match.update(25.1)
    }
    assert.equal(first.lives, 0)
    assert.equal(match.winner, null)
    assert.equal(match.running, true)
    assert.deepEqual([second.lives, last.lives], [3, 3])
    for (let i = 0; i < 2; i++) {
      loseLife([second, last])
      const state = match.snapshot()
      assert.equal(state.winner, null)
      assert.equal(matchResult(state.pilots, state.departed), null)
      assert.ok(side.every((p) => !p.sortie.player.health))
      assert.equal(match.running, true)
      match.update(25.1)
    }
    loseLife([second])
    assert.equal(match.winner, null)
    assert.equal(last.lives, 1)
    const before = match.time
    loseLife([last])
    const result = match.snapshot()
    assert.equal(result.winner, opposing)
    assert.equal(matchResult(result.pilots, result.departed), opposing)
    assert.ok(side.every((p) => p.deaths === 3 && p.lives === 0))
    assert.equal(enemy.kills, 9)
    assert.ok(Math.abs(match.time - before - 1 / 90) < 1e-8)
    match.update(100)
    assert.deepEqual(match.snapshot(), result)
  }
})

test('both final losses in the same simulation step yield one draw', () => {
  const { match, a, b } = duel()
  for (let i = 0; i < 3; i++) {
    match.down(a.id, 'Sea')
    match.down(b.id, 'Sea')
    match.update(21)
    assert.equal(match.winner, i === 2 ? 'Draw' : null)
  }
})

test('an inconsistent final frame cannot override a live pilot or a respawn', () => {
  const out = { team: 'B', lives: 0, deaths: 3, hp: 0, wait: 0 }
  const survivor = { team: 'A', lives: 2, deaths: 1, hp: 100, wait: 0 }
  assert.equal(matchResult([survivor]), null)
  assert.equal(matchResult([survivor, out]), 'A')
  for (const change of [{ hp: 1 }, { wait: 20 }, { deaths: 2 }, { lives: 1, deaths: 2 }]) {
    assert.equal(matchResult([survivor, out, { ...out, ...change }]), null)
  }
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
    assert.equal(
      death.reason,
      { gun: 'Shot down', missile: 'Missile impact', bomb: 'Bomb blast' }[kind],
    )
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

test('leaving and rejoining preserves lives, HP and kill credit without a false win', () => {
  const { match } = duel()
  match.join('3', 'Wing', 'B')
  match.update(6)
  match.damage('2', '1', 40)
  match.remove('2')
  assert.equal(match.winner, null)
  assert.ok(match.join('4', 'falcon', 'A'))
  match.down('1', 'Terrain')
  match.remove('3')
  assert.equal(match.winner, null)
  assert.equal(match.waitingFor, 'B')
  assert.deepEqual(match.snapshot().departed[0], {
    name: 'Falcon',
    team: 'B',
    kills: 1,
    deaths: 0,
    lives: 3,
    left: true,
  })
  const waiting = match.snapshot()
  match.update(100)
  assert.deepEqual(match.snapshot(), waiting)
  assert.equal(match.join('4', 'falcon', 'B'), null)
  assert.equal(match.waitingFor, null)
  const falcon = match.pilots.get('4')
  assert.equal(falcon.kills, 1)
  assert.equal(falcon.sortie.player.id, '4')
  match.update(21)
  match.damage('1', '4', 42)
  match.remove('4')
  assert.equal(match.join('5', 'Falcon', 'B'), null)
  assert.equal(match.pilots.get('5').sortie.player.health, 58)
})

test('a reserved pilot cannot be claimed by name or reset with a new callsign', () => {
  const { match } = duel()
  assert.equal(match.join('3', 'Wing', 'A', 'original'), null)
  match.down('3', 'Sea')
  match.remove('3')
  assert.ok(match.join('4', 'Wing', 'A', 'different'))
  assert.ok(match.join('4', 'NewName', 'A', 'original'))
  assert.ok(!JSON.stringify(match.snapshot()).includes('original'))
  match.update(21)
  assert.equal(match.join('4', 'Wing', 'A', 'original'), null)
  const p = match.pilots.get('4')
  assert.equal(p.lives, 2)
  assert.equal(p.respawn, 0)
  assert.equal(p.sortie.player.health, 100)
})

test('a dropped connection during the last teammate’s countdown holds the remaining hearts', () => {
  const { match, b } = duel()
  match.join('3', 'Wing', 'B')
  match.join('4', 'Ally', 'A')
  match.update(6)
  for (let i = 0; i < 3; i++) {
    match.down('3', 'Terrain')
    match.update(21)
  }
  match.down(b.id, 'Sea')
  match.update(4)
  const wait = match.snapshot().pilots.find((p) => p.id === b.id).wait
  match.remove(b.id)
  assert.equal(match.winner, null)
  assert.equal(match.waitingFor, 'B')
  assert.equal(match.snapshot().departed[0].lives, 2)
  match.update(50)
  assert.equal(match.join('5', b.name, b.team), null)
  assert.equal(match.snapshot().pilots.find((p) => p.id === '5').wait, wait)
  assert.equal(b.lives, 2)
  match.update(21)
  match.down('5', 'Sea')
  match.update(21)
  assert.equal(match.winner, null)
  match.down('5', 'Sea')
  match.update(0.02)
  assert.equal(match.winner, 'A')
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
