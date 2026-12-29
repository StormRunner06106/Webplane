import { MathUtils, Vector3 } from 'three'

// Map coordinates use s = -z, so the starting heading runs up the deck.
// Airfields repeat with the valleys. The carrier is unique to the home bay.
export function airfield(config, lane, cycle, slot) {
  const { interval, locations, width, length } = config.airfields
  const base = locations[slot % locations.length]
  return {
    ...base,
    width,
    length,
    x: lane * config.valleySpacing + base.x,
    s: cycle * interval + base.s,
  }
}

export function nearestField(config, x, s, slot) {
  if (config.arenaActive) {
    const [base, repair] = config.airfields.locations
    if (slot !== undefined) return config.airfields.locations[slot]
    return Math.hypot(x - base.x, s - base.s) < Math.hypot(x - repair.x, s - repair.s) ? base : repair
  }
  if (config.airfields.single) return config.airfields.locations[0]
  const { interval, locations } = config.airfields
  const lane = Math.round(x / config.valleySpacing)
  let closest,
    distance = Infinity
  for (let i = 0; i < locations.length; i++) {
    if (slot !== undefined && slot % locations.length !== i) continue
    const cycle = Math.round((s - locations[i].s) / interval)
    const field = airfield(config, lane, cycle, i)
    const d = Math.hypot(x - field.x, s - field.s)
    if (d < distance) {
      closest = field
      distance = d
    }
  }
  return closest
}

export function onStrip(site, x, s, margin = 0) {
  return (
    Math.abs(x - site.x) <= site.width / 2 - margin && Math.abs(s - site.s) <= site.length / 2 - margin
  )
}

export function stripAt(config, x, s) {
  if (onStrip(config.carrier, x, s)) return config.carrier
  const field = nearestField(config, x, s)
  return onStrip(field, x, s) ? field : null
}

export function bay(config, s, lane) {
  const { extent, transition } = config.bay
  return lane === 0 ? 1 - MathUtils.smoothstep(Math.abs(s), extent, extent + transition) : 0
}

export function flatten(config, x, s, height) {
  // Cut high ground along each runway's extended centerline. The nearest
  // field can change before the end of the approach in a winding valley.
  const { interval, locations, length } = config.airfields
  const laneX = config.airfields.single ? 0 : Math.round(x / config.valleySpacing) * config.valleySpacing
  for (const site of locations) {
    const lateral = Math.abs(x - laneX - site.x)
    if (lateral > 165) continue
    const delta = s - site.s
    const distance =
      Math.abs(config.airfields.single ? delta : delta - Math.round(delta / interval) * interval) -
      length / 2
    if (distance < 0 || distance > 1850) continue
    const ceiling = site.height + Math.max(0, distance - 150) * 0.032
    const blend = Math.max(
      MathUtils.smoothstep(lateral, 85, 165),
      MathUtils.smoothstep(distance, 1450, 1850)
    )
    height = MathUtils.lerp(Math.min(ceiling, height), height, blend)
  }
  const field = nearestField(config, x, s)
  const clearance = Math.max(Math.abs(x - field.x) - 102, Math.abs(s - field.s) - field.length / 2 - 170)
  return MathUtils.lerp(field.height - 0.65, height, MathUtils.smoothstep(clearance, 0, 60))
}

// Bake structures into the section mesh. The same dimensions describe solids
// for collision tests. Painted lines and contact shadows have no hit volume.
function builder(batch, site, solids) {
  const at = (x, y, s) => new Vector3(site.x + x, site.height + y, -site.s - s)
  function box(x, y, s, w, h, d, color, name) {
    const a = x - w / 2,
      b = x + w / 2,
      l = s - d / 2,
      r = s + d / 2
    const p = at(a, y, l),
      q = at(b, y, l),
      u = at(b, y, r),
      v = at(a, y, r)
    const A = at(a, y + h, l),
      B = at(b, y + h, l),
      C = at(b, y + h, r),
      D = at(a, y + h, r)
    batch.quad(A, B, C, D, color)
    if (!h) return
    batch.quad(p, q, B, A, color, 0.78)
    batch.quad(q, u, C, B, color, 0.58)
    batch.quad(u, v, D, C, color, 0.67)
    batch.quad(v, p, A, D, color, 0.93)
    if (name)
      solids.push({
        name,
        x: site.x + x,
        z: -site.s - s,
        bottom: site.height + y,
        top: site.height + y + h,
        rx: w / 2,
        rz: d / 2,
      })
  }
  const stripe = (x, s, w, d, color = 0xf6f4db) => box(x, 0.085, s, w, 0, d, color)
  return { at, box, stripe }
}

function runway(batch, site, solids, ship) {
  const { width: w, length: d } = site
  const { at, box, stripe } = builder(batch, site, solids)
  const white = 0xf5f3df,
    gold = 0xffbd24,
    grey = 0x627888,
    dark = 0x23394b
  if (ship) {
    box(0, -15, 0, w - 5, 14, d - 5, 0x354956)
    box(0, -10, 0, w - 4, 1.6, d - 4, 0xb64536)
    box(0, -2, 0, w, 1.85, d, grey)
  }
  box(0, -0.86, 0, w, 0.89, d, ship ? 0x485967 : 0x3e4850)
  if (site.repair) {
    for (const side of [-1, 1]) {
      stripe(side * 15, 0, 12, d - 8, 0x008e78)
      for (const s of [-145, -65, 0, 65, 145]) {
        box(side * 15, 0.11, s, 8, 0, 2.8, 0xffffff)
        box(side * 15, 0.11, s, 2.8, 0, 8, 0xffffff)
      }
    }
  }
  for (let i = -d / 2 + 5; i < d / 2; i += 10) box(0, 0.056, i, w, 0, 0.07, 0x283b49)
  for (let i = -d / 2 + 8; i < d / 2; i += 16) stripe(0, i, 0.44, 8, ship ? gold : white)
  for (const side of [-1, 1]) {
    stripe(side * (w / 2 - 1), 0, 0.32, d, white)
    stripe(side * 12, 0, 0.27, d, ship ? white : gold)
    for (let i = -d / 2 + 4; i < d / 2; i += 14) {
      box(side * (w / 2 - 0.66), 0.06, i, 0.48, 0.28, 0.6, i > 0 ? 0xff6a45 : 0x4cf6ff)
    }
    for (const end of [-1, 1]) {
      for (let i = 0; i < 5; i++) stripe(side * (2 + i * 2), end * (d / 2 - 12), 1.25, 11)
      stripe(side * 8, end * (d / 2 - 44), 3.2, 14)
    }
  }
  if (ship) {
    // Arresting wires, blast deflectors, perimeter rails and the island.
    for (let i = 0; i < 4; i++) box(0, 0.12, -126 + i * 8, 26, 0.09, 0.19, 0x202936)
    for (const side of [-1, 1]) {
      for (let i = -148; i < 155; i += 28) {
        box(side * 31.7, -1.5, i, 3.6, 1.45, 16, grey)
        stripe(side * 28, i, 3, 0.38, gold)
      }
      for (let i = -80; i < 105; i += 20) stripe(side * 17, i, 0.22, 17, gold)
    }
    const island = 'Carrier tower'
    box(24, 0, -35, 11, 9, 32, grey, island)
    box(24, 9, -35, 12, 2, 27, dark, island)
    box(24, 11, -35, 13, 1.1, 29, 0xb5c8ce, island)
    box(24, 12, -32, 8, 4.6, 15, grey, island)
    box(24, 16.6, -32, 11, 1.9, 18, 0x17374d, island)
    box(24, 18.5, -32, 12, 0.65, 19, 0xd1dadd, island)
    box(24, 19, -32, 1, 12, 1, dark, island)
    box(24, 26, -32, 9, 1.4, 0.72, 0xdbe6e5, island)
    box(24, 31, -32, 0.65, 0.65, 0.65, 0xff3316)
    for (let i = 0; i < 10; i++) box(18, 9, -46 + i * 2.4, 0.33, 2, 0.23, grey)
    // Large white identification numbers on the deck.
    for (const x of [-20, -25]) {
      stripe(x, -70, 3.8, 0.76)
      stripe(x, -79, 3.8, 0.76)
      stripe(x + 1.5, -74.5, 0.8, 9)
      if (x === -25) stripe(x - 1.5, -74.5, 0.8, 9)
      else stripe(x, -74.5, 3.8, 0.76)
    }
  } else {
    for (const s of [-74, 0, 74]) {
      box(-55, -1, s, 35, 13, 52, 0x738998, 'Hangar')
      box(-37, 0, s, 1, 9, 39, dark, 'Hangar')
      for (const k of [-1, 1]) {
        const e = -55 + k * 18
        batch.quad(
          at(e, 12, s - 27),
          at(e, 12, s + 27),
          at(-55, 18, s + 27),
          at(-55, 18, s - 27),
          0xb9c6ce,
          k === 1 ? 0.8 : 1
        )
      }
      solids.push({
        name: 'Hangar',
        x: site.x - 55,
        z: -site.s - s,
        bottom: site.height + 12,
        top: site.height + 17,
        rx: 12,
        rz: 26,
      })
    }
    box(53, -1, 32, 9, 23, 9, 0x899694, 'Control tower')
    box(53, 22, 32, 15, 4, 14, 0x173e56, 'Control tower')
    box(53, 26, 32, 16, 1, 15, white, 'Control tower')
    box(53, 27, 32, 0.5, 8, 0.5, dark, 'Antenna')
  }
}

function factory(batch, site, solids) {
  const { box, at } = builder(batch, site, solids)
  const brick = 0x984637,
    char = 0x433d3e
  box(0, -8, 0, 56, 8, 42, 0x777574, 'Factory foundation')
  // Broken masonry, dark window openings and a partially collapsed roof.
  for (let i = 0; i < 8; i++) {
    const x = -22 + i * 6
    const h = [13, 12, 9, 4, 2, 6, 11, 12][i]
    for (const side of [-1, 1]) {
      box(x, 0, side * 13, 6, h, 1.4, brick, 'Factory wall')
      if (h > 8) box(x, 5, side * 13, 3.7, 3.2, 1.6, char)
    }
    if (i < 3 || i >= 6) {
      box(x, h, 0, 6, 0.55, 28, char, 'Factory roof')
      box(x, 0, 0, 0.66, h, 27, char, 'Factory frame')
    } else {
      box(x, 0, i - 4, 5, 1 + (i % 3), 7, 0x565257, 'Rubble')
      batch.tri(at(x - 3, 0, 7), at(x + 4, 0, 9), at(x, 5, 12), brick)
    }
  }
  for (const x of [-18, -7]) {
    const n = x === -18 ? 9 : 6
    for (let j = 0; j < n; j++)
      box(x, j * 4, 16, 4.5, 4, 4.5, j >= n - 3 && j % 2 ? 0xefe6ca : brick, 'Smokestack')
    box(x, n * 4, 16, 4.8, 0.8, 4.8, char, 'Smokestack')
  }
}

function picnic(batch, site, solids) {
  const { box, at } = builder(batch, site, solids)
  box(0, -4, 0, 29, 4, 19, 0x92b946, 'Picnic terrace')
  for (const x of [-9, 0, 9]) {
    const fabric = x < 0 ? 0xff5534 : x ? 0xffb31d : 0x22bce8
    box(x, 0, 0, 0.23, 4.5, 0.23, 0x573d29, 'Parasol')
    for (let i = 0; i < 12; i++) {
      const edge = (a) => at(x + 3.45 * Math.cos(a), 3.45, 3.45 * Math.sin(a))
      batch.tri(
        edge((i * Math.PI) / 6),
        edge(((i + 1) * Math.PI) / 6),
        at(x, 4.6, 0),
        i % 2 ? 0xfff6cf : fabric
      )
    }
    solids.push({
      name: 'Parasol',
      x: site.x + x,
      z: -site.s,
      bottom: site.height + 3.4,
      top: site.height + 4.6,
      rx: 3,
      rz: 3,
    })
    box(x, 1, 0, 4, 0.22, 1.6, 0xba703e, 'Picnic table')
    for (const side of [-1, 1]) {
      box(x, 0.5, 1.5 * side, 4, 0.25, 0.5, 0x804127, 'Picnic bench')
      box(x + 1.4 * side, 0, 0, 0.22, 1, 3.2, 0x593827, 'Picnic table')
    }
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++) box(x + i - 1.5, 0.05, 5 + j, 1, 0, 1, (i + j) % 2 ? fabric : 0xfff6cf)
  }
}

function settlement(batch, site, solids) {
  const { box, at } = builder(batch, site, solids)
  const farm = site.kind === 'farm'
  box(0, -8, 0, site.width, 8, site.length, farm ? 0x9eae52 : 0x88ae60, 'Verge')
  function house(x, s, barn, roof) {
    const w = barn ? 12 : 7,
      d = barn ? 10 : 5,
      h = barn ? 9 : 6
    box(x, 0, s, w * 2, h, d * 2, barn ? 0xaf4530 : 0xffe8bd, barn ? 'Barn' : 'House')
    for (const side of [-1, 1]) {
      const end = s + d * side
      batch.tri(at(x - w, h, end), at(x + w, h, end), at(x, h + 4, end), barn ? 0xa63829 : 0xffefce)
      const edge = x + side * (w + 1)
      batch.quad(
        at(edge, h, s - d - 1),
        at(x, h + 4, s - d - 1),
        at(x, h + 4, s + d + 1),
        at(edge, h, s + d + 1),
        roof,
        side === 1 ? 0.7 : 1
      )
      box(x, 0.1, end, barn ? 9 : 2.4, barn ? 7 : 4, 0.28, 0x604037)
      for (const dx of [-0.65, 0.65]) box(x + w * dx, 2.3, end, 2.5, 2.1, 0.32, 0x38596a)
    }
    box(x + 3, h, s + 2, 1.6, 5, 1.8, 0x6c4c40, 'Chimney')
  }
  if (farm) {
    house(-38, 22, true, 0x4b5458)
    box(-36, 0, -4, 9, 16, 9, 0xc5cfd6, 'Silo')
    box(-36, 16, -4, 10, 2, 10, 0x753431)
    for (let j = 0; j < 3; j++) {
      box(16, 0.05, 32 * (j - 1), 79, 0.08, 29, [0x9a643b, 0xe6af42, 0x577831][j])
      for (let i = 0; i < 14; i++)
        box(-21 + 5.5 * i, 0.15, 32 * (j - 1), 3.2, 0.6, 27, [0x85a83b, 0xffd360, 0xb0c747][j])
    }
  } else {
    box(0, 0.03, 0, site.width, 0.06, 8, 0x928c7f)
    for (const side of [-1, 1]) {
      for (let i = -2; i <= 2; i++)
        house(
          i * 21,
          side * (18 + (i % 2) * 4),
          false,
          [0xb03b2c, 0x494c5f, 0xcd6741][(i + side + 3) % 3]
        )
    }
  }
}

export function clearing(surface, lane, start, length) {
  const { config } = surface
  const s = start + length / 2
  if (config.airfields.single) {
    if (s < 850 && s > -850) return null
    const n = Math.floor(start / length) + lane
    if (config.arenaActive && !lane && n === 16) return null
    const kind = ['farm', 'village', 'picnic', 'factory', 'farm', 'village'][
      MathUtils.euclideanModulo(n, 6)
    ]
    const x = lane * config.valleySpacing + (n % 2 ? 1 : -1) * (225 + 80 * Math.abs(n % 4))
    return { kind, x, s, height: 23, width: 120, length: 104, plant: kind === 'factory' }
  }
  const row = MathUtils.euclideanModulo(Math.floor(start / length) + lane * 2, 6)
  if (row !== 3 && row !== 4) return null
  const plant = row === 3
  const d = plant ? 72 : 45
  const x = surface.channel(s, lane) + (plant ? -1 : 1) * (surface.width(s, lane) + d)
  if (onStrip(nearestField(config, x, s), x, s, -105)) return null
  const height = surface.relief(x, s, d, lane * config.valleySpacing) * config.terrain.heightScale
  return { plant, x, s, height, width: plant ? 70 : 40, length: plant ? 58 : 28 }
}

export function landmarks(world, batch, lane, start, length, solids) {
  const { config, surface } = world
  const { carrier, airfields } = config
  const contains = (s) => s >= start && s < start + length
  if (!lane && contains(carrier.s)) runway(batch, carrier, solids, true)
  for (let i = 0; i < airfields.locations.length; i++) {
    const cycle = Math.ceil((start - airfields.locations[i].s) / airfields.interval)
    if (airfields.single && (lane || cycle)) continue
    const site = airfield(config, lane, cycle, i)
    if (contains(site.s)) runway(batch, site, solids, false)
  }
  const site = clearing(surface, lane, start, length)
  if (site) {
    const draw =
      site.kind === 'farm' || site.kind === 'village' ? settlement : site.plant ? factory : picnic
    draw(batch, site, solids)
  }
  return site
}
