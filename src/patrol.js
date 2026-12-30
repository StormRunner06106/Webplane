import { Vector3 } from 'three'

const ray = new Vector3()
const point = new Vector3()

// Check actual valley relief, including terrain outside the rendered sections.
export function clearView(from, to, ground) {
  const steps = Math.ceil(from.distanceTo(to) / 24)
  for (let i = 1; i < steps; i++) {
    point.lerpVectors(from, to, i / steps)
    if (point.y < ground(point.x, -point.z) + 2) return false
  }
  return true
}

// Each pilot has its own scanning rhythm, patrol circuit and last sighting.
// A searching pilot's worker gets a waypoint and no player coordinates.
export class Patrol {
  constructor(plane) {
    const { position, forward, definition, slot, id } = plane
    this.rules = definition.patrol
    this.range = definition.modern ? this.rules.radarRange : this.rules.visualRange
    const wing = slot % 2 ? -1 : 1
    const offset = slot ? 170 * wing : definition.modern ? 120 : 0
    const altitude = (definition.modern ? 138 : 80) + 42 * (slot % 3)
    const leg = (forward.z < 0 ? -1 : 1) * (4080 + (slot % 3) * 280)
    const x = position.x,
      z = position.z
    this.route = [
      new Vector3(x + offset, altitude, z + leg),
      new Vector3(x - 360 * wing, altitude + 95, z + leg * 0.75),
      new Vector3(x - 260 * wing, altitude + 30, z),
      new Vector3(x + 150 * wing, altitude + 70, z + leg * 0.2),
    ]
    this.leg = 0
    this.nextLook = 0
    this.phase = id * 2.4
    this.confidence = 0
    this.contact = false
    this.lastSeen = -Infinity
    this.position = new Vector3()
    this.velocity = new Vector3()
    this.waypoint = new Vector3()
    this.reversal = new Vector3()
    this.reverseUntil = 0
  }

  visible(plane, target, time, ground) {
    const distance = ray.subVectors(target.position, plane.position).length()
    if (target.grounded || distance >= this.range) return false
    const sweep = 0.45 * Math.sin(time * 1.1 + this.phase)
    const facing = ray.normalize().dot(plane.forward)
    const lateral = ray.x * -plane.forward.z + ray.z * plane.forward.x
    // Look over the shoulder during the reversal. Keep the blind spot
    // directly aft and the terrain check, even when under fire.
    const tracking = target === this.subject && (time - this.lastSeen < 6 || time < this.reverseUntil)
    const inView = tracking
      ? facing > (time < this.reverseUntil ? -0.66 : -0.38)
      : facing * Math.cos(sweep) + lateral * Math.sin(sweep) > 0.38
    return inView && clearView(plane.position, target.position, ground)
  }

  scan(plane, { time, player, ground }, target = player) {
    if (time < this.nextLook && target === this.subject) return
    const { scanInterval, acquireTime } = this.rules
    this.nextLook = time + scanInterval
    if (target !== this.subject) {
      this.subject = target
      this.contact = false
      this.confidence = 0
      this.lastSeen = -Infinity
      this.reverseUntil = 0
    }
    if (!target || !this.visible(plane, target, time, ground)) {
      this.contact = false
      this.confidence = 0
      // When surprised from outside the scan cone, reverse after dodging.
      // Build a fixed search point from our own heading, never the hidden target.
      if (
        target === player &&
        plane.age > 1.5 &&
        plane.threatUntil > time &&
        time >= this.reverseUntil &&
        time - this.lastSeen >= this.rules.searchTime
      ) {
        this.reversal.copy(plane.position).addScaledVector(plane.forward, -440)
        this.reversal.y = Math.max(95, plane.position.y)
        this.reverseUntil = time + 10
      }
      return
    }
    const distance = target.position.distanceTo(plane.position)
    const recent = time - this.lastSeen < 8
    const duration = acquireTime * (0.48 + distance / this.range) * (recent ? 0.5 : 1)
    this.confidence += scanInterval / duration
    if (this.confidence < 1) return
    this.contact = true
    this.reverseUntil = 0
    this.lastSeen = time
    this.position.copy(target.position)
    this.velocity.copy(target.velocity)
  }

  goal(plane, time) {
    if (this.contact) return this.position
    if (time < this.reverseUntil) return this.reversal
    const elapsed = time - this.lastSeen
    if (elapsed < this.rules.searchTime) {
      // Sweep alternating sides of the last observed path, even if the
      // player has since slipped away in a different direction.
      const leg = Math.floor(elapsed / 4)
      const sector = leg * 1.9 + this.phase
      const radius = leg < 2 ? 165 : 460
      return this.waypoint
        .copy(this.position)
        .addScaledVector(this.velocity, Math.min(10, 3 + 4 * leg))
        .setY(Math.max(145, this.position.y + 55))
        .addScaledVector(ray.set(Math.cos(sector), 0, Math.sin(sector)), radius)
    }
    if (plane.position.distanceTo(this.route[this.leg]) < 280)
      this.leg = (this.leg + 1) % this.route.length
    return this.route[this.leg]
  }
}
