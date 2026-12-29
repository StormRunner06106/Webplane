import { Euler, MathUtils, Vector3 } from 'three'
import { Plane } from './plane.js'

const { clamp, damp } = MathUtils
const angles = new Euler(0, 0, 0, 'YXZ')
const separation = new Vector3()

// Waves and Single Player use the same pilot inputs, turn limits and drag.
// A search waypoint has no target velocity, even if it came from a sighting.
export class Fighter extends Plane {
  desired = new Vector3()
  lastAttack = -Infinity
  threatUntil = 0
  pitchRate = 0

  decide({ time, wave, ground }, goal, velocity, fired, threat) {
    const p = this.position,
      v = this.velocity
    let floor = -Infinity
    for (const seconds of [0, 0.4, 0.8, 1.2, 1.6, 2, 2.4]) {
      floor = Math.max(floor, ground(p.x + v.x * seconds, -p.z - v.z * seconds))
    }
    this.command = this.pilot.decide({
      time,
      age: this.age,
      wave,
      slot: this.slot,
      position: p.toArray(),
      velocity: v.toArray(),
      target: goal.toArray(),
      targetVelocity: velocity ? velocity.toArray() : [0, 0, 0],
      searching: !velocity,
      modern: this.definition.modern,
      fired,
      threat,
      floor,
    })
  }

  followCommand(dt, mission) {
    const { wave } = mission
    // Limit the change in direction even if a pilot has chosen a point behind it.
    const desired = this.desired.fromArray(this.command.direction)
    // Fan out when two pilots converge on the same approach.
    for (const other of mission.enemies) {
      if (other === this || other.grounded || this.age < 2) continue
      const distance = separation.subVectors(this.position, other.position).length()
      if (distance < 210 && distance > 0) {
        desired.addScaledVector(separation, ((1 - distance / 210) * 1.35) / distance)
      }
    }
    desired.normalize()
    const headingError = Math.atan2(-desired.x, -desired.z) - this.yaw
    const turn = Math.atan2(Math.sin(headingError), Math.cos(headingError))
    const pitch = Math.asin(clamp(desired.y, -1, 1))
    const limit = Math.min(this.rateLimit, 0.87 + Math.min(wave, 6) * 0.035)
    // Pilots request directions. The airframe takes time to build up a
    // turn and to unwind it, even for abrupt changes of pilot intent.
    this.yawRate = damp(this.yawRate, clamp(turn * 1.7, -limit, limit), 2.6, dt)
    this.pitchRate = damp(this.pitchRate, clamp((pitch - this.pitch) * 2, -limit, limit), 3.6, dt)
    const rate = Math.hypot(this.yawRate, this.pitchRate)
    const scale = limit / Math.max(limit, rate)
    this.yaw += this.yawRate * scale * dt
    this.pitch = clamp(this.pitch + this.pitchRate * scale * dt, -1.5, 1.5)
    this.bank = damp(this.bank, Math.atan((this.speed * this.yawRate * scale) / 9.81), 2.8, dt)
    this.attitude.setFromEuler(angles.set(this.pitch, this.yaw, 0, 'YXZ'))
    const cornerSpeed = Math.max(this.definition.flight.minSpeed, this.spec.speed * 0.8)
    const brake = MathUtils.smoothstep(Math.abs(turn), 0.65, 1.6)
    const target = MathUtils.lerp(this.command.speed, Math.min(cornerSpeed, this.command.speed), brake)
    this.advance(dt, 0.054, target, (rate * scale) / this.rateLimit)
  }

  dispose() {
    this.pilot?.dispose()
    super.dispose()
  }
}
