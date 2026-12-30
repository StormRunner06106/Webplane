import * as THREE from 'three'

const { lerp, smoothstep, euclideanModulo } = THREE.MathUtils
const size = 256
const period = 3600

// A seamless field shared by the cloud renderer and the pilot's visibility
// calculation. Generating it locally keeps the offline build self-contained.
function weather(random) {
  const data = new Uint8Array(size * size)
  const noise = new Float32Array(data.length)
  for (let cells = 8; cells <= 128; cells *= 2) {
    const grid = Float32Array.from({ length: cells * cells }, random)
    const at = (x, y) => grid[(y % cells) * cells + (x % cells)]
    for (let i = 0; i < data.length; i++) {
      const x = ((i % size) * cells) / size
      const y = (Math.floor(i / size) * cells) / size
      const a = Math.floor(x),
        b = Math.floor(y)
      const u = smoothstep(x - a, 0, 1)
      noise[i] +=
        (8 / cells) *
        lerp(
          lerp(at(a, b), at(a + 1, b), u),
          lerp(at(a, b + 1), at(a + 1, b + 1), u),
          smoothstep(y - b, 0, 1)
        )
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.round((noise[i] * 255) / 1.9375)
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

export class CloudLayer extends THREE.Mesh {
  constructor({ base, top }, random) {
    const field = weather(random)
    // Draw just the far faces. Each ray samples the stretch of cloud
    // between its entry point (or the eye, when inside) and its exit.
    super(
      new THREE.BoxGeometry(5600, top - base, 5600),
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          field: { value: field },
          period: { value: period },
          base: { value: base },
          top: { value: top },
        },
        vertexShader: `
        varying vec3 ray;
        void main() {
          vec4 pos = modelMatrix * vec4(position, 1.);
          ray = pos.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * pos;
        }`,
        fragmentShader: `
        varying vec3 ray;
        uniform sampler2D field;
        uniform float base, top, period;
        void main() {
          vec3 d = normalize(ray);
          float entry = max(0., max(base-cameraPosition.y, cameraPosition.y-top) / max(.00001, abs(d.y)));
          float stride = (min(length(ray), 2700.) - entry) / 10.;
          if (stride <= 0. || entry >= 2650.) discard;
          vec4 cloud = vec4(0.);
          for (int i = 0; i < 10; i++) {
            float distance = entry + (float(i)+.5) * stride;
            // Beyond the fade or with less than a quarter color step left,
            // further samples cannot meaningfully change the sky.
            if (distance >= 2650. || cloud.a > .999) break;
            vec3 p = cameraPosition + d * distance;
            float h = (p.y-base) / (top-base);
            vec2 uv = p.xz / period;
            float mass = textureLod(field, uv, 0.).r;
            float detail = textureLod(field, uv*4. + vec2(.03,-.02)*h, 0.).r;
            float edge = (h-.46)*(h-.46);
            float density = smoothstep(.38,.64,mass + .24*(detail-.5) - 1.15*edge);
            float a = density * min(.82,stride*.021) * (1.-smoothstep(1700.,2650.,distance));
            float light = smoothstep(.05,.85,h + .33*(detail-.5) + .55*(.54-mass));
            vec3 tint = mix(vec3(.57,.72,.87),vec3(1.,.996,.966),light);
            cloud += vec4(tint,1.) * a * (1.-cloud.a);
          }
          gl_FragColor = vec4(cloud.rgb / max(.001,cloud.a),cloud.a);
        }`,
      })
    )
    this.position.y = (base + top) / 2
    this.renderOrder = -10
    this.base = base
    this.top = top
    this.data = field.image.data
  }

  follow(x, y, z) {
    this.position.x = x
    this.position.z = z
    const depth = Math.min(y - this.base, this.top - y)
    if (depth <= 0) return 0
    // Match the GPU's linear texture lookup so crossing texels never
    // makes the vapor flicker, including across negative coordinates.
    const u = euclideanModulo((x / period) * size - 0.5, size)
    const v = euclideanModulo((z / period) * size - 0.5, size)
    const col = Math.floor(u),
      row = Math.floor(v)
    const sample = (i) => lerp(this.data[i + col], this.data[i + ((col + 1) % size)], u - col)
    const mass = lerp(sample(row * size), sample(((row + 1) % size) * size), v - row) / 255
    return smoothstep(depth, 0, 115) * lerp(0.22, 0.95, smoothstep(mass, 0.28, 0.68))
  }
}
