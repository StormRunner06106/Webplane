import { Fittings } from './hardware.js'
import * as THREE from 'three'
import { instruments } from './instruments.js'

const xAxis = new THREE.Vector3(1, 0, 0)
const yAxis = new THREE.Vector3(0, 1, 0)
const rotation = new THREE.Quaternion()
const focus = new THREE.Vector3()

// Eye-level canopy rails sit just inside the glass, locked to the airframe.
function cockpit() {
  const frame = new Fittings()
  const graphite = 0x222c31,
    seal = 0x141718,
    steel = 0x92999c
  for (const side of [-1, 1]) {
    const rail = (x, y, r, color) => frame.rod([x * side, y, -1.2], [x * side, y, 0.62], r, color)
    frame.add(new THREE.BoxGeometry(0.104, 0.155, 1.82), graphite, 0.496 * side, 0.75, -0.29)
    rail(0.54, 0.83, 0.014, seal)
    rail(0.524, 0.836, 0.006, steel)
    rail(0.447, 0.827, 0.013, seal)
    for (const z of [-1.07, 0.41]) {
      frame.rod([0.51 * side, 0.83, z], [0.353 * side, 1.4, z], 0.035, graphite)
      frame.rod([0.49 * side, 0.83, z], [0.333 * side, 1.4, z], 0.013, seal)
    }
    for (let i = 0; i < 13; i++) {
      const z = -1.13 + i * 0.138
      frame.rod([0.483 * side, 0.824, z], [0.483 * side, 0.832, z], 0.009, steel, 6)
      frame.add(new THREE.BoxGeometry(0.013, 0.002, 0.002), seal, 0.483 * side, 0.832, z)
    }
    for (const z of [-0.63, 0.01]) {
      frame.add(new THREE.BoxGeometry(0.042, 0.018, 0.115), steel, 0.477 * side, 0.837, z)
      frame.rod([0.477 * side, 0.858, z - 0.041], [0.477 * side, 0.858, z + 0.041], 0.019, graphite)
      frame.rod([0.477 * side, 0.858, z], [0.47 * side, 0.876, z + 0.087], 0.009, 0xc25625)
    }
  }
  return frame.mesh()
}

export class FlightCamera extends THREE.PerspectiveCamera {
  constructor(plane) {
    super(plane.definition.camera.chaseFov, 1, 0.45, 4000)
    this.rails = cockpit()
    this.panel = instruments()
    this.eye = new THREE.Vector3()
    this.attachPlane(plane)
  }

  attachPlane(plane) {
    this.config = plane.definition.camera
    this.plane = plane
    this.glass = plane.mesh.getObjectByName('canopy')
    this.glass.visible = true
    this.eye.fromArray(this.config.eye)
    if (plane.definition.modern) this.eye.z -= 1.3
    this.rails.position.z = this.eye.z - this.config.eye[2]
    this.panel.position.copy(this.eye)
    plane.mesh.add(this.rails, this.panel)
    this.panel.visible = this.inside = false
    this.rails.visible = false
    this.side = 0
    this.near = 0.45
    this.fov = this.config.chaseFov
    this.resize(this.aspect)
  }

  resize(aspect) {
    this.aspect = aspect
    const jet = this.plane.definition.modern
    this.back = Math.max(this.config.chaseDistance + (jet ? 2.7 : 0), (jet ? 15.6 : 14.4) / aspect)
    const portrait = 1 - THREE.MathUtils.smoothstep(aspect, 0.5, 0.95)
    this.lift = this.back * (this.config.heightRatio - 0.055 * portrait)
    this.panel.resize(aspect)
    this.updateProjectionMatrix()
  }

  follow(side, inside = this.inside) {
    const plane = this.plane
    if (this.side !== side || this.inside !== inside) {
      this.side = side
      this.inside = inside
      this.near = side || inside ? 0.05 : 0.45
      this.fov = side || inside ? this.config.cockpitFov : this.config.chaseFov
      this.updateProjectionMatrix()
      this.glass.visible = !side && !inside
      this.rails.visible = !!side
      this.panel.visible = inside && !side
    }
    if (side || inside) {
      if (this.panel.visible) this.panel.draw?.(plane)
      this.position.copy(this.eye).applyQuaternion(plane.mesh.quaternion).add(plane.position)
      this.quaternion
        .copy(plane.mesh.quaternion)
        .multiply(rotation.setFromAxisAngle(yAxis, (-side * Math.PI) / 2))
        .multiply(rotation.setFromAxisAngle(xAxis, -0.105))
    } else {
      // The mount is fixed in model space. Bank, pitch and trim rotate
      // both the offset and the lens with the visible aircraft.
      this.position
        .set(0, this.lift, this.back)
        .applyQuaternion(plane.mesh.quaternion)
        .add(plane.position)
      this.quaternion
        .copy(plane.mesh.quaternion)
        .multiply(rotation.setFromAxisAngle(xAxis, this.config.chasePitch))
    }
    this.updateMatrixWorld()
  }

  watchImpact(wreck) {
    // Track the disabled aircraft from one side. Keep the real horizon
    // level even as the airframe rolls or plunges into a valley.
    const t = Math.min(1.65, wreck.time)
    const fallingShot = !!wreck.falling || wreck.flightTime > 0
    const distance = fallingShot ? Math.max(39, 29 / this.aspect) : Math.max(23, 21 / this.aspect)
    const back = distance + 6 * (1 - Math.exp(-3 * t))
    const angle = fallingShot ? 1.15 - 0.42 * (1 - Math.exp(-0.4 * wreck.flightTime)) : 0
    const heading = THREE.MathUtils.degToRad(wreck.heading) - angle
    const { x, y, z } = wreck.focus
    const dx = -Math.sin(heading) * back
    const dz = Math.cos(heading) * back
    let lift = (fallingShot ? 0.33 : 0.48) * back
    for (let i = 1; i <= 8; i++) {
      const f = i / 8
      const slope = wreck.ground(x + dx * f, -(z + dz * f))
      lift = Math.max(lift, (slope - y) / f + 4)
    }
    const shake = wreck.falling ? 0 : 0.5 * Math.exp(-5 * t)
    this.position.set(x + dx + shake * Math.sin(45 * t), y + lift + shake * Math.cos(64 * t), z + dz)
    focus.set(x, y + 3.5 * t, z)
    this.lookAt(focus)
    this.updateMatrixWorld()
  }
}
