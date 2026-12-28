import * as THREE from 'three'

// A live panel mounted below the glareshield, in pilot-eye coordinates.
export function instruments() {
  const panel = new THREE.Group()
  const dashboard = new THREE.Group()
  panel.add(dashboard)
  const graphite = new THREE.MeshPhongMaterial({ color: 0x263847, flatShading: true })
  const edge = new THREE.MeshPhongMaterial({ color: 0x526877, flatShading: true })
  const black = new THREE.MeshPhongMaterial({ color: 0x101920 })
  const box = (x, y, z, w, h, depth, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), material)
    mesh.position.set(x, y, z)
    dashboard.add(mesh)
  }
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
  panel.add(new THREE.Mesh(new THREE.TubeGeometry(frame, 32, 0.023, 8, false), graphite))
  for (const side of [-1, 1]) {
    box(0.56 * side, -0.54, -0.56, 0.28, 0.27, 0.38, graphite)
    box(0.56 * side, -0.4, -0.56, 0.28, 0.022, 0.4, edge)
    for (let i = 0; i < 6; i++) box(side * (0.47 + i * 0.025), -0.387, -0.56, 0.013, 0.005, 0.25, black)
  }
  box(0, -0.92, -0.82, 1.13, 1.16, 0.19, graphite)
  box(0, -0.35, -0.79, 1.14, 0.034, 0.21, black)
  box(0, -0.377, -0.715, 1.095, 0.011, 0.018, edge)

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
      up.set(0, 1, 0).applyQuaternion(inverse.copy(plane.mesh.quaternion).invert())
      const roll = Math.round(Math.atan2(up.x, up.y) * 100) / 100
      const pitch = Math.round(Math.asin(THREE.MathUtils.clamp(-up.z, -1, 1)) * 100) / 100
      const speed = Math.round(plane.speed)
      const altitude = Math.round(plane.position.y)
      const jet = !!plane.definition.modern
      const key = [jet, speed, altitude, roll, pitch, plane.health, plane.gear.visible].join()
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
      ctx.fillStyle = '#1b2834'
      ctx.fillRect(0, 0, 1024, 256)
      for (const x of [18, 1006])
        for (const y of [17, 234]) {
          circle(x, y, 9, '#657886')
          ctx.fillStyle = '#202e38'
          ctx.fillRect(x - 5, y - 2, 10, 4)
        }
      function gauge(x, value, name, max) {
        if (jet) {
          ctx.fillStyle = '#46616b'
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
        circle(x, 119, 108, '#82919b')
        circle(x, 119, 102, '#0a141d')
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
      gauge(748, altitude, 'ALT M', 1000)
      circle(512, 119, 108, '#8597a3')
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
      for (let i = -1; i <= 1; i++) {
        circle(99 + i * 31, 121, 11, plane.gear.visible ? '#77f6b6' : '#4c6168')
        circle(
          925 + i * 31,
          121,
          11,
          i + 1 >= plane.health
            ? '#4c6168'
            : plane.health === 1
              ? '#ff4127'
              : plane.health === 2
                ? amber
                : '#77f6b6'
        )
      }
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
