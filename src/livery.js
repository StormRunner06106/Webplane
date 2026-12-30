import * as THREE from 'three'
import { detailTexture } from './detail.js'

// Top-down paint mask in the same local coordinates as the two airframes.
// Mid-gray leaves the underlying team colors intact. Only draw once per model.
export function drawMarkings(jet, canvas, font = 'Arial') {
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.translate(512, 570)
  ctx.scale(80, 80)
  function seam(a, b, c, d, width = 0.021, dots = false) {
    function line(dx, dy, col, w) {
      ctx.strokeStyle = col
      ctx.lineWidth = w
      ctx.beginPath()
      ctx.moveTo(a + dx, b + dy)
      ctx.lineTo(c + dx, d + dy)
      ctx.stroke()
    }
    line(0.02, 0.02, '#bababa', width * 0.8)
    line(0, 0, '#151515', width)
    if (dots) {
      const steps = Math.ceil(Math.hypot(a - c, b - d) / 0.145)
      for (let i = 0; i < steps; i++) {
        ctx.fillStyle = '#353535'
        ctx.fillRect(
          a + ((c - a) * i) / steps + 0.052,
          b + ((d - b) * i) / steps + 0.046,
          0.027,
          0.027
        )
      }
    }
  }
  function hatch(x, z, w, h) {
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x, z, w, h, 0.052)
    else ctx.rect(x, z, w, h)
    ctx.lineWidth = 0.025
    ctx.strokeStyle = '#1c1c1c'
    ctx.fillStyle = '#737373'
    ctx.fill()
    ctx.stroke()
    for (const i of [0.048, w - 0.068])
      for (const j of [0.048, h - 0.068]) {
        ctx.fillStyle = '#202020'
        ctx.fillRect(x + i, z + j, 0.024, 0.02)
      }
  }
  for (const side of [1, -1]) {
    ctx.save()
    ctx.scale(side, 1)
    const panel = (x, t) =>
      jet ? -3.48 + x * 0.87 + (6.13 - x * 0.965) * t : -1.65 + x * 0.144 + (2.76 - x * 0.224) * t
    const root = jet ? 1.5 : 0.78
    for (const t of [0.09, 0.62, 0.754, 0.95])
      seam(root, panel(root, t), 5.57, panel(5.57, t), t === 0.754 ? 0.036 : 0.019, t === 0.62)
    for (const x of jet ? [2.14, 3.18, 3.9, 4.86, 5.22] : [1.65, 2.5, 3.86, 4.98, 5.32])
      seam(x, panel(x, 0.09), x, panel(x, 0.97), 0.023, true)
    for (const x of [0.62, 1.15, 1.8, 2.23, 3.06, 3.45]) {
      seam(x, jet ? 1.75 + 0.72 * x : 2.48 + x * 0.402, x, jet ? 5.28 - x * 0.18 : 3.99 + x * 0.132)
    }
    seam(0.57, jet ? 4.25 : 3.38, 3.58, jet ? 4.61 : 3.99, 0.024, true)
    hatch(jet ? 2.31 : 1.04, jet ? 0.39 : -0.74, 0.38, 0.59)
    hatch(jet ? 2.89 : 2.73, jet ? 0.87 : -0.18, 0.2, 0.24)
    if (jet) {
      seam(0.52, -1.85, 0.36, 3.59, 0.016, true)
      seam(1.37, -1.84, 1.36, 3.59, 0.035, true)
      for (const z of [-1.12, -0.18, 0.73, 1.91, 3, 3.63, 4.05]) {
        seam(0, z, 1.55, z + 0.053, 0.03, true)
      }
      hatch(0.64, 0.98, 0.47, 0.43)
      hatch(0.7, 2.13, 0.36, 0.62)
      for (let i = 0; i < 6; i++) {
        const z = 0.083 * i
        seam(0.69, -0.096 + z, 1.04, -0.076 + z, 0.057)
        seam(1.72, 0.236 + z, 1.99, 0.236 + z, 0.052)
      }
      seam(1.67, -1.24, 1.67, 1.45, 0.042)
      seam(1.67, 1.45, 2.01, 1.45, 0.044)
      ctx.fillStyle = '#303030'
      ctx.save()
      ctx.scale(0.01, 0.01)
      ctx.font = 'bold 12px ' + font
      if (side > 0) ctx.fillText('NO STEP', 222, 122)
      ctx.restore()
      for (let i = 0; i < 4; i++) seam(2.32 + i * 0.15, 4.21, 2.41 + i * 0.15, 4.32, 0.048)
    } else {
      for (const z of [-2.06, -0.3, 0.63, 1.43, 1.85, 2.41, 3.13]) seam(0, z, 0.77, z, 0.027, true)
      seam(0.27, 0.7, 0.2, 3.67)
    }
    ctx.restore()
  }
  ctx.save()
  ctx.translate(jet ? -3.46 : -3.1, jet ? 0.85 : -0.45)
  ctx.scale(0.0067, 0.0067)
  ctx.fillStyle = '#353535'
  ctx.strokeStyle = '#353535'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.arc(0, 0, 32, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(0, -29)
  ctx.lineTo(20, 19)
  ctx.lineTo(0, 5)
  ctx.lineTo(-20, 19)
  ctx.fill()
  ctx.fillRect(-52, -4, 26, 8)
  ctx.fillRect(26, -4, 26, 8)
  ctx.restore()
  ctx.save()
  ctx.translate(jet ? 3.47 : 3.1, jet ? 0.79 : -0.46)
  ctx.scale(0.01, 0.01)
  ctx.font = '900 36px ' + font
  ctx.textAlign = 'center'
  ctx.fillStyle = '#373737'
  ctx.fillText('07', 0, 18)
  ctx.restore()

  // One channel is enough for the seams, stencils and rivets.
  const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const red = new Uint8Array(canvas.width * canvas.height)
  for (let i = 0; i < red.length; i++) red[i] = rgba[4 * i]
  return red
}

const compressed = new Map()
export function installMarkings(jet, mipmaps) {
  compressed.set(jet, mipmaps)
}

function markings(jet, renderer) {
  const levels = compressed.get(jet)
  let texture
  if (levels && renderer.extensions.has('EXT_texture_compression_rgtc')) {
    texture = new THREE.CompressedTexture(levels, 1024, 1024, THREE.RED_RGTC1_Format)
  } else {
    const red = drawMarkings(jet, document.createElement('canvas'))
    texture = new THREE.DataTexture(red, 1024, 1024, THREE.RedFormat)
    texture.generateMipmaps = true
  }
  compressed.delete(jet)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

const reflection = `
  vec3 eye = normalize(vViewPosition);
  vec3 ray = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
  float edge = pow(1. - clamp(dot(eye, normal), 0., 1.), 3.);
  vec3 env = mix(vec3(.021,.049,.066), vec3(.41,.69,.84), smoothstep(-.04,.11,ray.y));
  env = mix(env, vec3(.078,.23,.42), smoothstep(.1,.89,ray.y));
`

// The canopy includes the dark frames. Keep them opaque under the sky reflection.
const glass = `
  float cloud = texture2D(detail, ray.xz * .5).r;
  env += smoothstep(.46,.64,cloud) * .45 * smoothstep(.14,.64,ray.y);
  float glint = pow(max(0., dot(ray, normalize(vec3(-.82,1.,-.46)))), 44.);
  outgoingLight = outgoingLight*.22 + env*(.49+.54*edge) + vec3(1.,.86,.62)*glint;
  if (vColor.b < .05 && vColor.g < .021) outgoingLight *= .14;
`

const metal = `
  vec3 p = vPaint;
  float x = abs(p.x);
  vec2 uvPaint = p.xz + vec2(.44,-.42) * p.y;
  vec4 grit = texture2D(detail, uvPaint * .2);
  vec4 streaks = texture2D(detail, uvPaint * vec2(.7,.041));
  float panel = texture2D(markings, (p.xz*80. + vec2(512.,570.))/1024.).r;
  float pigment = .84 + .30*(grit.a-.5) + .32*(streaks.r-.5) + .12*(grit.r-.5);
  float occlusion;
  #ifdef JET
    // Nozzle petals, recessed wing roots and the canted rudders.
    if (p.z > 3.64 && x < 1.53 && x > .22) {
      float petals = abs(fract(atan(p.y,x-.85) * 2.865) - .5);
      panel = .18 + .53*smoothstep(.02,.25,petals);
      pigment *= .77 + .29*cos((p.z-3.7)*10.);
    }
    occlusion = .57 + .43*smoothstep(0.,.43,abs(x-1.44)+abs(p.y-.18));
    occlusion *= .61 + .39*smoothstep(0.,.17,abs(x-.43));
    if (p.y > .38 && x > 1.06 && p.z < 4.4) {
      panel = abs(p.z-(3.02+p.y*.31)) < .032 ? .20 : .52;
      occlusion *= .60 + .40*smoothstep(.42,1.1,p.y);
    }
  #else
    occlusion = .58 + .42*smoothstep(.57,.917,x+abs(p.y));
  #endif
  outgoingLight = (outgoingLight*pigment + env*(.018+.21*edge))
                * occlusion * clamp(2.*panel-.018,.15,1.6);
`

function finish(canopy, jet = false) {
  const paint = new THREE.MeshPhongMaterial({
    vertexColors: true,
    specular: 0x404855,
    shininess: 42,
    side: THREE.DoubleSide,
  })
  if (jet) paint.defines = { JET: 1 }
  paint.customProgramCacheKey = () => (canopy ? 'glass' : 'paint')
  let mask
  paint.onBeforeCompile = (shader, renderer) => {
    shader.uniforms.detail = { value: detailTexture() }
    if (!canopy) {
      mask ??= markings(jet, renderer)
      shader.uniforms.markings = { value: mask }
      shader.vertexShader =
        'attribute vec3 paintPosition; varying vec3 vPaint;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvPaint = paintPosition;'
        )
      shader.fragmentShader =
        'uniform sampler2D markings; varying vec3 vPaint;\n' + shader.fragmentShader
    }
    shader.fragmentShader =
      'uniform sampler2D detail;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        reflection + (canopy ? glass : metal) + '\n#include <opaque_fragment>'
      )
  }
  return paint
}

export const canopyGlass = finish(true)
export const jetPaint = finish(false, true)
export const classicPaint = finish(false)

// Both layers use the existing flame meshes. Fade along the local exhaust axis.
export const afterburner = new THREE.MeshBasicMaterial({
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
})
afterburner.onBeforeCompile = (shader) => {
  shader.vertexShader =
    'varying float flameZ;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nflameZ = position.z;'
    )
  shader.fragmentShader =
    'varying float flameZ;\n' +
    shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
    float t = clamp(flameZ/1.6, 0., 1.);
    diffuseColor.a = pow(1.-t, 2.38);
    outgoingLight = mix(vec3(1.,.32,.027),vec3(.34,.45,.89),smoothstep(.26,.82,t))*1.21;
    #include <opaque_fragment>`
    )
}
