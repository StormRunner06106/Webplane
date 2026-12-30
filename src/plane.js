import { MathUtils, Quaternion, Vector3 } from 'three'
import { makePlane, undercarriage } from './aircraft.js'
import { onStrip } from './sites.js'
import { AirframeDamage } from './damage.js'
import { aircraftPaint } from './livery.js'

const { clamp, damp } = MathUtils
const xAxis = new Vector3(1, 0, 0)
const yAxis = new Vector3(0, 1, 0)
const zAxis = new Vector3(0, 0, 1)
const rotation = new Quaternion()
const localPitch = new Quaternion()
const glide = new Quaternion()
const horizontalRight = new Vector3()
const course = new Vector3()
const wing = new Vector3()
const gravity = 9.81
const maxSlideBank = MathUtils.degToRad(16)
export const gearHeight = 2.05

// The nose is local -Z. Integrate the flight direction separately from
// the bank so leveling the wings does not change the flight path.
export class Plane {
  constructor(definition, spec, enemy) {
    this.definition = definition
    this.spec = spec
    this.enemyPaint = enemy
    this.topSpeed = definition.flight.maxSpeed
    this.mesh = makePlane(
      enemy,
      enemy ? definition.enemyPaint : spec.paint,
      definition.modern,
      spec.bomber
    )
    const { gear, shade } = undercarriage(this.mesh, definition.modern)
    this.gear = gear
    this.shade = shade
    this.propeller = this.mesh.getObjectByName('propeller')
    this.exhaust = this.mesh.getObjectByName('exhaust')
    this.position = this.mesh.position
    this.velocity = new Vector3()
    this.forward = new Vector3()
    this.attitude = new Quaternion()
    this.airframe = new Quaternion()
    this.bank = 0
    this.clearSlide()
    this.speed = spec.speed
    this.heading = 0
    this.health = spec.health
    this.sync()
  }

  clearSlide() {
    this.strafe = this.slideBank = 0
  }

  // The player and all AI pilots use the same ground roll and rotation.
  park(strip, fromNorth, offset, speed = 0) {
    this.strip = strip
    this.grounded = this.gear.visible = this.shade.visible = true
    this.climbing = false
    this.speed = speed
    this.throttle = 0
    this.bank = this.pitch = this.turn = this.bankRate = this.bankHold = 0
    this.clearSlide()
    this.yaw = fromNorth ? Math.PI : 0
    this.attitude.setFromAxisAngle(yAxis, this.yaw)
    this.position.set(strip.x, strip.height + gearHeight, -strip.s - offset)
    if (speed > 0) {
      // Where space permits, leave a takeoff run ahead of the parked plane.
      const { thrust, rotationSpeed } = this.definition.flight
      const available = strip.length / 2 - (fromNorth ? -offset : offset)
      const takeoff = rotationSpeed ** 2 / (2 * thrust) + 15
      this.stopMargin = Math.min(takeoff, Math.max(6, available - Math.max(48, speed ** 2 / 46)))
    }
    this.sync()
  }

  taxi(dt, target, pull, braking = false) {
    const { thrust, rotationSpeed } = this.definition.flight
    let deceleration = 32
    if (this.landed) {
      // Coast on the wheels with rolling resistance and aerodynamic drag.
      // Reserve a few meters at the far end for a short deck recovery.
      const distance = this.strip.length / 2 - (this.position.z + this.strip.s) * this.forward.z
      const drag = 2.6 + 0.004 * this.speed ** 2
      const shortField = this.speed ** 2 / (1.6 * Math.max(1, distance - this.stopMargin))
      deceleration = Math.min(32, Math.max(drag, shortField) + (braking ? 4 : 0))
    }
    this.speed += clamp(target - this.speed, -deceleration * dt, thrust * dt)
    this.sync()
    this.position.addScaledVector(this.velocity, dt)
    if (!onStrip(this.strip, this.position.x, -this.position.z)) return
    if (pull && this.speed >= rotationSpeed) {
      this.grounded = this.shade.visible = false
      this.climbing = true
      this.climbPitch = 0.035
    }
  }

  climbOut(dt, target) {
    const height = this.position.y - this.strip.height
    const pitch = 0.26 * (1 - MathUtils.smoothstep(height, 25, 45))
    this.climbPitch = damp(this.climbPitch, pitch, 4, dt)
    this.attitude
      .setFromAxisAngle(yAxis, this.yaw)
      .multiply(rotation.setFromAxisAngle(xAxis, this.climbPitch))
    this.gear.visible = height < 9
    this.advance(dt, 0.025, target, 0)
    if (this.climbPitch < 0.01 && height > 30) {
      this.climbing = false
      this.attitude.setFromAxisAngle(yAxis, this.yaw)
      this.pitch = 0
    }
  }

  animateEngine(time) {
    const surfaces = this.mesh.material.userData.controls
    if (surfaces) surfaces.set(clamp(this.turn + .38*this.strafe, -1, 1), this.pitch)
    if (this.grounded && this.gear.visible && this.speed > 0) {
      const travel = clamp(time - (this.wheelTime ?? time), 0, .1) * this.speed
      for (const wheel of this.gear.children) wheel.rotation.x -= travel / (gearHeight + wheel.position.y)
    }
    this.wheelTime = time
    if (this.propeller && !this.spec.bomber && !this.engineOut) this.propeller.rotation.z = time * 37
    if (this.exhaust) {
      this.exhaust.visible = !this.engineOut
      const length = 0.14 + (this.speed / this.topSpeed) ** 3 + 0.04 * Math.sin(time * 52)
      if (this.spec.bomber) for (const nozzle of this.exhaust.children) nozzle.scale.z = length
      else this.exhaust.scale.z = length
    }
  }

  sync(trim = 0, dt = 0) {
    this.forward.set(0, 0, -1).applyQuaternion(this.attitude)
    this.airframe.copy(this.attitude).multiply(rotation.setFromAxisAngle(zAxis, this.bank))
    // Keep the flight path behind the nose during a maneuver. Spawning and
    // ground rolls align the two instantaneously.
    if (!dt) {
      this.sink = 0
      this.velocity.copy(this.forward).multiplyScalar(this.speed)
    } else {
      // Build lateral speed with the bank. Use the original wing axis so
      // the extra tilt does not push the plane down during a level slide.
      course.copy(this.forward)
      let response = !this.strafe && this.slideBank ? 10 : 5.5
      if (this.strafe) {
        wing.copy(xAxis).applyQuaternion(this.airframe)
        // The gun sight rotates with the wings. Give short corrections
        // more authority in a steep bank, without moving the nose.
        const banked = Math.abs(wing.y)
        const lateral = Math.min(this.speed * 0.5, 40) * (1 + 0.6 * banked)
        const lean = Math.max(0, (-this.slideBank * this.strafe) / maxSlideBank)
        const slip = this.strafe * lean * lateral / Math.max(1, this.speed)
        response += 6 * banked
        course.multiplyScalar(Math.sqrt(1 - slip * slip)).addScaledVector(wing, slip)
      }
      this.velocity
        .normalize()
        .lerp(course, 1 - Math.exp(-response * dt))
        .setLength(this.speed)
    }
    if (Math.hypot(this.forward.x, this.forward.z) > 0.001) {
      this.heading = MathUtils.radToDeg(Math.atan2(this.forward.x, -this.forward.z))
    }
    if (this.slideBank) this.airframe.multiply(rotation.setFromAxisAngle(zAxis, this.slideBank))
    this.mesh.quaternion.copy(this.airframe).multiply(localPitch.setFromAxisAngle(xAxis, trim))
  }

  get rateLimit() {
    // Normal acceleration = speed * angular rate. A fixed load budget
    // makes both horizontal and vertical turn radii grow with airspeed.
    return (this.definition.flight.maxLoad * gravity) / Math.max(1, this.speed)
  }

  get roll() {
    // Bank against the real horizon, even after a loop or banked pull.
    const { x, y, z, w } = this.airframe
    return Math.atan2(-2 * (x * y + z * w), 1 - 2 * (x * x + z * z))
  }

  advance(dt, trim, targetSpeed, load, glideSink = 0) {
    const rules = this.definition.flight
    // Remove last frame's loss of lift before integrating the next flight
    // direction, so a slow descent doesn't pitch the nose straight down.
    this.velocity.y += this.sink
    const thrust =
      targetSpeed === 0
        ? -clamp(this.speed * 0.6, 6, rules.thrust)
        : clamp((targetSpeed - this.speed) * 0.85, -rules.thrust, rules.thrust)
    const climb = this.velocity.y / Math.max(this.speed, 1)
    const acceleration = thrust - gravity * climb - 2.4 * load * load
    this.speed = clamp(this.speed + acceleration * dt, rules.minSpeed, this.topSpeed)
    if (targetSpeed === this.topSpeed && this.speed > this.topSpeed - 0.1) this.speed = this.topSpeed
    this.sync(trim, dt)
    const lift = MathUtils.smoothstep(this.speed, 0, rules.lowSpeed)
    const sink = Math.max((1 - lift) * gravity, glideSink)
    this.sink = damp(this.sink, sink, glideSink ? 3 : 1.6, dt)
    this.velocity.y -= this.sink
    this.position.addScaledVector(this.velocity, dt)
  }

  get healthPercent() {
    return Math.ceil((100 * this.health) / this.spec.health)
  }

  get healthColor() {
    return this.healthPercent <= 35 ? '#ff5849' : this.healthPercent <= 65 ? '#ffbe49' : '#77f6b6'
  }

  updateDamage(time) {
    if (this.health === this.spec.health) this.gunHits = undefined
    const damaged = this.health > 0 && this.health < this.spec.health
    const critical = this.healthPercent <= 35
    if (this.damage && (!damaged || this.damage.critical !== critical || this.damage.bullets !== !!this.gunHits)) {
      this.damage.dispose()
      this.damage = null
    }
    if (damaged) {
      this.damage ??= new AirframeDamage(this, critical)
      this.damage.update(this, time)
    }
  }

  dispose() {
    this.damage?.dispose()
    // All aircraft share model geometry and materials.
    this.mesh.removeFromParent()
  }
}

export class PlayerPlane extends Plane {
  constructor(definition) {
    super(definition, definition.player, false)
    this.mesh.material = aircraftPaint(definition.modern, false, false, true)
    this.reset()
  }

  reset() {
    this.mesh.visible = true
    this.position.fromArray(this.spec.position)
    this.attitude.fromArray(this.spec.rotation).normalize()
    this.speed = this.throttle = this.spec.speed
    this.engineOut = this.recovering = this.stalled = false
    this.offDeck = false
    this.pitch = this.turn = this.bank = this.bankRate = this.bankHold = 0
    this.clearSlide()
    this.health = this.spec.health
    this.updateDamage(0)
    this.protection = 0
    this.grounded = this.climbing = this.gear.visible = this.shade.visible = false
    this.landed = false
    this.touchdownRotation = null
    this.approach = null
    if (this.definition.world && this.spec.start === 'carrier') {
      const ship = this.definition.world.carrier
      this.park(ship, false, 50 - ship.length / 2)
      return
    }
    this.sync(0.052)
  }

  // Final approach uses the same thrust, load limits and flight path lag
  // as manual flight. It cannot bypass terrain or touchdown checks.
  followApproach(dt) {
    const { strip, direction } = this.approach
    const remaining = (strip.s + this.position.z) * direction - strip.length / 2 + 90
    const glideHeight = strip.height + gearHeight + clamp(remaining * 0.075, -3, 40)
    const climb = clamp((glideHeight - this.position.y) * 1.8, -this.definition.flight.maxSink * 0.85, 8)
    const correction = clamp(((this.position.x - strip.x) * 0.65) / this.speed, -0.24, 0.24)
    const yaw = direction === 1 ? correction : Math.PI - correction
    glide
      .setFromAxisAngle(yAxis, yaw)
      .multiply(rotation.setFromAxisAngle(xAxis, Math.asin(climb / this.speed)))
    this.attitude.rotateTowards(glide, this.rateLimit * dt)
    this.bank = damp(this.bank, 0, 3, dt)
    this.throttle = this.definition.flight.approachSpeed
    this.advance(dt, 0.035, this.throttle, 0)
    if (remaining < -50) this.approach = null
  }

  slide(dt, direction) {
    // Release cuts the side input immediately. The wings and flight path
    // settle smoothly, independently of any roll commanded with the stick.
    this.strafe = direction
    const target = -direction * maxSlideBank
    const change = damp(this.slideBank, target, direction ? 10 : 13, dt) - this.slideBank
    this.slideBank += clamp(change, -1.7 * dt, 1.7 * dt)
    if (!target && Math.abs(this.slideBank) < 0.001) this.slideBank = 0
  }

  cutEngine(input) {
    this.position.y = this.definition.flight.ceiling
    this.engineOut = true
    this.restartArmed = input.throttle <= 0
    this.speed = this.throttle = this.sink = 0
    this.velocity.set(0, 0, 0)
    this.gear.visible = false
    this.pitch = this.turn = this.bankRate = this.bankHold = 0
    this.clearSlide()
    this.recoveryYaw = -MathUtils.degToRad(this.heading)
  }

  fall(dt, input) {
    // Stop forward flight at the ceiling. Gravity builds vertical speed
    // independently of the throttle, with drag limiting the descent.
    const down = -this.velocity.y
    const fallSpeed = down + gravity * (1 - (down / 100) ** 2) * dt
    glide.setFromAxisAngle(yAxis, this.recoveryYaw).multiply(rotation.setFromAxisAngle(xAxis, -1.42))
    this.attitude.rotateTowards(glide, 0.7 * dt)
    this.bank = damp(this.bank, 0, 2, dt)
    this.sync()
    this.velocity.y = -fallSpeed
    this.position.y -= fallSpeed * dt

    // Holding the climb key through cutoff must not restart the engine.
    if (input.throttle <= 0) this.restartArmed = true
    if (
      this.restartArmed &&
      input.throttle > 0 &&
      this.position.y <= this.definition.flight.restartBelow
    ) {
      this.engineOut = false
      this.recovering = true
      this.speed = fallSpeed
      this.throttle = Math.max(this.speed, this.spec.speed)
    }
  }

  recover(dt) {
    // Feed the downward momentum into a load-limited pullout. A late
    // restart can still run out of altitude before the wings level.
    glide.setFromAxisAngle(yAxis, this.recoveryYaw)
    this.attitude.rotateTowards(glide, Math.min(0.8, this.rateLimit) * dt)
    this.advance(dt, 0.052, this.throttle, 1)
    if (this.attitude.angleTo(glide) < 0.001) this.recovering = false
  }

  stall(dt, input) {
    const rules = this.definition.flight
    if (!this.stalled) {
      this.stalled = true
      this.approach = null
      this.climbing = this.gear.visible = false
      this.pitch = this.turn = this.bankRate = this.bankHold = 0
      this.clearSlide()
      this.recoveryYaw = -MathUtils.degToRad(this.heading)
      this.throttle = 0
    }
    // Gravity builds speed even with zero engine power. The nose settles
    // into the dive independently of the throttle setting.
    const down = Math.max(0, -this.velocity.y)
    this.throttle = clamp(this.throttle + input.throttle * rules.acceleration * dt, 0, this.topSpeed)
    const target = input.boost ? this.topSpeed : this.throttle
    const thrust = clamp((target - this.speed) * 0.85, -rules.thrust, rules.thrust)
    const sink = Math.max(0, down - this.speed)
    const fall = Math.min(this.topSpeed, down + (gravity * (1 - (sink / 100) ** 2) + thrust) * dt)
    this.speed = clamp(this.speed + thrust * dt, 0, fall)
    glide.setFromAxisAngle(yAxis, this.recoveryYaw).multiply(rotation.setFromAxisAngle(xAxis, -Math.PI / 2))
    this.attitude.rotateTowards(glide, 1.35 * dt)
    this.bankRate = damp(this.bankRate, -input.turn * rules.bankRate, 4.5, dt)
    this.bank += this.bankRate * dt
    this.sync()
    this.velocity.set(0, -fall, 0)
    this.position.y -= fall * dt

    // Transfer the existing downward velocity into normal flight only on
    // a deliberate pitch input. Pullout is subject to the usual load limit.
    if (Math.abs(input.pitch) > 0.02 && this.forward.y < -0.995 && fall >= rules.lowSpeed * 0.45) {
      this.stalled = false
      this.speed = fall
      this.throttle = Math.max(this.throttle, fall)
    }
  }

  fly(dt, input, glideSink = 0) {
    const rules = this.definition.flight
    this.protection = Math.max(0, this.protection - dt)
    if (this.offDeck) {
      // The wheels have rolled past the bow. Carry the actual deck speed
      // into the fall and lower the nose toward the flight path.
      this.velocity.y -= gravity * dt
      this.position.addScaledVector(this.velocity, dt)
      const pitch = Math.atan2(this.velocity.y, this.speed)
      this.attitude.setFromAxisAngle(yAxis, this.yaw).multiply(rotation.setFromAxisAngle(xAxis, pitch))
      this.forward.set(0, 0, -1).applyQuaternion(this.attitude)
      this.mesh.quaternion.copy(this.attitude)
      this.airframe.copy(this.attitude)
      return
    }
    if (this.engineOut) return this.fall(dt, input)
    if (this.recovering) return this.recover(dt)
    if (this.grounded) {
      if (this.landed && (input.throttle > 0 || input.boost)) {
        this.landed = false
        this.throttle = this.speed
      }
      this.throttle = clamp(this.throttle + input.throttle * rules.acceleration * dt, 0, rules.maxSpeed)
      this.taxi(
        dt,
        input.boost ? this.topSpeed : this.throttle,
        !this.landed && input.pitch > 0.15,
        input.throttle < 0
      )
      const settling = this.touchdownRotation
      if (settling) {
        settling.slerp(this.mesh.quaternion, 1 - Math.exp(-7 * dt))
        if (settling.angleTo(this.mesh.quaternion) < 0.001) this.touchdownRotation = null
        else this.mesh.quaternion.copy(settling)
      }
      if (!this.grounded) this.throttle = Math.max(this.throttle, this.spec.speed)
      return
    }
    if (this.stalled || this.speed <= 0) return this.stall(dt, input)
    this.slide(dt, input.strafe || 0)
    if (this.approach) {
      if (input.turn || input.pitch || this.strafe || input.throttle || input.boost) this.approach = null
      else return this.followApproach(dt)
    }
    // Ease the brake near stall speed. Releasing it holds the actual
    // airspeed instead of continuing toward a lower hidden setting.
    const braking = input.throttle < 0
    this.throttle = braking
      ? this.speed
      : Math.min(this.topSpeed, this.throttle + input.throttle * rules.acceleration * dt)
    const target = braking ? 0 : input.boost ? this.topSpeed : this.throttle
    if (this.climbing) {
      if (input.turn || input.pitch < -0.15) this.climbing = false
      else {
        this.climbOut(dt, target)
        return
      }
    }
    this.pitch = damp(this.pitch, input.pitch, 3.4, dt)
    this.turn = damp(this.turn, input.turn, 3, dt)

    // Let the pilot set a bank, then pull through the turn. Level only
    // after returning the stick to neutral, never during a pull or push.
    this.bankHold = input.turn || input.pitch || this.strafe ? 0.55 : Math.max(0, this.bankHold - dt)
    const level = Math.abs(this.forward.y) < 0.97 ? this.roll : 0
    const desiredRate = this.bankHold ? -input.turn * rules.bankRate : clamp(level * 2.6, -2, 2)
    this.bankRate = damp(this.bankRate, desiredRate, !input.turn && this.bankHold ? 12 : 4.5, dt)
    this.bank += this.bankRate * dt

    // Roll only rotates the wings around the flight axis. Pulling or
    // pushing rotates the nose about the new wing axis, including inverted.
    const limit = this.rateLimit
    const pitch = clamp(this.pitch * rules.pitchRate, -limit, limit)
    horizontalRight.set(Math.cos(this.bank), Math.sin(this.bank), 0)
    this.attitude.multiply(rotation.setFromAxisAngle(horizontalRight, pitch * dt)).normalize()
    this.advance(dt, 0.052 + 0.045 * this.pitch, target, pitch / limit, glideSink)
    if (this.position.y >= rules.ceiling) this.cutEngine(input)
  }
}
