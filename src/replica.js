import { Vector3, Quaternion } from 'three'
import { Plane } from './plane.js'
import { teammatePaint } from './aircraft.js'
import { Impacts } from './impacts.js'
import { report } from './audio.js'

const position = new Vector3(),
  normal = new Vector3(),
  rotation = new Quaternion()

// Both cockpits render the same flight frames, including the host. Smooth
// heading changes between frames, without moving the authoritative hitboxes.
export class Replica {
  planes = new Map()
  rounds = new Map()
  lastHit = 0

  constructor(m, id) {
    this.m = m
    this.id = id
    this.planes.set(id, m.player)
    this.effects = new Impacts()
    m.scene.add(this.effects)
    this.strips = [m.world.config.carrier, ...m.world.config.airfields.locations]
  }

  apply(state) {
    const m = this.m
    this.state = state
    this.elapsed = 0
    const me = state.pilots.find((p) => p.id === this.id)
    this.me = me
    if (me.hp && m.wreckage) {
      m.wreckage.dispose()
      m.wreckage = null
    }
    m.enemies.length = 0
    m.teammates = []
    m.time = state.time
    m.score = me.kills
    m.reload = me.reload
    m.message = me.message
    m.gunRounds = me.gun
    const strip = (s) => this.strips.find((field) => field.s === s)
    m.landingGuide = me.guide && { ...me.guide, strip: strip(me.guide.s) }
    for (const [id, p] of this.planes) {
      if (!state.pilots.some((person) => person.id === id)) {
        p.dispose()
        this.planes.delete(id)
      }
    }
    let collisions
    for (const data of state.pilots) {
      const hostile = data.team !== me.team
      let p = this.planes.get(data.id)
      if (!p) {
        p = new Plane(
          m.definition,
          { ...m.definition.player, paint: teammatePaint },
          hostile,
        )
        m.scene.add(p.mesh)
        this.planes.set(data.id, p)
      }
      if (p !== m.player && data.hp) (hostile ? m.enemies : m.teammates).push(p)
      const killed = p.sample && p.health && !data.hp
      if (!p.sample || !p.health || !data.hp) {
        p.position.fromArray(data.pos)
        p.mesh.quaternion.fromArray(data.q)
        p.airframe.fromArray(data.frame)
      }
      p.sample = data
      p.id = data.id
      p.name = data.name
      p.team = data.team
      p.health = data.hp
      p.gunHits = data.gunHits
      if (p === m.player) {
        p.turn = data.turn ?? 0
        p.pitch = data.pitch ?? 0
        p.strafe = data.strafe ?? 0
        p.throttle = data.throttle ?? data.speed
      }
      p.mesh.visible = !!data.hp
      p.velocity.fromArray(data.vel)
      for (const key of [
        'heading',
        'speed',
        'bank',
        'grounded',
        'climbing',
        'landed',
        'offDeck',
        'engineOut',
        'stalled',
        'recovering',
        'restartArmed',
        'protection',
      ])
        p[key] = data[key]
      p.strip = strip(data.strip)
      p.approach = data.assist
        ? {
            strip: m
              .landingSites()
              .reduce((a, b) => (Math.abs(a.s + p.position.z) < Math.abs(b.s + p.position.z) ? a : b)),
          }
        : null
      p.gear.visible = data.gear
      p.shade.visible = data.grounded
      if (killed) {
        if (data.collisionWith) {
          collisions ??= new Map()
          collisions.set(data.id, p)
        } else if (data.reason === 'Shot down' && !data.grounded) {
          m.shotDown(p)
          if (p === m.player) report('impact')
        } else {
          this.effects.burst(p.position, state.time, true, 'aircraft')
          m.combat.explode(p)
          report('boom')
        }
      }
    }
    if (collisions) {
      for (const p of collisions.values()) {
        const partner = collisions.get(p.sample.collisionWith)
        if (partner) collisions.delete(partner.id)
        m.aircraftCrash(p, partner)
      }
    }
    this.syncRounds(state)
  }

  syncRounds(state) {
    const c = this.m.combat
    const active = new Map()
    c.time = state.time
    c.lastBomb = null
    for (const [owner, id, kind, target, x, y, z, vx, vy, vz] of state.shots) {
      const key = owner + '/' + id
      const opposing = this.planes.get(owner)?.team !== this.me.team
      const threat = opposing && kind === 'missile' && target === this.id
      let r = this.rounds.get(key)
      if (!r) {
        r = c.remoteRound(kind, opposing)
        if (kind === 'gun' && this.planes.has(owner)) c.flashGuns(this.planes.get(owner))
        if (owner === this.id || threat)
          report(kind === 'gun' ? 'shoot' : kind === 'bomb' ? 'release' : 'launch')
      }
      r.kind = threat ? 'hostile' : kind
      r.target = threat ? this.m.player : null
      r.position.set(x, y, z)
      r.velocity.set(vx, vy, vz)
      r.mesh.lookAt(position.copy(r.position).add(r.velocity))
      if (kind === 'bomb' && owner === this.id) c.lastBomb = r
      active.set(key, r)
    }
    for (const hit of state.impacts) {
      if (hit.id <= this.lastHit) continue
      this.lastHit = hit.id
      this.effects.burst(
        position.fromArray(hit.point),
        state.time,
        hit.heavy,
        hit.surface,
        normal.fromArray(hit.normal),
      )
      if (hit.heavy || state.time >= c.nextImpactSound) {
        report(
          hit.heavy ? 'boom' : hit.surface === 'water' ? 'splash' : 'impact',
          1 / (1 + position.distanceTo(this.m.player.position) / 160),
        )
        c.nextImpactSound = state.time + 0.09
      }
    }
    for (const [key, r] of this.rounds)
      if (!active.has(key)) {
        r.mesh.removeFromParent()
        if (r.kind !== 'gun' && !state.impacts.some((hit) => hit.key === key)) {
          this.effects.burst(r.position, state.time, true, 'aircraft')
          report('boom', 0.35)
        }
      }
    this.rounds = active
    c.rounds = [...active.values()]
  }

  animate(dt) {
    if (!this.state) return
    if (!this.state.paused || this.state.winner) {
      this.m.advanceDowned(dt)
      this.m.wreckage?.advance(dt)
    }
    const moving = this.state.started && !this.state.paused && !this.state.waitingFor && !this.state.winner
    const advance = moving ? Math.min(dt, Math.max(0, 0.08 - this.elapsed)) : 0
    this.elapsed += advance
    const time = this.state.time + this.elapsed
    const weight = 1 - Math.exp(-34 * dt)
    for (const p of this.planes.values()) {
      const data = p.sample
      p.position.lerp(position.fromArray(data.pos).addScaledVector(p.velocity, this.elapsed), weight)
      p.mesh.quaternion.slerp(rotation.fromArray(data.q).normalize(), weight)
      p.airframe.slerp(rotation.fromArray(data.frame).normalize(), weight)
      p.forward.set(0, 0, -1).applyQuaternion(p.airframe)
      p.updateDamage(time)
      if (p !== this.m.player && p.team === this.me.team) p.animateEngine(time)
    }
    for (const r of this.rounds.values()) {
      r.position.addScaledVector(r.velocity, advance)
      if (advance) r.trail?.emit(r.position, time)
    }
    this.effects.material.uniforms.time.value = time
    this.m.combat.time = time
    this.m.combat.updateEffects(advance)
  }

  clear() {
    this.effects.dispose()
    for (const p of this.planes.values()) if (p !== this.m.player) p.dispose()
    this.m.teammates = null
    for (const key of ['sample', 'name', 'team', 'id']) delete this.m.player[key]
  }
}
