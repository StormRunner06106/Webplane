import { MathUtils, Quaternion, Vector3 } from 'three'
import { makePlane } from './aircraft.js'

const { clamp, damp } = MathUtils
const xAxis = new Vector3(1, 0, 0)
const yAxis = new Vector3(0, 1, 0)
const zAxis = new Vector3(0, 0, 1)
const rotation = new Quaternion()
const localPitch = new Quaternion()
const horizontalRight = new Vector3()

// The nose is local -Z. The flight frame is independent of decorative trim and
// coordinated bank so a banked turn doesn't force the nose into the ground.
export class Plane {
  constructor(definition, spec, enemy) {
    this.definition = definition
    this.spec = spec
    this.mesh = makePlane(enemy, enemy ? definition.enemyPaint : spec.paint)
    this.position = this.mesh.position
    this.velocity = new Vector3()
    this.forward = new Vector3()
    this.attitude = new Quaternion()
    this.bank = 0
    this.speed = spec.speed
    this.heading = 0
    this.health = spec.health
    this.sync()
  }

  sync(trim = 0) {
    this.forward.set(0, 0, -1).applyQuaternion(this.attitude)
    this.velocity.copy(this.forward).multiplyScalar(this.speed)
    if (Math.hypot(this.forward.x, this.forward.z) > 0.001) {
      this.heading = MathUtils.radToDeg(Math.atan2(this.forward.x, -this.forward.z))
    }
    this.mesh.quaternion
      .copy(this.attitude)
      .multiply(rotation.setFromAxisAngle(zAxis, this.bank))
      .multiply(localPitch.setFromAxisAngle(xAxis, trim))
  }

  advance(dt, trim) {
    this.sync(trim)
    this.position.addScaledVector(this.velocity, dt)
  }

  dispose() {
    // All aircraft share model geometry and materials.
    this.mesh.removeFromParent()
  }
}

export class PlayerPlane extends Plane {
  constructor(definition) {
    super(definition, definition.player, false)
    this.reset()
  }

  reset() {
    this.position.fromArray(this.spec.position)
    this.attitude.fromArray(this.spec.rotation).normalize()
    this.speed = this.throttle = this.spec.speed
    this.pitch = this.turn = this.roll = this.bank = 0
    this.health = this.spec.health
    this.protection = 0
    this.sync(0.052)
  }

  fly(dt, input) {
    const rules = this.definition.flight
    this.protection = Math.max(0, this.protection - dt)
    this.throttle = clamp(
      this.throttle + input.throttle * rules.acceleration * dt,
      rules.minSpeed,
      rules.maxSpeed
    )
    // Carry the throttle setting on release. Diving trades height for speed.
    const target = input.boost ? rules.boostSpeed : this.throttle
    this.speed = clamp(
      damp(this.speed, target, 2.8, dt) - 9.81 * this.forward.y * dt,
      rules.minSpeed,
      rules.boostSpeed
    )
    this.pitch = damp(this.pitch, input.pitch, 9, dt)
    this.turn = damp(this.turn, input.turn, 8, dt)
    this.roll = damp(this.roll, input.roll, 9, dt)
    this.bank = damp(this.bank, -rules.maxBank * this.turn, 6, dt)

    // Integrate about the aircraft's own axes. There is no Euler pitch limit,
    // horizon snap or world-up lookAt singularity when the nose goes vertical.
    const agility = clamp(1 - (this.speed - this.spec.speed) * 0.003, 0.8, 1.1)
    this.attitude
      .multiply(rotation.setFromAxisAngle(yAxis, -this.turn * rules.turnRate * agility * dt))
      .multiply(rotation.setFromAxisAngle(xAxis, this.pitch * rules.pitchRate * agility * dt))
      .multiply(rotation.setFromAxisAngle(zAxis, -this.roll * rules.rollRate * dt))
      .normalize()
    // Ease an unattended climb back toward the horizon above the valley.
    // An active pull or push always keeps full authority for loops.
    if (this.position.y > rules.levelAbove && this.forward.y > 0 && !input.pitch) {
      const heading = MathUtils.degToRad(this.heading)
      horizontalRight.set(Math.cos(heading), 0, Math.sin(heading))
      const level = MathUtils.smoothstep(this.position.y, rules.levelAbove, rules.levelAbove + 130)
      const correction = Math.min(1.25, this.forward.y * 3) * level * dt
      this.attitude.premultiply(rotation.setFromAxisAngle(horizontalRight, -correction))
    }
    this.advance(dt, 0.052 + 0.045 * this.pitch)
  }

  recover(ground) {
    this.position.y = ground + 25
    this.attitude.setFromAxisAngle(yAxis, -MathUtils.degToRad(this.heading))
    this.attitude.multiply(rotation.setFromAxisAngle(xAxis, 0.18))
    this.turn = this.pitch = this.bank = this.roll = 0
    this.sync(0.052)
  }
}
