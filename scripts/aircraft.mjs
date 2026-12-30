import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { aircraftModel, modelKey, escortPaint, teammatePaint } from '../src/aircraft.js'
import { drawMarkings, markingSlot } from '../src/livery.js'

// Keep stencil lettering independent of the fonts installed on the build host.
GlobalFonts.register(
  readFileSync(
    new URL(
      '../node_modules/@fontsource/barlow/files/barlow-latin-700-normal.woff2',
      import.meta.url
    )
  ),
  'Stencils'
)

// BC4 stores a 4x4 monochrome tile in eight bytes. The two endpoints define
// six intermediate grays. Pick the closest one with a three-bit index.
function bc4(pixels, size) {
  const blocks = Math.ceil(size / 4)
  const data = new Uint8Array(blocks * blocks * 8)
  const tile = new Uint8Array(16)
  let start = 0
  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      let high = 0,
        low = 255
      for (let i = 0; i < 16; i++) {
        const u = Math.min(size - 1, x + (i % 4))
        const v = Math.min(size - 1, y + (i >> 2))
        const value = pixels[v * size + u]
        tile[i] = value
        low = Math.min(low, value)
        high = Math.max(high, value)
      }
      data[start] = high
      data[start + 1] = low
      if (high !== low) {
        for (let i = 0; i < 16; i++) {
          const step = Math.round((7 * (high - tile[i])) / (high - low))
          const index = step === 0 ? 0 : step === 7 ? 1 : step + 1
          const byte = start + 2 + ((3 * i) >> 3)
          const bits = index << ((3 * i) & 7)
          data[byte] |= bits
          if (bits > 255) data[byte + 1] |= bits >> 8
        }
      }
      start += 8
    }
  }
  return data
}

function downsample(pixels, size) {
  const half = size / 2
  const small = new Uint8Array(half * half)
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = 2 * (y * size + x)
      small[y * half + x] = Math.round(
        (pixels[i] + pixels[i + 1] + pixels[i + size] + pixels[i + size + 1]) / 4
      )
    }
  }
  return small
}

// The header records byte ranges in a single typed-array payload. Store
// repeated wing geometry only once across the different team colors.
export function packAircraft(mission) {
  const models = [],
    masks = [],
    chunks = []
  let length = 0
  function append(array) {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    const found = chunks.find((c) => c.bytes.equals(bytes))
    if (found) return found.range
    const range = [length, bytes.length]
    chunks.push({ bytes, range })
    length += bytes.length
    return range
  }
  function geometry(geo) {
    return geo && ['position', 'normal', 'color'].map((name) => append(geo.attributes[name].array))
  }
  for (const jet of [false, true]) {
    function add(foe, paint, heavy = false, distant = false) {
      const key = modelKey(foe, paint, jet, heavy, distant)
      const { body, canopy } = aircraftModel(foe, paint, jet, heavy, distant)
      models.push([key, geometry(body), geometry(canopy)])
    }
    add(false, jet ? mission.jet.paint : mission.player.paint)
    add(true, mission.enemyPaint)
    add(false, escortPaint)
    add(false, teammatePaint)
    add(false, escortPaint, true)
    add(true, mission.enemyPaint, false, true)
    add(false, escortPaint, false, true)
    add(false, teammatePaint, false, true)
    for (const heavy of [false, true]) {
      let pixels = drawMarkings(jet, createCanvas(1024, 1024), 'Stencils', heavy)
      const levels = []
      for (let size = 1024; size >= 1; size /= 2) {
        levels.push(append(bc4(pixels, size)))
        if (size > 1) pixels = downsample(pixels, size)
      }
      masks[markingSlot(jet, heavy)] = levels
    }
  }
  const header = Buffer.from(JSON.stringify({ models, masks }))
  const prefix = Buffer.alloc(4 + Math.ceil(header.length / 4) * 4)
  prefix.writeUInt32LE(header.length)
  header.copy(prefix, 4)
  return gzipSync(Buffer.concat([prefix, ...chunks.map((c) => c.bytes)]), { level: 9 })
}
