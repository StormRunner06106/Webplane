import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { scarredPanels } from './aircraft.js'
import { DamageTrail } from './trail.js'

const spark = new BoxGeometry(0.05, 0.05, 0.34)
const hot = new MeshBasicMaterial({ color: 0xffef85, transparent: true })
const ember = new MeshBasicMaterial({ color: 0xff6517, transparent: true })
const source = new Vector3()

export class AirframeDamage {
  constructor(plane, critical) {
    this.critical = critical
    this.scars = scarredPanels(plane.definition.modern, critical)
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

  update(plane, time) {
    source.set(2.6, 0.23, 0).applyQuaternion(plane.mesh.quaternion).add(plane.position)
    this.trail.emit(source, time)
    for (let i = 0; i < this.scars.children.length; i++) {
      const fleck = this.scars.children[i]
      const t = (time * (2.7 + 0.13 * i) + i * 0.37) % 1
      fleck.position.set(2.6 + 1.7 * t * Math.sin(i * 2.7), 0.25 + t * (1 + Math.cos(i)), t * 7)
      fleck.scale.setScalar(1.5 * (1 - t))
    }
  }

  dispose() {
    this.scars.removeFromParent()
    this.trail.dispose()
  }
}
