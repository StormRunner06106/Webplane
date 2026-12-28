import test from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Vector3 } from 'three'
import { PlayerPlane } from '../src/plane.js'
import { FlightCamera } from '../src/camera.js'

test('the chase camera keeps the player framed and rotates the horizon through a loop', () => {
  const p = new PlayerPlane(definition)
  const camera = new FlightCamera(p)
  camera.resize(16 / 9)
  for (let i = 1; i <= 720; i++) {
    p.fly(1 / 90, { pitch: 1, turn: 0, roll: 0, throttle: 0 })
    camera.follow(0, i / 90, 0)
    const ndc = p.position.clone().project(camera)
    assert.ok(Math.abs(ndc.x) < 0.01 && ndc.y < -0.15 && ndc.y > -0.55)
    if (i === 350) assert.ok(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y < -0.95)
  }
})

test('side views follow the cockpit and never steer the plane', () => {
  const p = new PlayerPlane(definition)
  const camera = new FlightCamera(p)
  const before = p.attitude.clone()
  for (const side of [-1, 1, 0]) {
    camera.follow(side, 0, 0)
    assert.ok(p.attitude.equals(before))
    assert.equal(camera.glass.visible, !side)
    const direction = camera.getWorldDirection(new Vector3())
    if (side) {
      assert.ok(direction.x * side > 0.98)
      assert.ok(camera.position.distanceTo(p.position) < 1.5)
    } else assert.ok(direction.z < -0.98)
  }
})
