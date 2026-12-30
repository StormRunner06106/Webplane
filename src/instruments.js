import { Fittings } from './hardware.js'
import * as THREE from 'three'

// A live panel mounted below the glareshield, in pilot-eye coordinates.
export function instruments() {
  const panel = new THREE.Group()
  const dashboard = new THREE.Group()
  panel.add(dashboard)
  const graphite = 0x303a40,
    edge = 0x646d6f,
    black = 0x13191c,
    steel = 0x9da4a1
  const frameParts = new Fittings()
  const deck = new Fittings()
  const box = (x, y, z, w, h, depth, material) =>
    deck.add(new THREE.BoxGeometry(w, h, depth), material, x, y, z)
  const frame = new THREE.CatmullRomCurve3(
    [
      [-0.54, -0.48, -0.62],
      [-0.48, 0.08, -0.73],
      [-0.34, 0.32, -0.75],
      [0, 0.4, -0.77],
      [0.34, 0.32, -0.75],
      [0.48, 0.08, -0.73],
      [0.54, -0.48, -0.62],
    ].map((v) => new THREE.Vector3(...v))
  )
  // Padded coaming, rubber channel, inner lip and flush fasteners.
  for (const [radius, depth, color] of [
    [0.022, 0, graphite],
    [0.015, 0.012, black],
    [0.006, 0.023, edge],
  ])
    frameParts.add(new THREE.TubeGeometry(frame, 64, radius, 8, false), color, 0, 0, depth)
  for (let i = 1; i < 28; i++) {
    const p = frame.getPointAt(i / 28)
    frameParts.rod([p.x, p.y, p.z + 0.026], [p.x, p.y, p.z + 0.03], 0.0038, steel, 6)
  }
  panel.add(frameParts.mesh())
  for (const side of [-1, 1]) {
    box(0.56 * side, -0.54, -0.56, 0.29, 0.28, 0.4, graphite)
    box(0.56 * side, -0.398, -0.56, 0.285, 0.014, 0.39, black)
    box(0.558 * side, -0.389, -0.59, 0.24, 0.009, 0.26, graphite)
    // Rows of capped circuit breakers and guarded switches.
    for (let i = 0; i < 4; i++) {
      const x = side * (0.47 + i * 0.051)
      deck.rod([x, -0.387, -0.68], [x, -0.366, -0.68], 0.018, black)
      deck.rod([x, -0.366, -0.68], [x, -0.363, -0.68], 0.013, i === 2 ? 0xb0442b : steel)
      if (side === 1 || i > 1) {
        for (const z of [-0.611, -0.545]) {
          deck.rod([x, -0.388, z], [x, -0.379, z], 0.013, edge)
          deck.rod([x, -0.38, z], [x, -0.345, z + 0.012], 0.005, steel)
          deck.rod([x, -0.353, z + 0.009], [x, -0.341, z + 0.013], 0.008, i === 3 ? 0xfbaf3b : black)
        }
      }
    }
    // Inclined instrument hood and tubular lip stop short of the center sight.
    deck.add(
      new THREE.BoxGeometry(0.33, 0.042, 0.197).rotateZ(-side * 0.18),
      black,
      side * 0.398,
      -0.349,
      -0.795
    )
    deck.rod([side * 0.235, -0.321, -0.698], [side * 0.56, -0.38, -0.698], 0.012, graphite)
    for (const x of [0.237, 0.414]) {
      deck.rod([side * x, -0.32, -0.717], [side * x, -0.32, -0.689], 0.022, black)
      deck.rod([side * x, -0.32, -0.691], [side * x, -0.32, -0.685], 0.015, edge)
    }
    // Reflector sight brackets and adjustment knobs.
    deck.rod([side * 0.131, -0.31, -0.795], [side * 0.169, -0.215, -0.857], 0.009, graphite)
    deck.rod([side * 0.132, -0.285, -0.805], [side * 0.161, -0.285, -0.805], 0.022, edge)
    deck.rod([side * 0.14, -0.285, -0.805], [side * 0.157, -0.285, -0.805], 0.024, black)
  }
  box(0, -0.927, -0.82, 1.12, 1.16, 0.19, graphite)
  box(0, -0.355, -0.807, 0.83, 0.058, 0.195, black)
  box(0, -0.323, -0.804, 0.47, 0.045, 0.221, black)
  box(0, -0.385, -0.715, 0.836, 0.009, 0.015, edge)
  deck.rod([-0.239, -0.31, -0.693], [0.239, -0.31, -0.693], 0.012, graphite)
  box(0, -0.298, -0.823, 0.26, 0.028, 0.1, graphite)
  box(0, -0.282, -0.818, 0.218, 0.005, 0.058, 0x213332)
  box(-0.499, -0.385, -0.55, 0.065, 0.008, 0.158, black)
  dashboard.add(deck.mesh())

  const sight = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.312),
    new THREE.MeshBasicMaterial({
      color: 0x8adec2,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
    })
  )
  sight.position.set(0, -0.077, -0.89)
  sight.rotation.x = -0.22
  dashboard.add(sight)
  const grip = new Fittings()
  grip.rod([0, 0, 0], [0, 0.094, 0], 0.012, edge)
  grip.rod([-0.045, 0.101, 0], [0.045, 0.101, 0], 0.023, black)
  grip.rod([-0.049, 0.101, 0], [-0.038, 0.101, 0], 0.02, 0xd95229)
  const throttle = grip.mesh()
  throttle.position.set(-0.5, -0.402, -0.538)
  dashboard.add(throttle)
  const column = new Fittings()
  column.rod([0, 0, 0], [0, 0.098, -0.015], 0.016, edge)
  column.rod([0, 0.095, -0.015], [0, 0.145, -0.03], 0.024, black)
  column.add(new THREE.SphereGeometry(0.025, 12, 8), graphite, 0, 0.145, -0.03)
  column.rod([0.009, 0.153, -0.015], [0.009, 0.158, -0.007], 0.007, 0xc43d21)
  const stick = column.mesh()
  stick.position.set(0, -0.565, -0.478)
  dashboard.add(stick)

  let last = ''
  // Camera math and framing tests also run without a DOM.
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 256
    const ctx = canvas.getContext('2d')
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    const display = new THREE.Mesh(
      new THREE.PlaneGeometry(0.82, 0.215),
      new THREE.MeshBasicMaterial({ map: texture })
    )
    display.position.set(0, -0.492, -0.712)
    dashboard.add(display)
    const up = new THREE.Vector3()
    const inverse = new THREE.Quaternion()
    panel.draw = (plane) => {
      throttle.rotation.x = 0.68 - (1.27 * plane.throttle) / plane.topSpeed
      stick.rotation.z = -0.51 * plane.turn - 0.14 * plane.strafe
      stick.rotation.x = 0.32 * plane.pitch
      up.set(0, 1, 0).applyQuaternion(inverse.copy(plane.mesh.quaternion).invert())
      const roll = Math.round(Math.atan2(up.x, up.y) * 100) / 100
      const pitch = Math.round(Math.asin(THREE.MathUtils.clamp(-up.z, -1, 1)) * 100) / 100
      const speed = Math.round(plane.speed)
      const altitude = Math.round(plane.position.y)
      const jet = !!plane.definition.modern
      const key = [jet, speed, altitude, roll, pitch, plane.healthPercent, plane.gear.visible].join()
      if (last === key) return
      last = key
      const ink = jet ? '#7effd5' : '#f7efe0'
      const amber = '#ffbe49'
      const circle = (x, y, r, color) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, y, r, 0, 2 * Math.PI)
        ctx.fill()
      }
      const text = (s, x, y, size, color = ink) => {
        ctx.font = 'bold ' + size + 'px monospace'
        ctx.textAlign = 'center'
        ctx.fillStyle = color
        ctx.fillText(s, x, y)
      }
      const face = ctx.createLinearGradient(0, 0, 0, 256)
      face.addColorStop(0, '#0a1013')
      face.addColorStop(0.23, '#273034')
      face.addColorStop(1, '#13181b')
      ctx.fillStyle = face
      ctx.fillRect(0, 0, 1024, 256)
      for (const x of [18, 1006])
        for (const y of [17, 234]) {
          circle(x, y, 9, '#657886')
          ctx.fillStyle = '#202e38'
          ctx.fillRect(x - 5, y - 2, 10, 4)
        }
      function bezel(x) {
        circle(x, 119, 114, '#090c0d')
        const rim = ctx.createLinearGradient(x - 80, 0, x + 80, 224)
        rim.addColorStop(0, '#929c9d')
        rim.addColorStop(0.35, '#414749')
        rim.addColorStop(0.66, '#161818')
        rim.addColorStop(1, '#646a6b')
        circle(x, 119, 110, rim)
        circle(x, 119, 102, '#0a141d')
      }
      function gauge(x, value, name, max) {
        if (jet) {
          ctx.fillStyle = '#080d0f'
          ctx.fillRect(x - 108, 19, 216, 204)
          for (const end of [-1, 1])
            for (let i = 0; i < 5; i++) {
              ctx.fillStyle = '#566165'
              ctx.fillRect(x - 92 + 42 * i, end < 0 ? 10 : 222, 16, 9)
            }
          ctx.fillStyle = '#566165'
          ctx.fillRect(x - 101, 26, 202, 190)
          ctx.fillStyle = '#041e24'
          ctx.fillRect(x - 95, 32, 190, 178)
          text(name, x, 79, 26)
          text(value, x, 151, 64)
          for (let i = 0; i < 15; i++) {
            ctx.fillStyle = i < (value / max) * 15 ? ink : '#204748'
            ctx.fillRect(x - 81 + i * 11, 174, 8, 14)
          }
          return
        }
        bezel(x)
        ctx.save()
        ctx.translate(x, 119)
        ctx.rotate(-2.36)
        for (let i = 0; i <= 24; i++) {
          ctx.fillStyle = ink
          ctx.fillRect(-2, -94, 4, i % 4 ? 10 : 19)
          ctx.rotate(Math.PI / 16)
        }
        ctx.restore()
        ctx.save()
        ctx.translate(x, 119)
        ctx.rotate(-2.36 + Math.min(1, value / max) * 4.72)
        ctx.fillStyle = amber
        ctx.fillRect(-4, -78, 8, 91)
        ctx.restore()
        circle(x, 119, 10, amber)
        text(value, x, 173, 35)
        text(name, x, 200, 19)
      }
      gauge(276, speed, 'M/S', 150)
      gauge(748, altitude, 'ALT M', plane.definition.flight.ceiling)
      bezel(512)
      ctx.save()
      circle(512, 119, 101, '#152531')
      ctx.clip()
      ctx.translate(512, 119)
      ctx.rotate(-roll)
      ctx.translate(0, pitch * 88)
      ctx.fillStyle = '#327fb0'
      ctx.fillRect(-300, -300, 600, 300)
      ctx.fillStyle = '#9e6343'
      ctx.fillRect(-300, 0, 600, 300)
      ctx.fillStyle = 'white'
      ctx.fillRect(-140, -2, 280, 4)
      for (let i = -4; i <= 4; i++) ctx.fillRect(-19, 18 * i - 1, 38, 2)
      ctx.restore()
      ctx.fillStyle = amber
      for (const x of [443, 534]) ctx.fillRect(x, 115, 47, 9)
      circle(512, 119, 7, amber)
      text('GEAR', 99, 81, 25)
      text('HULL', 925, 81, 25)
      for (let i = -1; i <= 1; i++)
        circle(99 + i * 31, 121, 11, plane.gear.visible ? '#77f6b6' : '#4c6168')
      ctx.fillStyle = '#4c6168'
      ctx.fillRect(875, 106, 100, 16)
      ctx.fillStyle = plane.healthColor
      ctx.fillRect(875, 106, plane.healthPercent, 16)
      text(plane.healthPercent + '%', 925, 163, 32, plane.healthColor)
      const sheen = ctx.createLinearGradient(0, 20, 0, 158)
      sheen.addColorStop(0, 'rgba(167,214,235,.12)')
      sheen.addColorStop(1, 'rgba(148,191,203,0)')
      ctx.fillStyle = sheen
      ctx.fillRect(0, 0, 1024, 170)
      texture.needsUpdate = true
    }
  }
  panel.resize = (aspect) => {
    // Keep the console in front of the upper fuselage and above the touch controls.
    panel.scale.x = Math.min(1, aspect * 1.05)
    dashboard.scale.setScalar(0.59)
    dashboard.scale.y *= 0.61 + 0.39 * THREE.MathUtils.smoothstep(aspect, 0.5, 1.1)
  }
  return panel
}
