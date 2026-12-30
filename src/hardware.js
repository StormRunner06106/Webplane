import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Group rigid fittings by moving part so fasteners and struts share one draw.
const enamel = new THREE.MeshPhongMaterial({
  vertexColors: true,
  specular: 0x343639,
  shininess: 36,
})
const up = new THREE.Vector3(0, 1, 0)

export class Fittings {
  pieces = []

  add(geometry, color, x = 0, y = 0, z = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    g.deleteAttribute('uv')
    g.translate(x, y, z)
    const tint = new THREE.Color(color)
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.pieces.push(g)
  }

  rod(from, to, radius, color, segments = 10) {
    const base = new THREE.Vector3(...from)
    const axis = new THREE.Vector3(...to).sub(base)
    const center = base.addScaledVector(axis, 0.5)
    const rod = new THREE.CylinderGeometry(radius, radius, axis.length(), segments)
    rod.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()))
    this.add(rod, color, center.x, center.y, center.z)
  }

  mesh() {
    return new THREE.Mesh(mergeGeometries(this.pieces), enamel)
  }
}

const steel = 0x78838a,
  alloy = 0xb5bdbb,
  dark = 0x30383b

function wheel(radius, width) {
  const wheel = new Fittings()
  // Turn the tire profile about the axle. The two tread channels run
  // continuously around the shoulders, clear of the recessed brake hub.
  const half = [
    [0.48, 0.64],
    [0.53, 0.89],
    [0.72, 1],
    [0.9, 0.93],
    [0.98, 0.68],
    [1, 0.38],
    [0.96, 0.33],
    [0.96, 0.24],
    [1, 0.2],
  ]
  const section = half.concat(
    half
      .slice()
      .reverse()
      .map(([r, x]) => [r, -x])
  )
  const tire = new THREE.LatheGeometry(
    section.reverse().map(([r, x]) => new THREE.Vector2(r * radius, x * width)),
    24
  )
  wheel.add(tire.rotateZ(-Math.PI / 2), 0x1a1d20)
  wheel.rod([-width * 0.78, 0, 0], [width * 0.78, 0, 0], radius * 0.52, steel, 20)
  for (const side of [-1, 1]) {
    const x = side * width
    const rim = new THREE.TorusGeometry(radius * 0.48, 0.014, 5, 20).rotateY(Math.PI / 2)
    wheel.add(rim, alloy, 0.79 * x, 0, 0)
    wheel.rod([0.76 * x, 0, 0], [0.92 * x, 0, 0], radius * 0.25, dark)
    wheel.rod([0.9 * x, 0, 0], [1.05 * x, 0, 0], radius * 0.13, alloy)
    for (let i = 0; i < 8; i++) {
      const y = Math.cos((i * Math.PI) / 4) * radius * 0.35,
        z = Math.sin((i * Math.PI) / 4) * radius * 0.35
      wheel.rod([0.77 * x, y, z], [0.84 * x, y, z], radius * 0.064, i % 2 ? dark : alloy, 6)
    }
  }
  return wheel.mesh()
}

function landingGear(jet) {
  const frame = new Fittings()
  const front = jet ? -3.5 : -2.2
  for (const side of [-1, 0, 1]) {
    const x = side * 1.85,
      z = side ? 0.54 : front
    const radius = side ? 0.34 : 0.27
    const axle = -2.05 + radius
    const leg = x - 0.17 * side
    const strut = (top, bottom, r, c) => frame.rod([leg, top, z], [leg, bottom, z], r, c)
    strut(0, -0.96, 0.078, alloy)
    strut(-0.86, -1.02, 0.097, steel)
    strut(-1.02, -1.42, 0.046, 0xe5e8e6)
    if (side) strut(-1.36, axle, 0.066, steel)
    frame.rod([leg, -1, z], [leg, -1.16, z + 0.17], 0.029, dark)
    frame.rod([leg, -1.16, z + 0.17], [leg, -1.42, z], 0.037, steel)
    frame.rod([leg, -0.77, z], [side ? x - side * 0.8 : x, -0.16, z + 0.58], 0.045, steel)
    frame.rod([x - 0.17, axle, z], [side ? x : x + 0.17, axle, z], 0.058, steel)
    if (!side) {
      for (const fork of [-0.14, 0.14]) frame.rod([0, -1.29, z], [fork, axle, z], 0.042, alloy)
    }
  }
  const gear = frame.mesh()
  const main = wheel(0.34, 0.127)
  for (const side of [-1, 1]) {
    const tire = main.clone()
    tire.position.set(side * 1.85, -1.71, 0.54)
    gear.add(tire)
  }
  const nose = wheel(0.27, 0.091)
  nose.position.set(0, -1.78, front)
  gear.add(nose)
  return gear
}

const gears = new Map()
export function makeGear(jet) {
  if (!gears.has(jet)) gears.set(jet, landingGear(jet))
  return gears.get(jet).clone()
}
