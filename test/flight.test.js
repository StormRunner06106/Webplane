import test from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Vector3 } from 'three'
import { PlayerPlane } from '../src/plane.js'

const neutral = { turn: 0, pitch: 0, roll: 0, throttle: 0, boost: false }
const up = new Vector3(0, 1, 0)
function fly(plane, controls, seconds) {
  for (let i = 0; i < Math.round(seconds * 90); i++) {
    plane.fly(1 / 90, { ...neutral, ...controls })
    assert.ok(Math.abs(plane.attitude.length() - 1) < 1e-8)
  }
}

for (const direction of [-1, 1]) {
  test('vertical loop through inversion, pitch ' + direction, () => {
    const plane = new PlayerPlane(definition)
    fly(plane, { pitch: direction }, 2)
    assert.ok(plane.forward.z > 0.99)
    assert.ok(up.clone().applyQuaternion(plane.attitude).y < -0.99)
    assert.ok(plane.position.y > 8)
    fly(plane, { pitch: direction }, 1.94)
    assert.ok(plane.forward.z < -0.99)
    assert.ok(up.clone().applyQuaternion(plane.attitude).y > 0.99)
  })

  test('continuous banked turns, direction ' + direction, () => {
    const plane = new PlayerPlane(definition)
    fly(plane, { turn: direction }, 2.65)
    assert.ok(plane.position.x * direction > 95)
    assert.ok(plane.forward.z > 0.99)
    fly(plane, { turn: direction }, 2.53)
    assert.ok(plane.forward.z < -0.99)
  })
}

test('throttle persists, brakes and boost stay bounded', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { throttle: 1 }, 1)
  fly(plane, {}, 2)
  assert.ok(Math.abs(plane.speed - 100) < 0.1)
  fly(plane, { throttle: -1 }, 5)
  assert.ok(plane.speed >= 32 && plane.speed < 33)
  fly(plane, { boost: true }, 3)
  assert.ok(plane.speed > 129 && plane.speed <= 130)
  plane.reset()
  assert.equal(plane.speed, 68)
})

test('a half roll inverts the controls with the aircraft, without changing the heading', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { roll: 1 }, 1.19)
  fly(plane, {}, 1)
  assert.ok(up.clone().applyQuaternion(plane.attitude).y < -0.99)
  assert.ok(plane.forward.z < -0.99)
  fly(plane, { pitch: 1 }, 0.35)
  assert.ok(plane.velocity.y < -15)
})

test('a long climb levels off but leaves room for an inverted pass', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { pitch: 1 }, 0.85)
  fly(plane, {}, 16)
  assert.ok(plane.position.y > 530 && plane.position.y < 730)
  assert.ok(Math.abs(plane.forward.y) < 0.01)
  fly(plane, { pitch: 1 }, 2)
  assert.ok(up.clone().applyQuaternion(plane.attitude).y < -0.99)
})
