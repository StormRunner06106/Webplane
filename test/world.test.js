import assert from 'node:assert/strict'
import test from 'node:test'
import { Raycaster, Scene, Vector3 } from 'three'
import { makeWorld, river, terrain } from '../src/world.js'

test('the water stays level and adjacent valleys join at the crest', () => {
  assert.equal(terrain(0, 0), 0)
  for (let s = -1500; s < 1500; s += 13.75) {
    assert.equal(terrain(river(s), s), 0)
    for (const crest of [-1800, -600, 600, 1800]) {
      const left = terrain(crest - 0.0001, s)
      const right = terrain(crest + 0.0001, s)
      assert.ok(Math.abs(left - right) < 0.001, `ridge split at ${crest}, ${s}`)
    }
  }
})

test('terrain matches the triangles under the plane through turns and reversals', () => {
  const scene = new Scene()
  const stream = makeWorld(scene)
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  const ground = () => scene.children.filter((obj) => obj.isMesh && obj.material.fog)
  function check(x, s) {
    const height = terrain(x, s)
    ray.ray.origin.set(x, 500, -s)
    // There can also be a boulder or a sun fleck in front of the terrain.
    const hits = ray.intersectObjects(ground(), false)
    assert.ok(
      hits.some(({ point }) => Math.abs(point.y - height) < 0.002),
      `ground at ${x}, ${s}`
    )
  }
  stream(0, 0, 104)
  const initial = ground()
  let disposed = 0
  for (const mesh of initial) mesh.geometry.addEventListener('dispose', () => disposed++)
  for (const [x, s] of [
    [0, 0],
    [3467, -2079],
    [-2450, 2177],
    [0, 0],
  ]) {
    stream(s, x, 330)
    scene.updateMatrixWorld()
    assert.ok(ground().length <= 48)
    check(x, s)
    for (let i = 0; i < 24; i++) {
      const angle = (Math.PI * i) / 12
      for (const r of [83.3, 417.5, 921.7]) {
        check(x + Math.cos(angle) * r, s + Math.sin(angle) * r)
      }
    }
  }
  assert.equal(disposed, initial.length)
})
