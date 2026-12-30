import * as THREE from 'three'

// The same seamless field supplies broad patches, ridged rock, soft clouds
// and fine grain. Build it once on demand, independent of the mission RNG.
let texture
const size = 512

function generate() {
  // Reuse horizontal interpolation across adjacent scanlines. Preserve double
  // precision until each octave is accumulated, just like direct sampling.
  let top = new Float64Array(size)
  let bottom = new Float64Array(size)
  const data = new Uint8Array(size * size * 4)
  const layer = new Float32Array(size * size)
  let seed = 3967
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296 - 0.5
  }
  const blend = (a, b, t) => a + (b - a) * t
  const smooth = (t) => t * t * (3 - 2 * t)
  for (let channel = 0; channel < 4; channel++) {
    layer.fill(0)
    let weight = [0.43, 0.54, 0.68, 0.22][channel]
    const decay = [0.82, 0.69, 0.56, 0.98][channel]
    for (let n = 4; n <= size; n *= 2) {
      const grid = new Float32Array(n * n)
      for (let i = 0; i < grid.length; i++) grid[i] = sample()
      const scale = n / size
      function expand(line, row) {
        const offset = row * n
        for (let x = 0; x < size; x++) {
          const a = Math.floor(x * scale)
          const b = (a + 1) % n
          line[x] = blend(grid[offset + a], grid[offset + b], smooth(x * scale - a))
        }
      }
      expand(bottom, 0)
      for (let y = 0; y < size; y++) {
        const row = Math.floor(y * scale)
        const v = smooth(y * scale - row)
        if (v === 0) {
          const previous = top
          top = bottom
          bottom = previous
          expand(bottom, (row + 1) % n)
        }
        const start = y * size
        for (let x = 0; x < size; x++) {
          const value = blend(top[x], bottom[x], v)
          layer[start + x] += weight * (channel === 1 ? 0.36 - 1.7 * Math.abs(value) : value)
        }
      }
      weight *= decay
    }
    for (let i = 0; i < layer.length; i++) {
      data[4 * i + channel] = Math.round(255 * Math.min(1, Math.max(0, layer[i] + 0.5)))
    }
  }
  return data
}

export function detailTexture(pixels) {
  if (texture) return texture
  const data = pixels?.byteLength === size * size * 4 ? new Uint8Array(pixels) : generate()
  texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}
