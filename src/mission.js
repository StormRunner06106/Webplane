import { Vector3 } from 'three'
import { Combat, lead } from './combat.js'
import { AirfieldGuns } from './airfield-guns.js'
import { Enemy } from './enemy.js'
import { clearView } from './patrol.js'
import { gearHeight, PlayerPlane } from './plane.js'
import { nearestField, onStrip, stripAt } from './sites.js'
import { Wreckage } from './wreckage.js'
import { AircraftContacts } from './aircraft-contacts.js'
import { markGunHit } from './bullet-holes.js'
import { Escort } from './escort.js'

const delta = new Vector3()
const predicted = new Vector3()
const contact = new Vector3()
// Sample the aircraft skin in model coordinates. A banked wing or a
// diving nose can touch the slope while the fuselage is still clear.
const propContacts = [
  [0, -0.72, 0],
  [0, -0.74, -2.25],
  [0, 0, -3.99],
  [0, 1.34, 0.1],
  [0, 0.16, 4.36],
  [0, 1.65, 3.88],
  [-2.9, -0.02, -0.9],
  [2.9, -0.02, -0.9],
  [-5.84, 0.2, -0.35],
  [5.84, 0.2, -0.35],
]
const jetContacts = [
  [0, -0.76, 0.25],
  [0, -0.59, -3.2],
  [0, 0, -6.65],
  [0, 1.4, -1.18],
  [-0.85, -0.42, 4.68],
  [0.85, -0.42, 4.68],
  [-2, 2.4, 4.1],
  [2, 2.4, 4.1],
  [-3.68, -0.47, -0.54],
  [3.68, -0.47, -0.54],
  [-5.78, -0.07, 1.62],
  [5.78, -0.07, 1.62],
]
const step = 1 / 90

function landingIssue(plane, strip) {
  const rules = plane.definition.flight
  if (plane.speed > rules.landingSpeed) return 'Slow to ' + rules.landingSpeed + ' m/s'
  if (Math.abs(plane.roll) > 0.24) return 'Level wings'
  if (Math.abs(plane.position.x - strip.x) > strip.width / 2 - 4 || Math.abs(plane.forward.x) > 0.22)
    return 'Line up'
  if (plane.velocity.y < -rules.maxSink || plane.forward.y < -0.2) return 'Ease descent'
  if (plane.velocity.y > 0.2 || plane.forward.y > 0.15) return 'Lower nose'
  return ''
}

export function jetMission(base) {
  const { jet } = base
  return {
    ...base,
    modern: true,
    player: { ...base.player, speed: jet.speed, paint: jet.paint },
    enemies: base.enemies.map((e) => ({ ...e, speed: jet.speed })),
    flight: { ...base.flight, ...jet.flight },
  }
}

// The mission owns the aircraft and their lifetimes. Simulation runs without
// a display or socket. Inject the pilot factory to replay scenarios in tests.
export class Mission {
  enemies = []
  downed = new Set()
  aspect = 1
  constructor(
    scene,
    definition,
    createPilot,
    ground,
    sound = () => {},
    modern = false,
    world = null,
    testFlight = false,
    forces = null
  ) {
    this.world = world
    this.base = definition
    this.waves = definition.waves
    this.rules = definition.combat
    this.scene = scene
    this.createPilot = createPilot
    this.sound = sound
    this.ground = ground
    this.combat = new Combat(scene, this.rules)
    this.reset(modern, testFlight, forces)
  }

  clear() {
    this.escort?.clear()
    this.escort = null
    this.wreckage?.dispose()
    this.wreckage = null
    for (const wreck of this.downed) wreck.dispose()
    this.downed.clear()
    this.defenses?.clear()
    if (!this.arena) for (const e of this.enemies) e.dispose()
    this.enemies.length = 0
    this.combat.clear()
  }

  reset(modern = this.modern, testFlight = this.testFlight, forces = null) {
    this.clear()
    this.arena = !!forces?.arena
    this.contacts = this.arena || testFlight ? null : new AircraftContacts()
    this.world?.setEscort?.(!!forces, this.arena)
    this.testFlight = testFlight
    this.defenses = !this.arena && !testFlight && this.world ? new AirfieldGuns(this) : null
    if (this.modern !== modern) {
      this.player?.dispose()
      this.modern = modern
      this.definition = modern ? jetMission(this.base) : this.base
      this.player = new PlayerPlane(this.definition)
      this.scene.add(this.player.mesh)
    } else this.player.reset()
    this.wave = testFlight ? 0 : this.waves.start
    this.quota = testFlight ? 0 : this.waves.initialQuota
    this.kills = 0
    this.score = this.waves.initialScore
    this.time = this.remainder = 0
    this.nextWave = this.nextSpawn = this.nextShot = this.serial = 0
    this.nextAttack = this.nextMissile = this.rules.enemyFireDelay
    this.crash = ''
    this.landingGuide = null
    this.message = ''
    this.noticeUntil = 0
    this.gunRounds = this.rules.gunCapacity
    this.reload = { gun: 0, missile: 0, interceptor: 0, bomb: 0 }
    this.pending = {}
    if (this.arena) return
    if (forces) {
      this.escort = new Escort(this, forces)
      return
    }
    const count = Math.min(this.waves.initialCount, this.definition.enemies.length, this.quota)
    for (let i = 0; i < count; i++) this.spawn(true)
  }

  spawn(opening = false) {
    let slot = 0
    while (this.enemies.some((e) => e.slot === slot)) slot++
    const id = this.serial++
    const enemy = new Enemy(this.definition, id, slot, this.createPilot(id))
    enemy.form(this.player, this.aspect, this.ground, opening)
    this.enemies.push(enemy)
    this.scene.add(enemy.mesh)
  }

  announce(message, duration) {
    this.message = message
    this.noticeUntil = this.time + duration
  }

  damage(amount = this.rules.enemyGunDamage, cause = 'Shot down', shot) {
    const player = this.player
    if (player.protection > 0 || player.health === 0) return
    markGunHit(player, shot)
    if (amount >= player.health) return this.wreck(cause)
    player.health -= amount
    player.protection = this.rules.protection
    this.sound('boom')
    this.announce('Taking fire', 0.92)
  }

  collision(plane) {
    if (plane.position.y > 340) return null
    for (const [x, y, z] of plane.definition.modern ? jetContacts : propContacts) {
      contact.set(x, y, z).applyQuaternion(plane.mesh.quaternion).add(plane.position)
      if (contact.y <= this.ground(contact.x, -contact.z)) return 'Terrain'
      const obstacle = this.world?.obstacle(contact, 0.2, 'Tree')
      if (obstacle) return obstacle
      if (this.defenses?.at(contact)) return 'Airfield gun'
    }
    return null
  }

  shotDown(plane) {
    const wreck = new Wreckage(plane, this.ground, this)
    this.scene.add(wreck)
    if (plane === this.player) this.wreckage = wreck
    else this.downed.add(wreck)
    return wreck
  }

  // One blast at the contact point, with debris from both airframes.
  // Multiplayer calls this from the host's confirmed deaths, never prediction.
  aircraftCrash(a, b) {
    if (b === this.player) [a, b] = [b, a]
    const wreck = new Wreckage(a, this.ground)
    if (b) wreck.addParts(b)
    this.scene.add(wreck)
    if (a === this.player || b === this.player) this.wreckage = wreck
    else if (this.escort && (a === this.escort.bomber || b === this.escort.bomber))
      this.escort.debris = wreck
    else this.downed.add(wreck)
    this.sound('boom', 1 / (1 + a.position.distanceTo(this.player.position) / 200))
  }

  resolveContacts() {
    for (const { a, b, point } of this.contacts.detect()) {
      if (!a.health || !b.health) continue
      for (const plane of [a, b]) {
        plane.position.copy(point)
        if (plane === this.player) {
          this.crash = 'Aircraft collision'
          plane.health = 0
          plane.mesh.visible = false
          plane.updateDamage(this.time)
          this.announce(this.crash, 2)
        } else if (this.escort) {
          plane.health = 0
          this.escort.removeUnit(plane)
        } else this.hit(plane, plane.health, 'collision')
      }
      this.aircraftCrash(a, b)
      if (this.escort && !this.escort.bomber.health) {
        this.escort.finish(false, 'Bomber lost', point, false)
        break
      }
      if (!this.player.health) break
    }
  }

  advanceDowned(dt) {
    for (const wreck of this.downed) {
      wreck.advance(dt)
      if (wreck.time >= 1.65) {
        wreck.dispose()
        this.downed.delete(wreck)
      }
    }
  }

  wreck(reason) {
    if (this.wreckage) return
    this.crash = reason
    this.player.health = 0
    this.player.mesh.visible = false
    this.player.updateDamage(this.time)
    if (reason === 'Shot down' && !this.player.grounded) {
      this.shotDown(this.player)
      this.sound('impact')
    } else {
      this.wreckage = new Wreckage(this.player, this.ground)
      this.scene.add(this.wreckage)
      this.sound('boom')
    }
    this.announce(this.crashDescription, 2)
  }

  get crashDescription() {
    if (
      !this.crash ||
      this.crash === 'Aircraft collision' ||
      this.crash === 'Shot down' ||
      this.crash === 'Hard landing' ||
      this.crash === 'Runway overrun'
    )
      return this.crash
    return this.crash + ' impact'
  }

  landingSites() {
    const config = this.world.config
    const p = this.player
    const direction = p.forward.z < 0 ? 1 : -1
    return [
      config.carrier,
      ...config.airfields.locations.map((_, i) =>
        nearestField(config, p.position.x, -p.position.z + 900 * direction, i)
      ),
    ]
  }

  manualLanding(input) {
    this.landingGuide = null
    const p = this.player
    if (
      !this.world ||
      p.grounded ||
      p.climbing ||
      p.approach ||
      p.engineOut ||
      p.stalled ||
      p.recovering ||
      p.position.y > 120
    )
      return 0
    const direction = p.forward.z < 0 ? 1 : -1
    for (const strip of this.landingSites()) {
      const range = (strip.s + p.position.z) * direction - strip.length / 2
      const height = p.position.y - strip.height - gearHeight
      if (
        range > 1050 ||
        range < -strip.length ||
        height < 0 ||
        height > Math.min(75, (range + strip.length) * 0.14) ||
        Math.abs(p.forward.x) > 0.4 ||
        Math.abs(p.position.x - strip.x) > strip.width / 2 + 24
      )
        continue
      if (!this.landingGuide || range < this.landingGuide.range)
        this.landingGuide = { strip, range, height, issue: landingIssue(p, strip) }
    }
    const guide = this.landingGuide
    if (!guide || guide.issue || input.pitch || input.boost || input.throttle > 0) return 0
    // Low power lets the plane settle on a shallow glide. Leave clearance
    // over the threshold and soften the last few meters. The pilot retains
    // full control of heading, bank, pitch and throttle.
    const clearance = (guide.range + 115) * 0.078
    const descent = Math.min(
      p.definition.flight.maxSink * 0.88,
      p.speed * 0.09,
      1.2 + guide.height * 0.8,
      Math.max(0, (guide.height - clearance) * 1.5)
    )
    return Math.max(0, descent + Math.min(0, p.forward.y * p.speed))
  }

  assistLanding() {
    const p = this.player
    if (p.grounded || p.offDeck || p.engineOut || p.recovering || p.stalled || !this.world) return
    if (p.speed < p.definition.flight.lowSpeed) {
      this.announce('Speed up before landing', 1.5)
      return
    }
    if (p.approach) {
      p.approach = null
      this.announce('Manual control', 1)
      return
    }
    const config = this.world.config
    const direction = p.forward.z < 0 ? 1 : -1
    const x = p.position.x,
      s = -p.position.z
    let best = Infinity
    for (const strip of this.landingSites()) {
      const range = (strip.s - s) * direction - strip.length / 2
      const height = p.position.y - strip.height
      const braking =
        Math.max(0, p.speed ** 2 - p.definition.flight.landingSpeed ** 2) /
        (2 * p.definition.flight.thrust)
      if (
        range < Math.max(80, braking) ||
        range > 1700 ||
        height < 3 ||
        height > range * 0.11 + 12 ||
        Math.abs(x - strip.x) > Math.min(110, range * 0.13) ||
        Math.abs(p.forward.x) > 0.28 ||
        Math.abs(p.forward.y) > 0.32 ||
        range >= best
      )
        continue
      best = range
      p.approach = { strip, direction }
    }
    if (!p.approach) {
      this.announce('Line up with a runway or deck', 1.5)
      return
    }
    p.bank = Math.atan2(Math.sin(p.bank), Math.cos(p.bank))
    p.climbing = false
    p.turn = p.pitch = p.bankRate = 0
    this.announce(p.approach.strip === config.carrier ? 'Carrier approach' : 'Runway approach', 1.2)
  }

  checkLanding() {
    const plane = this.player
    if (plane.engineOut || plane.recovering || plane.stalled) return
    const p = plane.position
    const rules = this.definition.flight
    if (plane.grounded) {
      if (onStrip(plane.strip, p.x, -p.z)) return
      if (plane.strip !== this.world?.config.carrier) return this.wreck('Runway overrun')
      plane.offDeck = true
      plane.grounded = plane.shade.visible = plane.landed = false
      this.announce('Off the deck', 1)
      return
    }
    const strip = this.world && stripAt(this.world.config, p.x, -p.z)
    if (!plane.climbing)
      plane.gear.visible = !!strip || !!plane.approach || plane.speed <= rules.landingSpeed
    if (!strip || p.y > strip.height + gearHeight || plane.climbing) return
    if (
      !onStrip(strip, p.x, -p.z, 1) ||
      p.y < strip.height + gearHeight - 0.3 ||
      landingIssue(plane, strip)
    ) {
      this.wreck('Hard landing')
      return
    }
    const x = p.x
    plane.touchdownRotation = plane.mesh.quaternion.clone()
    plane.park(strip, plane.forward.z > 0, -p.z - strip.s, plane.speed)
    plane.mesh.quaternion.copy(plane.touchdownRotation)
    p.x = x
    plane.landed = true
    plane.approach = null
    this.landingGuide = null
    this.announce('Touchdown', 1.5)
  }

  hit(enemy, damage = this.rules.gunDamage, kind = 'gun', shot) {
    if (this.escort) return this.escort.hit(enemy, damage, true, kind, shot)
    markGunHit(enemy, shot)
    enemy.threatUntil = this.time + 0.65
    enemy.health = Math.max(0, enemy.health - damage)
    if (enemy.health > 0) return
    if (kind === 'gun' && !enemy.grounded) this.shotDown(enemy)
    else if (kind !== 'collision') {
      this.combat.burst(enemy.position, true, 'aircraft')
      this.combat.explode(enemy)
      this.sound('boom')
    }
    enemy.dispose()
    this.enemies.splice(this.enemies.indexOf(enemy), 1)
    this.kills++
    this.score += this.waves.killPoints * this.wave
    this.announce('+' + this.waves.killPoints * this.wave, 0.64)
    if (this.kills === this.quota) {
      this.score += this.waves.clearBonus
      this.nextWave = this.time + this.waves.waveDelay
      this.announce('Wave clear   +' + this.waves.clearBonus, 2.1)
    } else this.nextSpawn = this.time + this.waves.respawnDelay
  }

  reinforcements() {
    if (this.nextWave && this.time >= this.nextWave) {
      this.nextWave = 0
      this.wave++
      this.kills = 0
      this.quota = Math.min(this.waves.maxQuota, this.quota + 1)
      this.player.health = Math.min(
        this.definition.player.health,
        this.player.health + this.waves.repair
      )
      this.announce('Wave ' + String(this.wave).padStart(2, '0'), 1.4)
      this.nextAttack = this.nextMissile = this.time + 4
      this.nextSpawn = 0
    }
    const limit = Math.min(
      this.definition.enemies.length,
      this.waves.initialCount + Math.floor((this.wave - this.waves.start + 1) / 3),
      this.quota - this.kills
    )
    if (this.time >= this.nextSpawn) while (this.enemies.length < limit) this.spawn()
  }

  // Compare where each contact will be when the missile reaches it. A
  // launched missile can change targets only while it has room to turn.
  target(missile = this.modern, shot = null) {
    const { lockAngle, lockRange } = missile ? this.definition.jet : this.rules
    let nearest = null,
      best = lockAngle
    for (const enemy of this.enemies) {
      if (enemy.waiting || enemy.health === 0) continue
      delta.subVectors(enemy.position, this.player.position)
      const range = delta.length()
      if (range > lockRange || range < 1) continue
      let error
      if (missile) {
        const origin = shot ? shot.position : this.player.position
        lead(origin, enemy, this.definition.jet.missileSpeed, predicted)
        if (shot) {
          delta.subVectors(predicted, origin)
          const remaining = delta.length() / shot.speed
          if (
            remaining > shot.ttl ||
            delta.angleTo(shot.velocity) >
              Math.min(shot.seeker.viewAngle, remaining * shot.turnRate * 0.65)
          )
            continue
        }
        error = delta.subVectors(predicted, this.player.position).angleTo(this.player.forward)
      } else {
        const angle = delta.angleTo(this.player.forward)
        if (angle >= 0.24) continue
        error = angle / Math.max(1, 66 / range)
      }
      if (error < best) {
        best = error
        nearest = enemy
      }
    }
    return nearest
  }

  attack(enemy) {
    // Keep new attacks out of the short final approach. Existing rounds
    // and missiles remain live and the pilot can still defend against them.
    if (
      enemy.grounded ||
      enemy.climbing ||
      this.player.grounded ||
      !enemy.patrol.contact ||
      this.onFinal ||
      ['patrol', 'extend', 'evade', 'climb'].includes(enemy.command?.mode)
    ) {
      enemy.burstLeft = 0
      return
    }
    if (enemy.burstLeft) {
      if (this.time < enemy.nextRound) return
    } else if (this.time - enemy.lastAttack < this.rules.enemyCooldown) return
    const p = enemy.position
    const jet = this.definition.jet
    if (this.modern && !enemy.burstLeft && this.time >= this.nextMissile && enemy.age > 2) {
      const range = p.distanceTo(this.player.position)
      const bearing = lead(p, this.player, jet.hostileSpeed, delta).sub(p)
      const travel = bearing.length() / jet.hostileSpeed
      const reach = jet.launchRanges[enemy.slot % jet.launchRanges.length]
      // Give the pilot time to react even on a head-on pass.
      if (
        range < reach &&
        travel > 1.25 &&
        travel < jet.missileLife &&
        bearing.angleTo(enemy.forward) < jet.lockAngle &&
        clearView(p, this.player.position, this.ground)
      ) {
        this.combat.launch(enemy, this.player, 'hostile')
        this.nextMissile = this.time + jet.hostileReload
        this.nextAttack = this.time + 1.2
        enemy.lastAttack = this.time
        return
      }
    }
    if (!enemy.burstLeft && this.time < this.nextAttack) return
    // Recheck the firing solution on every round so a break or a ridge
    // can cut a burst short. Wingmen can cover a missile pass with guns.
    if (
      !enemy.command?.fire ||
      p.distanceToSquared(this.player.position) > this.rules.attackRange ** 2
    ) {
      enemy.burstLeft = 0
      return
    }
    const direction = lead(p, this.player, this.rules.enemyProjectileSpeed, delta).sub(p).normalize()
    if (direction.dot(enemy.forward) < 0.93 || !clearView(p, this.player.position, this.ground)) {
      enemy.burstLeft = 0
      return
    }
    if (!enemy.burstLeft) {
      enemy.burstLeft = this.rules.enemyBurst
      enemy.lastAttack = this.time
      this.nextAttack = this.time + Math.max(0.85, 1.55 - this.wave * 0.12)
    }
    this.combat.fire(enemy, this.player, true)
    this.sound('shoot', 0.35)
    enemy.burstLeft--
    enemy.nextRound = this.time + this.rules.fireInterval
  }

  get onFinal() {
    const approach = this.player.approach || (!this.landingGuide?.issue && this.landingGuide)
    return !!approach && Math.abs(this.player.position.z + approach.strip.s) < 700
  }

  weapons(input) {
    const jet = this.definition.jet
    for (const key in this.reload) {
      this.reload[key] = Math.max(0, this.reload[key] - step)
    }
    if (!this.reload.gun && !this.gunRounds) this.gunRounds = this.rules.gunCapacity
    const drop = this.pending.bomb || input.bomb
    this.pending.bomb = false
    if (this.player.grounded || this.player.offDeck) {
      this.pending.fire = this.pending.gun = this.pending.intercept = false
      return
    }
    if (drop && !this.reload.bomb) {
      this.combat.drop(this.player)
      this.reload.bomb = this.rules.bombReload
      this.sound('release')
    }
    const primary = input.fire || this.pending.fire
    const guns = this.modern ? input.gun || this.pending.gun : primary
    if (guns && this.gunRounds && this.time >= this.nextShot) {
      const lock = this.target(false)
      if (lock) lock.threatUntil = this.time + 0.75
      this.combat.fire(this.player, lock, false, this)
      this.nextShot = this.time + this.rules.fireInterval
      if (--this.gunRounds === 0) this.reload.gun = this.rules.gunReload
      this.sound('shoot')
    }
    if (this.modern && primary && !this.reload.missile) {
      const lock = this.target()
      if (lock || this.testFlight || this.player.forward.y < -0.05) {
        if (lock) lock.threatUntil = this.time + 1
        this.combat.launch(this.player, lock, 'missile')
        this.reload.missile = jet.missileReload
        this.sound('launch')
      } else if (!this.message) this.announce('No missile lock', 0.8)
    }
    if (this.modern && (input.intercept || this.pending.intercept) && !this.reload.interceptor) {
      const threat = this.arena ? this.incomingMissile() : this.combat.nearestThreat(this.player)
      if (threat || this.testFlight) {
        this.combat.launch(this.player, threat, 'interceptor')
        this.reload.interceptor = jet.interceptorReload
        this.sound('launch')
      }
    }
    this.pending.fire = this.pending.gun = this.pending.intercept = false
  }

  update(elapsed, input) {
    // Keep a quick W or Boost tap even between physics ticks.
    if (this.player.engineOut && input.restart) this.pending.restart = true
    this.pending.bomb ||= input.bomb
    this.pending.fire ||= input.fire
    this.pending.gun ||= input.gun
    this.pending.intercept ||= input.intercept
    this.remainder += elapsed
    while (this.remainder >= step && this.player.health > 0 && !this.escort?.result) {
      this.remainder -= step
      this.time += step
      if (this.downed.size) this.advanceDowned(step)
      if (this.time >= this.noticeUntil) this.message = ''
      if (this.pending.restart) {
        input = { ...input, throttle: 1 }
        this.player.restartArmed = true
        this.pending.restart = false
      }
      if (this.contacts) {
        this.contacts.track(this.player)
        for (const enemy of this.enemies) this.contacts.track(enemy)
        if (this.escort) for (const ally of this.escort.friends) this.contacts.track(ally)
      }
      if (!this.escort || this.escort.cleared)
        this.player.fly(step, input, this.player.offDeck ? 0 : this.manualLanding(input))
      if (!this.player.offDeck) this.checkLanding()
      if (!this.player.health) break
      const p = this.player.position
      const crash = this.player.offDeck
        ? p.y <= this.ground(p.x, -p.z) + gearHeight
          ? 'Sea'
          : null
        : this.collision(this.player)
      if (crash) {
        this.wreck(crash)
        break
      }
      if (!this.arena && !this.testFlight && !this.escort) this.reinforcements()
      this.defenses?.update(this)
      if (this.escort) this.escort.update(step)
      else if (!this.arena)
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const enemy = this.enemies[i]
          enemy.fly(step, this)
          if (this.world && this.collision(enemy)) {
            this.hit(enemy, enemy.health, 'impact')
            continue
          }
          this.attack(enemy)
        }
      if (this.contacts) {
        this.resolveContacts()
        if (!this.player.health || this.escort?.result) break
      }
      this.weapons(input)
      this.combat.advance(step, this)
      this.player.updateDamage(this.time)
      if (!this.arena && !this.escort) for (const enemy of this.enemies) enemy.updateDamage(this.time)
    }
  }
}
