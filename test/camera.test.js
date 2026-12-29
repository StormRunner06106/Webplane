import test from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Scene, Vector3 } from 'three'
import { PlayerPlane } from '../src/plane.js'
import { FlightCamera } from '../src/camera.js'
import { jetMission, Mission } from '../src/mission.js'

test('gun kill camera tracks the smoking aircraft from a distance without rolling with it', () => {
  const m = new Mission(new Scene(), definition, null, () => 0, undefined, true, null, true)
  const camera = new FlightCamera(m.player)
  m.player.position.y = 300
  camera.follow(0, true)
  m.damage(100)
  camera.follow(0, false)
  const wreck = m.wreckage
  for (const aspect of [16 / 9, 390 / 844]) {
    camera.resize(aspect)
    for (let i = 0; i < 60; i++) {
      wreck.advance(1 / 30)
      camera.watchImpact(wreck)
      const screen = wreck.focus.clone().project(camera)
      assert.ok(Math.abs(screen.x) < 0.01 && Math.abs(screen.y) < 0.01)
      assert.ok(camera.position.distanceTo(wreck.focus) > 35)
      assert.ok(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y > 0.9)
    }
  }
  assert.ok(wreck.falling)
  m.reset()
  assert.ok(!wreck.parent && !wreck.falling.mesh.parent)
})

test('the chase camera keeps the player framed and rotates the horizon through a loop', () => {
  const p = new PlayerPlane(definition)
  const camera = new FlightCamera(p)
  camera.resize(16 / 9)
  for (let i = 1; i <= 720; i++) {
    p.fly(1 / 90, { pitch: 1, turn: 0, throttle: 0 })
    camera.follow(0)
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
    camera.follow(side)
    assert.ok(p.attitude.equals(before))
    assert.equal(camera.glass.visible, !side)
    const direction = camera.getWorldDirection(new Vector3())
    if (side) {
      assert.ok(direction.x * side > 0.98)
      assert.ok(camera.position.distanceTo(p.position) < 1.5)
    } else assert.ok(direction.z < -0.98)
  }
})

test('a held slide keeps the horizon tilted and the sight centered until release', () => {
  for (const config of [definition, jetMission(definition)]) {
    for (const aspect of [16 / 9, 390 / 844]) {
      const p = new PlayerPlane(config)
      const camera = new FlightCamera(p)
      camera.resize(aspect)
      const target = p.position.clone().addScaledVector(p.forward, 380)
      const neutral = { turn: 0, pitch: 0, throttle: 0 }
      for (let i = 0; i < 180; i++) {
        p.fly(1 / 90, { ...neutral, strafe: 1 })
        camera.follow(0)
        const center = p.position.clone().project(camera)
        assert.ok(Math.abs(center.x) < 0.001 && center.y < -0.15)
        if (i >= 22) assert.ok(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y < -0.2)
      }
      for (let i = 0; i < 45; i++) p.fly(1 / 90, neutral)
      camera.follow(0)
      const ahead = p.position.clone().addScaledVector(p.forward, 75)
      assert.ok(Math.abs(ahead.project(camera).x) < 0.001)
      assert.ok(target.project(camera).x < -0.08)
      assert.ok(Math.abs(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y) < 0.001)
    }
  }
})

test('cockpit sits at the pilot eye, follows rolls and survives a side glance', () => {
  const camera = new FlightCamera(new PlayerPlane(definition))
  for (const config of [definition, jetMission(definition)]) {
    const plane = new PlayerPlane(config)
    camera.attachPlane(plane)
    assert.equal(camera.inside, false)
    camera.follow(0, true)
    for (let i = 0; i < 250; i++) {
      plane.fly(1 / 90, { turn: 1, pitch: 0, throttle: 0 })
      camera.follow(0)
      const offset = camera.position
        .clone()
        .sub(plane.position)
        .applyQuaternion(plane.mesh.quaternion.clone().invert())
      assert.ok(offset.distanceTo(camera.eye) < 1e-8)
      assert.ok(camera.getWorldDirection(new Vector3()).dot(plane.forward) > 0.98)
      assert.ok(camera.panel.visible && !camera.glass.visible)
    }
    camera.follow(1)
    assert.ok(camera.rails.visible && !camera.panel.visible)
    camera.follow(0)
    assert.ok(camera.inside && camera.panel.visible)
    camera.follow(0, false)
    assert.ok(!camera.panel.visible && camera.glass.visible)
  }
})

test('the camera stays rigidly mounted through rolls, pulls and speed changes', () => {
  for (const config of [definition, jetMission(definition)]) {
    for (const aspect of [16 / 9, 390 / 844]) {
      const p = new PlayerPlane(config)
      const camera = new FlightCamera(p)
      camera.resize(aspect)
      const mount = () => {
        camera.follow(0)
        p.mesh.updateMatrixWorld()
        return p.mesh.matrixWorld.clone().invert().multiply(camera.matrixWorld).elements
      }
      const initial = mount()
      for (let i = 0; i < 900; i++) {
        const turn = i < 420 ? 1 : i < 660 ? 0 : -1
        const pitch = i < 420 ? 0 : i < 600 ? 1 : -1
        p.fly(1 / 90, { turn, pitch, throttle: i < 420 ? -1 : 1 })
        if (i === 205) {
          assert.ok(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y < -0.7)
          camera.follow(1)
        }
        assert.ok(mount().every((value, k) => Math.abs(value - initial[k]) < 1e-9))
      }
    }
  }
})

test('both wingtips stay in frame through slow rolling turns on desktop and phone', () => {
  const camera = new FlightCamera(new PlayerPlane(definition))
  const point = new Vector3()
  for (const config of [definition, jetMission(definition)]) {
    for (const aspect of [16 / 9, 390 / 844]) {
      const p = new PlayerPlane(config)
      camera.attachPlane(p)
      camera.resize(aspect)
      for (let i = 0; i < 500; i++) {
        p.fly(1 / 90, { pitch: 0, turn: 1, throttle: -1 })
        if (i % 10) continue
        camera.follow(0)
        p.mesh.updateMatrixWorld()
        const vertices = p.mesh.geometry.attributes.position
        for (let j = 0; j < vertices.count; j++) {
          point.fromBufferAttribute(vertices, j).applyMatrix4(p.mesh.matrixWorld).project(camera)
          assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1)
        }
      }
    }
  }
})
