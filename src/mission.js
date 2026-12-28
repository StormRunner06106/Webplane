import { Vector3 } from 'three'
import { Combat, lead } from './combat.js'
import { Enemy } from './enemy.js'
import { PlayerPlane } from './plane.js'

const delta = new Vector3()
const step = 1 / 90

// The mission owns the aircraft and their lifetimes. Simulation runs without
// a display or socket. Inject the pilot factory to replay scenarios in tests.
export class Mission {
  enemies = []
  aspect = 1
  constructor(scene, definition, createPilot, ground, sound = () => {}) {
    this.definition = definition
    this.player = new PlayerPlane(definition)
    this.waves = definition.waves
    this.rules = definition.combat
    this.scene = scene
    this.createPilot = createPilot
    this.sound = sound
    this.ground = ground
    this.combat = new Combat(scene, this.rules)
    scene.add(this.player.mesh)
    this.reset()
  }

  reset() {
    for (const e of this.enemies) e.dispose()
    this.enemies.length = 0
    this.combat.clear()
    this.player.reset()
    this.wave = this.waves.start
    this.quota = this.waves.initialQuota
    this.kills = 0
    this.score = this.waves.initialScore
    this.time = this.remainder = 0
    this.nextWave = this.nextSpawn = this.nextShot = this.serial = 0
    this.nextAttack = this.rules.enemyFireDelay
    this.shake = 0
    this.message = ''
    this.noticeUntil = 0
    this.trigger = false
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

  damage(ground) {
    const player = this.player
    if (player.protection > 0 || player.health === 0) return
    player.health--
    player.protection = this.rules.protection
    this.shake = 0.42
    this.sound('boom')
    this.announce(ground ? 'Terrain hit' : 'Taking fire', 0.92)
  }

  hit(enemy) {
    enemy.threatUntil = this.time + 0.65
    if (--enemy.health > 0) return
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
      this.nextAttack = this.time + 4
      this.nextSpawn = 0
    }
    const limit = Math.min(
      this.definition.enemies.length,
      this.waves.initialCount + Math.floor((this.wave - this.waves.start + 1) / 3),
      this.quota - this.kills
    )
    if (this.time >= this.nextSpawn) while (this.enemies.length < limit) this.spawn()
  }

  // The reticle and the guns both follow the nose, including in side views.
  target() {
    let nearest = null,
      best = this.rules.lockAngle
    for (const enemy of this.enemies) {
      delta.subVectors(enemy.position, this.player.position)
      const range = delta.length()
      if (range > this.rules.lockRange || range < 1) continue
      const angle = delta.angleTo(this.player.forward)
      const error = angle / Math.max(1, 66 / range)
      if (error < best && angle < 0.24) {
        best = error
        nearest = enemy
      }
    }
    return nearest
  }

  attack(enemy) {
    if (
      !enemy.command.fire ||
      this.time < this.nextAttack ||
      this.time - enemy.lastAttack < this.rules.enemyCooldown
    )
      return
    const p = enemy.position
    if (p.distanceToSquared(this.player.position) > this.rules.attackRange ** 2) return
    const direction = lead(p, this.player, this.rules.enemyProjectileSpeed, delta).sub(p).normalize()
    if (direction.dot(enemy.forward) < 0.93) return
    this.combat.fire(enemy, this.player, true)
    enemy.lastAttack = this.time
    this.nextAttack = this.time + Math.max(1.15, 2.9 - this.wave * 0.23)
  }

  update(elapsed, input) {
    this.trigger ||= input.fire
    this.remainder += elapsed
    while (this.remainder >= step && this.player.health > 0) {
      this.remainder -= step
      this.time += step
      this.shake = Math.max(0, this.shake - step)
      if (this.time >= this.noticeUntil) this.message = ''
      this.player.fly(step, input)
      const p = this.player.position
      const ground = this.ground(p.x, -p.z)
      if (p.y < ground + this.definition.flight.clearance) {
        this.damage(true)
        if (!this.player.health) break
        this.player.recover(ground)
      }
      this.reinforcements()
      for (const enemy of this.enemies) {
        enemy.fly(step, this)
        this.attack(enemy)
      }
      this.combat.advance(step, this)
      if (this.player.health > 0 && (input.fire || this.trigger) && this.time >= this.nextShot) {
        const lock = this.target()
        if (lock) lock.threatUntil = this.time + 0.75
        this.combat.fire(this.player, lock)
        this.trigger = false
        this.shake = Math.max(this.shake, 0.035)
        this.nextShot = this.time + this.rules.fireInterval
        this.sound('shoot')
      }
    }
  }
}
