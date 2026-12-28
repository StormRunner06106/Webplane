import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  ShaderMaterial,
  Vector2,
} from 'three'

// Leave exhaust in the world along the actual flight path. A circular
// buffer holds a little over two seconds at the 90 Hz physics rate.
const lifetime = 2.15
const capacity = Math.ceil(lifetime * 90) + 1
const viewport = new Vector2()
const vertexShader = `
  attribute float birth;
  uniform float time, lifetime, scale;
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
    gl_PointSize = clamp(size * scale * projectionMatrix[1][1] / max(1., -p.z), 2., 65.);
    float heat = 1. - smoothstep(.0, .045, t);
    vec3 color = mix(vec3(1., .985, .93), vec3(.75, .82, .9), t);
    float opacity = (.36 + .58 * heat) * (1. - t) * (1. - t);
    // The launch plume clears the cockpit before becoming opaque.
    opacity *= smoothstep(35., 95., -p.z) * (1. - smoothstep(1300., 1850., -p.z));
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

export class MissileTrail extends Points {
  constructor(kind) {
    const geometry = new BufferGeometry()
    const data = (n) => new BufferAttribute(new Float32Array(capacity * n), n).setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', data(3))
    geometry.setAttribute('birth', data(1))
    geometry.setDrawRange(0, 0)
    const color = kind === 'hostile' ? 0xff6832 : kind === 'interceptor' ? 0x6bffff : 0xffcb53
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
    this.cursor = 0
    this.end = 0
  }

  onBeforeRender(renderer) {
    this.material.uniforms.scale.value = renderer.getDrawingBufferSize(viewport).y / 2
  }

  emit(position, time) {
    const { attributes, drawRange } = this.geometry
    attributes.position.setXYZ(this.cursor, position.x, position.y, position.z)
    attributes.birth.setX(this.cursor, time)
    attributes.birth.needsUpdate = attributes.position.needsUpdate = true
    drawRange.count = Math.min(capacity, drawRange.count + 1)
    this.cursor = (this.cursor + 1) % capacity
    this.end = time + lifetime
  }

  dispose() {
    this.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}
