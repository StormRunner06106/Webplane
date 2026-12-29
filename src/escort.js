import { MathUtils, Mesh, MeshBasicMaterial, CircleGeometry, Quaternion, Vector3 } from 'three'
import { Fighter } from './fighter.js'
import { lead } from './combat.js'
import { nearestField, onStrip } from './sites.js'
import { clearView, Patrol } from './patrol.js'
import { Impacts } from './impacts.js'
import { Wreckage } from './wreckage.js'

const { clamp, damp } = MathUtils
const Y = new Vector3(0, 1, 0),
  X = new Vector3(1, 0, 0)
const pitch = new Quaternion(),
  delta = new Vector3(),
  aim = new Vector3()
const circle = new CircleGeometry(1, 18).rotateX(-Math.PI / 2)
const char = new MeshBasicMaterial({ color: 0x322e2b })
const cyan = ['#0bb2cd', '#aeffff', '#14618a']
const airborne = (p) => p.health > 0 && !p.grounded && !p.offDeck

function nearest(aircraft, origin, range) {
  let choice,
    best = range * range
  for (const p of aircraft) {
    if (!airborne(p)) continue
    const d = origin.distanceToSquared(p.position)
    if (d < best) {
      choice = p
      best = d
    }
  }
  return choice
}

class Wingman extends Fighter {
  constructor(m, id, hostile, bomber, strip, launchAt) {
    const { player, escort } = m.definition
    super(
      m.definition,
      { ...player, paint: cyan, bomber, health: bomber ? escort.bomberHealth : 100 },
      hostile,
    )
    this.hostile = hostile
    this.id = id
    this.launchAt = launchAt
    this.waiting = true
    this.nextScan = id * 0.013
    this.nextGun = this.nextBomb = this.burst = this.extend = 0
    this.park(strip, hostile, hostile ? strip.length / 2 - 34 : 82 - strip.length / 2)
    this.mesh.visible = false
    if (!bomber) this.position.x += id % 2 ? 9 : -9
    this.yawRate = 0
    if (hostile) {
      this.pilot = m.createPilot(id, true)
      this.slot = id % 6
      this.patrol = new Patrol(this)
      this.nextDecision = this.hitUntil = this.engagedUntil = 0
    }
    this.pass = new Vector3()
    m.scene.add(this.mesh)
  }

  flyTo(dt, heading, altitude, speed, turnRate) {
    const error = heading + this.yaw
    const angle = Math.atan2(Math.sin(error), Math.cos(error))
    const requested = turnRate ?? clamp(angle * 1.7, -this.rateLimit * 0.85, this.rateLimit * 0.85)
    this.yawRate = damp(this.yawRate, -requested, 4, dt)
    this.yaw += this.yawRate * dt
    this.bank = damp(this.bank, Math.atan((this.yawRate * this.speed) / 16), 3.5, dt)
    const rise = clamp((altitude - this.position.y) / 125, -0.38, 0.38)
    this.pitch = damp(this.pitch, rise, 2.6, dt)
    this.pitchRate = 0
    this.attitude.setFromAxisAngle(Y, this.yaw).multiply(pitch.setFromAxisAngle(X, this.pitch))
    this.advance(dt, 0.04, speed, this.yawRate / this.rateLimit)
  }

  depart(dt, time) {
    if (time < this.launchAt) return true
    this.waiting = false
    this.mesh.visible = true
    const speed = this.spec.bomber ? this.definition.escort.bomberSpeed : this.spec.speed
    if (this.grounded) this.taxi(dt, speed, true)
    else if (this.climbing) this.climbOut(dt, speed)
    else return false
    return true
  }
}

// One finite sortie. No waves and no per-aircraft worker pool. Pilots
// scan at staggered intervals and use the same fixed-step flight dynamics.
export class Escort {
  friends = []
  scars = []
  hits = 0
  direction = 1
  arc = 0
  cleared = false
  result = null
  nextMissile = 0
  nextSmoke = 0

  constructor(m, forces) {
    this.m = m
    const config = m.world.config
    this.rules = m.definition.escort
    this.carrier = config.carrier
    this.carrierHealth = this.rules.carrierHealth
    this.field = nearestField(config, 0, 0)
    this.base = new Vector3(this.field.x, this.field.height, -this.field.s)
    this.ship = new Vector3(this.carrier.x, this.carrier.height, -this.carrier.s)
    const count = (v, min) => clamp(Math.round(v) || min, min, this.rules.limit)
    this.allied = count(forces.friendly, 2)
    this.hostiles = count(forces.enemy, 1)
    const spacing = Math.min(this.rules.launchInterval, 18 / (this.allied - 1))
    for (let i = 0; i < this.allied - 1; i++) {
      const p = new Wingman(m, i, false, i === 0, this.carrier, i ? 1.25 + (i - 1) * spacing : 0)
      this.friends.push(p)
    }
    this.bomber = this.friends[0]
    for (let i = 0; i < this.hostiles; i++)
      m.enemies.push(
        new Wingman(
          m,
          i,
          true,
          false,
          this.field,
          i * Math.min(this.rules.launchInterval, 18 / this.hostiles),
        ),
      )
    m.quota = this.hostiles
    this.effects = new Impacts()
    m.scene.add(this.effects)
  }

  clear() {
    for (const p of this.friends) p.dispose()
    for (const mark of this.scars) mark.removeFromParent()
    this.effects.dispose()
    this.debris?.dispose()
  }

  finish(won, reason, point) {
    if (this.result) return
    this.result = { won, reason, point: point.clone(), time: 0 }
    this.m.sound('boom')
    this.effects.burst(point, this.m.time, true, 'aircraft')
  }

  updateEffects(time) {
    this.effects.material.uniforms.time.value = time
    if (time < this.nextSmoke) return
    this.nextSmoke = time + 0.18
    for (const mark of this.scars) this.effects.burst(mark.position, time, false, 'burn')
  }

  aftermath(dt) {
    const r = this.result
    const previous = r.time
    r.time += dt
    this.updateEffects(this.m.time + r.time)
    this.debris?.advance(dt)
    if (!this.debris && Math.floor(previous * 4) !== Math.floor(r.time * 4)) {
      const p = r.point.clone()
      p.z += (Math.floor(r.time * 4) % 2 ? 1 : -1) * r.time * 48
      this.effects.burst(p, this.m.time + r.time, true, 'aircraft')
      this.m.sound('boom', 0.42)
    }
  }

  impact(objective, point) {
    const field = objective === 'field'
    const strip = field ? this.field : this.carrier
    if (!onStrip(strip, point.x, -point.z) || this.result) return
    const mark = new Mesh(circle, char)
    mark.scale.set(12, 1, 15)
    const dx = strip.width / 2 - mark.scale.x
    const dz = strip.length / 2 - mark.scale.z
    mark.position.set(
      clamp(point.x, strip.x - dx, strip.x + dx),
      strip.height + 0.16,
      clamp(point.z, -strip.s - dz, -strip.s + dz),
    )
    this.m.scene.add(mark)
    this.scars.push(mark)
    this.effects.burst(point, this.m.time, true, 'aircraft')
    if (field) {
      this.hits++
      this.m.announce('Runway hit  ' + this.hits + ' / ' + this.rules.runwayHits, 2)
      if (this.hits >= this.rules.runwayHits) this.finish(true, 'Airstrip destroyed', this.base)
    } else {
      this.carrierHealth = Math.max(0, this.carrierHealth - 90)
      this.m.announce('Carrier hit', 1.8)
      if (!this.carrierHealth) this.finish(false, 'Carrier destroyed', this.ship)
    }
  }

  hit(unit, damage, playerKill = false) {
    if (!unit.health || this.result) return
    if (unit === this.m.player) return this.m.damage(damage)
    unit.health = Math.max(0, unit.health - damage)
    if (unit.hostile) {
      unit.hitUntil = this.m.time + 0.65
      if (playerKill) unit.engagedUntil = this.m.time + 5
    }
    if (unit.health) return
    const m = this.m
    if (unit === this.bomber) {
      this.debris = new Wreckage(unit, m.ground)
      m.scene.add(this.debris)
      this.finish(false, 'Bomber lost', unit.position)
    } else {
      this.effects.burst(unit.position, m.time, true, 'aircraft')
      m.combat.explode(unit, 10)
      m.sound('boom', 1 / (1 + unit.position.distanceTo(m.player.position) / 200))
    }
    const roster = unit.hostile ? m.enemies : this.friends
    roster.splice(roster.indexOf(unit), 1)
    unit.dispose()
    if (playerKill) {
      m.kills++
      m.score += m.waves.killPoints
      m.announce('Fighter down  +' + m.waves.killPoints, 1)
    }
  }

  // Drop at the calculated release point. Only an actual bomb contact
  // on the deck or runway counts, including on subsequent passes.
  release(p, strip, objective) {
    if (this.m.time < p.nextBomb) return
    const height = p.position.y - strip.height - 1.35
    const vy = p.velocity.y - 32
    const t = (vy + Math.sqrt(vy * vy + 19.62 * Math.max(0, height))) / 9.81
    const impact = delta.copy(p.position).addScaledVector(p.velocity, t)
    const offset = objective === 'field' ? ((this.hits % 3) - 1) * 92 : 0
    if (Math.abs(impact.x - strip.x) > strip.width / 2 - 1 || Math.abs(-impact.z - strip.s - offset) > 6)
      return
    this.m.combat.drop(p, objective)
    p.nextBomb = this.m.time + 13
    if (objective === 'field') this.m.announce('Bomb away', 1.2)
  }

  bomberRoute(p, dt) {
    // A 270 degree turn followed by 90 degrees of opposite bank
    // reverses course onto the same runway centerline.
    const s = -p.position.z
    const rate = this.rules.bomberSpeed / 220
    if (!this.arc && (s - this.field.s) * this.direction > 1010) this.arc = dt
    let turn
    if (this.arc) {
      turn = this.arc * rate < Math.PI * 1.5 ? rate : -rate
      this.arc += dt
      if (this.arc * rate >= Math.PI * 2) {
        this.direction *= -1
        this.arc = 0
      }
    }
    p.flyTo(
      dt,
      Math.atan2(this.field.x - p.position.x, this.direction * 280),
      this.rules.bomberAltitude,
      this.rules.bomberSpeed,
      turn,
    )
    if (!this.arc) this.release(p, this.field, 'field')
  }

  scan(p) {
    const { player, enemies, time } = this.m
    p.nextScan = time + (p.hostile ? p.patrol.rules.scanInterval : 0.22)
    if (p === this.bomber) {
      p.target = nearest(enemies, p.position, 580)
    } else if (p.hostile) {
      // Nearby escorts take priority. Strike flights resume the carrier
      // run and interceptors return to the bomber once contact breaks.
      let escort
      let reach = 400
      for (const ally of this.friends) {
        if (ally === this.bomber || !airborne(ally)) continue
        const d = p.position.distanceTo(ally.position)
        if (d < reach && p.patrol.visible(p, ally, time, this.m.ground)) {
          reach = d
          escort = ally
        }
      }
      if (p.threatUntil > time) p.engagedUntil = time + 5
      // The wing covering an inbound group can intercept a closing
      // player before the merge. The rest stay on the bomber or carrier.
      const closing = delta.subVectors(p.position, player.position).dot(player.velocity) > 0
      const cover = p.id % 4 === 1 && closing
      const playerRange = p.engagedUntil > time || cover ? p.patrol.range : Math.max(220, reach)
      if (
        airborne(player) &&
        p.position.distanceTo(player.position) < playerRange &&
        p.patrol.visible(p, player, time, this.m.ground)
      )
        escort = player
      const strike = p.id % 4 === 2 || (this.hostiles < 3 && p.id === 0 && time > 65)
      p.target = escort || (strike ? null : this.bomber)
      p.patrol.scan(p, this.m, p.target)
    } else if (p.id % 4 === 0) {
      p.target = nearest(enemies, this.ship, 1850)
    } else {
      p.target = nearest(enemies, p.position, 760) || nearest(enemies, this.bomber.position, 920)
    }
  }

  // A missile can switch targets after launch. React to the current
  // seeker and its closing direction, even after the initial lock expires.
  threatened(p) {
    const m = this.m
    if (p.threatUntil > m.time || p.hitUntil > m.time) return true
    for (const shot of m.combat.rounds) {
      if (shot.kind !== 'missile' || shot.target !== p || shot.ttl <= 0) continue
      delta.subVectors(p.position, shot.position)
      if (delta.lengthSq() < 620 ** 2 && delta.dot(shot.velocity) > delta.dot(p.velocity)) return true
    }
    return false
  }

  flyEnemy(p, dt) {
    const m = this.m
    p.age = m.time - p.launchAt
    if (m.time >= p.nextDecision) {
      p.nextDecision = m.time + 1 / 12
      const patrol = p.patrol
      const goal = p.target ? patrol.goal(p, m.time) : this.ship
      p.decide(
        m,
        goal,
        patrol.contact ? patrol.velocity : null,
        m.time - p.lastAttack < 0.85,
        this.threatened(p),
      )
    }
    // The strike route needs precise deck alignment.
    // Defensive maneuvers and terrain avoidance override the strike route.
    if (!p.target && p.command.mode === 'patrol') this.steer(p, dt)
    else p.followCommand(dt, m)
  }

  steer(p, dt) {
    const { time, modern } = this.m
    const target = p.target
    const speed = modern ? 119 : 92
    let altitude = 135 + (p.id % 7) * 18,
      cruise = speed
    if (p.extend > time) aim.copy(p.pass)
    else if (target && target.health) {
      aim.copy(target.position).addScaledVector(target.velocity, 0.55)
      altitude = Math.max(92, aim.y + ((p.id % 3) - 1) * 8)
      const range = target.position.distanceTo(p.position)
      if (range < 105) {
        p.extend = time + 3.6 + (p.id % 5) * 0.28
        p.pass.copy(p.position).addScaledVector(p.forward, 510)
        p.pass.x += p.id % 2 ? 170 : -170
      } else if (range > 850) {
        aim.x += (p.id % 2 ? 1 : -1) * (60 + 32 * (p.id % 9))
      }
    } else if (p.hostile) {
      aim.copy(this.ship)
      if (-p.position.z > 1500 && !p.nextBomb) {
        aim.x += (p.id % 8 < 4 ? 1 : -1) * (850 + 9 * p.id)
        aim.z = -1270
      }
      altitude = 129
      this.release(p, this.carrier, 'carrier')
      if (Math.abs(p.position.z - this.ship.z) < 100 && Math.abs(p.position.x) < 130) {
        p.extend = time + 7
        p.pass.copy(p.position).addScaledVector(p.forward, 1250)
      }
    } else if (p.id % 4 === 0) {
      const orbit = time * 0.16 + p.id * 1.17
      aim.copy(this.ship)
      aim.x += Math.sin(orbit) * 440
      aim.z += Math.cos(orbit) * 470 - 390
      cruise = 84
    } else {
      const b = this.bomber
      aim.copy(b.position).addScaledVector(b.forward, 80 - 43 * Math.floor(p.id / 2))
      aim.x += (p.id % 2 ? 1 : -1) * (55 + 40 * (p.id % 6))
      altitude = b.position.y + 22 + (p.id % 6) * 10
      cruise = clamp(b.speed + (aim.z - p.position.z) * b.forward.z * 0.12, 55, speed)
    }
    const heading = Math.atan2(aim.x - p.position.x, p.position.z - aim.z)
    const ahead = delta.copy(p.position).addScaledVector(p.forward, 280)
    const floor = this.m.ground(ahead.x, -ahead.z)
    p.flyTo(dt, heading, Math.max(altitude, floor + 63), cruise)
  }

  shoot(p) {
    const m = this.m,
      target = p.target
    if (!target || !airborne(target) || p.extend > m.time) return
    if (p.hostile && (!p.patrol.contact || !['regroup', 'pursue', 'attack'].includes(p.command.mode)))
      return
    delta.subVectors(target.position, p.position)
    const d = delta.length()
    if (p !== this.bomber && p.forward.dot(delta) < d * 0.83) return
    if (
      target === m.player &&
      m.modern &&
      m.time > this.nextMissile &&
      d > 290 &&
      d < m.definition.jet.launchRanges[p.slot % m.definition.jet.launchRanges.length] &&
      lead(p.position, target, m.definition.jet.hostileSpeed, aim).sub(p.position).angleTo(p.forward) <
        m.definition.jet.lockAngle &&
      clearView(p.position, target.position, m.ground)
    ) {
      this.nextMissile = m.time + m.definition.jet.hostileReload
      m.combat.launch(p, target, 'hostile')
      m.sound('launch')
    }
    if (
      m.time < p.nextGun ||
      d > (p === this.bomber ? 580 : 450) ||
      (p.hostile &&
        (!p.command.fire ||
          lead(p.position, target, m.rules.enemyProjectileSpeed, aim)
            .sub(p.position)
            .normalize()
            .dot(p.forward) < 0.93)) ||
      !clearView(p.position, target.position, m.ground)
    )
      return
    m.combat.fireUnit(p, target)
    p.burst = (p.burst + 1) % (p === this.bomber ? 5 : 4)
    p.nextGun = m.time + (p.burst ? 0.14 : 1.45)
    if (!p.burst) {
      p.lastAttack = m.time
      m.sound('shoot', 0.45 / (1 + d / 200))
    }
  }

  update(dt) {
    const m = this.m
    this.updateEffects(m.time)
    for (const group of [this.friends, m.enemies]) {
      for (let i = group.length - 1; i >= 0; i--) {
        const p = group[i]
        if (p.depart(dt, m.time)) continue
        if (m.time >= p.nextScan) this.scan(p)
        if (p === this.bomber) this.bomberRoute(p, dt)
        else if (p.hostile) this.flyEnemy(p, dt)
        else this.steer(p, dt)
        if (p.position.y < 85 && m.collision(p)) this.hit(p, p.health)
        else {
          this.shoot(p)
          p.updateDamage(m.time)
        }
      }
    }
    if (!this.cleared && this.friends.every((p) => !p.grounded)) {
      this.cleared = true
      m.announce('Cleared for takeoff', 1.4)
    }
  }
}
