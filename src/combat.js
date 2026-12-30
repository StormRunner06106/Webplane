import {
  BoxGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { MissileTrail } from './trail.js'
import { Impacts } from './impacts.js'
import { flashDuration, muzzleFlashes, tracerBatch } from './gunfire.js'

const tracer = new BoxGeometry(0.13, 0.13, 4.75)
const spark = new IcosahedronGeometry(1, 0)
const white = new MeshBasicMaterial({ color: 0xfff5b6 })
const red = new MeshBasicMaterial({ color: 0xff3814 })
const gold = new MeshBasicMaterial({ color: 0xffb638 })
const smoke = new MeshBasicMaterial({ color: 0x485261 })
const rocket = new CylinderGeometry(0.09, 0.24, 3.4, 8).rotateX(Math.PI / 2)
const exhaust = new CylinderGeometry(0.26, 0.025, 6, 8).rotateX(Math.PI / 2)
const cyan = new MeshBasicMaterial({ color: 0x55ffed })
const casing = new MeshBasicMaterial({ color: 0x35483f })
const bombBody = new CylinderGeometry(0.34, 0.41, 2.1, 10).rotateX(Math.PI / 2)
const fin = new BoxGeometry(1.25, 0.07, 0.58)
const gravity = 9.81
const bombOffset = 1.35
const ejectionSpeed = 32
const nose = new Vector3(0, 0, 1)
const steering = new Quaternion()
const direction = new Vector3()
const course = new Vector3()
const surfaceNormal = new Vector3()
const dropVelocity = new Vector3()
const exhaustPoint = new Vector3()
const relative = new Vector3(),
  impact = new Vector3(),
  muzzle = new Vector3()

// Keep individual transforms and lifetimes. Batch tracers and sparks
// after the scene matrices are current for each camera pass.
export function makeRoundBatches(scene) {
  const capacity = 256
  const material = new MeshBasicMaterial()
  const tracers = tracerBatch(capacity)
  const sparks = new InstancedMesh(spark, material, capacity)
  const batches = [tracers, sparks]
  for (const batch of batches) {
    batch.frustumCulled = false
    batch.instanceMatrix.setUsage(DynamicDrawUsage)
    batch.setColorAt(0, material.color)
    batch.instanceColor.setUsage(DynamicDrawUsage)
    scene.add(batch)
  }
  const transform = new Matrix4()
  const viewRotation = new Matrix3()
  const wing = new Vector3()
  const flash = muzzleFlashes(scene)
  function submit(batch, mesh, camera, frustum) {
    if (!frustum.intersectsObject(mesh)) return
    transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
    batch.setMatrixAt(batch.count, transform)
    batch.setColorAt(batch.count++, mesh.material.color)
  }
  return function prepare(combat, camera, frustum) {
    flash(combat)
    viewRotation.setFromMatrix4(camera.matrixWorldInverse)
    tracers.count = sparks.count = 0
    for (const { kind, mesh, pair } of combat.rounds) {
      if (kind !== 'gun') continue
      // Fall back to individual draws for overflow, never drop a projectile.
      mesh.visible = tracers.count === capacity
      if (mesh.visible) continue
      if (!pair || combat.time >= pair.end || tracers.count + 2 > capacity) {
        submit(tracers, mesh, camera, frustum)
        continue
      }
      // An AI burst still has one damage test. Draw both wing paths
      // converging on that trajectory without doubling its damage.
      if (!frustum.intersectsObject(mesh)) continue
      wing.copy(pair.offset).applyMatrix3(viewRotation)
      const spread = (pair.end - combat.time) / pair.duration
      for (const side of [-1, 1]) {
        transform.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
        const e = transform.elements
        e[12] += wing.x * side * spread
        e[13] += wing.y * side * spread
        e[14] += wing.z * side * spread
        e[8] -= wing.x * side / pair.distance
        e[9] -= wing.y * side / pair.distance
        e[10] -= wing.z * side / pair.distance
        tracers.setMatrixAt(tracers.count, transform)
        tracers.setColorAt(tracers.count++, mesh.material.color)
      }
    }
    for (const { mesh } of combat.particles) {
      mesh.visible = sparks.count === capacity
      if (!mesh.visible) submit(sparks, mesh, camera, frustum)
    }
    for (const batch of batches) {
      batch.visible = batch.count > 0
      if (!batch.visible) continue
      // Camera-relative transforms preserve precision even far from the carrier.
      batch.matrixWorld.copy(camera.matrixWorld)
      for (const attribute of [batch.instanceMatrix, batch.instanceColor]) {
        attribute.addUpdateRange(0, batch.count * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
  }
}

// Solve |target + velocity * t - muzzle| = projectileSpeed * t.
export function lead(origin, target, speed, out) {
  const v = target.velocity
  relative.subVectors(target.position, origin)
  const a = speed * speed - v.lengthSq()
  const b = relative.dot(v)
  if (a <= 0) return out.copy(target.position)
  const t = (b + Math.sqrt(b * b + a * relative.lengthSq())) / a
  return out.copy(target.position).addScaledVector(v, t)
}

// Both the sight and the gun pair use the same aim point. A nearby
// surface moves the convergence in front of the obstruction.
export function gunAim(plane, target, mission, out) {
  if (target) return lead(plane.position, target, plane.definition.combat.projectileSpeed, out)
  const range = plane.definition.hud.reticleDistance
  if (mission) {
    for (let d = 4; d < range; d++) {
      out.copy(plane.position).addScaledVector(plane.forward, d)
      if (
        out.y <= mission.ground(out.x, -out.z) ||
        mission.world?.obstacle(out, 0.12) ||
        mission.defenses?.at(out)
      )
        return out
    }
  }
  return out.copy(plane.position).addScaledVector(plane.forward, range)
}

// Use the same downward impulse for the sight and the released bomb.
function bombVelocity(plane, out) {
  out.copy(plane.velocity)
  out.y -= ejectionSpeed
  return out
}

// Project the bomb's ballistic path into the actual valley for the sight.
export function bombAim(mission, out) {
  const plane = mission.player
  bombVelocity(plane, dropVelocity)
  const step = 10 / Math.max(50, plane.speed)
  for (let t = step; t < 30; t += step) {
    out.copy(plane.position).addScaledVector(dropVelocity, t)
    out.y -= bombOffset + (gravity * t * t) / 2
    if (out.y <= mission.ground(out.x, -out.z)) {
      let lo = t - step,
        hi = t
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) * 0.5
        out.copy(plane.position).addScaledVector(dropVelocity, mid)
        out.y -= bombOffset + (gravity * mid * mid) / 2
        if (out.y <= mission.ground(out.x, -out.z)) hi = mid
        else lo = mid
      }
      return true
    }
    if (out.distanceToSquared(plane.position) > 1300 ** 2) break
  }
  return false
}

export class Combat {
  flashes = new Map()
  nextId = 0
  rail = 1
  rounds = []
  particles = []
  trails = new Set()
  impacts = null
  lastBomb = null
  nextImpactSound = 0
  time = 0
  constructor(scene, rules) {
    this.rules = rules
    this.scene = scene
  }

  get incomingCount() {
    let count = 0
    for (const r of this.rounds) if (r.kind === 'hostile' && r.ttl > 0) count++
    return count
  }

  get incoming() {
    return this.incomingCount > 0
  }

  nearestThreat(player) {
    let nearest = null,
      distance = Infinity
    for (const shot of this.rounds) {
      if (shot.kind !== 'hostile' || shot.target !== player || shot.ttl <= 0) continue
      const d = player.position.distanceToSquared(shot.position)
      if (d < distance) {
        distance = d
        nearest = shot
      }
    }
    return nearest
  }

  // Display a round from the match host. Its hit tests and guidance are
  // already simulated there, so the viewer only animates the model/trail.
  remoteRound(kind, opposing) {
    const mesh = new Mesh(kind === 'gun' ? tracer : kind === 'bomb' ? bombBody : rocket,
      kind === 'gun' ? white : kind === 'bomb' ? casing : opposing ? red : kind === 'interceptor' ? cyan : white)
    this.scene.add(mesh)
    const shot = {kind,mesh,position:mesh.position,velocity:new Vector3(),ttl:1,viewUntil:Infinity}
    if (kind !== 'gun' && kind !== 'bomb') {
      shot.trail = new MissileTrail(opposing ? 'hostile' : kind)
      this.trails.add(shot.trail)
      this.scene.add(shot.trail)
    }
    return shot
  }

  launch(plane, target, kind) {
    const interceptor = kind === 'interceptor'
    const hostile = kind === 'hostile'
    const jet = plane.definition.jet
    const speed = jet[kind + 'Speed']
    const mesh = new Mesh(rocket, hostile ? red : white)
    const plume = new Mesh(exhaust, hostile ? red : interceptor ? cyan : gold)
    plume.position.z = -4.6
    mesh.add(plume)
    mesh.position.copy(plane.position)
    if (!hostile) {
      mesh.position.add(muzzle.set(this.rail * 3.2, -0.55, 0).applyQuaternion(plane.airframe))
      this.rail *= -1
    }
    direction.copy(plane.forward)
    if (interceptor && target) direction.subVectors(target.position, plane.position).normalize()
    mesh.position.addScaledVector(direction, 3)
    mesh.quaternion.setFromUnitVectors(nose, direction)
    this.scene.add(mesh)
    const trail = new MissileTrail(kind)
    this.scene.add(trail)
    this.trails.add(trail)
    const shot = {
      trail,
      id: this.nextId++,
      kind,
      target,
      hostile,
      mesh,
      position: mesh.position,
      ttl: jet.missileLife,
      velocity: direction.clone().multiplyScalar(speed),
      speed,
      turnRate: interceptor
        ? 5
        : hostile
          ? jet.seeker.turnRate
          : jet.seeker.playerTurnRate ?? jet.seeker.turnRate,
      seeker: jet.seeker,
      lostTime: 0,
    }
    // The interceptor draws the seeker away, including on a rear approach.
    if (interceptor && target) target.target = shot
    this.rounds.push(shot)
  }

  guide(shot, dt, mission) {
    if (shot.kind === 'missile') {
      const lock = mission.target(true, shot)
      if (lock && lock !== shot.target) {
        shot.target = lock
        shot.lostTime = 0
      }
    }
    const { target, mesh, position, kind } = shot
    if (!target) return
    if (target.health === 0 || target.ttl <= 0) {
      shot.ttl = 0
      return
    }
    direction.subVectors(target.position, position).normalize()
    course.copy(shot.velocity).normalize()
    if (kind === 'missile' || (kind === 'hostile' && !target.kind)) {
      // A turning aircraft can still be on a collision course. Only lose
      // sight when it actually leaves the missile's view. Even then the
      // round can coast into a nearby aircraft before the lock times out.
      const visible = course.dot(direction) >= Math.cos(shot.seeker.viewAngle)
      shot.lostTime = visible ? 0 : shot.lostTime + dt
      if (shot.lostTime >= shot.seeker.grace) {
        shot.ttl = 0
        if (!mission.message) mission.announce(shot.hostile ? 'Missile evaded' : 'Missile lost lock', 1)
        return
      }
      if (!visible) return
      lead(position, target, shot.speed, direction).sub(position).normalize()
    }
    // Rotate about the shortest arc from the *current* course. A seeker
    // can face aft without a discontinuity at the model's negative Z axis.
    steering.setFromUnitVectors(course, direction).multiply(mesh.quaternion)
    mesh.quaternion.rotateTowards(steering, shot.turnRate * dt)
    shot.velocity.copy(nose).applyQuaternion(mesh.quaternion).multiplyScalar(shot.speed)
    if (kind === 'interceptor' && position.distanceToSquared(target.position) < 8 ** 2) {
      shot.ttl = target.ttl = 0
      mission.announce('Missile intercepted', 1.1)
      mission.sound('boom')
    }
  }

  flashGuns(plane) {
    this.flashes.set(plane, this.time)
  }

  fire(plane, target, hostile = false, mission = null) {
    const speed = hostile ? this.rules.enemyProjectileSpeed : this.rules.projectileSpeed
    let merge
    if (!plane.spec.bomber) this.flashGuns(plane)
    if (hostile) lead(plane.position, target, speed, impact)
    else {
      gunAim(plane, target, mission, impact)
      const distance = Math.max(
        4,
        Math.min(plane.definition.hud.reticleDistance, impact.distanceTo(plane.position) - 5)
      )
      const axis = impact.clone().sub(plane.position).normalize()
      merge = {
        point: plane.position.clone().addScaledVector(axis, distance),
        velocity: axis.multiplyScalar(speed),
        time: (distance - 2.15) / speed,
      }
      impact.copy(merge.point)
    }
    for (const side of hostile ? [0] : [-1, 1]) {
      muzzle
        .set(side * 1.95, 0.025, hostile ? -3.9 : -2.15)
        .applyQuaternion(plane.mesh.quaternion)
        .add(plane.position)
      const mesh = new Mesh(tracer, white)
      mesh.position.copy(muzzle)
      mesh.lookAt(impact)
      let pair
      if (hostile && !plane.spec.bomber) {
        const distance = Math.max(4, Math.min(plane.definition.hud.reticleDistance, impact.distanceTo(muzzle) - 5))
        const duration = distance / speed
        const offset = new Vector3(1.95, 0, 0).applyQuaternion(plane.mesh.quaternion)
        pair = { offset, distance, duration, end: this.time + duration }
      }
      this.scene.add(mesh)
      const velocity = impact.clone().sub(muzzle)
      if (merge) velocity.divideScalar(merge.time)
      else velocity.setLength(speed)
      this.rounds.push({
        id: this.nextId++,
        kind: 'gun',
        mesh,
        hostile,
        pair,
        merge,
        mergeIn: merge?.time,
        velocity,
        ttl: hostile ? 2.8 : velocity.y < -1 ? 3.5 : 1.35,
      })
    }
  }

  // AI gunners aim independently of the player's sight, including the
  // bomber's rear turret. The round still has to reach its moving target.
  fireUnit(plane, victim) {
    this.fire(plane, victim, true)
    const shot = this.rounds.at(-1)
    shot.victim = victim
    shot.hostile = plane.hostile
    if (!plane.hostile) shot.mesh.material = cyan
    if (plane.spec.bomber) {
      const origin = shot.mesh.position
      origin.copy(plane.position).addScaledVector(plane.forward, -10)
      origin.y += 1.5
      lead(origin, victim, this.rules.enemyProjectileSpeed, impact)
      shot.velocity.subVectors(impact, origin).setLength(this.rules.enemyProjectileSpeed)
      shot.mesh.lookAt(impact)
    }
  }

  drop(plane, objective = null) {
    const mesh = new Mesh(bombBody, casing)
    const cap = new Mesh(spark, gold)
    cap.scale.set(0.39, 0.39, 0.5)
    cap.position.z = 1
    mesh.add(cap)
    for (const angle of [0, Math.PI / 2]) {
      const tail = new Mesh(fin, casing)
      tail.rotation.z = angle
      tail.position.z = -0.95
      mesh.add(tail)
    }
    mesh.position.copy(plane.position)
    mesh.position.y -= bombOffset
    this.scene.add(mesh)
    const bomb = {
      objective,
      id: this.nextId++,
      kind: 'bomb',
      hostile: objective === 'carrier',
      mesh,
      position: mesh.position,
      velocity: bombVelocity(plane, new Vector3()),
      ttl: 30,
      viewUntil: Infinity,
    }
    if (!objective) this.lastBomb = bomb
    this.rounds.push(bomb)
  }

  fireGroundGun(origin, aim, ceiling, victim) {
    const gun = this.rules.airfieldGun
    const mesh = new Mesh(tracer, white)
    mesh.position.copy(origin)
    mesh.lookAt(aim)
    this.scene.add(mesh)
    const velocity = aim.clone().sub(origin).setLength(gun.speed)
    this.rounds.push({
      id: this.nextId++,
      kind: 'gun',
      hostile: true,
      mesh,
      velocity,
      ceiling,
      victim,
      ttl: gun.range / gun.speed,
    })
  }

  explode(plane, count = 23) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2,
        r = 4 + Math.random() * 17
      const mesh = new Mesh(spark, i < 5 ? white : i < 16 ? gold : red)
      mesh.position.copy(plane.position)
      mesh.scale.setScalar(2.35)
      const velocity = new Vector3(
        r * Math.cos(a),
        Math.random() * 25 - 9,
        r * Math.sin(a)
      ).addScaledVector(plane.velocity, plane.kind ? 0.07 : 0.55)
      this.scene.add(mesh)
      this.particles.push({ mesh, velocity, life: 0.51 + Math.random() * 0.44 })
    }
  }

  burst(point, heavy, surface, normal) {
    if (!this.impacts) {
      this.impacts = new Impacts()
      this.scene.add(this.impacts)
    }
    this.impacts.burst(point, this.time, heavy, surface, normal)
  }

  moveShot(shot, dt, mission) {
    // Finish the two inward paths at the same instant, even when a
    // physics tick straddles the join. Both rounds then follow one ray.
    if (shot.merge) {
      const before = Math.min(dt, shot.mergeIn)
      if (this.moveSegment(shot, before, mission)) return true
      shot.mergeIn -= before
      if (shot.mergeIn > 0) return false
      shot.mesh.position.copy(shot.merge.point)
      shot.velocity.copy(shot.merge.velocity)
      shot.mesh.quaternion.setFromUnitVectors(nose, direction.copy(shot.velocity).normalize())
      shot.merge = null
      dt -= before
    }
    return this.moveSegment(shot, dt, mission)
  }

  moveSegment(shot, dt, mission) {
    const point = shot.mesh.position
    const floor = mission.ground
    // A tracer travels almost four meters per tick. Probe the segment so
    // the burst stays on the near side of slopes and narrow structures.
    const steps = Math.ceil(shot.velocity.length() * dt)
    for (let i = 0; i < steps; i++) {
      point.addScaledVector(shot.velocity, dt / steps)
      const x = point.x,
        s = -point.z
      const height = floor(x, s)
      const gun = !shot.hostile && mission.defenses?.at(point)
      const object = mission.world?.obstacle(point, 0.12)
      if (!gun && !object && point.y > height) continue
      const surface = gun || object ? 'object' : height === 0 ? 'water' : 'land'
      surfaceNormal.set(0, 1, 0)
      if (!object && !gun) {
        point.y = height
        if (surface === 'land') {
          surfaceNormal
            .set(floor(x - 0.5, s) - floor(x + 0.5, s), 1, floor(x, s + 0.5) - floor(x, s - 0.5))
            .normalize()
        }
      } else point.addScaledVector(shot.velocity, -dt / steps)
      const destroyed = !shot.hostile && mission.defenses?.strike(mission, point, shot.kind, gun)
      const heavy = shot.kind !== 'gun' || destroyed
      if (mission.arena) mission.surfaceHit(shot, point, surface, surfaceNormal)
      else this.burst(point, heavy, surface, surfaceNormal)
      if (mission.arena && shot.kind === 'bomb') mission.blast(point)
      if (shot.objective) mission.escort.impact(shot.objective, point)
      else if (shot.kind === 'bomb' && !destroyed && !mission.combat.incoming)
        mission.announce(surface === 'water' ? 'Bomb splash' : 'Bomb impact', 0.9)
      if (heavy || this.time >= this.nextImpactSound) {
        const distance = point.distanceTo(mission.player.position)
        mission.sound(
          heavy ? 'boom' : surface === 'water' ? 'splash' : 'impact',
          1 / (1 + distance / 160)
        )
        this.nextImpactSound = this.time + 0.09
      }
      return true
    }
    return false
  }

  advance(dt, mission) {
    this.time += dt
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const shot = this.rounds[i]
      const point = shot.mesh.position
      shot.ttl -= dt
      if (shot.kind === 'bomb') {
        shot.velocity.y -= gravity * dt * 0.5
        shot.mesh.quaternion.setFromUnitVectors(nose, dropVelocity.copy(shot.velocity).normalize())
      }
      if (shot.target && shot.ttl > 0) this.guide(shot, dt, mission)
      const struckSurface = shot.ttl > 0 && this.moveShot(shot, dt, mission)
      if (shot.kind === 'bomb') shot.velocity.y -= gravity * dt * 0.5
      if (shot.ceiling !== undefined && point.y >= shot.ceiling) shot.ttl = 0
      if (shot.ttl > 0) {
        if (shot.trail) {
          exhaustPoint.copy(point).addScaledVector(shot.velocity, -2 / shot.speed)
          shot.trail.emit(exhaustPoint, this.time)
        }
        if (struckSurface) {
          shot.ttl = 0
          if (shot.kind === 'hostile' && !this.incoming && !mission.message)
            mission.announce('Missile evaded', 1)
        }
      }
      // Physics steps are at most 1/90 s. Even at closing speed a round
      // crosses less than the collision diameter in one step.
      if (shot.ttl > 0 && shot.victim) {
        const victim = shot.victim
        const radius = victim.spec.bomber ? 9 : this.rules.enemyRadius
        if (
          victim.health &&
          point.distanceToSquared(victim.position) < radius ** 2 &&
          (shot.ceiling === undefined || victim.position.y < shot.ceiling)
        ) {
          mission.escort.hit(victim, this.rules.enemyGunDamage, false, 'gun', shot)
          shot.ttl = 0
        }
      } else if (shot.ttl > 0 && shot.hostile && shot.kind !== 'bomb') {
        const player = mission.player.position
        // The edge of the aircraft's hit sphere can extend below the gun ceiling.
        if (
          (shot.ceiling === undefined || player.y < shot.ceiling) &&
          point.distanceToSquared(player) < this.rules.playerRadius ** 2
        ) {
          if (shot.kind === 'hostile') mission.damage(this.rules.enemyMissileDamage, 'Missile')
          else mission.damage(this.rules.enemyGunDamage, 'Shot down', shot)
          shot.ttl = 0
        }
      } else if (shot.ttl > 0 && shot.kind !== 'interceptor' && shot.kind !== 'bomb') {
        for (const enemy of mission.enemies) {
          if (enemy.waiting) continue
          if (point.distanceToSquared(enemy.position) < this.rules.enemyRadius ** 2) {
            mission.hit(enemy, shot.kind === 'missile' ? this.rules.missileDamage : this.rules.gunDamage, shot.kind, shot)
            shot.ttl = 0
            break
          }
        }
      }
      if (shot.ttl <= 0) {
        if (shot.kind === 'bomb') shot.viewUntil = this.time + 1.4
        if (!struckSurface && shot.kind !== 'gun' && mission.player.health) this.explode(shot, 8)
        shot.mesh.removeFromParent()
        this.rounds.splice(i, 1)
        if (!mission.player.health) break
      }
    }
    this.updateEffects(dt)
  }

  updateEffects(dt) {
    for (const [plane, time] of this.flashes) {
      if (!plane.health || this.time - time >= flashDuration) this.flashes.delete(plane)
    }
    if (this.lastBomb && this.time >= this.lastBomb.viewUntil) this.lastBomb = null
    if (this.impacts) {
      this.impacts.material.uniforms.time.value = this.time
      if (this.time >= this.impacts.end) {
        this.impacts.dispose()
        this.impacts = null
      }
    }
    for (const trail of this.trails) {
      trail.material.uniforms.time.value = this.time
      if (this.time >= trail.end) {
        trail.dispose()
        this.trails.delete(trail)
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life -= dt
      p.velocity.y -= dt * 16
      p.mesh.position.addScaledVector(p.velocity, dt)
      p.mesh.rotation.x += dt * 5
      p.mesh.rotation.z += dt * 3
      p.mesh.scale.setScalar(Math.max(0.01, p.life) * 3.1)
      if (p.life < 0.41) p.mesh.material = smoke
      if (p.life <= 0) {
        p.mesh.removeFromParent()
        this.particles.splice(i, 1)
      }
    }
  }
  clear() {
    this.rail = 1
    this.flashes.clear()
    this.lastBomb = null
    this.impacts?.dispose()
    this.impacts = null
    this.nextImpactSound = 0
    for (const trail of this.trails) trail.dispose()
    this.trails.clear()
    this.time = 0
    for (const p of [...this.particles, ...this.rounds]) p.mesh.removeFromParent()
    this.particles.length = this.rounds.length = 0
  }
}
