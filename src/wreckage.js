import { BufferGeometry, Group, Mesh, Quaternion, Vector3 } from 'three'
import { Impacts } from './impacts.js'
import { Plane } from './plane.js'
import { AirframeDamage } from './damage.js'

const pieces = new WeakMap()
const center = new Vector3()
const nose = new Vector3()
const course = new Vector3()
const align = new Quaternion()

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
  flightTime = 0
  parts = []

  constructor(plane, ground, descent = null) {
    super()
    this.ground = ground
    this.heading = plane.heading
    if (!descent || plane.grounded) {
      this.breakUp(plane)
      return
    }
    // Retire the pilot and hitbox immediately. A separate, unarmed model
    // keeps the last pose and momentum even when the live pilot respawns.
    this.mission = descent
    const body = (this.falling = new Plane(plane.definition, plane.spec, plane.enemyPaint))
    body.position.copy(plane.position)
    body.velocity.copy(plane.velocity)
    body.mesh.quaternion.copy(plane.mesh.quaternion)
    body.health = 0
    body.gunHits = plane.gunHits
    body.engineOut = true
    body.animateEngine(0)
    body.gear.visible = plane.gear.visible
    body.shade.visible = false
    this.add(body.mesh)
    body.damage = new AirframeDamage(body, true)
    this.spin = plane.roll < 0 ? 1 : -1
    this.inFocus = plane === descent.player || plane.spec.bomber
    const rising = Math.max(0, body.velocity.y)
    const height = body.position.y - ground(body.position.x, -body.position.z)
    this.longFall = (this.inFocus || descent.arena) && height + rising ** 2 / (2 * 9.81) > 340
  }

  get focus() {
    return this.falling?.position ?? this.position
  }

  descend(dt) {
    const body = this.falling
    const v = body.velocity
    // Keep the first moments in real time. Compress long high-altitude
    // death shots so the camera can show impact before a timed respawn.
    const rate = this.longFall ? 1 + Math.min(2, Math.max(0, this.flightTime - 2)) : 1
    let remaining = dt * rate
    while (remaining > 0) {
      const step = Math.min(remaining, 1 / 90)
      remaining -= step
      this.flightTime += step
      v.multiplyScalar(Math.exp(-0.0007 * v.length() * step))
      v.y -= 9.81 * step
      body.position.addScaledVector(v, step)
      // Follow the falling velocity, rolling as lift fails on one wing.
      const q = body.mesh.quaternion
      nose.set(0, 0, -1).applyQuaternion(q)
      course.copy(v).normalize()
      align.setFromUnitVectors(nose, course).multiply(q)
      q.rotateTowards(align, 0.85 * step)
      body.mesh.rotateZ(this.spin * Math.min(1.7, 0.4 + this.flightTime * 0.65) * step)
      if (this.mission.collision(body)) {
        this.breakUp(body)
        body.dispose()
        this.falling = null
        const range = this.inFocus ? 0 : this.position.distanceTo(this.mission.player.position)
        this.mission.sound('boom', 1 / (1 + range / 200))
        return
      }
    }
    body.damage.update(body, this.flightTime)
  }

  breakUp(plane) {
    this.blast = new Impacts()
    this.position.copy(plane.position)
    const base = this.ground(this.position.x, -this.position.z)
    this.position.y = Math.max(this.position.y, base + 0.5)
    this.add(this.blast)
    if (base === 0 && this.position.y < 6)
      this.blast.burst(new Vector3(0, -this.position.y, 0), 0, true, 'water', this.up)
    this.blast.burst(new Vector3(), 0, true, 'aircraft')
    this.addParts(plane)
  }

  addParts(plane) {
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
    if (this.falling) return this.descend(dt)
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
    this.falling?.dispose()
    this.blast?.dispose()
    this.removeFromParent()
  }
}
