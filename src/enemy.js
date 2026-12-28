import { Euler, MathUtils, Vector3 } from 'three'
import { Plane } from './plane.js'
import { nearestField } from './sites.js'
import { Patrol } from './patrol.js'

const { clamp, damp } = MathUtils
const angles = new Euler(0, 0, 0, 'YXZ')
const separation = new Vector3()

export class Enemy extends Plane {
  constructor(definition, id, slot, pilot) {
    super(definition, definition.enemies[slot], true)
    this.id = id
    this.pilot = pilot
    this.slot = slot
    this.age = 0
    this.lastAttack = -Infinity
    this.burstLeft = 0
    this.nextRound = 0
    this.threatUntil = 0
    this.nextScan = 0
    this.desired = new Vector3()
  }

  form(player, aspect, ground, opening = false) {
    if (this.definition.world && this.definition.player.start === 'carrier') {
      const config = this.definition.world
      let field = nearestField(config, player.position.x, -player.position.z, this.slot)
      if (Math.hypot(field.x - player.position.x, field.s + player.position.z) < 1250) {
        // Reinforcements use another valley when the player is over the base.
        const lane = this.slot % 2 ? -1 : 1
        field = nearestField(
          config,
          player.position.x + lane * config.valleySpacing,
          -player.position.z,
          this.slot
        )
      }
      const fromNorth = field.s > -player.position.z
      const queue = Math.floor(this.slot / config.airfields.locations.length)
      this.park(field, fromNorth, (fromNorth ? 1 : -1) * (field.length / 2 - 55 + queue * 25))
      this.startDelay = this.slot * 0.6
      this.patrol = new Patrol(this)
      this.yawRate = this.pitchRate = 0
      return
    }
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
    this.patrol = new Patrol(this)
  }

  fly(dt, mission) {
    const { ground, time, wave } = mission
    const p = this.position,
      v = this.velocity
    this.age += dt
    if (this.grounded) {
      if (this.age >= this.startDelay) this.taxi(dt, this.spec.speed, true)
      return
    }
    if (this.climbing) {
      this.climbOut(dt, this.spec.speed)
      return
    }
    if (time >= this.nextScan) {
      this.nextScan = time + 1 / 30
      this.patrol.scan(this, mission)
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
        target: this.patrol.goal(this, time).toArray(),
        targetVelocity: this.patrol.contact ? this.patrol.velocity.toArray() : [0, 0, 0],
        searching: !this.patrol.contact,
        modern: this.definition.modern,
        fired: !this.burstLeft && time - this.lastAttack < 0.85,
        threat: this.threatUntil > time,
        floor,
      })
    }

    // Limit the change in direction even if a pilot has chosen a point behind it.
    const desired = this.desired.fromArray(this.command.direction)
    // Fan out when two pilots converge on the same approach.
    for (const other of mission.enemies) {
      if (other === this || other.grounded || this.age < 2) continue
      const distance = separation.subVectors(p, other.position).length()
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
    this.pilot.dispose()
    super.dispose()
  }
}
