import * as THREE from 'three'

// Short, translucent ribbons follow the wingtips as the plane banks.
export function makeVapor(scene) {
  const count = 20
  const ribbons = []
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  for (const side of [-1, 1]) {
    const data = new THREE.BufferAttribute(new Float32Array(count * 6), 3)
    const tint = [],
      triangles = []
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 2; k++) tint.push(1, 1, 1, 0.4 * (1 - i / (count - 1)) ** 1.8)
      const a = 2 * i
      if (i > 0) triangles.push(a - 2, a - 1, a, a, a - 1, a + 1)
    }
    const geo = new THREE.BufferGeometry()
    geo.setIndex(triangles)
    geo.setAttribute('position', data)
    geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 4))
    const ribbon = new THREE.Mesh(geo, material)
    ribbon.frustumCulled = false
    scene.add(ribbon)
    ribbons.push({ data, side, ribbon })
  }

  const tip = new THREE.Vector3()
  const offset = new THREE.Vector3()
  return function vapor(t, plane) {
    for (const { data, side, ribbon } of ribbons) {
      ribbon.visible = !plane.grounded
      if (!ribbon.visible) continue
      if (plane.definition.modern) tip.set(5.72 * side, 0.06, 2.55)
      else tip.set(5.79 * side, 0.365, 0.45)
      tip.applyQuaternion(plane.mesh.quaternion).add(plane.position)
      for (let i = 0; i < count; i++) {
        const u = i / (count - 1)
        const x = side * u * 0.58 + plane.turn * u * u * 1.12
        const y = u * 0.15 + plane.pitch * u * u * 1.5 + 0.07 * u * Math.sin(13 * u + t * 3)
        const w = ((0.026 + u * 0.14) * plane.speed) / 68
        for (let k = 0; k < 2; k++) {
          offset
            .set(x + (2 * k - 1) * w, y, u * 11)
            .applyQuaternion(plane.attitude)
            .add(tip)
          data.setXYZ(i * 2 + k, offset.x, offset.y, offset.z)
        }
      }
      data.needsUpdate = true
    }
  }
}
