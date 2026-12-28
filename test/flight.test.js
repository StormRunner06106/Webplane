import test from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Vector3 } from 'three'
import { PlayerPlane } from '../src/plane.js'
import { jetMission } from '../src/mission.js'

const neutral = { turn: 0, pitch: 0, throttle: 0, boost: false }
const up = new Vector3(0, 1, 0)
function fly(plane, controls, seconds) {
  for (let i = 0; i < Math.round(seconds * 90); i++) {
    plane.fly(1 / 90, { ...neutral, ...controls })
    assert.ok(Math.abs(plane.attitude.length() - 1) < 1e-8)
  }
}

test('a pull follows the banked wing axis, including inverted flight', () => {
  for (const bank of [-Math.PI / 4, Math.PI / 4, Math.PI / 2, Math.PI]) {
    const plane = new PlayerPlane(definition)
    plane.bank = bank
    fly(plane, { pitch: 1 }, 0.7)
    const climb = plane.velocity.clone().setZ(0).normalize()
    assert.ok(Math.abs(climb.x + Math.sin(bank)) < 0.001)
    assert.ok(Math.abs(climb.y - Math.cos(bank)) < 0.001)
  }
})

for (const direction of [-1, 1]) {
  test('vertical loop through inversion, pitch ' + direction, () => {
    const plane = new PlayerPlane(definition)
    plane.position.y = 400
    fly(plane, { pitch: direction }, 3)
    for (let i = 0; i < 180 && plane.forward.z < 0.999; i++)
      fly(plane, { pitch: direction }, 1 / 90)
    assert.ok(plane.forward.z > 0.99)
    assert.ok(up.clone().applyQuaternion(plane.attitude).y < -0.99)
    assert.ok(plane.position.y > 8)
    fly(plane, { pitch: direction }, 3)
    for (let i = 0; i < 180 && plane.forward.z > -0.999; i++)
      fly(plane, { pitch: direction }, 1 / 90)
    assert.ok(plane.forward.z < -0.99)
    assert.ok(up.clone().applyQuaternion(plane.attitude).y > 0.99)
  })

  test('continuous banked turns, direction ' + direction, () => {
    const plane = new PlayerPlane(definition)
    fly(plane, { turn: direction }, 2.25)
    assert.ok(up.clone().applyQuaternion(plane.mesh.quaternion).y < -0.98)
    fly(plane, { turn: direction }, 2.02)
    assert.ok(up.clone().applyQuaternion(plane.mesh.quaternion).y > 0.98)
    assert.ok(plane.position.x * direction > 95)
    assert.ok(plane.forward.z > 0.99)
    fly(plane, { turn: direction }, 4.02)
    assert.ok(plane.forward.z < -0.99)
    assert.ok(-direction * plane.bank > 12)
    fly(plane, {}, 2)
    assert.ok(Math.cos(plane.bank) > 0.999)
  })
}

test('throttle persists, brakes and boost stay bounded', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { throttle: 1 }, 1)
  assert.ok(plane.speed > 70 && plane.speed < plane.throttle)
  fly(plane, {}, 7)
  assert.ok(Math.abs(plane.speed - 100) < 0.1)
  fly(plane, { throttle: -1 }, 8)
  assert.equal(plane.speed, 0)
  plane.reset()
  fly(plane, { boost: true }, 8)
  assert.ok(plane.speed > 149 && plane.speed <= 150)
  plane.reset()
  assert.equal(plane.speed, 68)
})

test('braking down to 10 m/s permits very tight turns at the cost of altitude', () => {
  for (const config of [definition, jetMission(definition)]) {
    const p = new PlayerPlane(config)
    fly(p, { throttle: 1 }, 15)
    assert.equal(p.speed, 150)
    for (let i = 0; i < 900 && p.speed > 10; i++) fly(p, { throttle: -1 }, 1 / 90)
    assert.ok(Math.abs(p.speed - 10) < 0.1)
    const y = p.position.y
    fly(p, { turn: 1 }, 1.5)
    const before = p.forward.clone()
    fly(p, { turn: 1 }, 0.2)
    assert.ok(Math.abs(p.speed - 10) < 0.2)
    assert.ok(0.2 * p.speed / before.angleTo(p.forward) < 12)
    assert.ok(p.position.y < y - 6)
    fly(p, { throttle: 1 }, 3)
    assert.ok(p.speed > 40)
  }
})

test('pulling after a half roll with the right arrow takes the aircraft down', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { turn: 1 }, 2.15)
  fly(plane, {}, 0.25)
  assert.ok(up.clone().applyQuaternion(plane.airframe).y < -0.99)
  fly(plane, { pitch: 1 }, 0.9)
  assert.ok(plane.velocity.y < -15)
})

test('a long climb levels off but leaves room for an inverted pass', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { pitch: 1 }, 1.45)
  fly(plane, {}, 16)
  assert.ok(plane.position.y > 530 && plane.position.y < 730)
  assert.ok(Math.abs(plane.forward.y) < 0.01)
  fly(plane, { pitch: 1 }, 3.9)
  assert.ok(up.clone().applyQuaternion(plane.attitude).y < -0.99)
})

test('reversing the stick preserves turn momentum and the flight path lags the nose', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { turn: 1 }, 1)
  const heading = plane.heading
  assert.ok(plane.velocity.x / plane.speed < plane.forward.x - 0.05)
  fly(plane, { turn: -1 }, 0.15)
  assert.ok(plane.heading > heading)
  fly(plane, { turn: -1 }, 0.8)
  assert.ok(plane.heading < heading)
})

test('climbing spends airspeed and diving gains it', () => {
  for (const pitch of [-1, 1]) {
    const plane = new PlayerPlane(definition)
    fly(plane, { pitch }, 2)
    assert.ok((plane.throttle - plane.speed) * pitch > 3)
    assert.ok(Math.abs(plane.velocity.length() - plane.speed) < 1e-6)
  }
})

for (const axis of ['turn', 'pitch']) {
  test('a faster jet follows a wider ' + axis + ' arc', () => {
    function radius(speed) {
      const jet = new PlayerPlane(jetMission(definition))
      jet.throttle = jet.speed = speed
      jet.sync()
      fly(jet, { [axis]: 1 }, 1.2)
      const before = jet.velocity.clone()
      fly(jet, { [axis]: 1 }, 0.1)
      return (0.1 * jet.speed) / before.angleTo(jet.velocity)
    }
    assert.ok(radius(130) > 2 * radius(65))
  })
}
