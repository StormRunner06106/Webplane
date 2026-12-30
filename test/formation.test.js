import test from 'node:test'
import assert from 'node:assert/strict'
import { Frustum, Group, Matrix4, PerspectiveCamera } from 'three'
import { fighterBatches } from '../src/formation.js'
import { Plane } from '../src/plane.js'
import { aircraftModel } from '../src/aircraft.js'
import mission from '../backend/mission.json' with { type: 'json' }

for (const modern of [true, false]) {
  test(
    (modern ? 'jet' : 'prop') + ' formations adapt per viewport and restore individual meshes',
    () => {
      const group = new Group()
      const definition = { ...mission, modern }
      function fighter(depth) {
        const p = new Plane(definition, mission.player, true)
        p.position.set(0, 0, -depth)
        group.add(p.mesh)
        return p
      }
      const near = fighter(100),
        far = fighter(600),
        wing = fighter(650)
      const parked = fighter(650),
        hidden = fighter(700),
        damaged = fighter(640)
      const player = fighter(500)
      parked.gear.visible = true
      hidden.mesh.visible = false
      damaged.damage = {}
      const missionState = { enemies: [near, far, wing, parked, hidden, damaged], player }
      const camera = new PerspectiveCamera(60, 1, 0.1, 2000)
      camera.position.z = 20
      camera.updateMatrixWorld()
      group.updateMatrixWorld()
      const frustum = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      )
      const renderer = { getCurrentViewport: (v) => v.set(0, 0, 800, 720) }
      const { prepare, restore } = fighterBatches(group)
      const batch = (geometry) =>
        group.children.find((m) => m.isInstancedMesh && m.geometry === geometry)
      const low = aircraftModel(true, mission.enemyPaint, modern, false, true)
      prepare(renderer, missionState, camera, frustum)
      assert.equal(batch(near.mesh.geometry).count, 1)
      assert.equal(batch(low.body).count, 2)
      const m = new Matrix4()
      batch(low.body).getMatrixAt(0, m)
      assert.ok(m.premultiply(batch(low.body).matrixWorld).equals(far.mesh.matrixWorld))
      for (const p of [near, far, wing, hidden]) assert.equal(p.mesh.visible, false)
      for (const p of [parked, damaged, player]) assert.equal(p.mesh.visible, true)
      restore()
      for (const p of [near, far, wing]) assert.equal(p.mesh.visible, true)
      assert.equal(hidden.mesh.visible, false)

      renderer.getCurrentViewport = (v) => v.set(0, 0, 200, 160)
      prepare(renderer, missionState, camera, frustum)
      assert.equal(batch(near.mesh.geometry).visible, false)
      assert.equal(batch(low.body).count, 3)
      restore()
      assert.equal(batch(low.body).visible, false)
    }
  )
}
