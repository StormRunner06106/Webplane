import { Vector3 } from 'three'

const delta = new Vector3()
const airborne = (p) => p.health > 0 && !p.grounded && !p.offDeck

// Four aircraft share assignments and radio reports. Only a pilot's own
// sighting can supply a firing solution or a moving target to its controller.
export class EnemyFlight {
  members = new Set()
  lastSeen = -Infinity
  position = new Vector3()
  velocity = new Vector3()

  constructor(escort) {
    this.escort = escort
  }

  add(p) {
    this.members.add(p)
    p.flight = this
    p.role = ['intercept', 'cover', 'strike', 'intercept'][p.id % 4]
    p.rejoin = new Vector3()
    p.recoverUntil = 0
  }

  // Split a pair of escorts between pilots when the ranges are comparable.
  // A fighter at point-blank range still takes precedence.
  defender(p) {
    const { player, time, ground } = this.escort.m
    const canFight = airborne(player) && !this.escort.m.onFinal
    if (p.threatUntil > time && canFight) p.engagedUntil = time + p.patrol.rules.searchTime
    // Stay with the same opponent through the merge. This only reserves
    // the assignment. Patrol still decides what the pilot can see and fire at.
    if (canFight && p.engagedUntil > time) return player
    if (
      p.target &&
      p.target !== player &&
      p.target !== this.escort.bomber &&
      airborne(p.target) &&
      p.patrol.subject === p.target &&
      time - p.patrol.lastSeen < 10 &&
      p.position.distanceToSquared(p.target.position) < 750 ** 2
    )
      return p.target
    let choice,
      best = Infinity
    for (const ally of this.escort.friends) {
      if (ally === this.escort.bomber || !airborne(ally)) continue
      const d = p.position.distanceTo(ally.position)
      if (d > 400 || !p.patrol.visible(p, ally, time, ground)) continue
      let score = d - (p.target === ally ? 55 : 0)
      for (const mate of this.members) {
        if (mate !== p && mate.target === ally && mate.recoverUntil <= time && d > 150) score += 165
      }
      if (score < best) {
        best = score
        choice = ally
      }
    }

    if (canFight) {
      const closing = delta.subVectors(p.position, player.position).dot(player.velocity) > 0
      const cover = p.role === 'cover' && closing
      const range = cover ? p.patrol.range : Math.min(400, Math.max(220, best))
      if (delta.lengthSq() < range * range && p.patrol.visible(p, player, time, ground)) return player
    }
    return choice
  }

  scan(p) {
    const m = this.escort.m
    const strike = p.role === 'strike' || (this.escort.hostiles < 3 && p.id === 0 && m.time > 65)
    const target = this.defender(p) || (strike ? null : this.escort.bomber)
    if (p.target !== target) p.burst = 0
    p.target = target
    p.patrol.scan(p, m, target)
    if (target === m.player && p.patrol.contact) p.engagedUntil = m.time + p.patrol.rules.searchTime
    if (target === this.escort.bomber && p.patrol.contact) {
      this.position.copy(p.patrol.position)
      this.velocity.copy(p.patrol.velocity)
      this.lastSeen = m.time
    }
  }

  // Recover speed before climbing. Faster aircraft trade some of their
  // extra speed for altitude, then rejoin the fight from above.
  breakOff(p, time) {
    p.recoverUntil = time + 5
    p.burst = 0
    const reserve = Math.max(0, p.speed ** 2 - p.spec.speed ** 2) / (2 * 9.81)
    p.rejoin.copy(p.position).addScaledVector(p.forward, 720)
    p.rejoin.y = Math.max(115, p.position.y + Math.min(90, reserve))
  }

  goal(p, time) {
    const patrol = p.patrol
    if (p.recoverUntil > time) return p.rejoin
    if (!p.target) return this.escort.ship
    const age = time - this.lastSeen
    if (
      p.target === this.escort.bomber &&
      !patrol.contact &&
      this.lastSeen > patrol.lastSeen &&
      age < 6
    ) {
      // Approach the reported intercept from different sides. Reports
      // expire and never update from a hidden bomber's live position.
      const waypoint = patrol.waypoint.copy(this.position).addScaledVector(this.velocity, age + 1.5)
      waypoint.x += p.id % 2 ? -135 : 135
      waypoint.y += 35 * (p.id % 3)
      return waypoint
    }
    return patrol.goal(p, time)
  }
}
