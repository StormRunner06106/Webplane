import { Euler, MathUtils } from 'three'
import { Fighter } from './fighter.js'
import { nearestField } from './sites.js'
import { Patrol } from './patrol.js'

const { clamp } = MathUtils
const angles = new Euler(0, 0, 0, 'YXZ')

export class Enemy extends Fighter {
  constructor(definition, id, slot, pilot) {
    super(definition, definition.enemies[slot], true)
    this.id = id
    this.pilot = pilot
    this.slot = slot
    this.age = 0
    this.burstLeft = 0
    this.nextRound = 0
    this.nextScan = 0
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
          this.slot,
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
    const { time } = mission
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
      this.decide(
        mission,
        this.patrol.goal(this, time),
        this.patrol.contact ? this.patrol.velocity : null,
        !this.burstLeft && time - this.lastAttack < 0.85,
        this.threatUntil > time,
      )
    }
    this.followCommand(dt, mission)
  }
}
