import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from 'three'

const quad = new PlaneGeometry(2, 2)
export const flashDuration = .066

// The batch already stores camera-relative transforms. Project the streak onto
// the image plane so even a round seen end-on retains a bright, round head.
export function tracerBatch(capacity) {
  const glow = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 point;
      varying vec3 tint;
      varying float span;
      void main() {
        vec3 center = instanceMatrix[3].xyz;
        vec3 along = instanceMatrix[2].xyz;
        float depth = max(1., -center.z);
        vec2 axis = along.xy + center.xy * along.z / depth;
        float len = length(axis);
        vec2 forward = len > .0001 ? axis / len : vec2(1., 0.);
        float radius = min(.009 * depth, clamp(.0034 * depth, .37, 1.4));
        span = 3.6 * len / radius;
        point = position.xy * vec2(span + 1., 1.);
        center.xy += radius * (point.x * forward + point.y * vec2(-forward.y,forward.x));
        tint = instanceColor;
        gl_Position = projectionMatrix * vec4(center, 1.);
      }`,
    fragmentShader: `
      varying vec2 point;
      varying vec3 tint;
      varying float span;
      void main() {
        float head = 1. - clamp((span - point.x) / (2. * span + 1.), 0., 1.);
        float d = length(vec2(max(0.,abs(point.x)-span),point.y));
        float core = 1. - smoothstep(.055, .235, d);
        float halo = (1.-d) * (1.-d);
        vec3 color = tint.g > .6 && tint.r > .6 ? vec3(1.,.27,.012) : tint;
        vec3 hot = mix(color, vec3(1.,.98,.79), .96 * core * (.6 + .4*head));
        float opacity = min(1., halo*.92 + core) * (.38 + .62*head);
        gl_FragColor = vec4(hot, d < 1. ? opacity : 0.);
        #include <colorspace_fragment>
      }`,
  })
  return new InstancedMesh(quad, glow, capacity)
}

// Two short flashes follow the actual wing guns during a roll. Keep them
// depth-tested so the airframe can hide them from the cockpit or bomb camera.
export function muzzleFlashes(scene) {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying float heat, twist;
      varying vec2 point;
      void main() {
        point = position.xy;
        heat = instanceColor.r;
        twist = instanceColor.g;
        vec4 origin = modelViewMatrix * instanceMatrix[3];
        origin.xy += point * (.46 + .67 * heat);
        gl_Position = projectionMatrix * origin;
      }`,
    fragmentShader: `
      varying vec2 point;
      varying float heat, twist;
      void main() {
        float radius = length(point);
        float angle = atan(point.y,point.x + .00001) + twist;
        float rays = pow(abs(cos(3.*angle)), 12.) * .36 + pow(abs(sin(5.*angle)), 6.) * .16;
        float flame = 1. - smoothstep(.1, .36 + rays, radius);
        float bloom = pow(max(0., 1.-radius), 2.);
        vec3 color = mix(vec3(1.,.15,.006),vec3(1.,.98,.69),flame);
        gl_FragColor = vec4(color, min(1., 1.55*heat*(flame + bloom)));
        #include <colorspace_fragment>
      }`,
  })
  // One draw for both wing guns on up to 60 aircraft. Each pair has
  // its own flash age, so AI volleys never reset the pilot's flashes.
  const flashes = new InstancedMesh(quad, material, 128)
  flashes.name = 'muzzle flashes'
  const params = new Color()
  flashes.setColorAt(0, params)
  flashes.instanceColor.setUsage(DynamicDrawUsage)
  flashes.instanceMatrix.setUsage(DynamicDrawUsage)
  flashes.frustumCulled = flashes.visible = false
  const mounts = [-1.95, 1.95].map(x => new Matrix4().makeTranslation(x, .1, -2.38))
  const transform = new Matrix4()
  scene.add(flashes)
  return (combat) => {
    flashes.count = 0
    for (const [plane, time] of combat.flashes) {
      const age = combat.time - time
      if (!plane.mesh.visible || !plane.health || age < 0 || age >= flashDuration) continue
      params.setRGB(1 - age / flashDuration, time * 17 + age * 9, 0)
      for (const mount of mounts) {
        transform.multiplyMatrices(plane.mesh.matrixWorld, mount)
        flashes.setMatrixAt(flashes.count, transform)
        flashes.setColorAt(flashes.count++, params)
      }
    }
    flashes.visible = flashes.count > 0
    if (!flashes.visible) return
    for (const attribute of [flashes.instanceMatrix, flashes.instanceColor]) {
      attribute.addUpdateRange(0, flashes.count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}
