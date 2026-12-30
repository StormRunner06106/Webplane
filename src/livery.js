import * as THREE from 'three'
import { detailTexture } from './detail.js'

// The four-engine wing has a different sweep in each era. Map ribs and
// control hinges between the two edges, including across the tapered tips.
function bomberMarkings(ctx, jet, font, seam, hatch) {
  const sweep = jet ? 6 : 1.55
  const edge = (x, v) => {
    const t = (x - 1) / 14
    return -4 + sweep * t + (6.9 - 4.9 * t) * v
  }
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    for (const v of [0.07, 0.22, 0.69, 0.78, 0.94]) {
      seam(1, edge(1, v), 15, edge(15, v), v === 0.78 ? 0.09 : 0.038, true)
    }
    for (const x of [1.75, 2.71, 3.3, 4.9, 6.7, 7.68, 9.15, 11.1, 11.32, 12.7, 13.83, 14.62]) {
      seam(x, edge(x, 0.06), x, edge(x, 0.98), 0.038, true)
    }
    for (const x of [2.02, 5.36, 7.12, 9.55, 13.22]) {
      hatch(x, edge(x, 0.31), 0.4, 0.52)
    }
    for (const x of [4.1, 8.4]) {
      const z = -4 + (sweep * x) / 15
      for (let j = 0; j < 7; j++) {
        seam(x - 0.42, z + 0.79 + j * 0.105, x + 0.42, z + 0.79 + j * 0.105, 0.06)
      }
      for (const at of [-1.26, -0.83, 0.25, 1.74, 2])
        seam(x - 0.82, z + at, x + 0.82, z + at, 0.05, true)
    }
    // Tailplane, fuselage stations and service panels.
    for (const x of [1.1, 2.45, 3.86, 5.12, 5.82]) seam(x, 8.15, x, 10.65, 0.04, true)
    for (const z of [8.38, 9.97, 10.28]) seam(0, z, 6, z, 0.05, true)
    for (const x of [0.36, 0.87, 1.36]) seam(x, -8.7, x, 9, 0.035, true)
    for (const z of [
      -9, -8.55, -7, -4.3, -2.88, -1.82, -0.31, 1.18, 2.63, 3.86, 4.2, 5.35, 6.6, 8.1, 9.6, 10.85,
    ]) {
      seam(0, z, 1.6, z, 0.045, true)
    }
    hatch(0.18, -2.55, 0.56, 0.73)
    hatch(0.2, 4.53, 0.52, 0.59)
    hatch(1.57, 8.85, 0.55, 0.67)
    ctx.restore()
  }
  // Squadron stencil and winged roundel.
  ctx.save()
  ctx.translate(6, edge(6, 0.46))
  ctx.rotate(Math.atan((sweep - 2.25) / 14))
  ctx.scale(1 / 32, 1 / 32)
  ctx.font = 'bold 29px ' + font
  ctx.textAlign = 'center'
  ctx.fillStyle = '#272727'
  ctx.fillText('B-12', 0, 10)
  ctx.restore()
  ctx.save()
  ctx.translate(-6, edge(6, 0.46))
  ctx.rotate(-Math.atan((sweep - 2.25) / 14))
  ctx.fillStyle = '#272727'
  ctx.fillRect(-1.11, -0.17, 2.22, 0.34)
  for (const [r, color] of [
    [0.75, '#272727'],
    [0.62, '#eeeeee'],
    [0.45, '#292929'],
  ]) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, 2 * Math.PI)
    ctx.fill()
  }
  ctx.restore()
}

// Top-down paint mask in the same local coordinates as the airframe.
// Mid-gray leaves the underlying team colors intact. Only draw once per model.
export function drawMarkings(jet, canvas, font = 'Arial', heavy = false) {
  canvas.width = canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 1024, 1024)
  ctx.translate(512, heavy ? 448 : 570)
  const scale = heavy ? 32 : 80
  ctx.scale(scale, scale)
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
      const steps = Math.ceil((Math.hypot(a - c, b - d) * scale) / 11.6)
      for (let i = 0; i < steps; i++) {
        ctx.fillStyle = '#353535'
        ctx.fillRect(
          a + ((c - a) * i) / steps + 4.16 / scale,
          b + ((d - b) * i) / steps + 3.68 / scale,
          2.16 / scale,
          2.16 / scale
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
  if (heavy) bomberMarkings(ctx, jet, font, seam, hatch)
  else fighterMarkings(ctx, jet, font, seam, hatch)

  // One channel is enough for the seams, stencils and rivets.
  const rgba = ctx.getImageData(0, 0, 1024, 1024).data
  const red = new Uint8Array(1024 * 1024)
  for (let i = 0; i < red.length; i++) red[i] = rgba[4 * i]
  return red
}

function fighterMarkings(ctx, jet, font, seam, hatch) {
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
      seam(x, jet ? 1.75 + 0.72 * x : 2.48 + x * 0.402, x, jet ? 4.61 - x * 0.044 : 3.99 + x * 0.132)
    }
    seam(0.57, jet ? 4.25 : 3.38, 3.58, jet ? 4.61 : 3.99, 0.024, true)
    hatch(jet ? 2.31 : 1.04, jet ? 0.39 : -0.74, 0.38, 0.59)
    hatch(jet ? 2.89 : 2.73, jet ? 0.87 : -0.18, 0.2, 0.24)
    if (jet) {
      for (const x of [2.16, 3.91, 5.21]) seam(x, panel(x, 0.76), x, panel(x, 1), 0.04)
      for (const z of [0.29, 0.67, 1.12]) hatch(1.19, z, 0.12, 0.29)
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

  // The empty corner beside the nose holds the side projection of the rudder.
  if (jet) {
    ctx.save()
    ctx.translate(-6, -6.4)
    ctx.scale(0.0125, 0.0125)
    ctx.fillStyle = '#292929'
    ctx.font = '900 39px ' + font
    ctx.fillText('07', 105, 90)
    ctx.font = 'bold 13px ' + font
    ctx.fillText('SR  406', 102, 106)
    ctx.restore()
    for (const y of [-6.01, -5.79, -4.75]) seam(-5.46, y, -3.53, y, 0.018, true)
    seam(-4.37, -6.1, -3.92, -4.46, 0.025, true)
    hatch(-5.11, -5.42, 0.16, 0.28)
  }
}

// Fighter teams share each markings texture. Bomber wings need their own
// projection and panel layout. The pack writer uses the same slot numbers.
export function markingSlot(jet, heavy) {
  return (heavy ? 2 : 0) + (jet ? 1 : 0)
}

const compressed = new Map()
const masks = new Map()
export function installMarkings(slot, mipmaps) {
  compressed.set(slot, mipmaps)
}

function markings(jet, heavy, renderer) {
  const slot = markingSlot(jet, heavy)
  if (masks.has(slot)) return masks.get(slot)
  const levels = compressed.get(slot)
  let texture
  if (levels && renderer.extensions.has('EXT_texture_compression_rgtc')) {
    texture = new THREE.CompressedTexture(levels, 1024, 1024, THREE.RED_RGTC1_Format)
  } else {
    const red = drawMarkings(jet, document.createElement('canvas'), 'Arial', heavy)
    texture = new THREE.DataTexture(red, 1024, 1024, THREE.RedFormat)
    texture.generateMipmaps = true
  }
  compressed.delete(slot)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  masks.set(slot, texture)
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
  outgoingLight = outgoingLight*.12 + env*(.29+.76*edge) + vec3(1.,.86,.62)*glint;
  if (vColor.b < .05 && vColor.g < .021) outgoingLight *= .14;
`

const metal = `
  vec3 p = vPaint;
  float x = abs(p.x);
  vec2 uvPaint = p.xz + vec2(.44,-.42) * p.y;
  vec4 grit = texture2D(detail, uvPaint * .2);
  vec4 streaks = texture2D(detail, uvPaint * vec2(.7,.041));
  float pigment = .84 + .30*(grit.a-.5) + .32*(streaks.r-.5) + .12*(grit.r-.5);
  #ifdef BOMBER
    float panel = texture2D(markings, (p.xz*32. + vec2(512.,448.))/1024.).r;
    // Stained slipstreams behind each engine, raised cowl rings and a
    // darker root where the upper wing meets the fuselage.
    #ifdef JET
      float sweep = 6.;
    #else
      float sweep = 1.55;
    #endif
    float mount = x < 6.25 ? 4.1 : 8.4;
    float station = p.z + 4. - sweep * mount / 15.;
    float offset = abs(x-mount);
    float wash = (1.-smoothstep(.08,1.1,offset)) * smoothstep(.6,1.5,station);
    pigment *= 1. - wash * (.21 + .37*streaks.r);
    float occlusion = .65 + .35*smoothstep(.04,.55,abs(x-1.45)+abs(p.y-.55));
    if (offset < .94 && p.y < .54 && station < 3.) {
      float ring = min(abs(station+.98),abs(station-1.74));
      panel = mix(.13,.52,smoothstep(.025,.085,ring));
      pigment *= .64 + .32*grit.a;
    }
    // The fin sides face across the fuselage. Place the hinge and squadron
    // stripes in their vertical plane instead of stretching the top mask.
    if (p.z > 8.3 && x > 4.42 && x < 4.78 && p.y > 1.) {
      panel = .52 - .36*(1.-smoothstep(.025,.066,abs(p.z-10.56)));
      float stripe = abs(p.y-.36*(p.z-9.86)-2.45);
      if (stripe < .16 || abs(stripe-.31)<.047) outgoingLight *= 2.7;
    }
    // Break up large expanses of painted metal with patches of matte paint.
    float wear = smoothstep(.49,.53,.68*grit.b+.32*streaks.g);
    pigment *= .86 + .22*wear;
  #else
    float panel = texture2D(markings, (p.xz*80. + vec2(512.,570.))/1024.).r;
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
      if (p.y > .38 && x > 1.06 && p.z < 4.4 && abs(x-1.08-p.y*.39) < .1) {
        vec2 fin = vec2(-4.47-sign(p.x)*(p.z-3.02), -4.-p.y);
        panel = x > 1.08+p.y*.39 ? texture2D(markings, (fin*80.+vec2(512.,570.))/1024.).r : .49;
        if (abs(p.z-(3.02+p.y*.31)) < .023) panel = .18;
        occlusion *= .60 + .40*smoothstep(.42,1.1,p.y);
      }
    #else
      occlusion = .58 + .42*smoothstep(.57,.917,x+abs(p.y));
    #endif
    // A mottled second coat on exposed wing and fuselage panels.
    if (x > .17 && p.z < 3.67 && p.z > -3.24 && vColor.g > .065 && vColor.r < .64) {
      float pattern = smoothstep(.457,.536,grit.b*.83 + streaks.r*.17);
      pigment *= .74 + .32*pattern;
    }
    #ifdef ENEMY
      // Deep red splinter paint and dark chevrons. Leave the light stripes,
      // canopy, gun ports and bare exhaust metal in their original colors.
      if (vColor.r > vColor.g * 2. && vColor.r > .18) {
        #ifdef JET
          float chevron = abs(x - 2.28 - .47*abs(p.z-.38));
        #else
          float chevron = abs(x - 1.99 - .47*abs(p.z+.34));
        #endif
        float wear = smoothstep(.48,.55, .71*grit.b + .29*streaks.r);
        pigment *= .72 + .36*wear;
        if (chevron < .18 || abs(chevron-.31)<.04) outgoingLight *= vec3(.29,.44,.56);
        if (p.z > 2.3) pigment *= .81 + .25*streaks.r;
      }
    #endif
  #endif
  outgoingLight = (outgoingLight*pigment + env*(.018+.21*edge))
                * occlusion * clamp(2.*panel-.018,.15,1.6);
`

// Only the local fighter needs moving control surfaces. The hinge lines
// follow the same chord stations as the foil and the painted panel seams.
const deflection = `
  float xWing = abs(position.x);
  float zWing = position.z;
  #ifdef JET
    float hinge = mix(-3.48+.87*xWing, 2.65-.095*xWing, .755);
    float elevator = mix(1.75+.72*xWing,4.61-.044*xWing,.70);
    float wingEnd = 2.67-.095*xWing;
    float tailRoot = 1.55;
    float tailEnd = 3.56;
  #else
    float hinge = mix(-1.65+.144*xWing,1.11-.08*xWing,.755);
    float elevator = 2.48+.402*xWing+.7*(1.51-.27*xWing);
    float wingEnd = 1.13-.08*xWing;
    float tailRoot = .85;
    float tailEnd = 2.19;
  #endif
  if (xWing>2.12 && xWing<5.59 && zWing>hinge && zWing<wingEnd && position.y>-.21)
    transformed.y += sign(position.x) * controls.x * (zWing-hinge)*.38;
  if (xWing>tailRoot && xWing<tailEnd && zWing>elevator && abs(position.y)<.41)
    transformed.y += controls.y * (zWing-elevator)*.40;
`

function finish(canopy, jet = false, foe = false, heavy = false, pilot = false) {
  const paint = new THREE.MeshPhongMaterial({
    vertexColors: true,
    specular: 0x404855,
    shininess: 42,
    side: THREE.DoubleSide,
  })
  paint.defines = {}
  if (pilot) {
    paint.defines.PILOT = 1
    paint.userData.controls = new THREE.Vector2()
  }
  if (jet) paint.defines.JET = 1
  if (heavy) paint.defines.BOMBER = 1
  else if (foe) paint.defines.ENEMY = 1
  paint.customProgramCacheKey = () => (canopy ? 'glass' : 'paint')
  paint.onBeforeCompile = (shader, renderer) => {
    shader.uniforms.detail = { value: detailTexture() }
    if (!canopy) {
      shader.uniforms.markings = { value: markings(jet, heavy, renderer) }
      shader.vertexShader =
        'attribute vec3 paintPosition; varying vec3 vPaint;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvPaint = paintPosition;'
        )
      shader.fragmentShader =
        'uniform sampler2D markings; varying vec3 vPaint;\n' + shader.fragmentShader
      if (pilot) {
        shader.uniforms.controls = { value: paint.userData.controls }
        shader.vertexShader =
          'uniform vec2 controls;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n' + deflection
          )
      }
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
const paints = new Map()
export function aircraftPaint(jet, foe, heavy, pilot = false) {
  const key = markingSlot(jet, heavy) + (foe && !heavy ? 4 : 0) + (pilot ? 8 : 0)
  if (!paints.has(key)) paints.set(key, finish(false, jet, foe, heavy, pilot))
  return paints.get(key)
}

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
    diffuseColor.a = t == 0. ? .26 : .72 * (1.-smoothstep(.0,.94,t));
    outgoingLight = mix(vec3(1.,.32,.089),vec3(.19,.33,.84),smoothstep(.08,.63,t));
    #include <opaque_fragment>`
    )
}
