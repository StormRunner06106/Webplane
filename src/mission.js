import { Vector3 } from 'three'
import { Combat, lead } from './combat.js'
import { Enemy } from './enemy.js'
import { PlayerPlane } from './plane.js'

const delta = new Vector3()
const predicted = new Vector3()
const contact = new Vector3()
const airframePoints = [
  [0, 0, 0],
  [-2.9, 0, 0],
  [2.9, 0, 0],
  [-5.6, 0, 0],
  [5.6, 0, 0],
  [0, 0, -3.6],
  [0, 0, 4],
]
const step = 1 / 90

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
  aspect = 1
  constructor(scene, definition, createPilot, ground, sound = () => {}, modern = false, world = null) {
    this.world = world
    this.base = definition
    this.waves = definition.waves
    this.rules = definition.combat
    this.scene = scene
    this.createPilot = createPilot
    this.sound = sound
    this.ground = ground
    this.combat = new Combat(scene, this.rules)
    this.reset(modern)
  }

  clear() {
    for (const e of this.enemies) e.dispose()
    this.enemies.length = 0
    this.combat.clear()
  }

  reset(modern = this.modern) {
    this.clear()
    if (this.modern !== modern) {
      this.player?.dispose()
      this.modern = modern
      this.definition = modern ? jetMission(this.base) : this.base
      this.player = new PlayerPlane(this.definition)
      this.scene.add(this.player.mesh)
    } else this.player.reset()
    this.wave = this.waves.start
    this.quota = this.waves.initialQuota
    this.kills = 0
    this.score = this.waves.initialScore
    this.time = this.remainder = 0
    this.nextWave = this.nextSpawn = this.nextShot = this.serial = 0
    this.nextAttack = this.nextMissile = this.rules.enemyFireDelay
    this.shake = 0
    this.crash = ''
    this.message = ''
    this.noticeUntil = 0
    this.gunRounds = this.rules.gunCapacity
    this.reload = { gun: 0, missile: 0, interceptor: 0 }
    this.pending = {}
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

  damage() {
    const player = this.player
    if (player.protection > 0 || player.health === 0) return
    player.health--
    player.protection = this.rules.protection
    this.shake = 0.42
    this.sound('boom')
    this.announce('Taking fire', 0.92)
  }

  collision(plane) {
    if (plane.position.y > 340) return null
    for (const [x, y, z] of airframePoints) {
      contact
        .set(x, y, plane.definition.modern && z < 0 ? -5.8 : z)
        .applyQuaternion(plane.airframe)
        .add(plane.position)
      const obstacle = this.world?.obstacle(contact, 0.85)
      if (obstacle) return obstacle
      if (contact.y <= this.ground(contact.x, -contact.z) + 0.6) return 'Terrain'
    }
    return null
  }

  wreck(reason) {
    this.crash = reason
    this.player.health = 0
    this.combat.explode(this.player)
    this.sound('boom')
    this.announce(reason + ' impact', 2)
  }

  hit(enemy, damage = 1) {
    enemy.threatUntil = this.time + 0.65
    enemy.health = Math.max(0, enemy.health - damage)
    if (enemy.health > 0) return
    this.combat.explode(enemy)
    this.sound('boom')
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
      this.player.health = Math.min(this.definition.player.health, this.player.health + 1)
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
            delta.angleTo(shot.velocity) > Math.min(1.4, remaining * shot.turnRate * 0.65)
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
    const p = enemy.position
    const jet = this.definition.jet
    if (this.modern && this.time >= this.nextMissile && enemy.age > 2) {
      const range = p.distanceTo(this.player.position)
      const bearing = lead(p, this.player, jet.hostileSpeed, delta).sub(p)
      const travel = bearing.length() / jet.hostileSpeed
      const reach = jet.launchRanges[enemy.slot % jet.launchRanges.length]
      // Give the pilot time to react even on a head-on pass.
      if (
        range < reach &&
        travel > 1.25 &&
        travel < jet.missileLife &&
        bearing.angleTo(enemy.forward) < jet.lockAngle
      ) {
        this.combat.launch(enemy, this.player, 'hostile')
        this.nextMissile = this.time + jet.hostileReload
        this.nextAttack = this.time + 4
        enemy.lastAttack = this.time
        return
      }
    }
    if (
      !enemy.command.fire ||
      this.combat.incoming ||
      this.time < this.nextAttack ||
      this.time - enemy.lastAttack < this.rules.enemyCooldown
    )
      return
    if (p.distanceToSquared(this.player.position) > this.rules.attackRange ** 2) return
    const direction = lead(p, this.player, this.rules.enemyProjectileSpeed, delta).sub(p).normalize()
    if (direction.dot(enemy.forward) < 0.93) return
    this.combat.fire(enemy, this.player, true)
    enemy.lastAttack = this.time
    this.nextAttack = this.time + Math.max(1.15, 2.9 - this.wave * 0.23)
  }

  weapons(input) {
    const jet = this.definition.jet
    for (const key in this.reload) {
      this.reload[key] = Math.max(0, this.reload[key] - step)
    }
    if (!this.reload.gun && !this.gunRounds) this.gunRounds = this.rules.gunCapacity
    const primary = input.fire || this.pending.fire
    const guns = this.modern ? input.gun || this.pending.gun : primary
    if (guns && this.gunRounds && this.time >= this.nextShot) {
      const lock = this.target(false)
      if (lock) lock.threatUntil = this.time + 0.75
      this.combat.fire(this.player, lock)
      this.shake = Math.max(this.shake, 0.035)
      this.nextShot = this.time + this.rules.fireInterval
      if (--this.gunRounds === 0) this.reload.gun = this.rules.gunReload
      this.sound('shoot')
    }
    if (this.modern && primary && !this.reload.missile) {
      const lock = this.target()
      if (lock) {
        lock.threatUntil = this.time + 1
        this.combat.launch(this.player, lock, 'missile')
        this.reload.missile = jet.missileReload
        this.sound('launch')
      } else if (!this.message) this.announce('No missile lock', 0.8)
    }
    if (this.modern && (input.intercept || this.pending.intercept) && !this.reload.interceptor) {
      const threat = this.combat.nearestThreat(this.player)
      if (threat) {
        this.combat.launch(this.player, threat, 'interceptor')
        this.reload.interceptor = jet.interceptorReload
        this.sound('launch')
      }
    }
    this.pending.fire = this.pending.gun = this.pending.intercept = false
  }

  update(elapsed, input) {
    this.pending.fire ||= input.fire
    this.pending.gun ||= input.gun
    this.pending.intercept ||= input.intercept
    this.remainder += elapsed
    while (this.remainder >= step && this.player.health > 0) {
      this.remainder -= step
      this.time += step
      this.shake = Math.max(0, this.shake - step)
      if (this.time >= this.noticeUntil) this.message = ''
      this.player.fly(step, input)
      const p = this.player.position
      const ground = this.ground(p.x, -p.z)
      const crash = this.collision(this.player)
      if (crash || p.y <= ground + 1.6) {
        this.wreck(crash || 'Terrain')
        break
      }
      this.reinforcements()
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const enemy = this.enemies[i]
        enemy.fly(step, this)
        if (this.world && this.collision(enemy)) {
          this.hit(enemy, enemy.health)
          continue
        }
        this.attack(enemy)
      }
      this.weapons(input)
      this.combat.advance(step, this)
    }
  }
}
