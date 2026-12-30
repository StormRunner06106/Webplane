import {
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Ray,
  ShaderMaterial,
  Triangle,
  Vector3,
} from 'three'

const ray = new Ray()
const inverse = new Quaternion()
const a = new Vector3(),
  b = new Vector3(),
  c = new Vector3()
const contact = new Vector3(),
  point = new Vector3(),
  normal = new Vector3()
const capacity = 24

// Shoot a ray in model space only after damage is confirmed. Using the
// untransformed triangles also works on a headless host between renders.
function surface(vertices) {
  let nearest = Infinity
  for (let i = 0; i < vertices.count; i += 3) {
    a.fromBufferAttribute(vertices, i)
    b.fromBufferAttribute(vertices, i + 1)
    c.fromBufferAttribute(vertices, i + 2)
    if (!ray.intersectTriangle(a, b, c, false, contact)) continue
    const d = contact.distanceToSquared(ray.origin)
    if (d >= nearest) continue
    nearest = d
    point.copy(contact)
    Triangle.getNormal(a, b, c, normal)
  }
  if (nearest === Infinity) return false
  if (normal.dot(ray.direction) > 0) normal.negate()
  return true
}

// Send only the punctures, quantized in aircraft coordinates. They stay
// fixed to the skin through rolls, network interpolation and a fatal dive.
export function markGunHit(plane, shot) {
  if (shot?.kind !== 'gun') return
  const hits = plane.gunHits ?? []
  const vertices = plane.mesh.geometry.attributes.position
  const marks = []
  function stamp() {
    marks.push([...point.toArray(), ...normal.toArray()].map((v) => Math.round(v * 1000)))
  }
  inverse.copy(plane.mesh.quaternion).invert()
  ray.direction.subVectors(shot.velocity, plane.velocity).applyQuaternion(inverse).normalize()
  ray.origin.subVectors(shot.mesh.position, plane.position).applyQuaternion(inverse)
  ray.origin.addScaledVector(ray.direction, -ray.direction.dot(ray.origin))
  const x = ray.origin.x,
    z = ray.origin.z
  ray.origin.addScaledVector(ray.direction, -24)
  const direct = surface(vertices)
  if (direct) stamp()
  // The forgiving combat radius includes air around the wings. Project
  // grazes and fragments from low hits onto the nearest upper panel.
  if (!direct || normal.y < 0.35 || Math.abs(point.x) < 0.55) {
    const side = Math.abs(x) > 0.2 ? Math.sign(x) : hits.length % 4 < 2 ? 1 : -1
    const spread = (hits.length * 0.618) % 1
    const wing = Math.min(3.85, Math.max(Math.abs(x), 0.98 + spread * 1.95))
    const along = Math.max(-0.64, Math.min(0.52, z)) + 0.35 * (0.5 - spread)
    ray.origin.set(side * wing, 5, Math.max(along, plane.definition.modern ? -3.2 + 0.87 * wing : -1))
    ray.direction.set(0, -1, 0)
    if (surface(vertices)) stamp()
  }
  if (marks.length) plane.gunHits = hits.concat(marks).slice(-capacity)
}

// One decal batch per damaged plane. A jagged bare-metal lip catches
// light around the dark puncture and fades into a wider powder stain.
const quad = new PlaneGeometry(1, 1)
const material = new ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
  vertexShader: `
    varying vec2 local;
    void main(){
      local = uv*2.-1.;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec2 local;
    void main(){
      float a = atan(local.y,local.x);
      float r = length(local)*(1.+.15*sin(7.*a)+.1*cos(11.*a+.8)+.09*sin(4.*a));
      float aa = min(.1,fwidth(r));
      vec3 lip = mix(vec3(.12,.095,.07),vec3(.9,.88,.76),.5+.5*cos(5.*a));
      vec3 metal = mix(vec3(.002,.002,.003), lip, smoothstep(.32-aa,.36+aa,r));
      metal = mix(metal,vec3(.023,.016,.012), smoothstep(.45-aa,.52+aa,r));
      gl_FragColor=vec4(metal,1.-smoothstep(.54,.9,r));
      #include <colorspace_fragment>
    }`,
})
const transform = new Matrix4()
const front = new Vector3(0, 0, 1)
const scale = new Vector3()
const twist = new Quaternion()

export class BulletHoles extends InstancedMesh {
  constructor() {
    super(quad, material, capacity)
    this.count = 0
    this.frustumCulled = false
  }

  sync(hits) {
    if (this.hits === hits) return
    const previous = this.hits
    this.hits = hits
    if (
      previous?.length === hits.length &&
      previous.every((p, i) => p.every((v, j) => v === hits[i][j]))
    )
      return
    this.count = hits.length
    hits.forEach((hit, i) => {
      normal.fromArray(hit, 3).normalize()
      point.fromArray(hit).multiplyScalar(0.001).addScaledVector(normal, 0.008)
      inverse.setFromUnitVectors(front, normal).multiply(twist.setFromAxisAngle(front, i * 2.4))
      scale.set(0.63, 0.52, 1).multiplyScalar(1 - 0.12 * (i % 3))
      this.setMatrixAt(i, transform.compose(point, inverse, scale))
    })
    this.instanceMatrix.needsUpdate = true
  }
}
