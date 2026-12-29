import { Vector3 } from 'three'

// The opening is a straight-sided vault with a semicircular crown. Each
// station describes the outside radius at a fraction of the passage length.
const cave = [
  [-0.5, 50],
  [-0.35, 86],
  [-0.12, 108],
  [0.12, 97],
  [0.32, 80],
  [0.5, 47],
]
const arch = [
  [-0.5, 13],
  [0.5, 13],
]
const spring = 9
const shape = (site) => (site.name === 'Arch' ? arch : cave)

export function passContact(site, p, margin) {
  const depth = -p.z - site.s
  if (Math.abs(depth) > site.length / 2 + margin) return false
  const sections = shape(site)
  const u = Math.min(0.5, Math.max(-0.5, depth / site.length))
  const y = p.y - site.height
  const r = Math.hypot(p.x - site.x, Math.max(0, y - spring))
  if (y > margin && r < site.radius - margin) return false
  for (let i = 1; i < sections.length; i++) {
    const [a, left] = sections[i - 1],
      [b, right] = sections[i]
    if (u <= b) return r <= left + ((right - left) * (u - a)) / (b - a) + margin
  }
  return false
}

export function drawPass(batch, site) {
  const { radius, length, height, x, s } = site
  const stone = site.name === 'Cave'
  const rings = shape(site)
  const at = (dx, dy, dz) => new Vector3(x + dx, height + dy, -s - dz)
  const cut = (r, z, i, floor) => {
    if (i === -1 || i === 21) return at(i < 0 ? -r : r, floor, z)
    const a = (i * Math.PI) / 20
    return at(-r * Math.cos(a), spring + r * Math.sin(a), z)
  }
  const band = (r1, z1, r2, z2, bottom, color) => {
    for (let i = -1; i <= 20; i++) {
      const tint = color(i)
      const a = cut(r1, z1, i, bottom),
        b = cut(r1, z1, i + 1, bottom)
      const c = cut(r2, z2, i + 1, bottom),
        d = cut(r2, z2, i, bottom)
      batch.tri(a, b, c, tint, 0.87)
      batch.tri(c, d, a, tint, 1)
    }
  }
  const rock = (i) => [0x655f60, 0x82786e, 0x766f6b, 0x9d9382][(i + 4) % 4]
  const half = length / 2
  for (let i = 1; i < rings.length; i++) {
    const [a, r1] = rings[i - 1],
      [b, r2] = rings[i]
    band(r1, a * length, r2, b * length, -height, (j) => (stone ? rock(j + i) : 0x284759))
  }
  band(radius, -half, radius, half, 0, () => (stone ? 0x373542 : 0x435b71))
  batch.quad(
    at(-radius, 0, -half),
    at(radius, 0, -half),
    at(radius, 0, half),
    at(-radius, 0, half),
    0x323c49,
  )
  for (const [u, r] of [rings[0], rings.at(-1)]) {
    const z = u * length
    band(radius, z, r, z, 0, stone ? rock : () => 0xe37a22)
    batch.quad(
      at(-r, -height, z),
      at(r, -height, z),
      at(r, 0, z),
      at(-r, 0, z),
      stone ? 0x675d58 : 0x3a5464,
    )
    band(radius, z + u * 0.1, radius + 2.1, z + u * 0.1, 0, (i) => (i % 2 ? 0xffcf39 : 0x192937))
    band(radius, z + u * 0.14, radius + 0.45, z + u * 0.14, 0, () => 0xffefae)
  }
  for (let z = -half + 2; z < half; z += 16) {
    band(radius - 0.1, z, radius - 0.1, z + 0.42, 0, () => 0x80eaff)
    for (const side of [-1, 1]) {
      const edge = side * (radius - 1)
      batch.quad(
        at(edge, 0.1, z),
        at(edge + 0.42, 0.1, z),
        at(edge + 0.42, 0.1, z + 4),
        at(edge, 0.1, z + 4),
        0xffd24c,
      )
    }
  }
}
