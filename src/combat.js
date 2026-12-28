import { BoxGeometry, IcosahedronGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'

const tracer = new BoxGeometry(0.13, 0.13, 4.75)
const spark = new IcosahedronGeometry(1, 0)
const white = new MeshBasicMaterial({ color: 0xfff5b6 })
const red = new MeshBasicMaterial({ color: 0xff3814 })
const gold = new MeshBasicMaterial({ color: 0xffb638 })
const smoke = new MeshBasicMaterial({ color: 0x485261 })
const relative = new Vector3(),
  impact = new Vector3(),
  muzzle = new Vector3()

// Solve |target + velocity * t - muzzle| = projectileSpeed * t.
// Bullets fly in straight lines after leaving the guns, including missed shots.
export function lead(origin, target, speed, out) {
  const v = target.velocity
  relative.subVectors(target.position, origin)
  const a = speed * speed - v.lengthSq()
  const b = relative.dot(v)
  if (a <= 0) return out.copy(target.position)
  const t = (b + Math.sqrt(b * b + a * relative.lengthSq())) / a
  return out.copy(target.position).addScaledVector(v, t)
}

export class Combat {
  nextId = 0
  rounds = []
  particles = []
  constructor(scene, rules) {
    this.rules = rules
    this.scene = scene
  }

  fire(plane, target, hostile = false) {
    const speed = hostile ? this.rules.enemyProjectileSpeed : this.rules.projectileSpeed
    if (target) lead(plane.position, target, speed, impact)
    else impact.copy(plane.position).addScaledVector(plane.forward, 100)
    for (const side of hostile ? [0] : [-1, 1]) {
      muzzle
        .set(side * 1.95, 0.025, hostile ? -3.9 : -2.15)
        .applyQuaternion(plane.mesh.quaternion)
        .add(plane.position)
      const mesh = new Mesh(tracer, hostile ? red : white)
      mesh.position.copy(muzzle)
      mesh.lookAt(impact)
      if (hostile) {
        mesh.scale.set(4, 4, 1.4)
        const core = new Mesh(spark, gold)
        core.position.z = 2.2
        core.scale.set(0.7, 0.7, 0.65)
        mesh.add(core)
      }
      this.scene.add(mesh)
      const velocity = impact.clone().sub(muzzle).normalize().multiplyScalar(speed)
      this.rounds.push({ id: this.nextId++, mesh, hostile, velocity, ttl: hostile ? 2.8 : 1.35 })
    }
  }

  explode(plane) {
    for (let i = 0; i < 23; i++) {
      const a = Math.random() * Math.PI * 2,
        r = 4 + Math.random() * 17
      const mesh = new Mesh(spark, i < 5 ? white : i < 16 ? gold : red)
      mesh.position.copy(plane.position)
      mesh.scale.setScalar(2.35)
      const velocity = new Vector3(
        r * Math.cos(a),
        Math.random() * 25 - 9,
        r * Math.sin(a)
      ).addScaledVector(plane.velocity, 0.55)
      this.scene.add(mesh)
      this.particles.push({ mesh, velocity, life: 0.51 + Math.random() * 0.44 })
    }
  }

  advance(dt, mission) {
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      const shot = this.rounds[i]
      const point = shot.mesh.position
      shot.ttl -= dt
      point.addScaledVector(shot.velocity, dt)
      // Physics steps are at most 1/90 s. Even at closing speed a round
      // crosses less than the collision diameter in one step.
      if (shot.hostile) {
        if (point.distanceToSquared(mission.player.position) < this.rules.playerRadius ** 2) {
          mission.damage(false)
          shot.ttl = 0
        }
      } else {
        for (const enemy of mission.enemies) {
          if (point.distanceToSquared(enemy.position) < this.rules.enemyRadius ** 2) {
            mission.hit(enemy)
            shot.ttl = 0
            break
          }
        }
      }
      if (shot.ttl <= 0 || point.y <= mission.ground(point.x, -point.z)) {
        shot.mesh.removeFromParent()
        this.rounds.splice(i, 1)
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
    for (const p of [...this.particles, ...this.rounds]) p.mesh.removeFromParent()
    this.particles.length = this.rounds.length = 0
  }
}
