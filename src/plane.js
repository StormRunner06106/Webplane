import { MathUtils, Quaternion, Vector3 } from 'three'
import { makePlane } from './aircraft.js'

const { clamp, damp } = MathUtils
const xAxis = new Vector3(1, 0, 0)
const yAxis = new Vector3(0, 1, 0)
const zAxis = new Vector3(0, 0, 1)
const rotation = new Quaternion()
const localPitch = new Quaternion()
const horizontalRight = new Vector3()
const gravity = 9.81

// The nose is local -Z. Keep a chase reference separate from the banked
// airframe so the player sees the wings roll while the horizon stays readable.
export class Plane {
  constructor(definition, spec, enemy) {
    this.definition = definition
    this.spec = spec
    this.topSpeed = definition.flight.boostSpeed + (enemy ? 21 : 0)
    this.mesh = makePlane(enemy, enemy ? definition.enemyPaint : spec.paint, definition.modern)
    this.propeller = this.mesh.getObjectByName('propeller')
    this.exhaust = this.mesh.getObjectByName('exhaust')
    this.position = this.mesh.position
    this.velocity = new Vector3()
    this.forward = new Vector3()
    this.attitude = new Quaternion()
    this.airframe = new Quaternion()
    this.bank = 0
    this.speed = spec.speed
    this.heading = 0
    this.health = spec.health
    this.sync()
  }

  animateEngine(time) {
    if (this.propeller) this.propeller.rotation.z = time * 37
    if (this.exhaust)
      this.exhaust.scale.z = 0.14 + (this.speed / this.topSpeed) ** 3 + 0.04 * Math.sin(time * 52)
  }

  sync(trim = 0, dt = 0) {
    this.forward.set(0, 0, -1).applyQuaternion(this.attitude)
    // Keep the flight path behind the nose during a maneuver. Only spawning
    // and terrain recovery align the two instantaneously.
    if (!dt) this.velocity.copy(this.forward).multiplyScalar(this.speed)
    else
      this.velocity
        .normalize()
        .lerp(this.forward, 1 - Math.exp(-5.5 * dt))
        .setLength(this.speed)
    if (Math.hypot(this.forward.x, this.forward.z) > 0.001) {
      this.heading = MathUtils.radToDeg(Math.atan2(this.forward.x, -this.forward.z))
    }
    this.airframe.copy(this.attitude).multiply(rotation.setFromAxisAngle(zAxis, this.bank))
    this.mesh.quaternion.copy(this.airframe).multiply(localPitch.setFromAxisAngle(xAxis, trim))
  }

  get rateLimit() {
    // Normal acceleration = speed * angular rate. A fixed load budget
    // makes both horizontal and vertical turn radii grow with airspeed.
    return (this.definition.flight.maxLoad * gravity) / this.speed
  }

  advance(dt, trim, targetSpeed, load) {
    const rules = this.definition.flight
    const thrust = clamp((targetSpeed - this.speed) * 0.85, -rules.thrust, rules.thrust)
    const climb = this.velocity.y / this.speed
    const acceleration = thrust - gravity * climb - 2.4 * load * load
    this.speed = clamp(this.speed + acceleration * dt, rules.minSpeed, this.topSpeed)
    this.sync(trim, dt)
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
    this.pitch = this.turn = this.roll = this.bank = this.bankRate = this.bankHold = 0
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
    // Carry the throttle setting on release.
    const target = input.boost ? rules.boostSpeed : this.throttle
    this.pitch = damp(this.pitch, input.pitch, 3.4, dt)
    this.turn = damp(this.turn, input.turn, 3, dt)
    this.roll = damp(this.roll, input.roll, 4, dt)

    // Let the pilot set a bank, then pull through the turn. Level only
    // after returning the stick to neutral, never during a pull or push.
    this.bankHold = input.turn || input.pitch ? 0.55 : Math.max(0, this.bankHold - dt)
    const level = Math.atan2(-Math.sin(this.bank), Math.cos(this.bank))
    const desiredRate = this.bankHold ? -input.turn * rules.bankRate : clamp(level * 2.6, -2, 2)
    this.bankRate = damp(this.bankRate, desiredRate, !input.turn && this.bankHold ? 12 : 4.5, dt)
    this.bank += this.bankRate * dt

    // Integrate about the aircraft's own axes. There is no Euler pitch limit,
    // horizon snap or world-up lookAt singularity when the nose goes vertical.
    const yaw = this.turn * rules.turnRate * (1 - Math.abs(this.pitch))
    const pitch = this.pitch * rules.pitchRate
    const rate = Math.hypot(yaw, pitch)
    const scale = this.rateLimit / Math.max(this.rateLimit, rate)
    // Pitch about the rolled wing axis. Remove only the display bank
    // when recovering the chase reference for the next step.
    this.airframe
      .copy(this.attitude)
      .multiply(rotation.setFromAxisAngle(yAxis, -yaw * scale * dt))
      .multiply(rotation.setFromAxisAngle(zAxis, -this.roll * rules.rollRate * dt))
      .multiply(rotation.setFromAxisAngle(zAxis, this.bank))
      .multiply(rotation.setFromAxisAngle(xAxis, pitch * scale * dt))
    this.attitude.copy(this.airframe).multiply(rotation.setFromAxisAngle(zAxis, -this.bank)).normalize()
    // Ease an unattended climb back toward the horizon above the valley.
    // An active pull or push always keeps full authority for loops.
    if (this.position.y > rules.levelAbove && this.forward.y > 0 && !input.pitch) {
      const heading = MathUtils.degToRad(this.heading)
      horizontalRight.set(Math.cos(heading), 0, Math.sin(heading))
      const level = MathUtils.smoothstep(this.position.y, rules.levelAbove, rules.levelAbove + 130)
      const correction = Math.min(1.25, this.forward.y * 3) * level * dt
      this.attitude.premultiply(rotation.setFromAxisAngle(horizontalRight, -correction))
    }
    this.advance(dt, 0.052 + 0.045 * this.pitch, target, (rate * scale) / this.rateLimit)
  }

  recover(ground) {
    this.position.y = ground + 25
    this.attitude.setFromAxisAngle(yAxis, -MathUtils.degToRad(this.heading))
    this.attitude.multiply(rotation.setFromAxisAngle(xAxis, 0.18))
    this.turn = this.pitch = this.bank = this.bankRate = this.roll = 0
    this.sync(0.052)
  }
}
