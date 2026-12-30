import * as THREE from 'three'
import { detailTexture } from './detail.js'
import { installModels } from './aircraft.js'
import { installMarkings } from './livery.js'

// Each pair in the header is a byte offset and byte length relative to the
// payload. Views share the decompressed buffer, including across team paints.
export function unpackAircraft(buffer) {
  const size = new DataView(buffer).getUint32(0, true)
  const { models, masks } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)))
  const start = 4 + Math.ceil(size / 4) * 4
  const attributes = new Map()
  function mesh(ranges) {
    if (!ranges) return null
    const geo = new THREE.BufferGeometry()
    for (const [i, name] of ['position', 'normal', 'color'].entries()) {
      const [offset, length] = ranges[i]
      if (!attributes.has(offset)) {
        const array = new Float32Array(buffer, start + offset, length / 4)
        attributes.set(offset, new THREE.BufferAttribute(array, 3))
      }
      geo.setAttribute(name, attributes.get(offset))
    }
    return geo
  }
  const bodies = models.map(([key, painted, glass]) => {
    const body = mesh(painted)
    const canopy = mesh(glass)
    if (canopy) body.setAttribute('paintPosition', body.attributes.position)
    return [key, { body, canopy }]
  })
  const textures = masks.map((levels) =>
    levels.map(([offset, length], level) => {
      const size = 1024 >> level
      if (Math.ceil(size / 4) ** 2 * 8 !== length) throw new Error('Invalid BC4 mipmap size')
      return { width: size, height: size, data: new Uint8Array(buffer, start + offset, length) }
    })
  )
  return { bodies, textures }
}

async function aircraft(url) {
  if (!window.DecompressionStream) return
  // A slow or missing optional pack must not prevent a launch. The original
  // generators remain available for fallback and custom mission colors.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1500)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) return
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const { bodies, textures } = unpackAircraft(await new Response(stream).arrayBuffer())
    installModels(bodies)
    textures.forEach((levels, i) => installMarkings(Boolean(i), levels))
  } finally {
    clearTimeout(timer)
  }
}

// Locally generated noise is costly to transfer and identical between flights.
// Use a single site-scoped slot, invalidated when the generator changes.
async function cachedDetail(version) {
  if (!window.caches) return
  const cache = await caches.open('webplane-detail')
  const key = new URL('./detail.rgba', document.baseURI)
  const stored = await cache.match(key)
  if (stored?.headers.get('version') === version) {
    const pixels = await stored.arrayBuffer()
    if (pixels.byteLength === 512 * 512 * 4) {
      detailTexture(pixels)
      return
    }
  }
  const response = new Response(detailTexture().image.data, { headers: { version } })
  cache.put(key, response).catch(() => {})
}

export async function prepareWeb(pack, version) {
  // Cache storage can be disabled, for example in a private window.
  await Promise.allSettled([aircraft(pack), cachedDetail(version)])
}
