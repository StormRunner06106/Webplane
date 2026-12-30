import test from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Vector3 } from 'three'
import { gearHeight, PlayerPlane } from '../src/plane.js'
import { jetMission } from '../src/mission.js'

const neutral = { turn: 0, pitch: 0, throttle: 0, boost: false }
const up = new Vector3(0, 1, 0)
function fly(plane, controls, seconds) {
  for (let i = 0; i < Math.round(seconds * 90); i++) {
    plane.fly(1 / 90, { ...neutral, ...controls })
    assert.ok(Math.abs(plane.attitude.length() - 1) < 1e-8)
  }
}

test('each tire meets the runway and turns at its own rolling radius', () => {
  for (const config of [definition, jetMission(definition)]) {
    const plane = new PlayerPlane(config)
    plane.park({ x: 0, s: 40, height: 8, length: 500 }, false, 0, 12)
    plane.animateEngine(0)
    plane.animateEngine(0.05)
    assert.equal(plane.gear.children.length, 3)
    for (const wheel of plane.gear.children) {
      wheel.geometry.computeBoundingBox()
      const radius = -wheel.geometry.boundingBox.min.y
      assert.ok(Math.abs(gearHeight + wheel.position.y - radius) < 1e-6)
      assert.ok(Math.abs(wheel.rotation.x * radius + 0.6) < 1e-6)
    }
    plane.turn = -1
    plane.pitch = 0.5
    plane.animateEngine(0.1)
    assert.deepEqual(plane.mesh.material.userData.controls.toArray(), [-1, 0.5])
  }
})

test('a slide holds its bank until release, then levels on the original heading', () => {
  for (const config of [definition, jetMission(definition)]) {
    for (const strafe of [-1, 1]) {
      const p = new PlayerPlane(config)
      const start = p.position.clone()
      const aim = p.forward.clone()
      fly(p, { strafe }, 0.5)
      for (let i = 0; i < 270; i++) {
        fly(p, { strafe }, 1 / 90)
        assert.ok(p.roll * strafe > 0.27 && p.roll * strafe < 0.29)
        assert.ok(p.velocity.x * strafe > 28)
      }
      const releaseX = p.position.x
      const speed = Math.abs(p.velocity.x)
      assert.ok((releaseX - start.x) * strafe > 100)
      fly(p, {}, 1 / 90)
      assert.equal(p.strafe, 0)
      assert.ok(p.roll * strafe > 0 && p.roll * strafe < 0.27)
      assert.ok(Math.abs(p.velocity.x) < speed)
      fly(p, {}, 0.5)
      assert.ok(Math.abs(p.roll) < 0.001 && Math.abs(p.velocity.x) < 0.5)
      assert.equal(p.position.y, start.y)
      assert.ok(p.forward.equals(aim))
      fly(p, {}, 1)
      assert.ok(Math.abs(p.velocity.x) < 0.02)
      assert.ok(Math.abs(p.position.x - releaseX) < 4)
    }
  }
})

test('a slide reverses through level without snapping the bank or velocity', () => {
  for (const config of [definition, jetMission(definition)]) {
    const p = new PlayerPlane(config)
    fly(p, { strafe: 1 }, 0.25)
    assert.ok(p.roll > 0.22)
    fly(p, { strafe: 1 }, 0.75)
    assert.ok(p.roll > 0.27)
    assert.ok(p.position.x > 24 && p.velocity.x > 33)
    fly(p, { strafe: -1 }, 1 / 90)
    assert.ok(p.velocity.x > 0 && p.roll > 0)
    fly(p, { strafe: -1 }, 0.45)
    assert.ok(p.roll < -0.22 && p.velocity.x < 0)
    fly(p, { strafe: -1 }, 1)
    assert.ok(p.velocity.x < -33)
    assert.ok(p.roll < -0.27)
    assert.ok(Math.abs(p.heading) < 0.001)
    assert.equal(p.speed, config.player.speed)
    p.reset()
    fly(p, {}, 1)
    assert.equal(p.position.x, 0)
    assert.ok(Math.abs(p.roll) < 0.001)
  }
})

test('a slide follows a manual bank and returns to it without changing aim or airspeed', () => {
  for (const config of [definition, jetMission(definition)]) {
    for (const strafe of [-1, 1]) {
      const p = new PlayerPlane(config)
      p.attitude.setFromAxisAngle(up, -Math.PI / 2)
      p.bank = -Math.PI / 4
      p.sync(0.052)
      const start = p.position.clone()
      const orientation = p.mesh.quaternion.clone()
      fly(p, { strafe }, 1 / 90)
      assert.ok(p.velocity.z * strafe > 0 && Math.abs(p.velocity.z) < 1)
      fly(p, { strafe }, 1)
      const path = p.position.clone().sub(start)
      assert.ok(path.z * strafe > 16 && Math.abs(path.y + path.z) < 0.001)
      assert.ok(p.mesh.quaternion.angleTo(orientation) > 0.27)
      assert.ok(Math.abs(p.velocity.length() - p.speed) < 1e-6)
      fly(p, {}, 0.5)
      assert.ok(p.mesh.quaternion.angleTo(orientation) < 1e-6)
      fly(p, {}, 0.6)
      assert.ok(Math.abs(p.velocity.z) < 0.1)
      p.reset()
      fly(p, {}, 0.1)
      assert.equal(p.position.x, 0)
    }
  }
})

test('short Q/E corrections gain reach in either bank without steering the gun sight', () => {
  for (const config of [definition, jetMission(definition)]) {
    for (const strafe of [-1, 1]) {
      for (const sign of [-1, 1]) {
        const distances = [0, 45, 90].map((degrees) => {
          const p = new PlayerPlane(config)
          p.bank = (sign * degrees * Math.PI) / 180
          p.sync()
          const start = p.position.clone()
          const aim = p.forward.clone()
          const axis = new Vector3(strafe, 0, 0).applyQuaternion(p.airframe)
          fly(p, { strafe }, 0.5)
          assert.ok(p.forward.equals(aim))
          assert.ok(Math.abs(p.velocity.length() - p.speed) < 1e-6)
          return p.position.sub(start).dot(axis)
        })
        assert.ok(distances[0] > 8 && distances[0] < 10)
        assert.ok(distances[1] > 1.6 * distances[0])
        assert.ok(distances[2] > 1.1 * distances[1])
      }
    }
  }
})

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

  test('continuous rolls hold heading and position across the track, direction ' + direction, () => {
    const plane = new PlayerPlane(definition)
    fly(plane, { turn: direction }, 2.25)
    assert.ok(up.clone().applyQuaternion(plane.mesh.quaternion).y < -0.98)
    fly(plane, { turn: direction }, 2.02)
    assert.ok(up.clone().applyQuaternion(plane.mesh.quaternion).y > 0.98)
    assert.equal(plane.position.x, 0)
    assert.equal(plane.heading, 0)
    fly(plane, { turn: direction }, 4.02)
    assert.ok(plane.forward.z < -0.99)
    assert.ok(-direction * plane.bank > 12)
    fly(plane, {}, 2)
    assert.ok(Math.cos(plane.bank) > 0.999)
    assert.equal(plane.position.x, 0)
    assert.equal(plane.speed, plane.spec.speed)
    const jet = new PlayerPlane(jetMission(definition))
    fly(jet, { turn: direction }, 0.54)
    fly(jet, {}, 0.24)
    assert.ok(jet.roll * direction > 0.65)
    assert.equal(jet.heading, 0)
    fly(jet, { pitch: 1 }, 1)
    assert.ok(jet.heading * direction > 15 && jet.velocity.y > 15)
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
    p.bank = -Math.PI / 2
    fly(p, { pitch: 1 }, 1.5)
    const before = p.forward.clone()
    fly(p, { pitch: 1 }, 0.2)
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

test('releasing the stick holds a climb through the old altitude limit', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { pitch: 1 }, 1.45)
  fly(plane, {}, 16)
  assert.ok(plane.position.y > 900 && plane.position.y < definition.flight.ceiling)
  assert.ok(plane.forward.y > 0.8)
})

test('reversing the stick preserves roll momentum and the flight path lags a banked pull', () => {
  const plane = new PlayerPlane(definition)
  fly(plane, { turn: 1 }, 1)
  const roll = plane.roll
  fly(plane, { turn: -1 }, 0.12)
  assert.ok(plane.roll > roll)
  fly(plane, { turn: -1 }, 0.8)
  assert.ok(plane.roll < roll)
  assert.equal(plane.velocity.x, 0)
  plane.bank = -Math.PI / 2
  plane.bankRate = 0
  fly(plane, { pitch: 1 }, 0.7)
  assert.ok(plane.velocity.x / plane.speed < plane.forward.x - 0.05)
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
      if (axis === 'turn') jet.bank = -Math.PI / 2
      fly(jet, { pitch: 1 }, 1.2)
      const before = jet.velocity.clone()
      fly(jet, { pitch: 1 }, 0.1)
      return (0.1 * jet.speed) / before.angleTo(jet.velocity)
    }
    assert.ok(radius(130) > 2 * radius(65))
  })
}
