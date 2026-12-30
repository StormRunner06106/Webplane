import { Vector3 } from 'three'

// Compact collision shapes in the model coordinates used by aircraft.js.
// Keep the gaps between the wings and tail and follow the swept leading edges.
function airframe(jet, bomber) {
  const parts = []
  function box(x, y, z, w, h, d) {
    const half = new Vector3(w, h, d)
    parts.push({ center: new Vector3(x, y, z), half, radius: half.length() })
  }
  if (bomber) {
    box(0, 0, -2, 1.5, 1.4, 7)
    box(0, 0, -9.5, 0.65, 0.65, 0.5)
    box(0, 0.4, 7.5, 0.86, 0.93, 2.5)
    box(0, 0.8, 11, 0.4, 0.4, 1)
    box(0, 1.62, -5.5, 0.94, 0.4, 1.6)
    box(0, 0.81, 9.4, 6, 0.18, 1.25)
  } else if (jet) {
    box(0, 0, -5.45, 0.36, 0.33, 1.2)
    box(0, 0, -3.2, 0.7, 0.56, 1.15)
    box(0, -0.04, 1.15, 1.39, 0.68, 3.3)
    box(0, 0.91, -1.5, 0.47, 0.41, 1.58)
  } else {
    box(0, 0, -3.52, 0.39, 0.38, 0.47)
    box(0, 0, -1, 0.76, 0.72, 2.1)
    box(0, 0.99, -0.35, 0.52, 0.35, 1.18)
    box(0, 0.1, 2.66, 0.36, 0.39, 1.65)
    box(0, 0.27, 3.53, 2.16, 0.1, 0.54)
    box(0, 1, 3.8, 0.1, 0.65, 0.45)
  }
  for (const side of [-1, 1]) {
    if (bomber) {
      const sweep = jet ? 6 : 1.55
      for (let x = 2; x < 15; x += 2) {
        const t = (x - 1) / 14
        const depth = (6.9 - 4.9 * t) / 2
        box(x * side, 0.275, -4 + sweep * t + depth, 1, 0.275, depth)
      }
      for (const x of [4.1, 8.4]) box(x * side, -0.33, -3.4 + (sweep * x) / 15, 0.81, 0.81, 2.12)
      box(4.6 * side, 2.15, 9.86, 0.15, 1.9, 1.45)
    } else if (jet) {
      for (let x = 1.25; x < 5.75; x++) {
        const front = -3.48 + 0.87 * x
        const back = 2.65 - 0.095 * x
        box(side * x, 0.115 - 0.021 * x, (front + back) / 2, 0.5, 0.11, (back - front) / 2)
      }
      box(side * 1.82, -0.04, 4, 0.72, 0.1, 0.91)
      box(side * 3.04, -0.12, 4.35, 0.51, 0.1, 0.41)
      box(side * 1.59, 1.33, 3.03, 0.22, 1.06, 0.92)
    } else {
      for (const x of [1.57, 3.27, 4.97])
        box(side * x, 0.077 * x - 0.16, -0.27 + x * 0.032, 0.85, 0.16, 1.38 - 0.112 * x)
    }
  }
  return parts
}

const fighters = [airframe(false, false), airframe(true, false)]
const bombers = [airframe(false, true), airframe(true, true)]
const axes = Array.from({ length: 15 }, () => new Vector3())
const delta = new Vector3(),
  motion = new Vector3()
const left = new Vector3(),
  right = new Vector3(),
  offset = new Vector3()

function radius(axis, i, half) {
  return (
    Math.abs(axis.dot(axes[i])) * half.x +
    Math.abs(axis.dot(axes[i + 1])) * half.y +
    Math.abs(axis.dot(axes[i + 2])) * half.z
  )
}

// Sweep two oriented boxes through one physics tick. All separating axes
// must overlap at the same instant, even when thin wings cross between ticks.
function contactTime(a, b, limit) {
  let enter = 0,
    exit = limit
  for (const axis of axes) {
    const span = radius(axis, 0, a.half) + radius(axis, 3, b.half)
    const gap = delta.dot(axis)
    const speed = motion.dot(axis)
    if (Math.abs(speed) < 1e-10) {
      if (Math.abs(gap) > span + 1e-9) return Infinity
      continue
    }
    const t = -gap / speed
    const width = span / Math.abs(speed)
    enter = Math.max(enter, t - width)
    exit = Math.min(exit, t + width)
    if (enter > exit) return Infinity
  }
  return enter
}

function closest(point, center, half, start) {
  offset.subVectors(point, center)
  point.copy(center)
  for (let i = 0; i < 3; i++) {
    const axis = axes[start + i]
    const size = half.getComponent(i)
    point.addScaledVector(axis, Math.max(-size, Math.min(size, offset.dot(axis))))
  }
}

function sweep(a, b) {
  for (let i = 0; i < 6; i++) {
    const q = (i < 3 ? a : b).plane.mesh.quaternion
    axes[i]
      .set(0, 0, 0)
      .setComponent(i % 3, 1)
      .applyQuaternion(q)
  }
  for (let i = 0; i < 9; i++) axes[i + 6].crossVectors(axes[Math.floor(i / 3)], axes[3 + (i % 3)])
  motion.subVectors(b.move, a.move)
  const travel = motion.length()
  let time = Infinity,
    point
  for (const part of a.parts) {
    left.copy(part.center).applyQuaternion(a.plane.mesh.quaternion).add(a.start)
    for (const other of b.parts) {
      right.copy(other.center).applyQuaternion(b.plane.mesh.quaternion).add(b.start)
      delta.subVectors(right, left)
      if (delta.lengthSq() > (part.radius + other.radius + travel) ** 2) continue
      const t = contactTime(part, other, Math.min(1, time))
      if (t >= time) continue
      time = t
      // Project the midpoint onto each surface, in the frame moving with A.
      right.addScaledVector(motion, t)
      point ??= new Vector3()
      point.lerpVectors(left, right, 0.5)
      for (let i = 0; i < 4; i++) {
        closest(point, left, part.half, 0)
        closest(point, right, other.half, 3)
      }
      point.addScaledVector(a.move, t)
    }
  }
  if (point) return { a: a.plane, b: b.plane, time, point }
}

export class AircraftContacts {
  entries = []
  hits = []
  count = 0

  track(plane) {
    if (!plane.health || plane.waiting) return
    const entry = (this.entries[this.count++] ??= { start: new Vector3(), move: new Vector3() })
    entry.plane = plane
    entry.start.copy(plane.position)
    entry.radius = plane.spec.bomber ? 16 : 7
    entry.parts = (plane.spec.bomber ? bombers : fighters)[Number(!!plane.definition.modern)]
  }

  detect() {
    this.hits.length = 0
    for (let i = 0; i < this.count; i++) {
      const a = this.entries[i]
      if (!a.plane.health) continue
      a.move.subVectors(a.plane.position, a.start)
      a.reach = a.radius + a.move.length()
      for (let j = 0; j < i; j++) {
        const b = this.entries[j]
        if (!b.plane.health || a.start.distanceToSquared(b.start) > (a.reach + b.reach) ** 2) continue
        const hit = sweep(a, b)
        if (hit) this.hits.push(hit)
      }
    }
    this.count = 0
    if (this.hits.length > 1) this.hits.sort((a, b) => a.time - b.time)
    return this.hits
  }
}
