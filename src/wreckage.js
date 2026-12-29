import { BufferGeometry, Group, Mesh, Vector3 } from 'three'
import { Impacts } from './impacts.js'

const pieces = new WeakMap()
const center = new Vector3()

// Partition the painted airframe once per model. Each piece tumbles
// around its own center, retaining its original orientation and markings.
function split(body) {
  if (pieces.has(body)) return pieces.get(body)
  const groups = new Map()
  const pos = body.attributes.position
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3
    const section = Math.abs(x) > 1.5 ? Math.sign(x) * (z > 2.9 ? 2 : 1) : z < -1.5 ? 3 : z > 2 ? 4 : 0
    if (!groups.has(section)) groups.set(section, [])
    groups.get(section).push(i, i + 1, i + 2)
  }
  const source = new BufferGeometry()
  source.attributes = body.attributes
  const parts = Array.from(groups.values(), (indices) => {
    const geometry = source.setIndex(indices).toNonIndexed()
    geometry.computeBoundingBox()
    const offset = geometry.boundingBox.getCenter(new Vector3())
    geometry.translate(-offset.x, -offset.y, -offset.z)
    return { geometry, offset }
  })
  pieces.set(body, parts)
  return parts
}

export class Wreckage extends Group {
  time = 0
  parts = []
  blast = new Impacts()

  constructor(plane, ground) {
    super()
    this.ground = ground
    this.position.copy(plane.position)
    const base = ground(this.position.x, -this.position.z)
    this.position.y = Math.max(this.position.y, base + 0.5)
    this.add(this.blast)
    if (base === 0 && this.position.y < 6)
      this.blast.burst(new Vector3(0, -this.position.y, 0), 0, true, 'water', this.up)
    this.blast.burst(new Vector3(), 0, true, 'aircraft')
    const { geometry, material, quaternion } = plane.mesh
    for (const part of split(geometry)) {
      const mesh = new Mesh(part.geometry, material)
      mesh.position.copy(part.offset).applyQuaternion(quaternion)
      mesh.quaternion.copy(quaternion)
      const velocity = mesh.position.clone().setLength(7 + Math.random() * 8)
      velocity.addScaledVector(plane.velocity, 0.12)
      velocity.y += 4 + Math.random() * 6
      this.parts.push({ mesh, velocity, spin: new Vector3().randomDirection() })
      this.add(mesh)
    }
  }

  advance(dt) {
    this.time += dt
    this.blast.material.uniforms.time.value = this.time
    for (const { mesh, velocity, spin } of this.parts) {
      if (!mesh.visible) continue
      mesh.rotateOnAxis(spin, dt * 5)
      mesh.position.addScaledVector(velocity, dt)
      velocity.y -= 9.81 * dt
      center.addVectors(this.position, mesh.position)
      const height = this.ground(center.x, -center.z)
      if (center.y > height) continue
      center.y = height
      this.blast.burst(
        center.sub(this.position),
        this.time,
        false,
        height === 0 ? 'water' : 'land',
        this.up
      )
      mesh.visible = false
    }
  }

  dispose() {
    this.blast.dispose()
    this.removeFromParent()
  }
}
