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
  function hull(sections, color, steps = 20, offset = 0) {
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
          normals[j - 1][i],
          normals[j][i],
          normals[j][k],
          normals[j - 1][k],
        ])
      }
    }
    poly(rings[0], Array.isArray(color) ? color[0] : color)
    poly(rings.at(-1).slice().reverse(), Array.isArray(color) ? color.at(-1) : color)
  }

  // Loft the wing skin through a rounded nose, a cambered upper surface
  // and a thin trailing edge. Stations also define the paint boundaries.
  function foil(point, stations, thickness, underside) {
    const profile = distant
      ? [
          [0, -0.35],
          [0.22, 0.17],
          [1, 0],
          [0.24, -0.83],
        ]
      : [
          [0, -0.38],
          [0.018, -0.13],
          [0.09, 0.08],
          [0.3, 0.18],
          [0.7, 0.11],
          [0.755, 0.05],
          [1, 0],
          [1, -0.085],
          [0.68, -0.48],
          [0.25, -0.82],
          [0.05, -0.71],
        ]
    function section(x) {
      const depth = thickness(x)
      return profile.map(([t, y]) => point(x, t, y * depth))
    }
    let root = section(stations[0][0])
    for (let j = 1; j < stations.length; j++) {
      const tip = section(stations[j][0])
      const color = stations[j - 1][1]
      for (let i = 0; i < profile.length; i++) {
        const k = (i + 1) % profile.length
        poly([root[i], tip[i], tip[k], root[k]], i >= (distant ? 2 : 6) ? underside : color)
      }
      root = tip
    }
    poly(root, stations.at(-2)[1])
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
  return { pieces, poly, box, hull, foil, finish }
}

function airframe(foe, paint, distant) {
  const { pieces, poly, box, hull, foil, finish } = geometryKit(distant)
  const [trim, highlight] = paint
  const field = new THREE.Color(0x5d6654)
  const skin = new THREE.Color(trim).lerp(
    field,
    foe ? 0.54 : new THREE.Color(trim).b > 0.4 ? 0.68 : 0.95
  )
  const shade = skin.clone().multiplyScalar(0.61)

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
    [navy, silver, trim, rubber, skin, skin, skin, skin, ivory, navy, skin, skin, shade]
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
    [-1.62, 0.35, 0.19, 0.53],
    [-1.02, 0.48, 0.6, 0.645],
    [-0.78, 0.49, 0.68, 0.65],
    [0.06, 0.48, 0.68, 0.655],
    [0.56, 0.43, 0.49, 0.645],
    [1.4, 0.32, 0.18, 0.52],
  ]
  hull(
    glass.map(([z, x, h, y]) => [z, x + 0.035, h * 0.48, y - 0.11]),
    navy,
    12
  )
  hull(glass, [0x476887, 0x6cb3d2, 0x2e5b7b, 0x184266, 0x102942])
  for (const idx of distant ? [] : [1, 3, 4]) {
    const [z, x, h, y] = glass[idx]
    hull(
      [
        [z - 0.026, x + 0.015, h + 0.016, y],
        [z + 0.026, x + 0.015, h + 0.016, y],
      ],
      navy
    )
  }
  box(0, 1.315, -0.36, 0.062, 0.045, 0.95, navy)
  const glassPieces = pieces.splice(firstGlassPiece)
  box(0, 0.99, 1.34, 0.035, 0.8, 0.064, navy, 0, 0.17)
  // Ventral radiator with a recessed intake and rear cooling flap.
  hull(
    [
      [-0.96, 0.35, 0.12, -0.62],
      [-0.68, 0.42, 0.22, -0.63],
      [0.69, 0.39, 0.24, -0.57],
      [1.63, 0.3, 0.13, -0.43],
    ],
    [navy, shade, 0x757a71],
    12
  )
  box(0, -0.74, 1.12, 0.72, 0.05, 0.74, 0x83867a, 0, -0.18)

  for (const side of [-1, 1]) {
    // Tapered, dihedral wings, with a rounded leading edge and thin trailing edge.
    const wing = (u, v, lift = 0) => {
      const edge = Math.max(0, u - 5.32)
      const front = -1.65 + u * 0.144 + edge * 0.56
      const back = 1.11 - u * 0.08 - edge * 0.8
      return [side * u, -0.042 + 0.077 * u - 0.053 * v + lift, front + (back - front) * v]
    }
    const panels = [
      [0.34, skin],
      [1.15, skin],
      [3.92, navy],
      [4.23, ivory],
      [4.34, trim],
      [4.56, ivory],
      [4.67, navy],
      [4.98, skin],
      [5.32, trim],
      [5.59, trim],
      [5.84],
    ]
    foil(wing, panels, (x) => 0.34 - 0.046 * x, 0x929d9b)
    if (!distant) {
      hull(
        [
          [-1.46, 0.17, 0.09],
          [-0.82, 0.45, 0.32],
          [0.42, 0.43, 0.26],
          [1.65, 0.12, 0.07],
        ],
        skin,
        12,
        side * 0.66
      )
      poly(
        [
          [side * 0.018, 1.36, 1.4],
          [side * 0.018, 1.374, 1.4],
          [side * 0.018, 1.52, 3.68],
        ],
        navy
      )
    }

    box(side * 5.807, 0.368, -0.094, 0.092, 0.092, 0.22, side < 0 ? 0xff3023 : 0x18eda5)
    for (const u of [1.45, 1.95]) {
      if (!distant)
        hull(
          [
            [-1.93, 0.035, 0.035],
            [-1.87, 0.06, 0.06],
            [-1.32, 0.07, 0.07],
            [-1.11, 0.12, 0.12],
          ],
          [rubber, 0x53616a, shade],
          8,
          side * u
        )
    }
    for (let i = 0; i < 5; i++)
      box(side * 0.79, 0.14, -2 + i * 0.17, 0.12, 0.124, 0.14, 0x392d27, -0.55 * side)
    // Tailplanes
    function tail(u, v, y = 0) {
      const t = Math.max(0, u - 1.89)
      return [
        side * u,
        0.22 + 0.048 * u + y,
        2.48 + u * 0.402 + t * 0.54 + (1.51 - 0.27 * u - t * 0.77) * v,
      ]
    }
    foil(tail, [[0, skin], [1.82, navy], [1.89, trim], [2.18]], (x) => 0.135 - 0.04 * x, silver)
    for (const [y, h, c] of [
      [0.24, 1.15, skin],
      [1.15, 1.38, navy],
      [1.38, 1.65, highlight],
    ]) {
      const fin = (a, f, s = side) => [s * (0.12 - a * 0.04), a, f ? 2.33 + a * 0.77 : 4.32 - 0.092 * a]
      poly([fin(y, true), fin(h, true), fin(h, false), fin(y, false)], c)
      poly(
        [fin(y, false), fin(h, false), fin(h, false, -side), fin(y, false, -side)],
        c === navy ? navy : shade
      )
      poly([fin(y, true), fin(h, true), fin(h, true, -side), fin(y, true, -side)], c)
    }
  }
  box(0, 1.65, 3.88, 0.119, 0.054, 0.585, navy)
  return finish(glassPieces)
}

function jet(foe, paint, distant) {
  const { pieces, poly, box, hull, foil, finish } = geometryKit(distant)
  const body = new THREE.Color(paint[0]).lerp(new THREE.Color(0x646f77), 0.44)
  const light = body.clone().lerp(new THREE.Color(0xc3c9c8), 0.22)
  const dark = body.clone().multiplyScalar(0.55)
  const trim = foe ? ivory : 0xffb415
  hull(
    [
      [-6.65, 0.018, 0.018, -0.14],
      [-6.38, 0.105, 0.096, -0.115],
      [-5.94, 0.29, 0.23, -0.07],
      [-5.25, 0.48, 0.37, -0.035],
      [-4.9, 0.55, 0.42],
      [-3.2, 0.72, 0.59],
      [-1.6, 0.85, 0.71],
      [0.25, 1.1, 0.76],
      [1.8, 1.2, 0.65],
      [3.65, 0.68, 0.38],
      [4.45, 0.14, 0.16],
    ],
    [0x434847, 0x646d70, 0x646d70, 0x646d70, light, body, body, body, dark, navy],
    24
  )
  hull(
    [
      [0, 0.49, 0.48, 0.54],
      [1.1, 0.4, 0.38, 0.48],
      [2.5, 0.32, 0.23, 0.4],
      [3.85, 0.16, 0.08, 0.25],
    ],
    [body, body, dark],
    16
  )
  const glassStart = pieces.length
  const canopy = [
    [-3.52, 0.24, 0.12, 0.48],
    [-3.18, 0.38, 0.35, 0.56],
    [-2.76, 0.465, 0.57, 0.61],
    [-2.4, 0.49, 0.675, 0.64],
    [-1.58, 0.51, 0.745, 0.65],
    [-0.99, 0.5, 0.714, 0.65],
    [-0.38, 0.46, 0.55, 0.65],
    [0.56, 0.4, 0.26, 0.67],
  ]
  hull(canopy, 0x234562, 24)
  hull(
    canopy.map(([z, w, h, y]) => [z, w + 0.023, h * 0.31, y - 0.04]),
    navy,
    16
  )
  for (const i of distant ? [] : [2, 5]) {
    const [z, w, h, y] = canopy[i]
    hull(
      [
        [z - 0.019, w + 0.01, h + 0.015, y],
        [z + 0.019, w + 0.01, h + 0.015, y],
      ],
      navy,
      24
    )
  }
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
      [rubber, dark, body, body, dark, 0x889196, 0x34383c, 0x4a4946, rubber],
      20,
      s * 0.85
    )
    if (!distant) {
      // Blend the strake into the inlet, then carry it along the wing glove.
      const root = [0.67 * s, 0.23, -3.27],
        lip = [1.43 * s, 0.28, -2.02]
      const edge = [2.8 * s, 0.16, -1.04],
        shoulder = [0.77 * s, 0.52, -0.53]
      poly([root, lip, shoulder], body)
      poly([lip, edge, shoulder], body)
      poly([root, [1.39 * s, 0.05, -1.95], lip], dark)
      poly([lip, [1.39 * s, 0.05, -1.95], edge], dark)
      // Overlapping heat-stained petals around the turbine exit.
      const rim = (i, r, z) => [
        s * (0.85 + r * Math.cos((i * Math.PI) / 9)),
        r * Math.sin((i * Math.PI) / 9),
        z,
      ]
      for (let i = 0; i < 18; i++) {
        poly(
          [
            rim(i, 0.59, 4.04),
            rim(i + 0.96, 0.59, 4.04),
            rim(i + 0.87, 0.494, 4.73),
            rim(i + 0.05, 0.494, 4.73),
          ],
          i % 2 ? 0x786f64 : 0x887e73
        )
        poly(
          [rim(i, 0.494, 4.73), rim(i + 1, 0.494, 4.73), rim(i + 1, 0.408, 4.69), rim(i, 0.408, 4.69)],
          rubber
        )
      }
    }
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
      THREE.MathUtils.lerp(1.75 + x * 0.72, 4.61 - x * 0.044, v),
    ]
    foil(
      wing,
      [
        [0.75, body],
        [1.55, body],
        [2.12, body],
        [3.9, body],
        [5.23, dark],
        [5.48, trim],
        [5.61, navy],
        [5.72],
      ],
      (x) => 0.37 - 0.052 * x,
      0x859295
    )
    foil(
      tail,
      [[1.31, body], [1.68, body], [3.13, dark], [3.31, trim], [3.46, navy], [3.55]],
      (x) => 0.21 - 0.047 * x,
      dark
    )
    // Canted vertical stabilizers and split rudders.
    const fin = (y, v, h) => [
      s * (1.08 + y * 0.39 + h * (1.23 - 0.36 * y)),
      y,
      THREE.MathUtils.lerp(0.51 + y * 1.045, 4.04 + y * 0.04, v),
    ]
    for (const h of [-0.063, 0.063]) {
      panel(fin, 0.28, 0.68, 0, 1, dark, h)
      panel(fin, 0.68, 1.81, 0, 1, body, h)
      panel(fin, 1.81, 2.27, 0, 1, dark, h)
      panel(fin, 2.27, 2.4, 0, 1, trim, h)
      panel(fin, 0.68, 1.81, 0.71, 1, dark, h * 1.08)
    }
    for (const v of [0, 1]) {
      poly([fin(0.28, v, -0.063), fin(2.4, v, -0.063), fin(2.4, v, 0.063), fin(0.28, v, 0.063)], dark)
    }
    poly([fin(2.4, 0, -0.063), fin(2.4, 1, -0.063), fin(2.4, 1, 0.063), fin(2.4, 0, 0.063)], trim)
    if (distant) continue
    hull(
      [
        [0.78, 0.013, 0.013, 0.04],
        [1.26, 0.071, 0.076, 0.04],
        [2.49, 0.064, 0.067, 0.04],
        [2.61, 0.042, 0.04, 0.04],
      ],
      [dark, light, navy],
      8,
      s * 5.72
    )
    box(s * 5.72, 0.096, 2.43, 0.086, 0.05, 0.1, s < 0 ? 0xff3023 : 0x18eda5)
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
    for (let i = 0; i < 4; i++) {
      const blade = (r, z) => [
        s * 3.68 + r * Math.cos((i * Math.PI) / 2),
        -0.35 + r * Math.sin((i * Math.PI) / 2),
        z,
      ]
      poly([blade(0.105, 1.32), blade(0.34, 1.87), blade(0.34, 2.02), blade(0.105, 1.97)], silver)
    }
  }
  return finish(glass)
}

function bomber(modern) {
  const { pieces, box, hull, foil, finish } = geometryKit()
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
    hull(
      [
        [z - 0.065, w + 0.035, h + 0.045, y],
        [z + 0.065, w + 0.035, h + 0.045, y],
      ],
      navy
    )
  }
  box(0, 1.93, -5.3, 0.13, 0.12, 2.75, navy, 0, 0.06)
  const canopy = pieces.splice(glassStart)
  hull(
    [
      [-0.19, 0.54, 0.2, 1.38],
      [0.48, 0.87, 0.64, 1.41],
      [1.68, 0.92, 0.73, 1.41],
      [2.48, 0.43, 0.29, 1.37],
    ],
    shade,
    14
  )
  for (const side of [-1, 1]) {
    box(side * 0.32, 1.87, 3.45, 0.1, 0.1, 3.1, navy)
    box(side * 0.26, 0.85, 12.8, 0.1, 0.1, 2.6, navy)
    const sweep = modern ? 6 : 1.55
    function wing(x, v, h) {
      const t = (x - 1) / 14
      return [side * x, 0.46 + 0.14 * t + h, -4 + sweep * t + (6.9 - 4.9 * t) * v]
    }
    foil(
      wing,
      [
        [1, skin],
        [4, skin],
        [8, skin],
        [11.83, shade],
        [12.17, skin],
        [14.25, shade],
        [14.72, 0x67bdd2],
        [15],
      ],
      (x) => 0.69 - 0.036 * x,
      shade
    )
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
      if (!modern)
        hull(
          [
            [z - 2.12, 0.08, 0.08, -0.33],
            [z - 1.73, 0.34, 0.34, -0.33],
            [z - 1.47, 0.34, 0.34, -0.33],
          ],
          [shade, navy],
          12,
          side * x
        )
    }
    const tail = (x, v, h) => [side * x, 0.91 + h, 7.9 + x * 0.17 + (2.95 - x * 0.21) * v]
    foil(tail, [[0, skin], [4.6, skin], [5.7, shade], [6]], (x) => 0.37 - 0.035 * x, shade)
    hull(
      [
        [8.36, 0.046, 0.44, 1.23],
        [9.17, 0.14, 1.74, 2.09],
        [9.62, 0.16, 1.89, 2.19],
        [10.92, 0.11, 1.85, 2.15],
        [11.34, 0.03, 1.72, 2.15],
      ],
      [shade, skin, skin, shade],
      12,
      side * 4.6
    )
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
  ...[0, 1, 2].map((i) => propBlade.clone().rotateZ((i * 2 * Math.PI) / 3)),
])
const flame = mergeGeometries([
  new THREE.CircleGeometry(0.39, 20),
  new THREE.CylinderGeometry(0.125, 0.39, 1.6, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.8),
])
const twinFlames = mergeGeometries([-0.85, 0.85].map((x) => flame.clone().translate(x, 0, 0)))
const twinCores = mergeGeometries(
  [-0.85, 0.85].map((x) => flame.clone().scale(0.74, 0.74, 1.13).translate(x, 0, 0))
)
const gearBody = new THREE.MeshPhongMaterial({ color: 0x9cabb0 })
const tire = new THREE.MeshPhongMaterial({ color: 0x111724 })
const leg = new THREE.CylinderGeometry(0.08, 0.09, 1.74, 6)
const wheel = new THREE.CylinderGeometry(0.29, 0.29, 0.22, 12).rotateZ(Math.PI / 2)
function gearParts(modern) {
  const triple = (geometry, y) =>
    mergeGeometries(
      [-1, 0, 1].map((side) =>
        geometry.clone().translate(side * 1.85, y, side ? 0.54 : modern ? -3.5 : -2.2)
      )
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
