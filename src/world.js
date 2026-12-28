import * as THREE from 'three'

const { sin, cos, max, abs, min, PI } = Math
const span = 160
const spacing = 1200
const rowHeight = 10
const rows = span / rowHeight
const haze = 0xc1e2f0
const paint = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
// Fog normally uses camera-space Z. A radial cutoff also hides section edges
// at the sides of the view and when the camera rotates through a loop.
paint.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <fog_vertex>',
    '#ifdef USE_FOG\nvFogDepth = length(mvPosition.xyz);\n#endif'
  )
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <fog_fragment>',
    `#include <fog_fragment>
     #ifdef USE_FOG
     gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(815., 1020., vFogDepth));
     #endif`
  )
}
const scratch = new THREE.Color()
const tmpA = new THREE.Vector3(),
  tmpB = new THREE.Vector3()
const sun = new THREE.Vector3(-0.82, 1, -0.46).normalize()
const up = new THREE.Vector3(0, 1, 0)
const point = (x, y, s) => new THREE.Vector3(x, y, -s)
function random(seed) {
  let n = seed * 134791 + 137
  return () => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0
    return n / 4294967296
  }
}

// Geometry is batched by valley section. Bake lighting into the facets once,
// so each stretch of forest, water, and cliffs only needs one draw call.
class Facets {
  xyz = []
  rgb = []
  tri(a, b, c, tint, light = 1) {
    this.xyz.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    scratch.setHex(tint).multiplyScalar(light)
    for (let i = 0; i < 3; i++) this.rgb.push(scratch.r, scratch.g, scratch.b)
  }
  quad(a, b, c, d, tint, light) {
    this.tri(a, b, c, tint, light)
    this.tri(a, c, d, tint, light)
  }
  mesh(material = paint) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3))
    geo.computeBoundingSphere()
    return new THREE.Mesh(geo, material)
  }
}
function normal(a, b, c) {
  const n = tmpA.subVectors(b, a).cross(tmpB.subVectors(c, a)).normalize()
  return n.y < 0 ? n.negate() : n
}

export const river = (s) => 31 * sin((s - 92) * 0.029) + 17 * sin(s * 0.012) - 4
const width = (s) => 24 + 4 * cos(s * 0.026) + 2 * sin(0.071 * s)
const channel = (s, valley) => valley * spacing + river(s + valley * 583)
function relief(x, s, d, center) {
  const ridge =
    sin(x * 0.034 + s * 0.038) * 0.5 +
    sin(0.077 * x - s * 0.029) * 0.29 +
    cos(s * 0.13 + x * 0.095) * 0.16
  const hill =
    0.46 + 0.23 * sin(s * 0.032 + x * 0.008) + 0.24 * sin(x * 0.048 - s * 0.012) + 0.17 * ridge
  const rock = max(0, abs(x - center) - 115 + 36 * ridge)
  const hills =
    1.3 +
    min(54, d) * (0.064 + 0.087 * (1 + ridge)) +
    max(0, d - 17) * (0.077 + 0.28 * hill) +
    rock * (0.098 + 0.107 * cos(0.016 * s + x * 0.011) + 0.09 * ridge)
  const summit = 183 + 53 * cos(0.016 * s + 0.006 * x) + 26 * sin(0.047 * s - 0.03 * x)
  return THREE.MathUtils.lerp(
    hills,
    summit,
    THREE.MathUtils.smoothstep(abs(x - center), 320, spacing / 2)
  )
}

// Each valley ends at the crest shared with its neighbor. Both rendering and
// collision use the same regular north/south rows and alternating diagonals.
const banks = [0, 2.3, 6, 13, 22, 33, 47, 63, 82, 104, 131]
const slopeSteps = 14
const columns = banks.length - 1 + slopeSteps
function bankRow(row, valley, side) {
  const local = random(9817 + row * 11 + side + valley * 311)
  const s = row * rowHeight
  const center = valley * spacing
  const beach = channel(s, valley) + side * width(s)
  const crest = center + side * spacing * 0.5
  const distance = abs(crest - beach)
  const vertices = Array.from({ length: columns }, (_, j) => {
    // Redistribute the high ridges between river bends to keep the triangles
    // compact whether looking along or across a valley.
    const d =
      banks[j] ?? THREE.MathUtils.lerp(banks.at(-1), distance, (j - banks.length + 1) / slopeSteps)
    const dist = d + (local() - 0.5) * min(20, d * 0.105)
    const x = beach + side * dist
    const y =
      d === 0
        ? 0
        : d <= 2.3
          ? 0.57 + local() * 0.25
          : relief(x, s, dist, center) + (local() - 0.5) * min(dist * 0.092, 13)
    return point(x, y, s)
  })
  vertices.push(point(crest, relief(crest, s, distance, center), s))
  return vertices
}
const diagonal = (row, column) => (row + column) % 2 === 0

// Pilots query the same small set of rows several times per physics frame.
const profiles = new Map()
function profile(row, valley, side) {
  const key = row + '/' + valley + '/' + side
  if (!profiles.has(key)) {
    if (profiles.size >= 64) profiles.delete(profiles.keys().next().value)
    profiles.set(key, bankRow(row, valley, side))
  }
  return profiles.get(key)
}
export function terrain(x, s) {
  const valley = Math.round(x / spacing)
  const side = x < channel(s, valley) ? -1 : 1
  const row = Math.floor(s / rowHeight)
  const a = profile(row, valley, side)
  const b = profile(row + 1, valley, side)
  const t = s / rowHeight - row
  const lerp = THREE.MathUtils.lerp
  let left = lerp(a[0].x, b[0].x, t)
  if (side * (x - left) <= 0) return 0
  for (let i = 0; i < columns; i++) {
    const right = lerp(a[i + 1].x, b[i + 1].x, t)
    if (side * (x - right) <= 0) {
      const start = diagonal(row, i) ? a[i] : a[i + 1]
      const end = diagonal(row, i) ? b[i + 1] : b[i]
      const mid = lerp(start.x, end.x, t)
      const y = lerp(start.y, end.y, t)
      if (mid === x) return y
      const j = side * (x - mid) < 0 ? i : i + 1
      const edge = j === i ? left : right
      return lerp(y, lerp(a[j].y, b[j].y, t), (x - mid) / (edge - mid))
    }
    left = right
  }
  return lerp(a.at(-1).y, b.at(-1).y, t)
}

function pine(batch, p, n, h, rng) {
  const span = h * (0.16 + rng() * 0.079)
  const phase = rng() * PI,
    tint = rng()
  if (!batch) return
  const green = tint < 0.28 ? 0x167151 : tint < 0.61 ? 0x1d8151 : tint < 0.93 ? 0x0b5b4e : 0x7aaf39
  const slope = (x, z) => p.y + 0.14 - ((x - p.x) * n.x + (z - p.z) * n.z) / n.y
  const floor = (x, z) => new THREE.Vector3(x, slope(x, z), z)
  // Sloped contact shadows and trunks
  const x = p.x,
    z = p.z
  const shadow = floor(x + h * 0.78, z + h * 0.45)
  const l = floor(x - span * 0.6, z + span * 0.82),
    r = floor(x + span * 0.6, z - span * 0.82)
  batch.quad(l, floor(x - span, z - span * 0.75), r, shadow, 0x307554, 0.76)
  const y = p.y
  batch.quad(
    new THREE.Vector3(x - 0.05 * h, y - 0.5, z),
    new THREE.Vector3(x + 0.05 * h, y - 0.5, z),
    new THREE.Vector3(x + 0.04 * h, y + 0.45 * h, z),
    new THREE.Vector3(x - 0.04 * h, y + 0.45 * h, z),
    0x533b29
  )
  const tiers = h > 5.5 ? 2 : 1
  for (let j = 0; j < tiers; j++) {
    const top = new THREE.Vector3(x, y + h * (j === 0 && tiers === 2 ? 0.756 : 1), z)
    const at = (angle) =>
      new THREE.Vector3(
        x + cos(angle) * span * (1 - j * 0.24),
        y + h * (0.167 + 0.277 * j),
        z + sin(angle) * span * (1 - j * 0.24)
      )
    for (let k = 0; k < 5; k++) {
      const a = k * PI * 0.4 + phase + j * 0.54
      const light = 0.63 + 0.43 * cos(a + PI * 0.2 - 3.6) + j * 0.29
      batch.tri(at(a), at(a + PI * 0.4), top, green, light)
    }
  }
}
function boulder(batch, p, h, rng) {
  const a = rng() * PI
  const c = rng() > 0.5 ? 0x92a5a4 : 0x788784
  if (!batch) return
  const at = (u, r, y) =>
    new THREE.Vector3(p.x + h * cos(u) * r, p.y + h * y, p.z + h * sin(u) * r * 0.83)
  const apex = at(a, 0.24, 0.76)
  for (let i = 0; i < 5; i++) {
    const u = a + PI * 0.4 * i,
      v = u + PI * 0.4
    const m = at(u, 0.77, 0.48 + 0.16 * sin(u * 2)),
      n = at(v, 0.77, 0.48 + 0.16 * sin(v * 2))
    batch.quad(at(u, 1, -0.45), m, n, at(v, 1, -0.45), c, 0.6 + 0.39 * cos(u - 3))
    batch.tri(m, n, apex, c, 1.03 + 0.21 * cos(u - 3))
  }
}

function makeBank(index, valley, detailed) {
  const batch = new Facets(),
    forest = new Facets()
  const rng = random(index + 103 + valley * 1387)
  const start = span * index
  for (const side of [-1, 1]) {
    let prev = bankRow(index * rows, valley, side)
    for (let i = 1; i <= rows; i++) {
      const next = bankRow(index * rows + i, valley, side)
      function face(a, b, c, j) {
        if (j === 0) {
          batch.tri(a, b, c, 0xffdf9c, 0.88 + rng() * 0.18)
          return
        }
        const n = normal(a, b, c)
        const y = (a.y + b.y + c.y) / 3
        const light = 0.63 + 0.57 * max(0, n.dot(sun)) + rng() * 0.1
        const rock = n.y < 0.68 || y > 83 + rng() * 12
        const green =
          y < 6 ? 0xa0cd55 : y < 15 ? 0x82c14a : y < 29 ? 0x50aa55 : y < 46 ? 0x409957 : 0x337b61
        let tint = rock ? (n.x > 0 ? 0x576b77 : 0x828683) : green
        if (y > 167 + 12 * sin(a.x * 0.05 + a.z * 0.08) + rng() * 19) tint = 0xeefbff
        batch.tri(a, b, c, tint, light)
        if (j > 11 || y > 74 || rock) return
        const p = a.clone().multiplyScalar(0.28).addScaledVector(b, 0.35).addScaledVector(c, 0.37)
        const density = sin(p.z * 0.105 + p.x * 0.052) + sin(0.13 * p.x - p.z * 0.023)
        const count = j < 2 ? 0 : rng() * (density > 0 ? 5.1 : 1.65) * min(1, (j - 1) * 0.29)
        for (let k = 1; k <= count; k++) {
          let f = 0.06 + 0.82 * rng(),
            g = 0.06 + 0.82 * rng()
          if (f + g > 1) {
            f = 1 - f
            g = 1 - g
          }
          const pos = a
            .clone()
            .multiplyScalar(1 - f - g)
            .addScaledVector(b, f)
            .addScaledVector(c, g)
          const h = 3.85 + rng() * 7.5
          pine(detailed ? forest : null, pos, n, h, rng)
          if (!detailed) {
            // Alternate card orientations so a side view still has a treeline.
            const axis = k % 2 ? 'x' : 'z'
            const edge = pos.clone()
            edge[axis] -= h * 0.19
            const other = pos.clone()
            other[axis] += h * 0.19
            forest.tri(edge, other, pos.clone().addScaledVector(up, h), 0x216f50)
          }
        }
        if (j < 6 && rng() < 0.175) boulder(detailed ? batch : null, p, 0.75 + rng() * 2.5, rng)
      }
      for (let j = 0; j < columns; j++) {
        const a = prev[j],
          b = prev[j + 1],
          c = next[j + 1],
          d = next[j]
        if (diagonal(index * rows + i - 1, j)) {
          face(a, b, c, j)
          face(a, c, d, j)
        } else {
          face(a, b, d, j)
          face(b, c, d, j)
        }
      }
      prev = next
    }
  }
  // Bands of clear shallows, deeper water and sun flecks.
  const bands = [-1, -0.91, -0.69, -0.35, 0.04, 0.38, 0.72, 0.92, 1]
  const blue = [0x7be8d6, 0x26c8ce, 0x10accc, 0x0799c1, 0x089ec8, 0x12b2cd, 0x26c9cf, 0x7ae6d6]
  function water(i) {
    const r = random(index * rows + i + 431)
    const s = start + i * rowHeight
    return bands.map((u) =>
      point(channel(s, valley) + width(s) * (u + (0.5 - r()) * (1 - abs(u)) * 0.35), 0, s)
    )
  }
  let prev = water(0)
  for (let i = 1; i <= rows; i++) {
    const next = water(i)
    for (let j = 0; j < blue.length; j++) {
      batch.tri(prev[j], next[j], prev[j + 1], blue[j], 0.93 + 0.14 * rng())
      batch.tri(next[j + 1], next[j], prev[j + 1], blue[j], 0.93 + 0.14 * rng())
    }
    prev = next
  }
  for (let k = 0; k < (detailed ? 146 : 0); k++) {
    const s = start + rng() * span,
      x = channel(s, valley) + (rng() - 0.5) * width(s) * 1.83
    const len = rng() * 2.1 + 0.28
    batch.tri(
      point(x - len, 0.048, s),
      point(x + len, 0.048, s + 0.07),
      point(x + 0.2, 0.048, s + 0.21 + rng() * 0.22),
      rng() < 0.72 ? 0x43d5e4 : 0xc4ffff
    )
    if (k < 5 && abs(x - channel(s, valley)) > width(s) * 0.7)
      boulder(batch, point(x, 0, s), 1.35 + rng(), rng)
  }
  const chunk = batch.mesh()
  chunk.add(forest.mesh())
  return chunk
}

// Layered ridges above the fog line. Angular snowfields follow the rock faces.
function skyline() {
  const batch = new Facets(),
    rng = random(732),
    mist = new THREE.Color(haze)
  function peak(x, s, h, w, far) {
    const count = 16
    const top = point(x, h, s)
    const rings = [[], [], [], []]
    for (let i = 0; i < count; i++) {
      const a = (PI * 2 * i) / count
      const r = w * (0.63 + rng() * 0.48)
      const q = 0.22 + rng() * 0.24
      for (let j = 0; j < 4; j++) {
        const t = [q * 0.51, q, 0.63 + rng() * 0.15, 1.3][j]
        rings[j].push(
          point(
            x + r * cos(a) * t + (rng() - 0.5) * w * 0.114,
            h * (1 - t) + rng() * 13,
            s + r * sin(a) * t * 0.71
          )
        )
      }
    }
    function facet(a, b, c, snow) {
      const n = normal(a, b, c)
      const l = n.dot(sun)
      const col = snow
        ? l > 0.28
          ? 0xfffef3
          : l > -0.13
            ? 0xd9eaf6
            : 0xaacbe2
        : far
          ? l > 0.3
            ? 0x9fc4db
            : 0x89b4d2
          : l > 0.39
            ? 0x96b7cd
            : l > 0.07
              ? 0x7399b5
              : 0x7097b6
      const fog = 1 - THREE.MathUtils.smoothstep((a.y + b.y + c.y) / 3, 40, 260)
      const faded = scratch.setHex(col).lerp(mist, fog).getHex()
      batch.tri(a, b, c, faded, 0.94 + rng() * 0.1)
    }
    for (let i = 0; i < count; i++) {
      const k = (i + 1) % count
      facet(top, rings[0][i], rings[0][k], true)
      for (let j = 0; j < 3; j++) {
        const a = rings[j][i],
          b = rings[j][k],
          c = rings[j + 1][k],
          d = rings[j + 1][i]
        facet(a, b, c, j === 0 || (j === 1 && rng() < 0.18))
        facet(a, c, d, j === 0 && rng() > 0.15)
      }
    }
  }
  for (let i = -9; i <= 9; i++) peak(i * 243, 1710, 235 + rng() * 172, 370 + rng() * 180, true)
  const heights = [314, 403, 290, 387, 291, 222, 178, 269, 348, 264, 394, 286, 320]
  heights.forEach((h, i) => peak((i - 6) * 227 + 42, 1250 + rng() * 100, h, 280 + rng() * 170, false))

  const blob = new THREE.IcosahedronGeometry(1, 0).attributes.position
  function cloud(x, y, s, size) {
    for (let i = 0; i < 11; i++) {
      const dx = (rng() - 0.5) * 2,
        dz = rng() * 0.47
      const r = (0.23 + 0.32 * rng()) * (1 - abs(dx) * 0.53)
      // A rounded, faceted underside stays visible when looking straight up.
      const at = (j) =>
        point(
          x + size * (dx + blob.getX(j) * r * 1.35),
          y + size * r * (blob.getY(j) * (blob.getY(j) < 0 ? 0.52 : 1) + 0.08),
          s + size * (dz + blob.getZ(j) * r)
        )
      for (let j = 0; j < blob.count; j += 3) {
        const a = at(j),
          b = at(j + 1),
          c = at(j + 2)
        const l = (a.y + b.y + c.y - 3 * y) / size
        const color = l < -0.3 ? 0xb4d2ed : l < -0.13 ? 0xcbe3f4 : l < 0.06 ? 0xe0eff6 : 0xfffef5
        batch.tri(a, b, c, color)
      }
    }
  }
  for (let i = 0; i < 9; i++)
    cloud((rng() - 0.5) * 3250, 264 + rng() * 110, 1450 + rng() * 210, 55 + rng() * 110)
  cloud(-642, 244, 925, 127)
  cloud(482, 262, 984, 114)
  cloud(-279, 263, 1007, 50)
  // Continue the ridgeline behind the starting view. Peaks and high clouds
  // move with the sky, well beyond the playable terrain.
  for (let a = 0.86; a < 2 * PI - 0.86; a += 0.15) {
    peak(1620 * sin(a), 1620 * cos(a), 250 + rng() * 190, 500, true)
    peak(1300 * sin(a), 1300 * cos(a), 185 + rng() * 215, 350, false)
    if (rng() < 0.34) cloud(1120 * sin(a), 290 + rng() * 150, 1120 * cos(a), 60 + rng() * 137)
  }
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4
    const r = 260 + rng() * 985
    cloud(r * sin(a), 760 + rng() * 470, r * cos(a), 96 + rng() * 190)
  }
  return batch.mesh(
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false })
  )
}

class Valley {
  sections = new Map()
  active = new Set()

  constructor(scene) {
    this.scene = scene
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(3000, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `varying vec3 v;
      void main(){ v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec3 v;
      void main(){
        vec3 d=normalize(v);
        float t=smoothstep(-.075,.42,d.y);
        vec3 col=mix(vec3(.76,.94,.995),vec3(.03,.516,.89),pow(t,.71));
        col+=vec3(.28,.17,.075)*pow(max(0.,dot(d,normalize(vec3(-.63,.39,-1.)))),12.);
        float light=max(0.,dot(d,normalize(vec3(-.82,1.,-.46))));
        col+=vec3(1.,.94,.78)*(.3*pow(light,18.)+.55*pow(light,360.)+smoothstep(.9986,.9988,light));
        col=mix(vec3(.757,.886,.941),col,smoothstep(-.06,.065,d.y));
        gl_FragColor=vec4(col,1.);
      }`,
      })
    )
    this.sky.renderOrder = -100
    this.peaks = skyline()
    scene.add(this.sky, this.peaks)
    scene.fog = new THREE.FogExp2(haze, 0.00154)
    const light = new THREE.DirectionalLight(0xffefcf, 2.37)
    light.position.copy(sun)
    scene.add(light, new THREE.HemisphereLight(0xfff9ee, 0x8395b1, 1.91))
  }

  discard(mesh) {
    this.scene.remove(mesh)
    mesh.traverse((part) => part.geometry.dispose())
  }

  stream(s, x, y) {
    this.sky.position.set(x, y, -s)
    this.peaks.position.set(x, max(0, y - 365), -s)
    // Manage a disk of sections around the pilot. No camera direction is
    // privileged, so a tight turn never exposes a missing strip behind us.
    const radius = 1100
    this.active.clear()
    const valley = Math.round(x / spacing)
    for (let lane = valley - 1; lane <= valley + 1; lane++) {
      const offset = abs(x - lane * spacing)
      const gap = max(0, offset - spacing / 2)
      if (gap > radius) continue
      const reach = Math.sqrt(radius * radius - gap * gap)
      for (let j = Math.floor((s - reach) / span); j <= Math.floor((s + reach) / span); j++) {
        const key = lane + '/' + j
        this.active.add(key)
        const cached = this.sections.get(key)
        const distance = Math.hypot(
          max(0, offset - 270),
          max(0, abs(s - (j + 0.5) * span) - span / 2),
          max(0, y - 75)
        )
        const detail = distance < (cached?.detail ? 460 : 365)
        if (cached?.detail === detail) continue
        if (cached) this.discard(cached.mesh)
        const mesh = makeBank(j, lane, detail)
        this.sections.set(key, { detail, mesh })
        this.scene.add(mesh)
      }
    }
    for (const [key, entry] of this.sections) {
      if (this.active.has(key)) continue
      this.discard(entry.mesh)
      this.sections.delete(key)
    }
  }
}

export function makeWorld(scene) {
  const valley = new Valley(scene)
  return valley.stream.bind(valley)
}
