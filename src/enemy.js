import { Euler, MathUtils, Vector3 } from 'three'
import { Plane } from './plane.js'

const { clamp, damp } = MathUtils
const angles = new Euler(0, 0, 0, 'YXZ')

export class Enemy extends Plane {
  constructor(definition, id, slot, pilot) {
    super(definition, definition.enemies[slot], true)
    this.id = id
    this.pilot = pilot
    this.slot = slot
    this.age = 0
    this.lastAttack = -Infinity
    this.threatUntil = 0
    this.nextScan = 0
    this.desired = new Vector3()
  }

  form(player, aspect, ground, opening = false) {
    const patrol = this.definition.modern && opening && this.slot === 1
    const [x, y, z] = patrol ? this.definition.jet.patrolOffset : this.spec.offset
    this.position
      .set(x * Math.min(1, aspect), y, z - (opening ? 0 : this.definition.waves.reinforcementDepth))
      .applyQuaternion(player.attitude)
      .add(player.position)
    this.position.y = Math.max(this.position.y, ground(this.position.x, -this.position.z) + 32)
    this.speed = this.spec.speed
    this.yaw = -MathUtils.degToRad(player.heading) + (patrol ? Math.PI : 0)
    this.pitch = Math.asin(clamp(player.forward.y, -1, 1))
    this.yawRate = this.pitchRate = 0
    this.attitude.setFromEuler(angles.set(this.pitch, this.yaw, 0, 'YXZ'))
    this.bank = this.spec.bank
    this.sync(0.14)
  }

  fly(dt, mission) {
    const { player, ground, time, wave } = mission
    const p = this.position,
      v = this.velocity
    this.age += dt
    if (time >= this.nextScan) {
      this.nextScan = time + 1 / 30
      let floor = -Infinity
      for (const seconds of [0, 0.4, 0.8, 1.2, 1.6]) {
        floor = Math.max(floor, ground(p.x + v.x * seconds, -p.z - v.z * seconds))
      }
      this.command = this.pilot.decide({
        time,
        age: this.age,
        wave,
        slot: this.slot,
        position: p.toArray(),
        velocity: v.toArray(),
        target: player.position.toArray(),
        targetVelocity: player.velocity.toArray(),
        threat: this.threatUntil > time,
        floor,
      })
    }

    // Limit the change in direction even if a pilot has chosen a point behind it.
    const desired = this.desired.fromArray(this.command.direction)
    const headingError = Math.atan2(-desired.x, -desired.z) - this.yaw
    const turn = Math.atan2(Math.sin(headingError), Math.cos(headingError))
    const pitch = Math.asin(clamp(desired.y, -1, 1))
    const limit = Math.min(this.rateLimit, 0.68 + Math.min(wave, 6) * 0.035)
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
    p.y = Math.max(p.y, ground(p.x, -p.z) + 12)
  }

  dispose() {
    this.pilot.dispose()
    super.dispose()
  }
}
