import * as THREE from 'three'

const xAxis = new THREE.Vector3(1, 0, 0)
const yAxis = new THREE.Vector3(0, 1, 0)
const zAxis = new THREE.Vector3(0, 0, 1)
const rotation = new THREE.Quaternion()

// Eye-level canopy rails sit just inside the glass, locked to the airframe.
function cockpit() {
  const structure = new THREE.Group()
  const metal = new THREE.MeshPhongMaterial({ color: 0x1a2836, flatShading: true })
  const trim = new THREE.MeshPhongMaterial({ color: 0xffb51b })
  const bolts = new THREE.MeshPhongMaterial({ color: 0x9eabb3 })
  const cube = new THREE.BoxGeometry()
  const screw = new THREE.CylinderGeometry(0.009, 0.009, 0.007, 6)
  for (const side of [-1, 1]) {
    function beam(x, y, z, w, h, d, material, angle = 0) {
      const mesh = new THREE.Mesh(cube, material)
      mesh.scale.set(w, h, d)
      mesh.position.set(x * side, y, z)
      mesh.rotation.z = angle * side
      structure.add(mesh)
    }
    beam(0.508, 0.755, -0.3, 0.088, 0.16, 1.83, metal)
    beam(0.531, 0.835, -0.3, 0.046, 0.018, 1.83, trim)
    beam(0.451, 0.737, -0.3, 0.033, 0.065, 1.83, metal)
    for (const z of [-1.07, 0.41]) {
      beam(0.437, 1.077, z, 0.045, 0.61, 0.054, metal, 0.27)
      beam(0.458, 1.077, z, 0.019, 0.61, 0.064, trim, 0.27)
    }
    for (let i = 0; i < 13; i++) {
      const head = new THREE.Mesh(screw, bolts)
      head.position.set(0.483 * side, 0.837, -1.13 + i * 0.138)
      structure.add(head)
    }
  }
  return structure
}

export class FlightCamera extends THREE.PerspectiveCamera {
  constructor(plane) {
    super(plane.definition.camera.chaseFov, 1, 0.45, 4000)
    this.rails = cockpit()
    this.attachPlane(plane)
  }

  attachPlane(plane) {
    this.config = plane.definition.camera
    this.plane = plane
    this.glass = plane.mesh.getObjectByName('canopy')
    this.glass.visible = true
    plane.mesh.add(this.rails)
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
    this.updateProjectionMatrix()
  }

  follow(side, time, shake) {
    const plane = this.plane
    if (this.side !== side) {
      this.side = side
      this.near = side ? 0.05 : 0.45
      this.fov = side ? this.config.cockpitFov : this.config.chaseFov
      this.updateProjectionMatrix()
      this.glass.visible = !side
      this.rails.visible = !!side
    }
    if (side) {
      // Look out over the actual wing. Only the exterior canopy is hidden.
      this.position.fromArray(this.config.eye).applyQuaternion(plane.mesh.quaternion).add(plane.position)
      this.quaternion
        .copy(plane.mesh.quaternion)
        .multiply(rotation.setFromAxisAngle(yAxis, (-side * Math.PI) / 2))
        .multiply(rotation.setFromAxisAngle(xAxis, -0.105))
    } else {
      // Follow the rotating flight frame even through the top of a loop.
      // Let the nose lead a turn slightly and retain some visible wing bank.
      // Leave room for the lower wingtip when rolling, even while the
      // aircraft is coasting back to level after the stick is released.
      const bank = Math.max(Math.abs(plane.turn), Math.sin(plane.bank) ** 2)
      const portrait = 1 - THREE.MathUtils.smoothstep(this.aspect, 0.5, 0.95)
      const back = this.back + (plane.speed - plane.spec.speed) * 0.018 + 1.6 * bank
      const jitter = shake * Math.sin(time * 87)
      const lift =
        this.config.heightRatio -
        Math.max(Math.max(0, plane.pitch) * 0.094, bank * 0.088) -
        0.055 * portrait
      this.quaternion.copy(plane.attitude).multiply(rotation.setFromAxisAngle(zAxis, -plane.turn * 0.22))
      this.position
        .set(
          -plane.turn * back * 0.12 + jitter,
          back * lift + 0.073 * Math.sin(time * 1.9) + jitter,
          back
        )
        .applyQuaternion(this.quaternion)
        .add(plane.position)
      this.quaternion
        .multiply(rotation.setFromAxisAngle(yAxis, -plane.turn * 0.1))
        .multiply(rotation.setFromAxisAngle(xAxis, this.config.chasePitch))
    }
    this.updateMatrixWorld()
  }
}
