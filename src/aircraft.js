import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const navy = 0x172335,
  rubber = 0x101928,
  silver = 0x94acbb,
  ivory = 0xfff8e5
const coated = new THREE.MeshPhongMaterial({
  vertexColors: true,
  flatShading: true,
  specular: 0x22282e,
  shininess: 22,
  side: THREE.DoubleSide,
})

// Aircraft use local -Z as the nose. Bake the static pieces into one mesh.
function airframe(foe) {
  const pieces = []
  const gold = foe ? 0xf43525 : 0xffba12
  const highlight = foe ? 0xff5333 : 0xffd134
  const shadow = foe ? 0xb82021 : 0xd37409

  function add(geo, color, x = 0, y = 0, z = 0, ry = 0, rx = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo
    g.deleteAttribute('uv')
    g.rotateX(rx).rotateY(ry).translate(x, y, z)
    const c = new THREE.Color(color)
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    pieces.push(g)
  }
  function poly(points, color) {
    const v = []
    for (let i = 2; i < points.length; i++) v.push(...points[0], ...points[i - 1], ...points[i])
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    g.computeVertexNormals()
    add(g, color)
  }
  function box(x, y, z, w, h, d, color, ry = 0, rx = 0) {
    add(new THREE.BoxGeometry(w, h, d), color, x, y, z, ry, rx)
  }
  // Each cross section is [station, half width, half height, vertical offset].
  function hull(sections, color, steps = 14) {
    const rings = sections.map(([z, w, h, y = 0]) =>
      Array.from({ length: steps }, (_, i) => {
        const a = ((i + 0.5) * Math.PI * 2) / steps
        return [Math.sin(a) * w, Math.cos(a) * h + y, z]
      })
    )
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1],
        b = rings[j]
      for (let i = 0; i < steps; i++) {
        const k = (i + 1) % steps
        poly([a[i], b[i], b[k], a[k]], Array.isArray(color) ? color[j - 1] : color)
      }
    }
    poly(rings[0].slice().reverse(), Array.isArray(color) ? color[0] : color)
    poly(rings.at(-1), Array.isArray(color) ? color.at(-1) : color)
  }

  hull(
    [
      [-3.15, 0.61, 0.62],
      [-3, 0.75, 0.74],
      [-2.85, 0.76, 0.75],
      [-2.25, 0.78, 0.76],
      [-2.18, 0.78, 0.76],
      [-1.5, 0.81, 0.74],
      [0, 0.79, 0.72],
      [1.2, 0.62, 0.61, 0.035],
      [2, 0.49, 0.48, 0.065],
      [2.14, 0.475, 0.46, 0.07],
      [2.45, 0.43, 0.425, 0.08],
      [3.65, 0.245, 0.29, 0.135],
      [4.16, 0.14, 0.195, 0.16],
      [4.36, 0.06, 0.095, 0.18],
    ],
    [navy, silver, navy, rubber, gold, highlight, gold, gold, ivory, navy, gold, highlight, shadow]
  )
  hull(
    [
      [-3.99, 0.05, 0.05],
      [-3.84, 0.29, 0.29],
      [-3.58, 0.46, 0.46],
      [-3.28, 0.49, 0.49],
    ],
    highlight
  )
  hull(
    [
      [-3.31, 0.32, 0.32],
      [-3.1, 0.32, 0.32],
    ],
    rubber
  )
  // Glass bubble and curved, raised canopy frames.
  const firstGlassPiece = pieces.length
  const glass = [
    [-1.85, 0.41, 0.27, 0.53],
    [-1.15, 0.568, 0.6, 0.645],
    [-0.82, 0.575, 0.68, 0.65],
    [0.1, 0.56, 0.69, 0.655],
    [0.65, 0.46, 0.52, 0.645],
    [1.28, 0.325, 0.2, 0.52],
  ]
  hull(
    glass.map(([z, x, h, y]) => [z, x + 0.035, h * 0.48, y - 0.11]),
    navy,
    12
  )
  hull(glass, [0x476887, 0x6cb3d2, 0x2e5b7b, 0x184266, 0x102942], 12)
  for (const idx of [1, 3, 4]) {
    const [z, x, h, y] = glass[idx]
    hull(
      [
        [z - 0.046, x + 0.021, h + 0.023, y],
        [z + 0.046, x + 0.021, h + 0.023, y],
      ],
      idx === 4 ? gold : navy,
      12
    )
  }
  box(0, 1.315, -0.36, 0.062, 0.045, 0.95, navy)
  const glassPieces = foe ? [] : pieces.splice(firstGlassPiece)
  box(0, 0.79, 1.43, 0.045, 0.49, 0.068, navy, 0, 0.15)

  for (const side of [-1, 1]) {
    // Tapered, dihedral wings, with a rounded leading edge and thin trailing edge.
    const wing = (u, v, lift = 0) => {
      const edge = Math.max(0, u - 5.32)
      const front = -1.65 + u * 0.144 + edge * 0.56
      const back = 1.11 - u * 0.08 - edge * 0.8
      return [side * u, -0.042 + 0.077 * u - 0.053 * v + lift, front + (back - front) * v]
    }
    const stripe = (a, b, c, d, color, dy = 0.008) =>
      poly([wing(a, c, dy), wing(b, c, dy), wing(b, d, dy), wing(a, d, dy)], color)
    const panels = [
      [0.34, gold],
      [3.92, navy],
      [4.23, ivory],
      [4.34, gold],
      [4.56, ivory],
      [4.67, navy],
      [4.98, gold],
      [5.32, gold],
      [5.59, navy],
      [5.84],
    ]
    for (let j = 1; j < panels.length; j++) {
      const [a, c] = panels[j - 1],
        b = panels[j][0]
      stripe(a, b, 0.12, 1, c, 0)
      poly(
        [wing(a, 0, -0.076), wing(b, 0, -0.076), wing(b, 0.12), wing(a, 0.12)],
        c === gold ? highlight : c
      )
      poly([wing(a, 0, -0.076), wing(b, 0, -0.076), wing(b, 0.1, -0.2), wing(a, 0.1, -0.2)], c)
      poly([wing(a, 0.1, -0.2), wing(b, 0.1, -0.2), wing(b, 1), wing(a, 1)], shadow)
    }
    poly([wing(5.84, 0, -0.076), wing(5.84, 0.12), wing(5.84, 1), wing(5.84, 0.1, -0.2)], navy)
    stripe(0.78, 5.45, 0.752, 0.773, 0x5c4124)
    for (const u of [1.65, 2.5, 3.86, 5.42]) stripe(u, u + 0.018, 0.76, 1, navy)
    for (const u of [1.65, 3.86]) stripe(u, u + 0.013, 0.12, 0.754, shadow)

    if (!foe) {
      // Painted star roundels on both upper wing surfaces.
      const decal = (a, r) => {
        const u = 2.98 + Math.cos(a) * r
        return [side * u, -0.049 + 0.077 * u - 0.026 * Math.sin(a) * r, -0.22 + Math.sin(a) * r]
      }
      poly(
        Array.from({ length: 24 }, (_, i) => decal((i * Math.PI) / 12, 0.605)),
        navy
      )
      const paint = (a, r) => {
        const p = decal(a, r)
        p[1] += 0.009
        return p
      }
      for (let j = 0; j < 10; j++) {
        const angle = -Math.PI / 2 + (j * Math.PI) / 5
        poly(
          [
            paint(0, 0),
            paint(angle, j % 2 ? 0.213 : 0.511),
            paint(angle + Math.PI / 5, j % 2 ? 0.511 : 0.213),
          ],
          ivory
        )
      }
    }
    box(side * 5.807, 0.368, -0.094, 0.092, 0.092, 0.22, side < 0 ? 0xff3023 : 0x18eda5)
    for (const u of [1.45, 1.95]) {
      box(side * u, 0.01, -1.6, 0.118, 0.126, 0.83, navy)
      box(side * u, 0.01, -2, 0.14, 0.14, 0.17, silver)
    }
    for (let i = 0; i < 5; i++)
      box(side * 0.754, 0.14, -2 + i * 0.175, 0.126, 0.143, 0.11, navy, 0.2 * side)
    // Tailplanes
    function tail(u, v, y = 0) {
      const t = Math.max(0, u - 1.89)
      return [
        side * u,
        0.22 + 0.048 * u + y,
        2.48 + u * 0.402 + t * 0.54 + (1.51 - 0.27 * u - t * 0.77) * v,
      ]
    }
    for (const [a, b, c] of [
      [0, 1.46, gold],
      [1.46, 1.73, navy],
      [1.73, 1.89, gold],
      [1.89, 2.18, highlight],
    ]) {
      poly([tail(a, 0), tail(b, 0), tail(b, 1), tail(a, 1)], c)
      poly([tail(a, 1), tail(b, 1), tail(b, 1, -0.086), tail(a, 1, -0.086)], shadow)
      poly([tail(a, 0.67, 0.01), tail(b, 0.67, 0.01), tail(b, 0.7, 0.01), tail(a, 0.7, 0.01)], navy)
      poly([tail(b, 0), tail(b, 1), tail(b, 1, -0.086)], shadow)
    }
    for (const [y, h, c] of [
      [0.24, 1.15, gold],
      [1.15, 1.38, navy],
      [1.38, 1.65, highlight],
    ]) {
      const fin = (a, f, s = side) => [s * (0.12 - a * 0.04), a, f ? 2.33 + a * 0.77 : 4.32 - 0.092 * a]
      poly([fin(y, true), fin(h, true), fin(h, false), fin(y, false)], c)
      poly(
        [fin(y, false), fin(h, false), fin(h, false, -side), fin(y, false, -side)],
        c === navy ? navy : shadow
      )
      poly([fin(y, true), fin(h, true), fin(h, true, -side), fin(y, true, -side)], c)
    }
  }
  box(0, 1.65, 3.88, 0.119, 0.054, 0.585, navy)
  const result = {
    body: mergeGeometries(pieces),
    canopy: foe ? null : mergeGeometries(glassPieces),
  }
  for (const geo of [...pieces, ...glassPieces]) geo.dispose()
  return result
}

const bodies = new Map()
const blur = new THREE.MeshBasicMaterial({
  color: 0x182437,
  transparent: true,
  opacity: 0.105,
  side: THREE.DoubleSide,
  depthWrite: false,
})
export function makePlane(foe = false) {
  if (!bodies.has(foe)) bodies.set(foe, airframe(foe))
  const { body, canopy } = bodies.get(foe)
  const plane = new THREE.Mesh(body, coated)
  if (!foe) {
    const prop = new THREE.Group()
    prop.name = 'propeller'
    prop.position.z = -3.21
    prop.add(new THREE.Mesh(new THREE.RingGeometry(0.39, 1.78, 48), blur))
    for (let i = 0; i < 3; i++) {
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 1.77, 12, 1, (i * 2 * Math.PI) / 3, 0.58),
        blur
      )
      prop.add(arc)
    }
    plane.add(prop)
    const window = new THREE.Mesh(canopy, coated)
    window.name = 'canopy'
    plane.add(window)
  }
  return plane
}
