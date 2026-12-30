import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, Vector3 } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import config from '../backend/world.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { Plane } from '../src/plane.js'
import { surface } from '../src/surfaces.js'
import { Valley } from '../src/world.js'
import { Wreckage } from '../src/wreckage.js'

test('paint stays in airframe coordinates when debris is recentered', () => {
  for (const jet of [false, true]) {
    const mission = new Mission(new Scene(), definition, null, () => 0, undefined, jet, null, true)
    const { definition: model, player } = mission
    checkDebris(player)
    checkDebris(new Plane(model, model.player, true))
    checkDebris(new Plane(model, { ...model.player, bomber: true }, false))
  }

  function checkDebris(plane) {
    const { position, paintPosition } = plane.mesh.geometry.attributes
    assert.equal(position, paintPosition)
    const wreck = new Wreckage(plane, () => 0)
    let vertices = 0
    for (const { mesh } of wreck.parts) {
      assert.equal(mesh.material, plane.mesh.material)
      const { position, paintPosition } = mesh.geometry.attributes
      const offset = mesh.position.clone().applyQuaternion(mesh.quaternion.clone().invert())
      for (let i = 0; i < position.count; i++) {
        const local = new Vector3().fromBufferAttribute(position, i).add(offset)
        const original = new Vector3().fromBufferAttribute(paintPosition, i)
        assert.ok(local.distanceTo(original) < 1e-5)
      }
      vertices += position.count
    }
    assert.equal(vertices, position.count)
    wreck.dispose()
  }
})

test('streamed terrain and trees retain surface types and share the same detail texture', () => {
  const world = new Valley(new Scene(), config)
  const detail = world.sky.material.uniforms.detail.value
  assert.equal(world.peaks.material.uniforms.detail.value, detail)
  assert.ok(detail.generateMipmaps)
  for (const s of [0, 5000, 0]) {
    world.stream(s, 0, 100)
    const kinds = new Set()
    for (const { mesh } of world.sections.values()) {
      mesh.traverse(({ geometry, material }) => {
        assert.equal(material.uniforms.detail.value, detail)
        const { position, coating } = geometry.attributes
        assert.equal(coating.count, position.count)
        for (let i = 0; i < coating.count; i += 3) {
          const kind = coating.getW(i)
          assert.equal(kind, coating.getW(i + 1))
          assert.equal(kind, coating.getW(i + 2))
          kinds.add(kind & 15)
        }
      })
    }
    for (const kind of [surface.GROUND, surface.SHORE, surface.WATER, surface.FOLIAGE, surface.STRUCTURE])
      assert.ok(kinds.has(kind))
  }
})

test('packed sunlight preserves winding and slope on both sides of the valley', () => {
  const world = new Valley(new Scene(), config)
  world.stream(0, 0, 100)
  const { position, coating } = world.sections.get('0/0').mesh.geometry.attributes
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  const sides = new Set()
  for (let i = 0; i < position.count; i += 3) {
    const code = coating.getW(i)
    if ((code & 15) !== surface.GROUND) continue
    a.fromBufferAttribute(position, i)
    b.fromBufferAttribute(position, i + 1).sub(a)
    c.fromBufferAttribute(position, i + 2).sub(a)
    const normal = b.cross(c).normalize()
    sides.add(Math.sign(normal.y))
    assert.ok(Math.abs(((code >> 4) & 1023) / 1023 - Math.abs(normal.y)) < .001)
    assert.ok(Math.abs(((code >> 14) - 511) / 511 - normal.dot(world.sun)) < .002)
  }
  assert.deepEqual(sides, new Set([-1, 1]))
})
