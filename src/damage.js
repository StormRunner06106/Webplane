import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { scarredPanels } from './aircraft.js'
import { DamageTrail } from './trail.js'
import { BulletHoles } from './bullet-holes.js'

const spark = new BoxGeometry(0.05, 0.05, 0.34)
const hot = new MeshBasicMaterial({ color: 0xffef85, transparent: true })
const ember = new MeshBasicMaterial({ color: 0xff6517, transparent: true })
const source = new Vector3()

export class AirframeDamage {
  constructor(plane, critical) {
    this.critical = critical
    this.bullets = !!plane.gunHits
    this.scars = this.bullets ? new BulletHoles() : scarredPanels(plane.definition.modern, critical)
    this.origin = new Vector3(2.6, 0.23, 0)
    if (this.bullets) this.updateMarks(plane)
    plane.mesh.add(this.scars)
    this.trail = new DamageTrail(critical)
    plane.mesh.parent.add(this.trail)
    if (critical) {
      for (let i = 0; i < 12; i++) {
        const fleck = new Mesh(spark, i % 3 ? ember : hot)
        fleck.renderOrder = 1
        this.scars.add(fleck)
      }
    }
  }

  updateMarks(plane) {
    this.scars.sync(plane.gunHits)
    this.origin.fromArray(plane.gunHits.at(-1)).multiplyScalar(0.001)
  }

  update(plane, time) {
    if (this.bullets && this.scars.hits !== plane.gunHits) this.updateMarks(plane)
    source.copy(this.origin).applyQuaternion(plane.mesh.quaternion).add(plane.position)
    this.trail.emit(source, time)
    for (let i = 0; i < this.scars.children.length; i++) {
      const fleck = this.scars.children[i]
      const t = (time * (2.7 + 0.13 * i) + i * 0.37) % 1
      fleck.position.set(1.7 * t * Math.sin(i * 2.7), t * (1 + Math.cos(i)), t * 7).add(this.origin)
      fleck.scale.setScalar(1.5 * (1 - t))
    }
  }

  dispose() {
    this.scars.removeFromParent()
    if (this.bullets) this.scars.dispose()
    this.trail.dispose()
  }
}
