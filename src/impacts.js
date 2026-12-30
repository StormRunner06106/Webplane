import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three'
import { detailTexture } from './detail.js'

// Draw the whole strafing run in one batch. Each particle gets its own
// launch velocity, birth time and life, driven by the simulation clock.
const capacity = 1536
const puff = 0,
  fleck = 1,
  flash = 2,
  ring = 3,
  scorch = 4,
  fireball = 5,
  shrapnel = 6,
  flare = 7
const color = new Color()
const vertexShader = `
  attribute vec4 origin, motion, shape, tint;
  uniform float time;
  varying vec2 coord;
  varying vec4 paint;
  varying float progress;
  flat varying float kind;
  flat varying vec2 seed;
  void main() {
    float age = time - origin.w;
    float t = age / motion.w;
    progress = t;
    if (t >= 1.) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    coord = position.xy * 2.;
    kind = shape.x;
    seed = motion.xz * .148;
    float remaining = (1. - t) * (1. - t);
    if (kind == 5.) remaining *= remaining;
    float radius = mix(shape.y, shape.z, 1. - remaining);
    paint = tint;
    paint.a *= 1. - smoothstep(kind == 4. ? .48 : .05, 1., t);
    vec3 center = origin.xyz;
    vec4 p;
    if (kind == 3. || kind == 4.) {
      // Rings and scorch marks lie on the local tangent of the surface.
      vec3 right = normalize(cross(motion.xyz, vec3(0., 0., 1.)));
      vec3 along = cross(motion.xyz, right);
      center += radius * (right * coord.x + along * coord.y);
      p = modelViewMatrix * vec4(center, 1.);
    } else {
      center += motion.xyz * age;
      center.y -= shape.w * age * age;
      p = modelViewMatrix * vec4(center, 1.);
      if (kind == 7.) p.z += min(2.5, -.08*p.z);
      if (kind == 1. || kind == 6.) {
        // Stretch fragments along the projection of their ballistic path.
        vec3 velocity = motion.xyz - vec3(0., 2. * shape.w * age, 0.);
        vec2 axis = (modelViewMatrix * vec4(velocity, 0.)).xy;
        axis /= max(.001, length(axis));
        float stretch = kind == 6. ? 12. : 3.;
        p.xy += radius * (axis * coord.y * stretch + vec2(axis.y, -axis.x) * coord.x);
      } else {
        p.xy += coord * radius;
      }
    }
    paint.a *= smoothstep(1., 8., -p.z) * (1. - smoothstep(980., 1340., -p.z));
    gl_Position = projectionMatrix * p;
  }
`
const fragmentShader = `
  uniform sampler2D detail;
  flat varying vec2 seed;
  varying vec2 coord;
  varying vec4 paint;
  varying float progress;
  flat varying float kind;
  void main() {
    float r = length(coord);
    if (r > 1.) discard;
    vec4 c = paint;
    if (kind == 7.) {
      float core = 1.-smoothstep(.04,.32,r);
      float glare = exp(-r*4.) + .25*exp(-abs(coord.y)*32.)*(1.-r);
      c.rgb = mix(vec3(1.,.16,.008),vec3(1.,.97,.72),core);
      c.a *= min(1.,core + glare) * (1.-smoothstep(.76,1.,r));
    } else if (kind == 5.) {
      // Each plume expands quickly and rolls upward. Cooler pockets
      // become billowing smoke while the core is still burning.
      vec2 uv = seed + coord*.33 - vec2(.08,.29)*progress;
      vec4 coarse = texture2D(detail,uv);
      vec4 fine = texture2D(detail,uv*2.65 + .27*coarse.rb + vec2(0.,progress*.34));
      float churn = 2.25*(coarse.r-.5) + 1.15*(fine.g-.5) + .65*(fine.a-.5);
      float rim = r + .29*churn;
      float heat = 1.14 - 1.64*progress - .65*rim + .62*churn;
      vec3 soot = vec3(.033,.03,.032)*clamp(1.+1.5*churn+.45*coord.y,.24,2.4);
      c.rgb = mix(soot, vec3(.76,.034,.001), smoothstep(.09,.34,heat));
      c.rgb = mix(c.rgb, vec3(1.,.39,.009), smoothstep(.30,.63,heat));
      c.rgb = mix(c.rgb, vec3(1.,.975,.77), smoothstep(.64,.96,heat));
      c.a *= (1. - smoothstep(.53, .89, rim)) * (1.-smoothstep(.8,1.,r));
    } else if (kind == 3.) {
      c.a *= 1. - smoothstep(.01, .14, abs(r - .84));
    } else if (kind == 2.) {
      c.rgb = mix(vec3(1., .96, .69), c.rgb, smoothstep(.14, .48, r));
      c.a *= 1. - smoothstep(.22, .96, r);
    } else {
      c.a *= 1. - smoothstep(kind == 1. || kind == 6. ? .55 : .12, 1., r);
    }
    gl_FragColor = c;
    #include <colorspace_fragment>
  }
`

export class Impacts extends Mesh {
  cursor = 0
  end = 0

  constructor() {
    const geometry = new InstancedBufferGeometry()
    const quad = new PlaneGeometry()
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.attributes.position)
    for (const name of ['origin', 'motion', 'shape', 'tint'])
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(capacity * 4), 4))
    geometry.instanceCount = 0
    super(
      geometry,
      new ShaderMaterial({
        uniforms: { time: { value: 0 }, detail: { value: detailTexture() } },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
        side: DoubleSide,
        forceSinglePass: true,
      }),
    )
    this.frustumCulled = false
    this.renderOrder = 2
  }

  burst(point, time, heavy, surface, normal) {
    const water = surface === 'water'
    const aircraft = surface === 'aircraft'
    const scale = heavy ? 3.7 : 1
    const { origin, motion, shape, tint } = this.geometry.attributes
    const add = (kind, rgb, alpha, start, finish, life, x, y, z, gravity = 0) => {
      const i = this.cursor
      origin.setXYZW(i, point.x, point.y + 0.16, point.z, time)
      motion.setXYZW(i, x, y, z, life)
      shape.setXYZW(i, kind, start * scale, finish * scale, gravity)
      color.setHex(rgb)
      tint.setXYZW(i, color.r, color.g, color.b, alpha)
      this.cursor = (i + 1) % capacity
      this.geometry.instanceCount = Math.min(capacity, this.geometry.instanceCount + 1)
      this.end = Math.max(this.end, time + life)
    }
    if (surface === 'burn') {
      // Keep damaged locations visible between bombing runs. The wind
      // carries the smoke to one side of the runway as it rises.
      const drift = 3 + Math.random() * 2
      add(puff, 0x292731, 0.61, 3, 14, 5.8, drift, 8 + Math.random() * 3, Math.random() * 2 - 1)
      add(fireball, 0xffffff, 0.95, 1.6, 5, 1.4, Math.random() * 5 - 2, 7, Math.random() * 6 - 3)
      for (const buffer of [origin, motion, shape, tint]) buffer.needsUpdate = true
      return
    }
    if (!aircraft && surface !== 'object') {
      if (!water) add(scorch, 0x26160e, 0.85, 0.6, 1.2, heavy ? 7 : 3, normal.x, normal.y, normal.z)
      add(
        ring,
        water ? 0xc4ffff : 0xffdfa5,
        water ? 0.85 : 0.44,
        0.3,
        water ? 6 : 4,
        water ? 1.35 : 0.44,
        normal.x,
        normal.y,
        normal.z,
      )
    }
    // Broad dust or mist near the surface, with a rising central column.
    const count = aircraft ? 9 : heavy ? 16 : 6
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const r = (0.5 + Math.random() * 3.3) * Math.sqrt(scale)
      const high = i % 3 === 0
      const dust = aircraft
        ? 0x393639
        : heavy
          ? high
            ? 0x444047
            : 0x847565
          : high
            ? 0x928477
            : 0xe8c08b
      add(
        puff,
        water ? 0xe5ffff : dust,
        0.76,
        0.5,
        1.4 + Math.random() * 1.35,
        (heavy ? 1.5 : 0.65) + Math.random() * 0.65,
        r * Math.cos(a),
        (high ? 5 : 1.3) * Math.sqrt(scale),
        r * Math.sin(a),
      )
    }
    if (aircraft || (heavy && !water)) {
      // Broaden the front without filling the screen with overlapping
      // transparent quads. Bomb and missile impacts use a smaller plume.
      const size = aircraft ? 1 : 0.64
      for (let i = 0; i < (aircraft ? 10 : 6); i++) {
        const a = i * 2.4
        const r = (3 + Math.random() * 12) * size
        add(
          fireball,
          0xffffff,
          1,
          0.88 * size,
          (3.2 + Math.random() * 1.15) * size,
          1.4 + Math.random() * 0.67,
          r * Math.cos(a),
          (2 + 12 * Math.random()) * size,
          r * Math.sin(a),
        )
      }
      // A short ignition flash and burning fragments at the crash site.
      // They share the debris batch and stop before the smoke clears.
      add(flare, 0xff7308, 1, 3.25 * size, 6.3 * size, 0.28, 0, 2, 0)
      for (let i = 0; i < 6; i++) {
        const angle = i * 2.4
        add(
          flare,
          0xff7308,
          0.85,
          0.21,
          1.16,
          0.31 + 0.035 * i,
          26 * Math.cos(angle) * size,
          8 + (i % 3) * 5,
          26 * Math.sin(angle) * size,
          8,
        )
      }
    } else if (!water) {
      add(flash, 0xff5d0a, 1, 0.8, 2.6, 0.15, 0, 4, 0)
    }
    for (let i = 0; i < (aircraft ? 95 : heavy ? 36 : 9); i++) {
      const a = Math.random() * Math.PI * 2
      const r = (2 + Math.random() * (aircraft ? 23 : 9)) * Math.sqrt(scale)
      const speed = aircraft
        ? Math.random() * 48 - 12
        : (water ? 14 : 10) * (0.6 + Math.random()) * Math.sqrt(scale)
      const ember = i % 3 ? 0xffbc35 : 0xfffaab
      add(
        aircraft ? shrapnel : fleck,
        water ? 0xf7ffff : ember,
        1,
        (aircraft ? 0.029 : water ? 0.27 : 0.19) * (0.45 + Math.random() * 0.8),
        aircraft ? 0.012 : 0.035,
        (0.44 + Math.random() * 0.32) * Math.sqrt(scale),
        r * Math.cos(a),
        speed,
        r * Math.sin(a),
        aircraft ? 15 : 12,
      )
    }
    for (const buffer of [origin, motion, shape, tint]) buffer.needsUpdate = true
  }

  dispose() {
    this.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}
