import { Group } from 'three'
import { Mission } from './mission.js'
import { AircraftContacts } from './aircraft-contacts.js'
import { markGunHit } from './bullet-holes.js'

const step = 1 / 90
const neutral = { turn: 0, pitch: 0, throttle: 0, strafe: 0 }
const axis = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0)
const rounded = (n) => Math.round(n * 100) / 100
const xyz = (v) => v.toArray().map(rounded)
export const validName = (name) => typeof name === 'string' && /^[a-zA-Z0-9_-]{1,16}$/.test(name)
export const teamLimit = 8
const startingLives = 3

// Use the same rule on the host and on received scoreboards. Include pilots
// between spawns and those whose connection dropped mid-flight.
export function matchResult(pilots, departed = []) {
  let a = null,
    b = null
  for (const roster of [pilots, departed]) {
    for (const p of roster) {
      if (
        !Number.isInteger(p.lives) ||
        p.lives < 0 ||
        p.lives > startingLives ||
        p.lives + p.deaths !== startingLives
      )
        return null
      if (!p.lives && (p.hp || p.wait || p.respawn || p.sortie?.player.health)) return null
      if (p.team === 'A') a = (a ?? 0) + p.lives
      else if (p.team === 'B') b = (b ?? 0) + p.lives
      else return null
    }
  }
  if (a === null || b === null || (a && b)) return null
  return a ? 'A' : b ? 'B' : 'Draw'
}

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

  hit(enemy, damage, kind, shot) {
    this.match.damage(this.player.id, enemy.id, damage, kind, shot)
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
  contacts = new AircraftContacts()
  pilots = new Map()
  departed = []
  time = 0
  remainder = 0
  started = false
  paused = false
  winner = null
  waitingFor = null
  loss = false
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

  join(id, name, team, seat) {
    if (this.winner) return 'Match finished'
    if (!validName(name) || !['A', 'B'].includes(team)) return 'Choose a callsign and team'
    if (this.pilots.has(id)) return 'Already flying'
    for (const p of this.pilots.values())
      if (p.name.toLowerCase() === name.toLowerCase()) return 'Callsign taken'
    const returning = this.departed.find(
      (p) => p.id === id || (seat && p.seat === seat) || p.name.toLowerCase() === name.toLowerCase(),
    )
    if (returning) {
      if (returning.seat !== seat) return 'Callsign reserved for a returning pilot'
      if (!returning.lives) return 'This pilot is out of lives'
      if (returning.team !== team || returning.name.toLowerCase() !== name.toLowerCase())
        return 'Rejoin with your original pilot ID and team'
      this.departed.splice(this.departed.indexOf(returning), 1)
      returning.id = returning.sortie.player.id = id
      this.pilots.set(id, returning)
      if (returning.respawn && returning.respawn <= this.time) this.spawn(returning)
      this.notice(returning.name + ' rejoined Team ' + team)
      this.checkWinner()
      return null
    }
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
    const p = {
      id,
      name,
      team,
      seat,
      sortie,
      lives: startingLives,
      kills: 0,
      respawn: 0,
      slot: 0,
      get deaths() {
        return startingLives - this.lives
      },
    }
    const roster = [...this.pilots.values(), ...this.departed]
    while (roster.some((other) => other.team === team && other.slot === p.slot)) p.slot++
    this.pilots.set(id, p)
    this.spawn(p)
    this.notice(name + ' joined Team ' + team)
    this.started ||= !!(this.count('A') && this.count('B'))
    this.checkWinner()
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
    p.collisionWith = undefined
  }

  remove(id) {
    const p = this.pilots.get(id)
    if (!p) return
    // Preserve the original aircraft, health and respawn deadline.
    if (this.started && !this.winner) {
      p.input = { ...neutral }
      p.pulse = {}
      p.sortie.combat.clear()
      for (const other of this.pilots.values()) {
        for (const shot of other.sortie.combat.rounds) {
          if (shot.target === p.sortie.player) shot.target = null
        }
      }
      this.departed.push(p)
    } else this.disposePilot(p)
    this.pilots.delete(id)
    this.notice(p.name + ' left')
    this.checkWinner()
  }

  disposePilot(p) {
    p.sortie.clear()
    p.sortie.player.dispose()
  }

  clear() {
    for (const p of this.pilots.values()) this.disposePilot(p)
    for (const p of this.departed) this.disposePilot(p)
    this.pilots.clear()
    this.departed.length = 0
  }

  checkWinner() {
    this.loss = false
    if (!this.started || this.winner) return
    this.winner = matchResult(this.pilots.values(), this.departed)
    let a = false,
      b = false
    for (const p of this.pilots.values()) {
      if (p.lives && p.team === 'A') a = true
      if (p.lives && p.team === 'B') b = true
    }
    const waitingFor = this.winner || (a && b) ? null : a ? 'B' : 'A'
    if (waitingFor && !this.waitingFor) this.resetInputs()
    this.waitingFor = waitingFor
  }

  get running() {
    return this.started && !this.winner && !this.paused && !this.waitingFor
  }

  setPaused(value) {
    this.paused = value
    this.resetInputs()
  }

  resetInputs() {
    for (const p of this.pilots.values()) {
      p.input = { ...neutral }
      p.pulse = {}
    }
  }

  controls(id, input) {
    const p = this.pilots.get(id)
    if (!p || !input || !this.running || !p.sortie.player.health) return
    for (const key of Object.keys(neutral)) p.input[key] = axis(input[key])
    for (const key of ['boost', 'fire', 'gun', 'intercept', 'bomb', 'restart', 'assist']) {
      p.input[key] = input[key] === true
      p.pulse[key] ||= p.input[key]
    }
    p.lastInput = this.time
  }

  damage(id, victim, amount, kind = 'gun', shot) {
    const shooter = this.pilots.get(id),
      p = this.pilots.get(victim)
    if (
      !shooter ||
      !p ||
      p.team === shooter.team ||
      !p.sortie.player.health ||
      this.time < p.shield ||
      !this.running
    )
      return
    p.attacker = shooter
    markGunHit(p.sortie.player, shot)
    p.hitAt = this.time
    p.sortie.player.health = Math.max(0, p.sortie.player.health - amount)
    p.sortie.player.protection = p.sortie.rules.protection
    if (!p.sortie.player.health)
      this.down(
        p.id,
        kind === 'gun' ? 'Shot down' : kind === 'missile' ? 'Missile impact' : 'Bomb blast',
      )
  }

  down(id, reason, collisionWith) {
    const p = this.pilots.get(id)
    if (!p || !p.lives || p.respawn || !this.running) return
    p.sortie.player.health = 0
    p.lives--
    this.loss = true
    p.reason = reason
    p.collisionWith = collisionWith
    if (p.lives) p.respawn = this.time + 20
    const killer = !collisionWith && p.attacker && this.time - p.hitAt <= 6 ? p.attacker : null
    if (killer) killer.kills++
    this.notice(killer ? killer.name + ' shot down ' + p.name : p.name + ' · ' + reason)
  }

  update(dt) {
    if (!this.running) return
    this.remainder += dt
    while (this.remainder >= step && this.running) {
      this.remainder -= step
      this.time += step
      for (const p of this.pilots.values()) {
        if (p.respawn && this.time + 1e-8 >= p.respawn) this.spawn(p)
        this.contacts.track(p.sortie.player)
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
          if (plane.health === plane.spec.health) plane.gunHits = undefined
        } else p.repair = 0
      }
      // Both aircraft lose one life, regardless of team or weapon protection.
      for (const { a, b, point } of this.contacts.detect()) {
        if (!a.health || !b.health) continue
        a.position.copy(point)
        b.position.copy(point)
        this.down(a.id, 'Aircraft collision', b.id)
        this.down(b.id, 'Aircraft collision', a.id)
      }
      // Resolve all deaths in the same physics step before deciding a draw.
      if (this.loss) this.checkWinner()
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
        collisionWith: p.collisionWith,
        wait: p.respawn ? Math.ceil(p.respawn - this.time) : 0,
        hp: a.health,
        gunHits: a.gunHits,
        pos: xyz(a.position),
        vel: xyz(a.velocity),
        q: a.mesh.quaternion.toArray().map((v) => Math.round(v * 10000) / 10000),
        frame: a.airframe.toArray().map((v) => Math.round(v * 10000) / 10000),
        bank: rounded(a.bank),
        pitch: rounded(a.pitch),
        turn: rounded(a.turn),
        throttle: rounded(a.throttle),
        strafe: a.strafe,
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
      waitingFor: this.waitingFor,
      winner: this.winner,
      pilots,
      departed: this.departed.map(({ name, team, kills, deaths, lives }) => ({
        name,
        team,
        kills,
        deaths,
        lives,
        left: true,
      })),
      shots,
      events: this.events.slice(),
      impacts: this.impacts.filter((hit) => this.time - hit.time < 0.25),
    }
  }
}
