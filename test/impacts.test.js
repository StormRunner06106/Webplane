import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import { Mission } from '../src/mission.js'

function range(ground, jet = true) {
  const sounds = []
  const m = new Mission(new Scene(), definition, null, ground, (type) => sounds.push(type), jet, null, true)
  m.player.attitude.setFromAxisAngle(new Vector3(1, 0, 0), -0.35)
  m.player.sync()
  return { m, sounds }
}

function advance(m, seconds) {
  for (let i = 0; i < seconds * 90; i++) m.combat.advance(1 / 90, m)
}

test('both guns kick up dust on sloped ground and spray on water, then release the batch', () => {
  for (const jet of [true, false]) {
    for (const water of [true, false]) {
      const ground = (x, s) => water ? 0 : 8 + s * 0.1
      const { m, sounds } = range(ground, jet)
      m.weapons(jet ? { gun: true } : { fire: true })
      advance(m, 0.1)
      assert.equal(m.combat.impacts, null)
      advance(m, 1)
      assert.equal(m.combat.rounds.length, 0)
      assert.deepEqual(sounds, ['shoot', water ? 'splash' : 'impact'])
      const batch = m.combat.impacts
      const { origin } = batch.geometry.attributes
      assert.ok(batch.geometry.instanceCount > 0)
      assert.ok(Math.abs(origin.getY(0) - ground(origin.getX(0), -origin.getZ(0))) < 0.25)
      advance(m, 4)
      assert.equal(batch.parent, null)
      assert.equal(m.combat.impacts, null)
    }
  }
})

test('practice rockets and unguided ground shots in combat create a single surface blast', () => {
  for (const weapon of ['fire', 'intercept']) {
    const { m, sounds } = range(() => 14)
    if (weapon === 'fire') m.testFlight = false
    m.weapons({ [weapon]: true })
    assert.equal(m.combat.rounds[0].target, null)
    advance(m, 2)
    assert.deepEqual(sounds, ['launch', 'boom'])
    assert.equal(m.combat.particles.length, 0)
    const batch = m.combat.impacts
    assert.ok(batch.geometry.instanceCount > 30)
    assert.equal(m.score, 0)
    m.reset(true, true)
    assert.equal(batch.parent, null)
    assert.equal(m.combat.impacts, null)
  }
})

test('a wall intercepts a burst before the rounds reach the ground', () => {
  const { m, sounds } = range(() => 0)
  m.world = { obstacle: (p) => Math.abs(p.z + 51) < 0.65 }
  m.weapons({ gun: true })
  advance(m, 0.3)
  assert.deepEqual(sounds, ['shoot', 'impact'])
  assert.ok(Math.abs(m.combat.impacts.geometry.attributes.origin.getZ(0) + 51) < 2)
  assert.equal(m.combat.rounds.length, 0)
})
