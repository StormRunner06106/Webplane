import { Group } from 'three'
import { Mission } from './mission.js'

const step = 1 / 90
const neutral = { turn: 0, pitch: 0, throttle: 0, strafe: 0 }
const axis = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0)
const rounded = (n) => Math.round(n * 100) / 100
const xyz = (v) => v.toArray().map(rounded)
export const validName = (name) => typeof name === 'string' && /^[a-zA-Z0-9_-]{1,16}$/.test(name)
export const teamLimit = 8

// One simulation, owned by the host tab. Peers send controls only, never
// coordinates, hit claims, timers or scores. Each pilot flies a PlayerPlane.
class Sortie extends Mission {
  incomingMissile() {
    let best,
      range = Infinity
    for (const pilot of this.match.pilots.values()) {
      if (pilot.team === this.player.team) continue
      for (const shot of pilot.sortie.combat.rounds) {
        if (shot.kind !== 'missile' || shot.target !== this.player || shot.ttl <= 0) continue
        const d = shot.position.distanceToSquared(this.player.position)
        if (d < range) {
          best = shot
          range = d
        }
      }
    }
    return best
  }

  hit(enemy, damage, kind) {
    this.match.damage(this.player.id, enemy.id, damage, kind)
  }

  surfaceHit(shot, point, surface, normal) {
    const b = this.match
    b.impacts.push({
      id: ++b.sequence,
      time: b.time,
      key: this.player.id + '/' + shot.id,
      heavy: shot.kind !== 'gun',
      point: xyz(point),
      surface,
      normal: xyz(normal),
    })
    if (b.impacts.length > 64) b.impacts.shift()
  }

  blast(point) {
    for (const enemy of this.enemies) {
      const distance = enemy.position.distanceTo(point)
      if (distance < this.rules.bombRadius)
        this.hit(enemy, Math.ceil(120 * (1 - distance / this.rules.bombRadius)), 'bomb')
    }
  }

  wreck(reason) {
    this.match.down(this.player.id, reason)
  }
}

export class Battle {
  pilots = new Map()
  departed = []
  time = 0
  remainder = 0
  started = false
  paused = false
  winner = null
  events = []
  impacts = []
  sequence = 0

  constructor(definition, world, modern) {
    this.definition = definition
    this.world = world
    this.modern = modern
    world.setEscort(true, true)
  }

  notice(text) {
    this.events.push({ id: ++this.sequence, text, time: this.time })
    if (this.events.length > 8) this.events.shift()
  }

  count(team) {
    let n = 0
    for (const p of this.pilots.values()) if (p.team === team) n++
    return n
  }

  join(id, name, team) {
    if (this.winner) return 'Match finished'
    if (!validName(name) || !['A', 'B'].includes(team)) return 'Choose a callsign and team'
    if (this.pilots.has(id)) return 'Already flying'
    for (const p of this.pilots.values())
      if (p.name.toLowerCase() === name.toLowerCase()) return 'Callsign taken'
    if (this.departed.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      return 'This pilot has already left the match'
    if (this.count(team) + this.departed.filter((p) => p.team === team).length >= teamLimit)
      return 'Team full'
    const sortie = new Sortie(
      new Group(),
      this.definition,
      null,
      this.world.floor,
      undefined,
      this.modern,
      this.world,
      false,
      { arena: true },
    )
    sortie.match = this
    const p = { id, name, team, sortie, lives: 3, kills: 0, deaths: 0, respawn: 0, slot: 0 }
    while ([...this.pilots.values()].some((other) => other.team === team && other.slot === p.slot))
      p.slot++
    this.pilots.set(id, p)
    this.spawn(p)
    this.notice(name + ' joined Team ' + team)
    this.started ||= !!(this.count('A') && this.count('B'))
    return null
  }

  spawn(p) {
    const m = p.sortie
    if (p.deaths) m.reset(this.modern, false, { arena: true })
    const plane = m.player
    const north = p.team === 'B'
    const strip = north ? this.world.config.airfields.locations[0] : this.world.config.carrier
    plane.park(strip, north, (north ? 1 : -1) * (strip.length / 2 - 40 - 19 * Math.floor(p.slot / 2)))
    plane.position.x += p.slot % 2 ? 7 : -7
    plane.id = p.id
    plane.team = p.team
    plane.name = p.name
    p.input = { ...neutral }
    p.pulse = {}
    p.respawn = 0
    p.shield = this.time + 5
    p.attacker = null
    p.repair = 0
    p.reason = ''
  }

  remove(id) {
    const p = this.pilots.get(id)
    if (!p) return
    // Leaving forfeits unused lives. Preserve the row and kill credit through
    // the result screen, including a kill awarded after the shooter leaves.
    if (this.started && !this.winner) {
      const { name, team, kills, deaths, lives } = p
      const row = { name, team, kills, deaths, lives: 0, left: lives > 0 }
      this.departed.push(row)
      for (const other of this.pilots.values()) if (other.attacker === p) other.attacker = row
    }
    p.sortie.player.health = 0
    p.sortie.clear()
    p.sortie.player.dispose()
    this.pilots.delete(id)
    this.notice(p.name + ' left')
    this.checkWinner()
  }

  clear() {
    for (const id of this.pilots.keys()) this.remove(id)
  }

  checkWinner() {
    if (!this.started || this.winner) return
    const alive = new Set()
    for (const p of this.pilots.values()) if (p.lives > 0) alive.add(p.team)
    if (alive.size < 2) this.winner = alive.values().next().value || 'Draw'
  }

  setPaused(value) {
    this.paused = value
    for (const p of this.pilots.values()) {
      p.input = { ...neutral }
      p.pulse = {}
    }
  }

  controls(id, input) {
    const p = this.pilots.get(id)
    if (!p || !input || this.paused || this.winner || !this.started || !p.sortie.player.health) return
    for (const key of Object.keys(neutral)) p.input[key] = axis(input[key])
    for (const key of ['boost', 'fire', 'gun', 'intercept', 'bomb', 'restart', 'assist']) {
      p.input[key] = input[key] === true
      p.pulse[key] ||= p.input[key]
    }
    p.lastInput = this.time
  }

  damage(id, victim, amount, kind = 'gun') {
    const shooter = this.pilots.get(id),
      p = this.pilots.get(victim)
    if (
      !shooter ||
      !p ||
      p.team === shooter.team ||
      !p.sortie.player.health ||
      this.time < p.shield ||
      this.paused ||
      this.winner
    )
      return
    p.attacker = shooter
    p.hitAt = this.time
    p.sortie.player.health = Math.max(0, p.sortie.player.health - amount)
    p.sortie.player.protection = p.sortie.rules.protection
    if (!p.sortie.player.health)
      this.down(p.id, kind === 'gun' ? 'Shot down' : kind === 'missile' ? 'Missile impact' : 'Bomb blast')
  }

  down(id, reason) {
    const p = this.pilots.get(id)
    if (!p || !p.lives || p.respawn || this.winner || this.paused) return
    p.sortie.player.health = 0
    p.lives--
    p.deaths++
    p.reason = reason
    if (p.lives) p.respawn = this.time + 20
    const killer = p.attacker && this.time - p.hitAt <= 6 ? p.attacker : null
    if (killer) killer.kills++
    this.notice(killer ? killer.name + ' shot down ' + p.name : p.name + ' · ' + reason)
  }

  update(dt) {
    if (!this.started || this.winner || this.paused) return
    this.remainder += dt
    while (this.remainder >= step && !this.winner) {
      this.remainder -= step
      this.time += step
      for (const p of this.pilots.values()) {
        if (p.respawn && this.time + 1e-8 >= p.respawn) this.spawn(p)
      }
      for (const p of this.pilots.values()) {
        const m = p.sortie,
          plane = m.player
        if (!plane.health) {
          if (m.combat.rounds.length) m.combat.clear()
          continue
        }
        m.enemies.length = 0
        for (const other of this.pilots.values())
          if (other.team !== p.team && other.sortie.player.health) m.enemies.push(other.sortie.player)
        if (this.time - p.lastInput > 0.6) p.input = { ...neutral }
        const input = { ...p.input }
        for (const key in p.pulse) if (p.pulse[key]) input[key] = true
        p.pulse = {}
        if (input.assist) m.assistLanding()
        p.input.assist = p.input.restart = p.input.bomb = false
        m.update(step, input)
        if (plane.health && plane.grounded && plane.strip.repair && plane.landed && plane.speed <= 20) {
          p.repair += 20 * step
          const heal = Math.floor(p.repair)
          p.repair -= heal
          plane.health = Math.min(plane.spec.health, plane.health + heal)
        } else p.repair = 0
      }
      this.checkWinner()
    }
  }

  snapshot() {
    const pilots = [],
      shots = []
    for (const p of this.pilots.values()) {
      const { id, name, team, lives, kills, deaths, reason, sortie: m } = p
      const a = m.player
      pilots.push({
        id,
        name,
        team,
        lives,
        kills,
        deaths,
        reason,
        wait: p.respawn ? Math.ceil(p.respawn - this.time) : 0,
        hp: a.health,
        pos: xyz(a.position),
        vel: xyz(a.velocity),
        q: a.mesh.quaternion.toArray().map((v) => Math.round(v * 10000) / 10000),
        frame: a.airframe.toArray().map((v) => Math.round(v * 10000) / 10000),
        bank: rounded(a.bank),
        speed: rounded(a.speed),
        heading: rounded(a.heading),
        grounded: a.grounded,
        climbing: a.climbing,
        landed: a.landed,
        gear: a.gear.visible,
        offDeck: a.offDeck,
        engineOut: a.engineOut,
        stalled: a.stalled,
        restartArmed: a.restartArmed,
        recovering: a.recovering,
        protection: rounded(a.protection),
        assist: !!a.approach,
        guide: m.landingGuide && {
          issue: m.landingGuide.issue,
          range: rounded(m.landingGuide.range),
          s: m.landingGuide.strip.s,
        },
        strip: a.strip?.s,
        gun: m.gunRounds,
        reload: { ...m.reload },
        message: m.message,
      })
      if (a.health)
        for (const r of m.combat.rounds) {
          if (r.ttl <= 0) continue
          shots.push([id, r.id, r.kind, r.target?.id, ...xyz(r.mesh.position), ...xyz(r.velocity)])
        }
    }
    return {
      time: rounded(this.time),
      modern: this.modern,
      started: this.started,
      paused: this.paused,
      winner: this.winner,
      pilots,
      departed: this.departed.map((p) => ({ ...p })),
      shots,
      events: this.events.slice(),
      impacts: this.impacts.filter((hit) => this.time - hit.time < 0.25),
    }
  }
}
