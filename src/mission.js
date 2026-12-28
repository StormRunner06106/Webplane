import { Vector3 } from 'three'
import { Combat, lead } from './combat.js'
import { Enemy } from './enemy.js'
import { PlayerPlane } from './plane.js'
import { terrain } from './world.js'

const delta = new Vector3()
const step = 1 / 90

// The mission owns the aircraft and their lifetimes. Simulation runs without
// a display or socket. Inject the pilot factory to replay scenarios in tests.
export class Mission {
  player = new PlayerPlane()
  enemies = []
  aspect = 1
  constructor(scene, createPilot, sound = () => {}, ground = terrain) {
    this.scene = scene
    this.createPilot = createPilot
    this.sound = sound
    this.ground = ground
    this.combat = new Combat(scene)
    scene.add(this.player.mesh)
    this.reset()
  }

  reset() {
    for (const e of this.enemies) e.dispose()
    this.enemies.length = 0
    this.combat.clear()
    this.player.reset()
    this.wave = 1
    this.quota = 5
    this.kills = this.score = 0
    this.time = this.remainder = 0
    this.nextWave = this.nextSpawn = this.nextShot = this.serial = 0
    this.nextAttack = 5
    this.shake = 0
    this.message = ''
    this.noticeUntil = 0
    this.trigger = false
    for (let i = 0; i < 3; i++) this.spawn(true)
  }

  spawn(opening = false) {
    let slot = 0
    while (this.enemies.some((e) => e.slot === slot)) slot++
    const enemy = new Enemy(slot, this.createPilot(this.serial++))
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
    player.protection = 2.3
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
    this.score += 100 * this.wave
    this.announce('+' + 100 * this.wave, 0.64)
    if (this.kills === this.quota) {
      this.score += 500
      this.nextWave = this.time + 2.7
      this.announce('Wave clear   +500', 2.1)
    } else this.nextSpawn = this.time + 1.3
  }

  reinforcements() {
    if (this.nextWave && this.time >= this.nextWave) {
      this.nextWave = 0
      this.wave++
      this.kills = 0
      this.quota = Math.min(10, 4 + this.wave)
      this.player.health = Math.min(3, this.player.health + 1)
      this.announce('Wave ' + String(this.wave).padStart(2, '0'), 1.4)
      this.nextAttack = this.time + 4
      this.nextSpawn = 0
    }
    const limit = Math.min(5, 3 + Math.floor(this.wave / 3), this.quota - this.kills)
    if (this.time >= this.nextSpawn) while (this.enemies.length < limit) this.spawn()
  }

  // The reticle and the guns both follow the nose, including in side views.
  target() {
    let nearest = null,
      best = 0.084
    for (const enemy of this.enemies) {
      delta.subVectors(enemy.position, this.player.position)
      const range = delta.length()
      if (range > 300 || range < 1) continue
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
    if (!enemy.command.fire || this.time < this.nextAttack || this.time - enemy.lastAttack < 3.2) return
    const p = enemy.position
    if (p.distanceToSquared(this.player.position) > 215 ** 2) return
    const direction = lead(p, this.player, 155, delta).sub(p).normalize()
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
      if (p.y < ground + 5) {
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
        this.nextShot = this.time + 0.104
        this.sound('shoot')
      }
    }
  }
}
