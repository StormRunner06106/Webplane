import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three'

// Store world positions in a circular buffer at the 90 Hz physics rate.
const viewport = new Vector2()
const exhaustShader = `
  attribute float birth;
  uniform float time, lifetime, scale, friendly;
  uniform vec3 glow;
  varying vec4 smoke;
  void main() {
    float age = (time - birth) / lifetime;
    float t = clamp(age, 0., 1.);
    float noise = sin(birth * 47.) * 0.5 + sin(birth * 17.) * 0.5;
    vec3 wind = vec3(2.4 + noise, 2. + sin(birth * 13.), cos(birth * 23.));
    vec4 p = modelViewMatrix * vec4(position + wind * t, 1.);
    gl_Position = projectionMatrix * p;
    float size = 2.6 + sqrt(t) * (8. + 2.4 * noise);
    size *= mix(1., .46 + smoothstep(8., 85., -p.z)*.62, friendly);
    gl_PointSize = clamp(size * scale * projectionMatrix[1][1] / max(1., -p.z), 2., 65.);
    float heat = 1. - smoothstep(.0, .045, t);
    vec3 color = mix(vec3(1., .985, .93), vec3(.75, .82, .9), t);
    float opacity = (.36 + .58 * heat) * (1. - t) * (1. - t);
    // The launch plume clears the cockpit before becoming opaque.
    float nearFade = mix(smoothstep(35., 95., -p.z), smoothstep(4., 23., -p.z), friendly);
    opacity *= nearFade * (1. - smoothstep(1300., 1850., -p.z));
    smoke = vec4(mix(color, glow, heat), opacity);
  }
`
const fragmentShader = `
  varying vec4 smoke;
  void main() {
    vec2 uv = gl_PointCoord * 2. - 1.;
    float softness = 1. - smoothstep(.05, 1., dot(uv, uv));
    gl_FragColor = vec4(smoke.rgb, smoke.a * softness);
    #include <colorspace_fragment>
  }
`

class Trail extends Points {
  constructor(vertexShader, lifetime, color) {
    const capacity = Math.ceil(lifetime * 90) + 1
    const geometry = new BufferGeometry()
    const data = (n) => new BufferAttribute(new Float32Array(capacity * n), n).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', data(3))
    geometry.setAttribute('birth', data(1))
    geometry.setDrawRange(0, 0)
    super(
      geometry,
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        uniforms: {
          lifetime: { value: lifetime },
          time: { value: 0 },
          scale: { value: 1 },
          glow: { value: new Color(color) },
        },
      })
    )
    this.frustumCulled = false
    this.lifetime = lifetime
    this.cursor = 0
    this.end = 0
  }

  onBeforeRender(renderer) {
    this.material.uniforms.scale.value = renderer.getDrawingBufferSize(viewport).y / 2
  }

  emit(position, time) {
    const { attributes, drawRange } = this.geometry
    const capacity = attributes.birth.count
    attributes.position.setXYZ(this.cursor, position.x, position.y, position.z)
    attributes.birth.setX(this.cursor, time)
    attributes.birth.needsUpdate = attributes.position.needsUpdate = true
    drawRange.count = Math.min(capacity, drawRange.count + 1)
    this.cursor = (this.cursor + 1) % capacity
    this.end = time + this.lifetime
    this.material.uniforms.time.value = time
  }

  dispose() {
    this.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}

export class MissileTrail extends Trail {
  constructor(kind) {
    const color = kind === 'hostile' ? 0xff6832 : kind === 'interceptor' ? 0x6bffff : 0xffcb53
    super(exhaustShader, kind === 'hostile' ? 2.15 : 3.2, color)
    this.material.uniforms.friendly = { value: Number(kind !== 'hostile') }
  }
}

const damageShader = `
  attribute float birth;
  uniform float time, lifetime, scale, critical;
  uniform vec3 glow;
  varying vec4 smoke;
  void main() {
    float t = clamp((time - birth) / lifetime, 0., 1.);
    float noise = .6 * sin(birth * 44.) + .4 * cos(birth * 83.);
    vec3 drift = vec3(noise * 1.9, 4. + noise, sin(birth * 23.)) * t;
    vec4 p = modelViewMatrix * vec4(position + drift, 1.);
    gl_Position = projectionMatrix * p;
    float size = (.6 + sqrt(t) * (5. + 1.4 * noise)) * (1. + .75 * critical);
    gl_PointSize = clamp(size * scale * projectionMatrix[1][1] / max(1., -p.z), 1.5, 144.);
    float ember = critical * (1. - smoothstep(.0, .025, t));
    vec3 tint = mix(glow * (1. + .4 * noise), vec3(1., .16 + .08 * noise, .005), ember);
    float alpha = (.4 + .27 * critical) * (1. - t) * smoothstep(2., 9., -p.z);
    smoke = vec4(tint, alpha * (1. - smoothstep(750., 1300., -p.z)));
  }
`

export class DamageTrail extends Trail {
  constructor(critical) {
    super(damageShader, critical ? 1.65 : 0.85, critical ? 0x23222b : 0x868992)
    this.material.uniforms.critical = { value: Number(critical) }
  }
}
