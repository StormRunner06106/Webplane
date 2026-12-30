import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { afterburner, aircraftPaint, canopyGlass } from './livery.js'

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
function geometryKit(distant = false) {
  const pieces = []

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
  function poly(points, color, normals) {
    const v = []
    const n = []
    for (let i = 2; i < points.length; i++) {
      v.push(...points[0], ...points[i - 1], ...points[i])
      if (normals) n.push(...normals[0], ...normals[i - 1], ...normals[i])
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    if (normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
    else g.computeVertexNormals()
    add(g, color)
  }
  function box(x, y, z, w, h, d, color, ry = 0, rx = 0) {
    if (distant) return
    add(new THREE.BoxGeometry(w, h, d), color, x, y, z, ry, rx)
  }
  // Each cross section is [station, half width, half height, vertical offset].
  function hull(sections, color, steps = 14, offset = 0) {
    // Below two pixels per metre a six-sided ring is within a fraction of
    // a pixel of the original. Keep the stations, colors and panel outlines.
    if (distant) steps = 6
    const rings = sections.map(([z, w, h, y = 0]) =>
      Array.from({ length: steps }, (_, i) => {
        const a = ((i + 0.5) * Math.PI * 2) / steps
        return [offset + Math.sin(a) * w, Math.cos(a) * h + y, z]
      })
    )
    // Share the light across each curved section, leaving caps and wings sharp.
    const delta = (a, b) => new THREE.Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    const normals = rings.map((ring, j) =>
      ring.map((_, i) => {
        const along = delta(rings[j + 1]?.[i] ?? ring[i], rings[j - 1]?.[i] ?? ring[i])
        const across = delta(ring[(i + 1) % steps], ring[(i + steps - 1) % steps])
        return along.cross(across).normalize().toArray()
      })
    )
    for (let j = 1; j < rings.length; j++) {
      const a = rings[j - 1],
        b = rings[j]
      for (let i = 0; i < steps; i++) {
        const k = (i + 1) % steps
        poly([a[i], b[i], b[k], a[k]], Array.isArray(color) ? color[j - 1] : color, [
          normals[j - 1][i], normals[j][i], normals[j][k], normals[j - 1][k],
        ])
      }
    }
    poly(rings[0].slice().reverse(), Array.isArray(color) ? color[0] : color)
    poly(rings.at(-1), Array.isArray(color) ? color.at(-1) : color)
  }
  function finish(glass) {
    const body = mergeGeometries(pieces)
    const canopy = glass.length ? mergeGeometries(glass) : null
    // Wreckage recenters each piece. Preserve its original paint coordinates
    // while sharing the position buffer on the intact aircraft.
    if (canopy) body.setAttribute('paintPosition', body.attributes.position)
    for (const geo of [...pieces, ...glass]) geo.dispose()
    return { body, canopy }
  }
  return { pieces, poly, box, hull, finish }
}

function airframe(foe, paint, distant) {
  const { pieces, poly, box, hull, finish } = geometryKit(distant)
  const [gold, highlight, shadow] = paint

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
  for (const idx of distant ? [] : [1, 3, 4]) {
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
  const glassPieces = pieces.splice(firstGlassPiece)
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
      [4.34, foe ? navy : gold],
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
  return finish(glassPieces)
}

function jet(foe, paint, distant) {
  const { pieces, poly, box, hull, finish } = geometryKit(distant)
  const [body, light, dark] = paint
  const trim = foe ? ivory : 0xffb415
  hull(
    [
      [-6.65, 0.045, 0.045],
      [-5.25, 0.48, 0.37],
      [-4.9, 0.55, 0.42],
      [-3.2, 0.72, 0.59],
      [-1.6, 0.85, 0.71],
      [0.25, 1.1, 0.76],
      [1.8, 1.2, 0.65],
      [3.65, 0.68, 0.38],
      [4.45, 0.14, 0.16],
    ],
    [navy, dark, light, body, light, body, dark, navy],
    10
  )
  hull(
    [
      [0, 0.49, 0.48, 0.54],
      [1.1, 0.4, 0.38, 0.48],
      [2.5, 0.32, 0.23, 0.4],
      [3.85, 0.16, 0.08, 0.25],
    ],
    [body, light, dark],
    8
  )
  const glassStart = pieces.length
  hull(
    [
      [-3.74, 0.25, 0.12, 0.48],
      [-2.95, 0.49, 0.55, 0.58],
      [-2.5, 0.54, 0.68, 0.63],
      [-1.28, 0.55, 0.74, 0.65],
      [-1.18, 0.56, 0.75, 0.65],
      [-0.32, 0.51, 0.63, 0.65],
      [0.5, 0.44, 0.3, 0.67],
    ],
    [0x27719a, 0x80dcf3, 0x164476, navy, 0x236189, 0x0a213d],
    12
  )
  const glass = pieces.splice(glassStart)

  for (const s of [-1, 1]) {
    // Twin intakes, engine nacelles, and stepped exhaust nozzles.
    hull(
      [
        [-2.24, 0.47, 0.39, -0.16],
        [-2.1, 0.56, 0.47, -0.16],
        [-0.6, 0.63, 0.59, -0.06],
        [1, 0.68, 0.68],
        [3.3, 0.64, 0.65],
        [3.55, 0.62, 0.63],
        [3.69, 0.61, 0.62],
        [4.12, 0.57, 0.57],
        [4.63, 0.5, 0.5],
        [4.68, 0.42, 0.42],
      ],
      [rubber, dark, body, body, dark, silver, navy, 0x394456, rubber],
      12,
      s * 0.85
    )
    // Each panel runs from leading edge (v = 0) to trailing edge (v = 1).
    function panel(point, a, b, c, d, color, lift = 0) {
      poly([point(a, c, lift), point(b, c, lift), point(b, d, lift), point(a, d, lift)], color)
    }
    const wing = (x, v, h) => [
      x * s,
      0.22 - x * 0.021 - v * 0.08 + h,
      THREE.MathUtils.lerp(-3.48 + x * 0.87, 2.65 - x * 0.095, v),
    ]
    const tail = (x, v, h) => [
      x * s,
      0.14 - x * 0.065 + h,
      THREE.MathUtils.lerp(1.75 + x * 0.72, 5.28 - x * 0.18, v),
    ]
    for (const [surface, tip] of [
      [wing, 5.72],
      [tail, 3.55],
    ]) {
      panel(surface, 0.75, tip, 0, 1, body)
      panel(surface, 0.75, tip, 0, 1, dark, -0.13)
      panel(surface, 0.75, tip, 0, 0.09, light, 0.008)
      panel(surface, 0.75, tip, 0.74, 0.765, navy, 0.009)
      panel(surface, 0.75, tip, 0.765, 1, dark, 0.009)
      for (const v of [0, 1]) {
        poly(
          [surface(0.75, v, 0), surface(tip, v, 0), surface(tip, v, -0.13), surface(0.75, v, -0.13)],
          dark
        )
      }
      poly(
        [surface(tip, 0, 0), surface(tip, 1, 0), surface(tip, 1, -0.13), surface(tip, 0, -0.13)],
        navy
      )
      panel(surface, tip - 0.48, tip, 0, 1, navy, 0.015)
      panel(surface, tip - 0.47, tip - 0.26, 0, 1, trim, 0.023)
    }
    panel(wing, 1.48, 2.15, 0.09, 0.74, dark, 0.01)
    panel(wing, 3.9, 3.94, 0.09, 1, dark, 0.01)
    // Canted vertical stabilizers and split rudders.
    const fin = (y, v, h) => [
      s * (1.08 + y * 0.39 + h),
      y,
      THREE.MathUtils.lerp(0.63 + y * 0.93, 4.04 + y * 0.04, v),
    ]
    for (const h of [-0.063, 0.063]) {
      panel(fin, 0.28, 1.81, 0, 1, body, h)
      panel(fin, 1.81, 2.18, 0, 1, navy, h)
      panel(fin, 2.18, 2.4, 0, 1, trim, h)
      panel(fin, 0.28, 1.81, 0.7, 1, dark, h * 1.2)
    }
    for (const v of [0, 1]) {
      poly([fin(0.28, v, -0.063), fin(2.4, v, -0.063), fin(2.4, v, 0.063), fin(0.28, v, 0.063)], dark)
    }
    poly([fin(2.4, 0, -0.063), fin(2.4, 1, -0.063), fin(2.4, 1, 0.063), fin(2.4, 0, 0.063)], trim)
    if (distant) continue
    box(s * 5.72, 0, 1.62, 0.13, 0.15, 1.98, navy)
    box(s * 5.72, 0.06, 2.53, 0.15, 0.12, 0.16, s < 0 ? 0xff3023 : 0x18eda5)
    box(s * 3.68, -0.12, 0.72, 0.13, 0.45, 1.35, dark)
    hull(
      [
        [-0.98, 0.025, 0.025, -0.35],
        [-0.54, 0.13, 0.13, -0.35],
        [1.82, 0.13, 0.13, -0.35],
        [2.1, 0.12, 0.12, -0.35],
      ],
      [navy, ivory, dark],
      8,
      3.68 * s
    )
    box(s * 3.68, -0.35, 1.87, 0.63, 0.05, 0.36, silver)
  }
  return finish(glass)
}

function bomber(modern) {
  const { pieces, box, hull, poly, finish } = geometryKit()
  const skin = modern ? 0x9eafbd : 0x798854
  const shade = modern ? 0x617385 : 0x505d38
  hull(
    [
      [-10, 0.3, 0.4],
      [-9, 1.1, 1],
      [-7, 1.5, 1.45],
      [-2, 1.6, 1.48],
      [4, 1.5, 1.4],
      [10, 0.65, 0.68, 0.5],
      [12, 0.36, 0.39, 0.83],
    ],
    [navy, silver, skin, skin, shade, skin]
  )
  const glassStart = pieces.length
  const cabin = [
    [-8, 0.8, 0.2, 1],
    [-6.6, 1, 0.84, 1.18],
    [-5.3, 1, 0.76, 1.18],
    [-4, 1, 0.68, 1.18],
    [-3, 0.8, 0.18, 1],
  ]
  hull(cabin, [0x4d8dae, 0x326080, 0x264861, 0x142940])
  for (const [z, w, h, y] of cabin.slice(1, -1)) {
    hull([[z - 0.065, w + 0.035, h + 0.045, y], [z + 0.065, w + 0.035, h + 0.045, y]], navy)
  }
  box(0, 1.93, -5.3, 0.13, 0.12, 2.75, navy, 0, 0.06)
  const canopy = pieces.splice(glassStart)
  box(0, 1.4, 1.4, 1.8, 1.42, 2, navy)
  for (const side of [-1, 1]) {
    box(side * 0.32, 1.87, 3.45, 0.14, 0.14, 3.1, navy)
    box(side * 0.26, 0.85, 12.8, 0.14, 0.14, 2.6, navy)
    const sweep = modern ? 6 : 1.55
    const wing = [
      [side, -4],
      [side * 15, -4 + sweep],
      [side * 15, -2 + sweep],
      [side, 2.9],
    ]
    for (let i = 0; i < 4; i++) {
      const [x, z] = wing[i],
        [u, v] = wing[(i + 1) % 4]
      poly(
        [
          [x, 0, z],
          [x, 0.55, z],
          [u, 0.55, v],
          [u, 0, v],
        ],
        shade
      )
    }
    for (const h of [0, 0.55])
      poly(
        wing.map(([x, z]) => [x, h, z]),
        h ? skin : shade
      )
    box(side * 12, 0.57, -2.3 + sweep * 0.83, 1.25, 0.05, 2.15, 0x44f0ff)
    for (const x of [4.1, 8.4]) {
      const z = -4 + (sweep * x) / 15
      hull(
        [
          [z - 1.5, 0.62, 0.62, -0.33],
          [z - 1.25, 0.89, 0.89, -0.33],
          [z + 1.85, 0.82, 0.82, -0.33],
          [z + 2.9, 0.42, 0.42, -0.33],
        ],
        [silver, shade, navy],
        10,
        side * x
      )
      if (!modern) box(side * x, -0.33, z - 1.65, 0.38, 0.38, 0.6, navy)
    }
    box(side * 3, 0.81, 9.4, 6, 0.36, 2.5, skin)
    box(side * 4.6, 2.15, 9.86, 0.29, 3.8, 2.9, shade)
    box(side * 4.6, 3.84, 9.86, 0.31, 0.48, 2.94, 0x44f0ff)
  }
  return finish(canopy)
}

const bodies = new Map()
export const escortPaint = ['#0bb2cd', '#aeffff', '#14618a']
export const teammatePaint = ['#1fd9ec', '#91f4ff', '#095170']

export function modelKey(foe, paint, modern, heavy, distant = false) {
  return heavy ? 'bomber:' + modern : [modern, foe, ...paint, distant].join(':')
}

export function installModels(models) {
  for (const [key, model] of models) bodies.set(key, model)
}

const scars = new Map()

// Layer torn metal, soot and shrapnel pits along the sloping wing skins.
export function scarredPanels(modern, critical) {
  const key = [modern, critical].join('/')
  if (!scars.has(key)) {
    const { poly, finish } = geometryKit()
    function mark(x, z, size) {
      function spot(u, v, layer) {
        const dx = Math.abs(x + u)
        const y = modern
          ? 0.22 - dx * 0.021 - (z + v + 1.3) * 0.026
          : -0.042 + dx * 0.077 - (z + v + 1.25) * 0.026
        return [x + u, y + 0.054 + layer * 0.009, z + v]
      }
      const layers = [0x4d4038, 0x1b1a20, 0x919390, 0x100f16]
      for (let layer = 0; layer < layers.length; layer++) {
        const radius = size * [1, 0.72, 0.39, 0.28][layer]
        const edge = (i) => {
          const angle = (Math.PI * i) / 8
          const r = radius * (0.83 + 0.14 * Math.sin(3 * angle) + 0.13 * Math.cos(7 * angle + x))
          return spot(r * Math.cos(angle), r * Math.sin(angle) * 0.85, layer)
        }
        for (let i = 0; i < 16; i++) poly([spot(0, 0, layer), edge(i), edge(i + 1)], layers[layer])
      }
    }
    mark(2.6, 0, 0.76)
    mark(3.42, 0.27, 0.23)
    mark(3.16, -0.35, 0.15)
    if (critical) {
      mark(-2.1, -0.06, 0.96)
      mark(-3.05, 0.28, 0.32)
      mark(-3.53, -0.12, 0.22)
      mark(1.56, 0.4, 0.43)
    }
    scars.set(key, finish([]).body)
  }
  return new THREE.Mesh(scars.get(key), coated)
}
const blur = new THREE.MeshBasicMaterial({
  color: 0x182437,
  transparent: true,
  opacity: 0.105,
  side: THREE.DoubleSide,
  // All faces lie in the same plane, so only one side can face the eye.
  forceSinglePass: true,
  depthWrite: false,
})
const propDisc = new THREE.RingGeometry(0.39, 1.78, 48)
const propBlade = new THREE.RingGeometry(0.45, 1.77, 12, 1, 0, 0.58)
const propeller = mergeGeometries([
  propDisc,
  ...[0, 1, 2].map(i => propBlade.clone().rotateZ((i * 2 * Math.PI) / 3)),
])
const flame = new THREE.CylinderGeometry(0.015, 0.39, 1.6, 12).rotateX(Math.PI / 2).translate(0, 0, 0.8)
const twinFlames = mergeGeometries([-0.85, 0.85].map(x => flame.clone().translate(x, 0, 0)))
const twinCores = mergeGeometries(
  [-0.85, 0.85].map(x => flame.clone().scale(0.74, 0.74, 1.13).translate(x, 0, 0))
)
const gearBody = new THREE.MeshPhongMaterial({ color: 0x9cabb0 })
const tire = new THREE.MeshPhongMaterial({ color: 0x111724 })
const leg = new THREE.CylinderGeometry(0.08, 0.09, 1.74, 6)
const wheel = new THREE.CylinderGeometry(0.29, 0.29, 0.22, 12).rotateZ(Math.PI / 2)
function gearParts(modern) {
  const triple = (geometry, y) => mergeGeometries(
    [-1, 0, 1].map(side => geometry.clone().translate(side * 1.85, y, side ? 0.54 : modern ? -3.5 : -2.2))
  )
  return { legs: triple(leg, -0.85), wheels: triple(wheel, -1.71) }
}
const jetGear = gearParts(true)
const propGear = gearParts(false)
const shadow = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2)
const shadowMaterial = new THREE.MeshBasicMaterial({
  color: 0x091521,
  opacity: 0.52,
  transparent: true,
  depthWrite: false,
})

export function undercarriage(plane, modern) {
  const { legs, wheels } = modern ? jetGear : propGear
  const gear = new THREE.Mesh(legs, gearBody)
  gear.add(new THREE.Mesh(wheels, tire))
  const shade = new THREE.Mesh(shadow, shadowMaterial)
  shade.position.set(0, -1.9, 0)
  shade.scale.set(5.5, 1, modern ? 2.1 : 1.42)
  plane.add(gear, shade)
  gear.visible = shade.visible = false
  return { gear, shade }
}

export function aircraftModel(foe, paint, modern = false, heavy = false, distant = false) {
  const key = modelKey(foe, paint, modern, heavy, distant)
  if (!bodies.has(key))
    bodies.set(key, heavy ? bomber(modern) : (modern ? jet : airframe)(foe, paint, distant))
  return bodies.get(key)
}

export function makePlane(foe, paint, modern = false, heavy = false) {
  const { body, canopy } = aircraftModel(foe, paint, modern, heavy)
  const plane = new THREE.Mesh(body, aircraftPaint(modern, foe, heavy))
  const glass = new THREE.Mesh(canopy, canopyGlass)
  glass.name = 'canopy'
  plane.add(glass)
  if (heavy) {
    const engines = new THREE.Group()
    engines.name = modern ? 'exhaust' : 'propeller'
    for (const x of [-8.4, -4.1, 4.1, 8.4]) {
      const engine = new THREE.Mesh(modern ? flame : propDisc, modern ? afterburner : blur)
      engine.position.set(x, -0.33, modern ? 0 : -5.84 + (1.55 * Math.abs(x)) / 15)
      if (modern) engine.position.z = -1.1 + (6 * Math.abs(x)) / 15
      engines.add(engine)
    }
    plane.add(engines)
    return plane
  }
  if (modern) {
    const engines = new THREE.Mesh(twinFlames, afterburner)
    engines.name = 'exhaust'
    engines.position.z = 4.69
    engines.add(new THREE.Mesh(twinCores, afterburner))
    plane.add(engines)
  } else {
    const prop = new THREE.Group()
    prop.name = 'propeller'
    prop.position.z = -3.21
    prop.add(new THREE.Mesh(propeller, blur))
    plane.add(prop)
  }
  return plane
}
