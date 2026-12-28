import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import base from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { bombAim } from '../src/combat.js'
import { Valley } from '../src/world.js'

const neutral = { turn: 0, pitch: 0, throttle: 0 }
const drop = { ...neutral, bomb: true }

// Keep the airfield defenses active in isolation from the airborne pilots.
function pass(modern, altitude, s = 2740, practice = false) {
  const scene = new Scene()
  const world = new Valley(scene, config)
  const rules = { ...base, world: config, waves: { ...base.waves, initialCount: 0 } }
  world.stream(s, 0, altitude)
  const m = new Mission(scene, rules, null, world.floor, undefined, modern, world, practice)
  const p = m.player
  p.grounded = p.gear.visible = p.shade.visible = false
  p.position.set(0, altitude, -s)
  p.speed = p.throttle = 100
  p.sync(0.052)
  return m
}

test('airfield fires a burst on a low pass and ignores aircraft above the local ceiling', () => {
  const low = pass(true, 95)
  low.update(2, neutral)
  assert.equal(low.combat.rounds.length, 5)
  assert.ok(low.combat.rounds.every((shot) => shot.hostile && shot.kind === 'gun'))
  assert.equal(low.combat.incoming, false)
  low.update(1, neutral)
  assert.equal(low.player.health, 100 - low.rules.enemyGunDamage)

  const high = pass(true, 175)
  high.update(3, neutral)
  assert.ok(high.defenses.active.length)
  assert.equal(high.combat.nextId, 0)
  assert.equal(high.player.health, 100)
})

test('rounds already in flight expire at the ceiling even within the aircraft collision radius', () => {
  const m = pass(false, 167)
  const start = m.player.position.clone().setY(25)
  m.combat.fireGroundGun(start, m.player.position, 167)
  for (let i = 0; i < 65; i++) m.combat.advance(1 / 90, m)
  assert.equal(m.combat.rounds.length, 0)
  assert.equal(m.player.health, 100)
})

for (const modern of [false, true]) {
  const mode = modern ? 'Modern' : 'Classic'
  test(
    mode + ' bomb follows the sight, reloads and permanently disables the gun for this flight',
    () => {
      const m = pass(modern, 95, 3060)
      const aim = new Vector3()
      assert.ok(bombAim(m, aim))
      m.update(0.1, drop)
      const bomb = m.combat.lastBomb
      const gun = m.defenses.active.find((g) => g.position.distanceTo(aim) < m.rules.bombRadius)
      assert.ok(gun && gun.health > 0)
      assert.ok(bomb.velocity.y < -32)
      assert.equal(bomb.velocity.z, -100)
      m.update(1, drop)
      assert.equal(m.combat.rounds.filter((r) => r.kind === 'bomb').length, 1)
      m.update(0.9, neutral)
      assert.ok(bomb.ttl <= 0, 'a drop from 78 m should hit within two seconds')
      assert.ok(aim.distanceTo(bomb.position) < 2)
      assert.ok(m.reload.bomb > 0)
      assert.equal(gun.health, 0)
      assert.equal(gun.mount.visible, false)
      assert.equal(m.score, m.rules.airfieldGun.points)
      assert.equal(m.kills, 0)
      assert.equal(m.combat.lastBomb, bomb)
      m.update(2.1, neutral)
      assert.equal(m.reload.bomb, 0)
      assert.equal(m.combat.lastBomb, null)
      m.player.position.z = 0
      m.defenses.stream(m)
      assert.equal(gun.base.parent, null)
      m.player.position.z = -3250
      m.defenses.stream(m)
      assert.equal(m.defenses.active.find((g) => g.key === gun.key).health, 0)
      m.reset()
      m.update(0.1, drop)
      assert.equal(m.combat.lastBomb, null, 'cannot release while parked')
      assert.equal(m.defenses.damage.size, 0)
    }
  )
}

test('test flights can bomb the runway without triggering enemy guns', () => {
  const m = pass(true, 95, 2850, true)
  m.update(0.1, drop)
  m.update(4, neutral)
  assert.equal(m.defenses, null)
  assert.ok(m.combat.impacts)
  assert.equal(m.player.health, 100)
  assert.equal(m.score, 0)
})
