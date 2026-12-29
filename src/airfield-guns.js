import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  Vector3,
} from 'three'
import { nearestField } from './sites.js'
import { clearView } from './patrol.js'
import { lead } from './combat.js'

const metal = new MeshPhongMaterial({ color: 0x3d4b54, flatShading: true })
const olive = new MeshPhongMaterial({ color: 0x746c4d, flatShading: true })
const sand = new MeshPhongMaterial({ color: 0xb59b70, flatShading: true })
const red = new MeshPhongMaterial({ color: 0xea392b })
const hot = new MeshBasicMaterial({ color: 0xffd053 })
const cube = new BoxGeometry()
const drum = new CylinderGeometry(0.48, 0.5, 1, 12)
const aim = new Vector3()
const gunOrigin = new Vector3()
const muzzle = new Vector3()

function block(parent, material, x, y, z, w, h, d, geometry = cube) {
  const mesh = new Mesh(geometry, material)
  mesh.scale.set(w, h, d)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

function battery() {
  const base = new Group()
  block(base, olive, 0, 0, 0, 13, 1.2, 13, drum)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    block(base, sand, 5.4 * Math.sin(a), 1, 5.4 * Math.cos(a), 2.6, 1.4, 1.5).rotation.y = a
  }
  block(base, metal, 0, 1.5, 0, 4.6, 2.2, 4.6, drum)
  block(base, red, 0, 2.45, 0, 4.9, 0.5, 4.9, drum)
  const mount = new Group()
  mount.position.y = 3.5
  base.add(mount)
  block(mount, olive, 0, 0, -0.6, 3.2, 1.9, 3.7)
  const flashes = []
  for (const side of [-1, 1]) {
    block(mount, red, 1.6 * side, 0, -0.5, 0.18, 1.4, 2.8)
    block(mount, metal, side, 0, 3.6, 0.55, 0.55, 6)
    block(mount, metal, side, 0, 6.2, 0.8, 0.8, 1)
    const flash = block(mount, hot, side, 0, 8, 0.85, 0.85, 3)
    flash.visible = false
    flashes.push(flash)
  }
  return { base, mount, flashes }
}

export class AirfieldGuns {
  active = []
  damage = new Map()
  nextScan = 0

  constructor(mission) {
    this.rules = mission.rules.airfieldGun
  }

  clear() {
    for (const gun of this.active) gun.base.removeFromParent()
    this.active.length = 0
    this.damage.clear()
  }

  // Stream only the nearby positions. A destroyed emplacement stays down
  // even if the player leaves the valley and returns later in the flight.
  stream(m) {
    const config = m.world.config
    const p = m.player.position
    this.active = this.active.filter((gun) => {
      if (m.escort || gun.position.distanceTo(p) < 1400) return true
      gun.base.removeFromParent()
      return false
    })
    const sites = m.escort ? config.escort.batteries : config.airfields.locations
    for (let i = 0; i < sites.length; i++) {
      const strip = m.escort?.field || nearestField(config, p.x, -p.z, i)
      const [dx, ds] = m.escort ? sites[i] : [36, -115]
      const key = strip.x + '/' + strip.s + (m.escort ? '/' + i : '')
      if (this.active.some((gun) => gun.key === key)) continue
      const position = new Vector3(strip.x + dx, strip.height - 0.5, -strip.s - ds)
      if (!m.escort && position.distanceTo(p) > 1220) continue
      const health = this.rules.health - (this.damage.get(key) || 0)
      const gun = {
        ...battery(),
        position,
        key,
        health,
        ceiling: strip.height + this.rules.ceiling,
        nextShot: 0,
        burst: 0,
        flashUntil: 0,
        tracking: false,
      }
      gun.base.position.copy(position)
      gun.mount.visible = health > 0
      m.scene.add(gun.base)
      this.active.push(gun)
    }
  }

  at(point) {
    for (const gun of this.active) {
      const p = gun.position
      if (point.y < p.y - 0.5 || point.y > p.y + (gun.health ? 5 : 2)) continue
      if ((point.x - p.x) ** 2 + (point.z - p.z) ** 2 < 6.5 ** 2) return gun
    }
    return null
  }

  strike(m, point, kind, direct) {
    for (const gun of this.active) {
      if (!gun.health) continue
      const radius = kind === 'bomb' ? m.rules.bombRadius : kind === 'missile' ? 16 : 0
      if (gun !== direct && gun.position.distanceTo(point) > radius) continue
      const damage = kind === 'gun' ? m.rules.gunDamage : this.rules.health
      gun.health = Math.max(0, gun.health - damage)
      this.damage.set(gun.key, this.rules.health - gun.health)
      if (!gun.health) {
        gun.mount.visible = gun.tracking = false
        m.combat.explode({ position: gun.position, velocity: new Vector3() }, 16)
        m.score += this.rules.points
        m.announce('Gun destroyed  +' + this.rules.points, 1.6)
        return true
      }
    }
    return false
  }

  update(m) {
    if (m.time >= this.nextScan) {
      this.stream(m)
      this.nextScan = m.time + 0.35
    }
    for (const gun of this.active) {
      if (!gun.health) continue
      gunOrigin.copy(gun.position)
      gunOrigin.y += gun.mount.position.y
      for (const flash of gun.flashes) flash.visible = m.time < gun.flashUntil
      const landing = m.player.approach || (m.landingGuide && !m.landingGuide.issue)
      let p = m.player
      if (
        m.escort &&
        (p.grounded ||
          landing ||
          p.position.y >= gun.ceiling ||
          p.position.distanceToSquared(gunOrigin) > this.rules.range ** 2)
      ) {
        for (const ally of m.escort.friends) {
          if (
            !ally.grounded &&
            ally.position.y < gun.ceiling &&
            ally.position.distanceToSquared(gunOrigin) < this.rules.range ** 2
          ) {
            p = ally
            break
          }
        }
      }
      const visible =
        !p.grounded &&
        (p !== m.player || !landing) &&
        p.position.y > gunOrigin.y &&
        p.position.y < gun.ceiling &&
        gunOrigin.distanceTo(p.position) <= this.rules.range &&
        clearView(gunOrigin, p.position, m.ground)
      if (!visible) {
        gun.tracking = false
        gun.burst = 0
        continue
      }
      if (!gun.tracking) {
        gun.tracking = true
        gun.nextShot = Math.max(gun.nextShot, m.time + 0.75)
      }
      lead(gunOrigin, p, this.rules.speed, aim)
      gun.mount.lookAt(aim)
      if (m.time < gun.nextShot) continue
      muzzle
        .set(gun.burst % 2 ? 1 : -1, 0, 6.8)
        .applyQuaternion(gun.mount.quaternion)
        .add(gunOrigin)
      m.combat.fireGroundGun(muzzle, aim, gun.ceiling, p === m.player ? undefined : p)
      gun.flashUntil = m.time + 0.08
      gun.burst = (gun.burst + 1) % 5
      gun.nextShot = m.time + (gun.burst ? 0.14 : 2.1)
      m.sound('shoot', 0.4)
    }
  }
}
