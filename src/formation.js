import { DynamicDrawUsage, InstancedMesh, Matrix4, Vector4 } from 'three'
import { aircraftModel } from './aircraft.js'

// Group identical mesh parts for one camera pass. Leave the pilot, hitboxes,
// damage effects, bombers and landing gear on their normal rendering paths.
export function fighterBatches(group) {
  const capacity = 64
  const batches = new Map()
  const distant = new Map()
  const hidden = []
  const viewport = new Vector4()
  const transform = new Matrix4()

  function submit(part, camera, geometry = part.geometry) {
    let batch = batches.get(geometry)
    if (!batch) {
      batch = new InstancedMesh(geometry, part.material, capacity)
      batch.instanceMatrix.setUsage(DynamicDrawUsage)
      batch.frustumCulled = false
      batch.count = 0
      batches.set(geometry, batch)
      group.add(batch)
    }
    transform.multiplyMatrices(camera.matrixWorldInverse, part.matrixWorld)
    batch.setMatrixAt(batch.count++, transform)
  }

  function prepare(renderer, mission, camera, frustum) {
    const height = renderer.getCurrentViewport(viewport).w
    const focal = height * camera.projectionMatrix.elements[5] * 0.5
    const view = camera.matrixWorldInverse.elements
    function visit(p) {
      const { mesh, spec, definition, enemyPaint } = p
      if (
        p === mission.player ||
        !mesh.visible ||
        spec.bomber ||
        p.damage ||
        p.gear.visible ||
        hidden.length >= capacity ||
        !frustum.intersectsObject(mesh)
      )
        return
      const m = mesh.matrixWorld.elements
      const depth = -(view[2] * m[12] + view[6] * m[13] + view[10] * m[14] + view[14])
      let model
      if (depth > focal / 2) {
        model = distant.get(mesh.geometry)
        if (!model) {
          const paint = enemyPaint ? definition.enemyPaint : spec.paint
          model = aircraftModel(enemyPaint, paint, definition.modern, false, true)
          distant.set(mesh.geometry, model)
        }
      }
      submit(mesh, camera, model?.body)
      for (const part of mesh.children) {
        if (!part.visible) continue
        if (part.isMesh)
          submit(part, camera, part.name === 'canopy' ? model?.canopy : part.geometry)
        // Propellers and the inner layer of jet exhaust animate independently.
        for (const child of part.children) if (child.visible) submit(child, camera)
      }
      hidden.push(mesh)
      mesh.visible = false
    }
    mission.enemies.forEach(visit)
    mission.escort?.friends.forEach(visit)
    mission.teammates?.forEach(visit)
    for (const batch of batches.values()) {
      batch.visible = batch.count > 0
      if (!batch.visible) continue
      batch.matrixWorld.copy(camera.matrixWorld)
      batch.instanceMatrix.needsUpdate = true
    }
  }

  function restore() {
    for (const mesh of hidden) mesh.visible = true
    hidden.length = 0
    for (const batch of batches.values()) {
      batch.count = 0
      batch.visible = false
    }
  }
  return { prepare, restore }
}
