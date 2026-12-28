import * as THREE from 'three'

const white = new THREE.MeshBasicMaterial({ color: 0xfff5b6 })
const red = new THREE.MeshBasicMaterial({ color: 0xff3915 })
const gold = new THREE.MeshBasicMaterial({ color: 0xffa42d })
const gray = new THREE.MeshBasicMaterial({ color: 0x485261 })
const rock = new THREE.IcosahedronGeometry(1, 0)
const tracer = new THREE.BoxGeometry(0.11, 0.11, 4.75)

export function makeEffects(scene) {
  const particles = []
  const rounds = []
  const add = (geometry, material, position) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.copy(position)
    scene.add(mesh)
    return mesh
  }
  function explode(p) {
    for (let i = 0; i < 23; i++) {
      const a = Math.random() * Math.PI * 2,
        r = 4 + Math.random() * 17
      const mesh = add(rock, i < 5 ? white : i < 16 ? gold : red, p)
      const velocity = new THREE.Vector3(r * Math.cos(a), Math.random() * 25 - 9, r * Math.sin(a) - 38)
      mesh.scale.setScalar(2.35)
      particles.push({ mesh, velocity, life: 0.51 + Math.random() * 0.44 })
    }
  }
  function shoot(p, to, foe, lock = null) {
    const mesh = add(tracer, foe ? red : white, p)
    mesh.lookAt(to)
    if (foe) {
      mesh.scale.set(4, 4, 1.35)
      const core = new THREE.Mesh(rock, gold)
      core.position.z = 2.2
      core.scale.set(0.29, 0.29, 0.85)
      mesh.add(core)
    }
    const speed = foe ? 65 : 355
    const v = to.clone().sub(p).normalize().multiplyScalar(speed)
    rounds.push({ mesh, lock, foe, v })
  }
  const aim = new THREE.Vector3(),
    delta = new THREE.Vector3()
  function advance(dt, player, onHit, damage) {
    for (let i = rounds.length - 1; i >= 0; i--) {
      const { mesh, lock, foe, v } = rounds[i]
      const p = mesh.position
      if (lock && lock.mesh.parent) {
        aim.copy(lock.mesh.position)
        const dz = p.z - aim.z
        const t = Math.max(dt, dz / (355 + lock.velocity.z))
        aim.addScaledVector(lock.velocity, t)
        v.subVectors(aim, p).multiplyScalar(1 / t)
        mesh.lookAt(aim)
      }
      p.addScaledVector(v, dt)
      let done = false
      if (foe) {
        delta.subVectors(p, player)
        if (Math.abs(delta.z) < 3.2 && Math.abs(delta.x) < 4.75 && Math.abs(delta.y) < 2.45) {
          damage()
          done = true
        }
      } else if (lock && lock.mesh.parent && p.z <= lock.mesh.position.z + 1.25) {
        onHit(lock)
        done = true
      }
      if (done || p.z > player.z + 10 || p.z < player.z - 385 || p.y < -1) {
        scene.remove(mesh)
        rounds.splice(i, 1)
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.life -= dt
      p.velocity.y -= dt * 16
      p.mesh.position.addScaledVector(p.velocity, dt)
      p.mesh.rotation.x += dt * 5
      p.mesh.rotation.z += dt * 3
      p.mesh.scale.setScalar(Math.max(0.01, p.life) * 3.1)
      if (p.life < 0.41) p.mesh.material = gray
      if (p.life <= 0) {
        scene.remove(p.mesh)
        particles.splice(i, 1)
      }
    }
  }
  function clear() {
    for (const p of [...particles, ...rounds]) scene.remove(p.mesh)
    particles.length = rounds.length = 0
  }
  return { explode, shoot, advance, clear }
}

// Short, translucent ribbons follow the wingtips as the plane banks.
export function makeVapor(scene, hero) {
  const count = 20
  const ribbons = []
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  })
  for (const side of [-1, 1]) {
    const data = new THREE.BufferAttribute(new Float32Array(count * 6), 3)
    const tint = [],
      triangles = []
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 2; k++) tint.push(1, 1, 1, 0.4 * (1 - i / (count - 1)) ** 1.8)
      const a = 2 * i
      if (i > 0) triangles.push(a - 2, a - 1, a, a, a - 1, a + 1)
    }
    const geo = new THREE.BufferGeometry()
    geo.setIndex(triangles)
    geo.setAttribute('position', data)
    geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 4))
    const ribbon = new THREE.Mesh(geo, material)
    ribbon.frustumCulled = false
    scene.add(ribbon)
    ribbons.push({ data, side })
  }
  const tip = new THREE.Vector3()
  return function vapor(t, turn, climb, speed) {
    for (const { data, side } of ribbons) {
      tip
        .set(5.79 * side, 0.365, 0.45)
        .applyQuaternion(hero.quaternion)
        .add(hero.position)
      for (let i = 0; i < count; i++) {
        const u = i / (count - 1)
        const x = tip.x + side * u * 0.58 - turn * 4 * u
        const y = tip.y + u * (0.15 - climb * 2) + 0.07 * u * Math.sin(13 * u + t * 3)
        const z = tip.z + u * 11
        const w = ((0.026 + u * 0.14) * speed) / 68
        data.setXYZ(i * 2, x - w, y, z)
        data.setXYZ(i * 2 + 1, x + w, y, z)
      }
      data.needsUpdate = true
    }
  }
}
