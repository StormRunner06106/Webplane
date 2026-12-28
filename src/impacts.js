import {
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three'

// Draw the whole strafing run in one batch. Each particle gets its own
// launch velocity, birth time and life, driven by the simulation clock.
const capacity = 1536
const puff = 0,
  fleck = 1,
  flash = 2,
  ring = 3,
  scorch = 4
const color = new Color()
const vertexShader = `
  attribute vec4 origin, motion, shape, tint;
  uniform float time;
  varying vec2 coord;
  varying vec4 paint;
  flat varying float kind;
  void main() {
    float age = time - origin.w;
    float t = age / motion.w;
    if (t >= 1.) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    coord = position.xy * 2.;
    kind = shape.x;
    float radius = mix(shape.y, shape.z, 1. - (1. - t) * (1. - t));
    paint = tint;
    paint.a *= 1. - smoothstep(kind == 4. ? .48 : .05, 1., t);
    vec3 center = origin.xyz;
    vec4 p;
    if (kind >= 3.) {
      // Rings and scorch marks lie on the local tangent of the surface.
      vec3 right = normalize(cross(motion.xyz, vec3(0., 0., 1.)));
      vec3 along = cross(motion.xyz, right);
      center += radius * (right * coord.x + along * coord.y);
      p = modelViewMatrix * vec4(center, 1.);
    } else {
      center += motion.xyz * age;
      center.y -= shape.w * age * age;
      p = modelViewMatrix * vec4(center, 1.);
      if (kind == 1.) {
        // Stretch fragments along the projection of their ballistic path.
        vec3 velocity = motion.xyz - vec3(0., 2. * shape.w * age, 0.);
        vec2 axis = (modelViewMatrix * vec4(velocity, 0.)).xy;
        axis /= max(.001, length(axis));
        p.xy += radius * (axis * coord.y * 3. + vec2(axis.y, -axis.x) * coord.x);
      } else {
        p.xy += coord * radius;
      }
    }
    paint.a *= smoothstep(1., 8., -p.z) * (1. - smoothstep(980., 1340., -p.z));
    gl_Position = projectionMatrix * p;
  }
`
const fragmentShader = `
  varying vec2 coord;
  varying vec4 paint;
  flat varying float kind;
  void main() {
    float r = length(coord);
    if (r > 1.) discard;
    vec4 c = paint;
    if (kind == 3.) {
      c.a *= 1. - smoothstep(.01, .14, abs(r - .84));
    } else if (kind == 2.) {
      c.rgb = mix(vec3(1., .96, .69), c.rgb, smoothstep(.14, .48, r));
      c.a *= 1. - smoothstep(.22, .96, r);
    } else {
      c.a *= 1. - smoothstep(kind == 1. ? .55 : .12, 1., r);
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
        uniforms: { time: { value: 0 } },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
        side: DoubleSide,
        forceSinglePass: true,
      })
    )
    this.frustumCulled = false
    this.renderOrder = 2
  }

  burst(point, time, heavy, surface, normal) {
    const water = surface === 'water'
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
    if (surface !== 'object') {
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
        normal.z
      )
    }
    // Broad dust or mist near the surface, with a rising central column.
    const count = heavy ? 16 : 6
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const r = (0.5 + Math.random() * 3.3) * Math.sqrt(scale)
      const high = i % 3 === 0
      const dust = heavy ? (high ? 0x444047 : 0x847565) : high ? 0x928477 : 0xe8c08b
      add(
        puff,
        water ? 0xe5ffff : dust,
        0.76,
        0.5,
        1.4 + Math.random() * 1.35,
        (heavy ? 1.5 : 0.65) + Math.random() * 0.65,
        r * Math.cos(a),
        (high ? 5 : 1.3) * Math.sqrt(scale),
        r * Math.sin(a)
      )
    }
    if (!water) {
      add(flash, 0xff5d0a, 1, 0.8, 2.6, heavy ? 0.46 : 0.15, 0, 4, 0)
      if (heavy) {
        for (let i = 0; i < 7; i++) {
          const a = i * 2.4
          add(
            flash,
            0xff4105,
            0.94,
            0.32,
            1.5,
            0.35 + 0.5 * Math.random(),
            8 * Math.cos(a),
            6 + 14 * Math.random(),
            8 * Math.sin(a)
          )
        }
      }
    }
    for (let i = 0; i < (heavy ? 36 : 9); i++) {
      const a = Math.random() * Math.PI * 2
      const r = (2 + Math.random() * 9) * Math.sqrt(scale)
      const speed = (water ? 14 : 10) * (0.6 + Math.random()) * Math.sqrt(scale)
      const ember = i % 3 ? 0xffbc35 : 0xfffaab
      add(
        fleck,
        water ? 0xf7ffff : ember,
        1,
        (water ? 0.27 : 0.19) * (0.45 + Math.random() * 0.8),
        0.035,
        (0.44 + Math.random() * 0.32) * Math.sqrt(scale),
        r * Math.cos(a),
        speed,
        r * Math.sin(a),
        12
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
