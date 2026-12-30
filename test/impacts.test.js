import assert from 'node:assert/strict'
import test from 'node:test'
import { Color, Frustum, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import definition from '../backend/mission.json' with { type: 'json' }
import { Mission } from '../src/mission.js'
import { Impacts } from '../src/impacts.js'
import { makeRoundBatches } from '../src/combat.js'

function range(ground, jet = true) {
  const sounds = []
  const m = new Mission(
    new Scene(),
    definition,
    null,
    ground,
    (type) => sounds.push(type),
    jet,
    null,
    true
  )
  m.player.attitude.setFromAxisAngle(new Vector3(1, 0, 0), -0.35)
  m.player.sync()
  return { m, sounds }
}

function advance(m, seconds) {
  for (let i = 0; i < seconds * 90; i++) m.combat.advance(1 / 90, m)
}

test('aircraft blasts expand past the wingtips while gun hits and splashes stay clear of fire', () => {
  function fireballs(surface, heavy) {
    const burst = new Impacts()
    burst.burst(new Vector3(), 0, heavy, surface, new Vector3(0, 1, 0))
    const { shape } = burst.geometry.attributes
    const radii = []
    for (let i = 0; i < burst.geometry.instanceCount; i++)
      if (shape.getX(i) === 5) radii.push(shape.getZ(i))
    burst.dispose()
    return radii
  }
  const crash = fireballs('aircraft', true)
  const explosion = fireballs('land', true)
  assert.ok(crash.length > 1 && Math.min(...crash) > 11.6)
  assert.ok(explosion.length && Math.max(...explosion) < Math.min(...crash))
  assert.deepEqual(fireballs('water', true), [])
  assert.deepEqual(fireballs('land', false), [])
})

test('tracer batches preserve colors, camera-relative positions and overflow rounds', () => {
  const { m } = range(() => 0)
  const prepare = makeRoundBatches(m.scene)
  const [tracers, sparks] = m.scene.children.filter(o => o.isInstancedMesh)
  const camera = new PerspectiveCamera(60, 1, 0.1, 1000)
  camera.position.set(20000, 40, 50000)
  const render = () => {
    camera.updateMatrixWorld()
    m.scene.updateMatrixWorld()
    const view = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    prepare(m.combat, camera, new Frustum().setFromProjectionMatrix(view))
  }
  const origin = camera.position.clone().add(new Vector3(2, -1, -50))
  const target = origin.clone().add(new Vector3(0, 0, -100))
  const count = tracers.instanceMatrix.count + 3
  for (let i = 0; i < count; i++) m.combat.fireGroundGun(origin, target, 200)
  render()
  const overflow = m.combat.rounds.filter(r => r.mesh.visible).length
  assert.equal(tracers.count + overflow, count)
  assert.equal(sparks.count, 0)
  assert.equal(overflow, 3)
  const matrix = new Matrix4()
  tracers.getMatrixAt(0, matrix)
  assert.deepEqual(new Vector3().setFromMatrixPosition(matrix).toArray(), [2, -1, -50])
  const tint = new Color()
  tracers.getColorAt(0, tint)
  assert.equal(tint.getHex(), m.combat.rounds[0].mesh.material.color.getHex())
  camera.rotation.y = Math.PI
  render()
  assert.ok(!tracers.visible && !sparks.visible)
  camera.rotation.y = 0
  m.combat.clear()
  render()
  assert.equal(tracers.count + sparks.count, 0)
})

test('the two muzzle flashes follow the plane and fade between volleys and on reset', () => {
  const { m } = range(() => 0)
  const prepare = makeRoundBatches(m.scene)
  const camera = new PerspectiveCamera()
  const flashes = m.scene.getObjectByName('muzzle flashes')
  function render() {
    m.scene.updateMatrixWorld()
    prepare(m.combat, camera, new Frustum())
  }
  render()
  assert.equal(flashes.visible, false)
  m.weapons({ gun: true })
  advance(m, 0.03)
  m.player.position.x += 5
  render()
  assert.ok(flashes.visible)
  assert.equal(flashes.count, 2)
  const mount = new Matrix4()
  flashes.getMatrixAt(0, mount)
  const expected = new Vector3(-1.95, .1, -2.38).applyMatrix4(m.player.mesh.matrixWorld)
  assert.ok(expected.distanceTo(new Vector3().setFromMatrixPosition(mount)) < .0001)
  advance(m, 0.05)
  render()
  assert.equal(flashes.visible, false)
  m.combat.flashGuns(m.player)
  m.combat.clear()
  render()
  assert.equal(flashes.visible, false)
})

test('enemy guns share the thin player tracers and flash independently without doubling damage', () => {
  const { m } = range(() => 0)
  const prepare = makeRoundBatches(m.scene)
  const camera = new PerspectiveCamera()
  camera.rotation.z = Math.PI / 2
  camera.updateMatrixWorld()
  const [tracers, sparks] = m.scene.children.filter(o => o.isInstancedMesh)
  const flashes = m.scene.getObjectByName('muzzle flashes')
  const other = range(() => 0).m.player
  other.position.z -= 300
  m.scene.add(other.mesh)
  m.combat.fire(m.player, other, true)
  assert.equal(m.combat.rounds.length, 1)
  const [enemy] = m.combat.rounds
  const render = () => {
    m.scene.updateMatrixWorld()
    prepare(m.combat, camera, new Frustum())
  }
  render()
  assert.equal(tracers.count, 2)
  assert.equal(sparks.count, 0)
  const left = new Matrix4(), right = new Matrix4()
  tracers.getMatrixAt(0, left)
  tracers.getMatrixAt(1, right)
  assert.ok(Math.abs(left.elements[13] - right.elements[13] - 3.9) < .0001)
  m.combat.time += .04
  m.combat.fire(other, m.player)
  render()
  assert.equal(flashes.count, 4)
  const local = m.combat.rounds[1].mesh
  for (const mesh of [enemy.mesh, m.combat.remoteRound('gun', true).mesh]) {
    assert.equal(mesh.material, local.material)
    assert.equal(mesh.geometry, local.geometry)
    assert.deepEqual(mesh.scale.toArray(), [1, 1, 1])
    assert.equal(mesh.children.length, 0)
  }
  m.combat.time += .04
  render()
  assert.equal(flashes.count, 2)
  m.combat.time += .3
  render()
  assert.equal(tracers.count, 3)
  assert.equal(flashes.count, 0)
})

test('both muzzle paths close without crossing and continue down the same sight line', () => {
  for (const jet of [true, false]) {
    const { m } = range(() => 0, jet)
    const p = m.player
    p.position.y = 600
    p.bank = 1.2
    p.sync(0.052)
    m.weapons(jet ? { gun: true } : { fire: true })
    const [left, right] = m.combat.rounds.map((r) => r.mesh.position)
    const across = right.clone().sub(left).normalize()
    let separation = right.distanceTo(left)
    assert.ok(separation > 3)
    for (let i = 0; i < 100; i++) {
      m.combat.advance(1 / 90, m)
      const gap = right.clone().sub(left).dot(across)
      assert.ok(gap >= 0 && gap <= separation + 1e-8)
      separation = gap
      if (i >= 19) {
        assert.ok(left.equals(right))
        assert.ok(left.clone().sub(p.position).angleTo(p.forward) < 1e-6)
      }
    }
  }
})

test('a near wall and a distant hillside each receive both rounds at one point', () => {
  for (const distance of [32, 310]) {
    const { m } = range(() => 0)
    m.player.position.y = 400
    m.world = { obstacle: (p) => -p.z >= distance }
    m.weapons({ gun: true })
    const [left, right] = m.combat.rounds.map((r) => r.mesh.position)
    advance(m, 1.2)
    assert.equal(m.combat.rounds.length, 0)
    assert.ok(left.equals(right))
    assert.ok(Math.abs(left.z + distance) < 1 && Math.abs(left.x) < 1e-6)
  }
})

test('both player rails emit a persistent exhaust path starting behind the rocket', () => {
  const { m } = range(() => 0)
  m.player.sync()
  m.weapons({ fire: true, intercept: true })
  for (const round of m.combat.rounds) {
    const start = round.position.clone()
    assert.ok(Math.abs(start.x) > 3)
    m.combat.advance(1 / 90, m)
    const samples = round.trail.geometry.attributes.position
    const tail = new Vector3().fromBufferAttribute(samples, round.trail.cursor - 1)
    assert.ok(Math.abs(tail.distanceTo(round.position) - 2) < 0.001)
    assert.ok(round.trail.lifetime > 3)
  }
})

test('both guns kick up dust on sloped ground and spray on water, then release the batch', () => {
  for (const jet of [true, false]) {
    for (const water of [true, false]) {
      const ground = (x, s) => (water ? 0 : 8 + s * 0.1)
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
