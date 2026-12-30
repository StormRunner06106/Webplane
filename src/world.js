import * as THREE from 'three'
import { detailTexture } from './detail.js'
import { surface as finish, surfaceMaterial } from './surfaces.js'
import { CloudLayer } from './clouds.js'
import { drawPass, passContact } from './passes.js'
import { bay, clearing, flatten, landmarks, nearestField, onStrip, stripAt } from './sites.js'

const { sin, cos, max, abs, min, PI } = Math
const span = 160
const rowHeight = 10
const rows = span / rowHeight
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
  coating = []
  // Convert each sRGB swatch once per section, then light the facets individually.
  palette = new Map()
  constructor(defaultFinish = finish.PLAIN) {
    this.defaultFinish = defaultFinish
  }
  color = new THREE.Color()
  edge = new THREE.Vector3()
  cross = new THREE.Vector3()
  normal(a, b, c) {
    const n = this.cross.subVectors(b, a).cross(this.edge.subVectors(c, a)).normalize()
    this.flipped = n.y < 0
    return this.flipped ? n.negate() : n
  }
  // Store the facet's inclination and signed sunlight alongside its finish.
  // 4 + 10 + 10 bits fit exactly in the existing float. Keep the sign
  // relative to vertex winding so the back of each ridge is lit correctly.
  finish(kind, sunlight) {
    const up = Math.round(this.cross.y * 1023)
    const front = Math.round((this.flipped ? -sunlight : sunlight) * 511) + 511
    return kind | (up << 4) | (front << 14)
  }
  tri(a, b, c, tint, light = 1, kind = this.defaultFinish) {
    this.xyz.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    let color = this.palette.get(tint)
    if (!color) {
      color = new THREE.Color(tint)
      this.palette.set(tint, color)
    }
    const r = color.r * light,
      g = color.g * light,
      blue = color.b * light
    for (let i = 0; i < 3; i++) this.coating.push(r, g, blue, kind)
  }
  quad(a, b, c, d, tint, light) {
    this.tri(a, b, c, tint, light)
    this.tri(a, c, d, tint, light)
  }
  mesh(material) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    geo.setAttribute('coating', new THREE.Float32BufferAttribute(this.coating, 4))
    // Section culling already needs the box. Reuse it for a conservative
    // sphere instead of scanning every vertex twice more during streaming.
    geo.computeBoundingBox()
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere())
    return new THREE.Mesh(geo, material)
  }
}

// The mesh and the collision surface share these rows and diagonals. Keep the
// samples local to one mission so changing the map cannot reuse cached heights.
const banks = [0, 2.3, 6, 13, 22, 33, 47, 63, 82, 104, 131]
const slopeSteps = 14
const airfieldDetour = 170
const columns = banks.length - 1 + slopeSteps
const diagonal = (row, column) => (row + column) % 2 === 0
class Terrain {
  // Direct-mapped cache. A slot can be reused after a long flight or a
  // valley crossing, so check both coordinates before using either bank.
  profiles = new Array(1024)
  constructor(config) {
    this.config = config
    const { valleySpacing, river } = config
    const amplitude = (waves) => waves.reduce((sum, wave) => sum + abs(wave.amplitude), 0)
    const widestBend =
      abs(river.offsetX) + amplitude(river.bends) + river.halfWidth + amplitude(river.widthWaves)
    this.leftLimit = -widestBend
    this.rightLimit = max(widestBend, airfieldDetour)
    if (
      !Number.isFinite(valleySpacing) ||
      valleySpacing / 2 <= widestBend + banks.at(-1) ||
      river.halfWidth <= amplitude(river.widthWaves)
    )
      throw new RangeError('River must fit between the valley ridges')
  }
  river(s) {
    const river = this.config.river
    let center = river.offsetX
    for (const bend of river.bends) center += bend.amplitude * sin((s - bend.origin) * bend.frequency)
    return center
  }
  width(s, valley) {
    const river = this.config.river
    let width = river.halfWidth
    for (const wave of river.widthWaves) width += wave.amplitude * sin(s * wave.frequency + wave.phase)
    return THREE.MathUtils.lerp(
      width,
      min(this.config.bay.halfWidth, this.config.valleySpacing * 0.24),
      bay(this.config, s, valley)
    )
  }
  channel(s, valley) {
    const { valleySpacing, river, airfields } = this.config
    const bend = airfields.single
      ? s - airfields.locations[0].s
      : THREE.MathUtils.euclideanModulo(
          s - airfields.locations[0].s + airfields.interval / 2,
          airfields.interval
        ) -
        airfields.interval / 2
    const distance = this.config.arenaActive ? min(abs(bend), abs(s - airfields.locations[1].s)) : abs(bend)
    const detour = 1 - THREE.MathUtils.smoothstep(distance, 392, 605)
    if (detour === 1) return valley * valleySpacing + airfieldDetour
    const offset = this.river(s + valley * river.neighborOffset)
    return valley * valleySpacing + THREE.MathUtils.lerp(offset, airfieldDetour, detour)
  }
  relief(x, s, d, center) {
    const { terrain, valleySpacing } = this.config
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
    const [large, small] = terrain.crestVariation
    const summit =
      terrain.crestHeight + large * cos(0.016 * s + 0.006 * x) + small * sin(0.047 * s - 0.03 * x)
    const plain = this.config.airfields.single ? 5 + 0.17 * Math.min(hills, 115) + 4 * hill : hills
    return THREE.MathUtils.lerp(
      plain,
      summit,
      THREE.MathUtils.smoothstep(
        abs(x - center),
        min(terrain.crestStart, valleySpacing * 0.4),
        valleySpacing / 2
      )
    )
  }

  bankRow(row, valley, side) {
    const { seed, terrain, valleySpacing } = this.config
    const local = random(seed + terrain.seed + row * 11 + side + valley * 311)
    const s = row * rowHeight
    const site = clearing(this, valley, Math.floor(s / span) * span, span)
    const center = valley * valleySpacing
    const beach = this.channel(s, valley) + side * this.width(s, valley)
    const crest = center + side * valleySpacing * 0.5
    const distance = abs(crest - beach)
    const jitter = min(20, ((distance - banks.at(-1)) * 0.8) / slopeSteps)
    const vertices = Array.from({ length: columns }, (_, j) => {
      // Redistribute the high ridges between river bends to keep the triangles
      // compact whether looking along or across a valley.
      const t = (j - banks.length + 1) / slopeSteps
      const d =
        banks[j] ??
        THREE.MathUtils.lerp(banks.at(-1), distance, this.config.airfields.single ? t ** 1.8 : t)
      const dist = d + (local() - 0.5) * min(jitter, d * 0.105)
      const x = beach + side * dist
      const y =
        d === 0
          ? 0
          : d <= 2.3
            ? 0.57 + local() * 0.25
            : this.relief(x, s, dist, center) +
              (local() - 0.5) * min(dist * 0.092, this.config.airfields.single ? 4 : 13)
      let height = d === 0 ? 0 : flatten(this.config, x, s, y * terrain.heightScale)
      if (site && d > 2.3) {
        const gap = max(abs(site.x - x) - site.width / 2, abs(site.s - s) - site.length / 2)
        height = THREE.MathUtils.lerp(site.height - 0.28, height, THREE.MathUtils.smoothstep(gap, 6, 32))
      }
      return point(x, height, s)
    })
    vertices.push(point(crest, this.relief(crest, s, distance, center) * terrain.heightScale, s))
    return vertices
  }

  // Pilots query the same small set of rows several times per physics frame.
  profile(row, valley, side) {
    const slot = row & (this.profiles.length - 1)
    let entry = this.profiles[slot]
    if (entry?.row !== row || entry.valley !== valley) {
      entry = { row, valley, left: null, right: null }
      this.profiles[slot] = entry
    }
    if (side < 0) return (entry.left ??= this.bankRow(row, valley, side))
    return (entry.right ??= this.bankRow(row, valley, side))
  }
  heightAt(x, s) {
    const valley = Math.round(x / this.config.valleySpacing)
    // Outside the channel's full envelope even the widest bend cannot
    // change which bank contains the point.
    const offset = x - valley * this.config.valleySpacing
    let side
    if (offset < this.leftLimit) side = -1
    else if (offset > this.rightLimit) side = 1
    else side = x < this.channel(s, valley) ? -1 : 1
    const row = Math.floor(s / rowHeight)
    const a = this.profile(row, valley, side)
    const b = this.profile(row + 1, valley, side)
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
}

// Index each static solid in every row it touches, in original hit order.
// Include a margin for probes crossing a row boundary. Larger probes can
// still use the complete list. Row numbers may extend outside the section.
const probeMargin = 1
function probe(solids, point, radius, ignore) {
  for (const b of solids) {
    // Aircraft can brush through foliage. Bullets and bombs still hit it.
    if (b.name === ignore) continue
    if (point.y > b.top + radius || point.y < b.bottom - radius) continue
    if (abs(point.x - b.x) <= b.rx + radius && abs(point.z - b.z) <= b.rz + radius) return b.name
  }
  return null
}

function indexSolids(solids) {
  const byRow = new Map()
  let top = -Infinity
  for (const b of solids) {
    top = max(top, b.top)
    const first = Math.floor((-b.z - b.rz - probeMargin) / rowHeight)
    const last = Math.floor((-b.z + b.rz + probeMargin) / rowHeight)
    for (let row = first; row <= last; row++) {
      if (!byRow.has(row)) byRow.set(row, [])
      byRow.get(row).push(b)
    }
  }
  return { solids, top, byRow }
}

function pine(batch, p, n, h, rng, colors) {
  const span = h * (0.16 + rng() * 0.079)
  const phase = rng() * PI,
    tint = rng()
  if (!batch) return
  const green = colors.pines[tint < 0.28 ? 0 : tint < 0.61 ? 1 : tint < 0.93 ? 2 : 3]
  const slope = (x, z) => p.y + 0.14 - ((x - p.x) * n.x + (z - p.z) * n.z) / n.y
  const floor = (x, z) => new THREE.Vector3(x, slope(x, z), z)
  // Sloped contact shadows and trunks
  const x = p.x,
    z = p.z
  const shadow = floor(x + h * 0.78, z + h * 0.45)
  const l = floor(x - span * 0.6, z + span * 0.82),
    r = floor(x + span * 0.6, z - span * 0.82)
  batch.quad(l, floor(x - span, z - span * 0.75), r, shadow, colors.shadow, 0.76)
  const y = p.y
  batch.quad(
    new THREE.Vector3(x - 0.05 * h, y - 0.5, z),
    new THREE.Vector3(x + 0.05 * h, y - 0.5, z),
    new THREE.Vector3(x + 0.04 * h, y + 0.45 * h, z),
    new THREE.Vector3(x - 0.04 * h, y + 0.45 * h, z),
    colors.trunk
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
      batch.tri(at(a), at(a + PI * 0.4), top, green, light, finish.FOLIAGE)
    }
  }
}
function boulder(batch, p, h, rng, colors) {
  const a = rng() * PI
  const c = colors.boulders[rng() > 0.5 ? 0 : 1]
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

function makeBank(world, index, valley, detailed) {
  const { surface, colors, sun, paint } = world
  const { seed, terrain, river, forest: trees } = world.config
  const [short, tall] = trees.heightRange
  const batch = new Facets(finish.STRUCTURE),
    forest = new Facets(finish.TRUNK)
  const rng = random(index + seed + trees.seed + valley * 1387)
  const start = span * index
  const solids = []
  const site = landmarks(world, batch, valley, start, span, solids)
  if (world.config.arenaActive && !valley)
    for (const pass of world.config.arena.passes)
      if (pass.s >= start && pass.s < start + span) drawPass(batch, pass)
  batch.defaultFinish = finish.PLAIN
  for (const side of [-1, 1]) {
    let prev = surface.bankRow(index * rows, valley, side)
    for (let i = 1; i <= rows; i++) {
      const next = surface.bankRow(index * rows + i, valley, side)
      function face(a, b, c, j) {
        const n = batch.normal(a, b, c)
        const sunlight = n.dot(sun)
        if (j === 0) {
          batch.tri(a, b, c, colors.shore, 0.88 + rng() * 0.18, batch.finish(finish.SHORE, sunlight))
          return
        }
        const y = (a.y + b.y + c.y) / 3
        const light = 0.63 + 0.57 * max(0, sunlight) + rng() * 0.1
        const rock = n.y < 0.68 || y > terrain.rockLine + rng() * 12
        let band = 0
        while (y >= terrain.grassBands[band]) band++
        let tint = rock ? colors.rock[n.x > 0 ? 0 : 1] : colors.grass[band]
        if (y > terrain.snowLine + 12 * sin(a.x * 0.05 + a.z * 0.08) + rng() * 19) tint = colors.snow
        batch.tri(a, b, c, tint, light, batch.finish(finish.GROUND, sunlight))
        if (j > 11 || y > trees.treeLine || rock) return
        const p = a.clone().multiplyScalar(0.28).addScaledVector(b, 0.35).addScaledVector(c, 0.37)
        const density = sin(p.z * 0.105 + p.x * 0.052) + sin(0.13 * p.x - p.z * 0.023)
        const count =
          j < 2 ? 0 : trees.density * rng() * (density > 0 ? 5.1 : 1.65) * min(1, (j - 1) * 0.29)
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
          const h = short + rng() * (tall - short)
          const field = nearestField(world.config, pos.x, -pos.z)
          if (abs(pos.x - field.x) < field.width && abs(pos.z + field.s) < field.length / 2 + 160)
            continue
          if (onStrip(field, pos.x, -pos.z, -60) || (site && onStrip(site, pos.x, -pos.z))) continue
          if (detailed)
            solids.push({
              name: 'Tree',
              x: pos.x,
              z: pos.z,
              bottom: pos.y,
              top: pos.y + h,
              rx: h * 0.13,
              rz: h * 0.13,
            })
          pine(detailed ? forest : null, pos, n, h, rng, colors)
          if (!detailed) {
            // Alternate card orientations so a side view still has a treeline.
            const axis = k % 2 ? 'x' : 'z'
            const edge = pos.clone()
            edge[axis] -= h * 0.19
            const other = pos.clone()
            other[axis] += h * 0.19
            forest.tri(edge, other, pos.clone().addScaledVector(up, h), colors.distantPines, 1, finish.FOLIAGE)
          }
        }
        if (j < 6 && rng() < 0.175 && !(site && onStrip(site, p.x, -p.z, -3))) {
          const h = 0.75 + rng() * 2.5
          if (detailed)
            solids.push({
              name: 'Boulder',
              x: p.x,
              z: p.z,
              bottom: p.y,
              top: p.y + h * 0.75,
              rx: h * 0.8,
              rz: h * 0.8,
            })
          boulder(detailed ? batch : null, p, h, rng, colors)
        }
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
  const blue = colors.river
  function water(i) {
    const r = random(index * rows + i + seed + river.seed)
    const s = start + i * rowHeight
    const center = surface.channel(s, valley)
    const width = surface.width(s, valley)
    return bands.map((u) => point(center + width * (u + (0.5 - r()) * (1 - abs(u)) * 0.35), 0, s))
  }
  let prev = water(0)
  for (let i = 1; i <= rows; i++) {
    const next = water(i)
    for (let j = 0; j < bands.length - 1; j++) {
      batch.tri(prev[j], next[j], prev[j + 1], blue[j], 0.93 + 0.14 * rng(), finish.WATER)
      batch.tri(next[j + 1], next[j], prev[j + 1], blue[j], 0.93 + 0.14 * rng(), finish.WATER)
    }
    prev = next
  }
  for (let k = 0; k < (detailed ? 146 : 0); k++) {
    const s = start + rng() * span,
      x = surface.channel(s, valley) + (rng() - 0.5) * surface.width(s, valley) * 1.83
    const len = rng() * 2.1 + 0.28
    batch.tri(
      point(x - len, 0.048, s),
      point(x + len, 0.048, s + 0.07),
      point(x + 0.2, 0.048, s + 0.21 + rng() * 0.22),
      colors.ripples[rng() < 0.72 ? 0 : 1]
    )
    if (k < 5 && abs(x - surface.channel(s, valley)) > surface.width(s, valley) * 0.7)
      boulder(batch, point(x, 0, s), 1.35 + rng(), rng, colors)
  }
  const chunk = batch.mesh(paint)
  chunk.userData.solids = solids
  if (forest.xyz.length) chunk.add(forest.mesh(world.foliage))
  return chunk
}

// Layered ridges above the fog line.
function skyline(world) {
  const { config, sun, colors } = world
  const { mountains } = config
  const { far, near, ring } = mountains
  const batch = new Facets(),
    rng = random(config.seed + config.sky.seed),
    mist = new THREE.Color(colors.haze)
  const sample = ([low, high]) => low + rng() * (high - low)
  function peak(x, s, h, w, distant) {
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
      const n = batch.normal(a, b, c)
      const l = n.dot(sun)
      const col = snow
        ? colors.snowcaps[l > 0.28 ? 0 : l > -0.13 ? 1 : 2]
        : distant
          ? colors.distantPeaks[l > 0.3 ? 0 : 1]
          : colors.peaks[l > 0.39 ? 0 : l > 0.07 ? 1 : 2]
      const fog = 1 - THREE.MathUtils.smoothstep((a.y + b.y + c.y) / 3, 40, 260)
      const faded = batch.color.setHex(col).lerp(mist, fog).getHex()
      const coating = batch.finish(distant ? finish.DISTANT : finish.PEAK, l)
      batch.tri(a, b, c, faded, 0.94 + rng() * 0.1, coating)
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
  for (let i = 0; i < far.count; i++) {
    const x = (i - (far.count - 1) / 2) * far.spacing
    peak(x, far.distance, sample(far.height), sample(far.radius), true)
  }
  near.heights.forEach((h, i) => {
    const x = (i - (near.heights.length - 1) / 2) * near.spacing + near.offsetX
    peak(x, sample(near.distance), h, sample(near.radius), false)
  })

  // Continue the ridgeline behind the starting view.
  for (let a = 0.86; a < 2 * PI - 0.86; a += 0.15) {
    peak(
      ring.farDistance * sin(a),
      ring.farDistance * cos(a),
      sample(ring.farHeight),
      ring.farRadius,
      true
    )
    peak(
      ring.nearDistance * sin(a),
      ring.nearDistance * cos(a),
      sample(ring.nearHeight),
      ring.nearRadius,
      false
    )
  }
  // The horizon follows the camera in X and Z. Its distance ordering is
  // fixed even in a turn. Submit the closest faces first so the depth
  // buffer rejects overlapping ridges before the two rock texture reads.
  const peaks = batch.mesh(surfaceMaterial(world, 'peaks'))
  const distances = []
  const order = []
  const v = batch.xyz
  for (let i = 0; i < v.length; i += 9) {
    const x = v[i] + v[i + 3] + v[i + 6]
    const z = v[i + 2] + v[i + 5] + v[i + 8]
    order.push(distances.length)
    distances.push(x * x + z * z)
  }
  order.sort((a, b) => distances[a] - distances[b])
  peaks.geometry.setIndex(order.flatMap((i) => [3 * i, 3 * i + 1, 3 * i + 2]))
  return peaks
}

export class Valley {
  sections = new Map()
  contacts = new Array(256)
  active = new Set()
  view = new THREE.Matrix4()
  frustum = new THREE.Frustum()

  constructor(scene, config) {
    this.scene = scene
    this.original = config
    this.config = config
    this.surface = new Terrain(config)
    const { sky } = config
    this.sun = new THREE.Vector3(...sky.sunDirection).normalize()
    const toHex = (value) => new THREE.Color(value).getHex()
    this.colors = Object.fromEntries(
      Object.entries(config.colors).map(([name, value]) => [
        name,
        Array.isArray(value) ? value.map(toHex) : toHex(value),
      ])
    )
    this.paint = surfaceMaterial(this, 'ground')
    this.foliage = surfaceMaterial(this, 'forest')
    const colors = this.colors
    // The custom sky shader outputs display colors directly.
    const display = (tint) => new THREE.Color(tint).convertLinearToSRGB()
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(3000, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          sunDirection: { value: this.sun },
          detail: { value: detailTexture() },
          haze: { value: display(colors.haze) },
          horizon: { value: display(colors.horizon) },
          zenith: { value: display(colors.zenith) },
          sunshine: { value: display(colors.sun) },
          altitude: { value: 0 },
          mist: { value: 0 },
        },
        vertexShader: `varying vec3 v;
      void main(){
        v=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        // Keep far clipping, but never cover an opaque mountain or aircraft.
        gl_Position.z=max(gl_Position.z, gl_Position.w);
      }`,
        fragmentShader: `varying vec3 v;
      uniform sampler2D detail;
      uniform vec3 sunDirection, haze, horizon, zenith, sunshine;
      uniform float altitude, mist;
      void main(){
        vec3 d=normalize(v);
        float t=smoothstep(-.075,.42,d.y);
        vec3 high=mix(zenith,vec3(.025,.088,.245),altitude);
        vec3 rim=mix(horizon,vec3(.24,.55,.83),altitude);
        vec3 col=mix(rim,high,pow(t,.71));
        col+=vec3(.28,.17,.075)*pow(max(0.,dot(d,normalize(vec3(-.63,.39,-1.)))),12.);
        float light=max(0.,dot(d,sunDirection));
        col+=sunshine*(.3*pow(light,18.)+.55*pow(light,360.)+smoothstep(.9986,.9988,light));
        col=mix(haze,col,smoothstep(-.06-.22*altitude,.065,d.y));
        // Distant wisps share the material field. The separate pilot-visible
        // overhead cloud layer still controls flight visibility and fog.
        vec2 cloudUv=d.xz/(max(.08,d.y)+.034);
        vec4 weather=texture2D(detail,cloudUv*.032);
        vec4 veil=texture2D(detail,cloudUv*.082);
        float cover=smoothstep(.57,.812,weather.b*.52+weather.r*.4+.25*veil.r);
        vec3 cloud=mix(vec3(.81,.858,.88),vec3(1.,.985,.938),veil.r);
        col=mix(col,cloud,cover*smoothstep(.04,.2,d.y));
        col=mix(col,vec3(.84,.91,.96),mist);
        gl_FragColor=vec4(col,1.);
      }`,
      })
    )
    // Let opaque surfaces reject hidden sky fragments before shading them.
    this.sky.renderOrder = 100
    this.peaks = skyline(this)
    // Let opaque valley walls occlude the horizon before shading its rock and snow.
    this.peaks.renderOrder = 90
    this.clouds = new CloudLayer(config.clouds.overhead, random(sky.seed))
    scene.add(this.sky, this.peaks, this.clouds)
    scene.fog = new THREE.FogExp2(colors.haze, sky.fogDensity)
    const light = new THREE.DirectionalLight(colors.sun, sky.sunIntensity)
    light.position.copy(this.sun)
    scene.add(
      light,
      new THREE.HemisphereLight(colors.ambientSky, colors.ambientGround, sky.ambientIntensity)
    )
  }

  // Sections are several kilometers wide but only 160 m deep. Their
  // bounding spheres reach far behind the camera. Check the tighter world
  // bounds for each pass, including the independent downward bomb view.
  cull(camera) {
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.view)
    for (const { mesh, bounds } of this.sections.values())
      mesh.visible = this.frustum.intersectsBox(bounds)
    return this.frustum
  }

  terrain = (x, s) => this.surface.heightAt(x, s)

  setEscort(enabled, arena = false) {
    if (enabled === !!this.config.airfields.single && arena === !!this.config.arenaActive) return
    const base = this.original
    const map = arena ? base.arena : base.escort
    this.config = enabled
      ? {
          ...base,
          arenaActive: arena,
          valleySpacing: map.valleySpacing,
          terrain: { ...base.terrain, crestStart: map.crestStart },
          airfields: {
            ...base.airfields,
            single: true,
            locations: (arena ? [map.base, { ...map.repair, repair: true }] : [map.field]).map(site => ({
              ...site, width: base.airfields.width, length: base.airfields.length
            })),
          },
          forest: { ...base.forest, density: 0.62 },
        }
      : base
    this.surface = new Terrain(this.config)
    this.arenaSolids = new Map()
    this.contacts.fill(null)
    for (const { mesh } of this.sections.values()) this.discard(mesh)
    this.sections.clear()
    this.peaks.scale.set(enabled ? 1.45 : 1, enabled ? 0.78 : 1, enabled ? 1.45 : 1)
  }
  river = (s) => this.surface.channel(s, 0)
  floor = (x, s) => stripAt(this.config, x, s)?.height ?? this.terrain(x, s)

  solidIndex(lane, section) {
    const key = lane + '/' + section
    if (!this.config.arenaActive) return this.sections.get(key)?.index
    // The host also resolves distant pilots outside its rendered sections.
    if (!this.arenaSolids.has(key)) {
      if (this.arenaSolids.size > 96) this.arenaSolids.clear()
      const objects = []
      landmarks(this, new Facets(), lane, section * span, span, objects)
      this.arenaSolids.set(key, indexSolids(objects))
    }
    return this.arenaSolids.get(key)
  }

  // Wing tips and successive bullet samples often test the same row.
  // Merge its three ordered candidate lists once while the sections are stable.
  contactRow(lane, row, section) {
    const slot = row & (this.contacts.length - 1)
    const cached = this.contacts[slot]
    if (cached?.lane === lane && cached.row === row) return cached
    const solids = []
    let top = -Infinity
    for (let j = section - 1; j <= section + 1; j++) {
      const candidates = this.solidIndex(lane, j)?.byRow.get(row)
      if (!candidates) continue
      for (const b of candidates) {
        top = max(top, b.top)
        solids.push(b)
      }
    }
    return (this.contacts[slot] = { lane, row, solids, top })
  }

  obstacle(point, radius = 0, ignore = null) {
    if (this.config.arenaActive) {
      for (const pass of this.config.arena.passes)
        if (passContact(pass, point, radius)) return pass.name
    }
    if (point.y > 90 + radius) return null
    const lane = Math.round(point.x / this.config.valleySpacing)
    const section = Math.floor(-point.z / span)
    if (radius <= probeMargin) {
      const row = this.contactRow(lane, Math.floor(-point.z / rowHeight), section)
      return point.y > row.top + radius ? null : probe(row.solids, point, radius, ignore)
    }
    for (let j = section - 1; j <= section + 1; j++) {
      const index = this.solidIndex(lane, j)
      if (!index || point.y > index.top + radius) continue
      const hit = probe(index.solids, point, radius, ignore)
      if (hit !== null) return hit
    }
    return null
  }

  discard(mesh) {
    this.scene.remove(mesh)
    mesh.traverse((part) => part.geometry.dispose())
  }

  stream(s, x, y) {
    this.sky.position.set(x, y, -s)
    this.peaks.position.set(x, 0, -s)
    const { sky } = this.config
    const uniforms = this.sky.material.uniforms
    uniforms.altitude.value = THREE.MathUtils.smoothstep(y, 100, sky.darkAbove)
    this.mist = uniforms.mist.value = this.clouds.follow(x, y, -s)
    this.scene.fog.density = THREE.MathUtils.lerp(sky.fogDensity, 0.012, this.mist)
    // Manage a disk of sections around the pilot. No camera direction is
    // privileged, so a tight turn never exposes a missing strip behind us.
    const radius = 1450
    let changed = false
    this.active.clear()
    const spacing = this.config.valleySpacing
    const first = Math.round((x - radius) / spacing)
    const last = Math.round((x + radius) / spacing)
    for (let lane = first; lane <= last; lane++) {
      const offset = abs(x - lane * spacing)
      const gap = max(0, offset - spacing / 2)
      if (gap > radius) continue
      const reach = Math.sqrt(radius * radius - gap * gap)
      for (let j = Math.floor((s - reach) / span); j <= Math.floor((s + reach) / span); j++) {
        const key = lane + '/' + j
        this.active.add(key)
        const cached = this.sections.get(key)
        const distance = Math.hypot(
          max(0, offset - 420),
          max(0, abs(s - (j + 0.5) * span) - span / 2),
          max(0, y - 75)
        )
        const detail = distance < (cached?.detail ? 460 : 365)
        if (cached?.detail === detail) continue
        changed = true
        if (cached) this.discard(cached.mesh)
        const mesh = makeBank(this, j, lane, detail)
        const bounds = new THREE.Box3().setFromObject(mesh)
        this.sections.set(key, { detail, mesh, bounds, index: indexSolids(mesh.userData.solids) })
        this.scene.add(mesh)
      }
    }
    for (const [key, entry] of this.sections) {
      if (this.active.has(key)) continue
      this.discard(entry.mesh)
      this.sections.delete(key)
      changed = true
    }
    if (changed) this.contacts.fill(null)
  }
}
