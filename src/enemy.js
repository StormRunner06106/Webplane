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
    const [x, y, z] = this.spec.offset
    this.position
      .set(x * Math.min(1, aspect), y, z - (opening ? 0 : this.definition.waves.reinforcementDepth))
      .applyQuaternion(player.attitude)
      .add(player.position)
    this.position.y = Math.max(this.position.y, ground(this.position.x, -this.position.z) + 32)
    this.speed = this.spec.speed
    this.yaw = -MathUtils.degToRad(player.heading)
    this.pitch = Math.asin(clamp(player.forward.y, -1, 1))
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
      for (const seconds of [0, 0.33, 0.67, 1]) {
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
    const bankLimit = 1.15
    const headingError = Math.atan2(-desired.x, -desired.z) - this.yaw
    const turn = Math.atan2(Math.sin(headingError), Math.cos(headingError))
    const rate = 0.96 + Math.min(wave, 6) * 0.06
    this.yaw += clamp(turn, -rate * dt, rate * dt)
    const pitch = Math.asin(clamp(desired.y, -1, 1))
    this.pitch += clamp(pitch - this.pitch, -dt, 1.4 * dt)
    this.bank = damp(this.bank, clamp(turn * 1.8, -bankLimit, bankLimit), 4, dt)
    this.speed = damp(this.speed, this.command.speed, 2, dt)
    this.attitude.setFromEuler(angles.set(this.pitch, this.yaw, 0, 'YXZ'))
    this.advance(dt, 0.054)
    p.y = Math.max(p.y, ground(p.x, -p.z) + 12)
  }

  dispose() {
    this.pilot.dispose()
    super.dispose()
  }
}
