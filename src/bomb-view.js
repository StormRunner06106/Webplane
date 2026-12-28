import { PerspectiveCamera, Vector3 } from 'three'

// A short downward view keeps the strike visible under the aircraft.
// Use a scissored second pass in the existing WebGL context.
export class BombView {
  camera = new PerspectiveCamera(59, 1, 0.5, 1400)
  heading = new Vector3()

  constructor(frame) {
    this.frame = frame
  }

  render(renderer, scene, mission) {
    const bomb = mission.combat.lastBomb
    this.frame.hidden = !bomb
    if (!bomb) return
    const { camera, heading } = this
    const { left, bottom, width, height } = this.frame.getBoundingClientRect()
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    heading.copy(bomb.velocity).setY(0)
    if (heading.lengthSq() < 0.001) heading.set(0, 0, -1)
    heading.normalize()
    camera.position.copy(bomb.position).addScaledVector(heading, -22)
    camera.position.y += 56
    camera.up.copy(heading)
    camera.lookAt(bomb.position)
    const label = bomb.ttl > 0 ? 'Bomb cam' : 'Impact'
    if (this.frame.textContent !== label) this.frame.textContent = label
    const aircraft = mission.player.mesh
    const visible = aircraft.visible
    aircraft.visible = false
    renderer.setScissorTest(true)
    renderer.setScissor(left, innerHeight - bottom, width, height)
    renderer.setViewport(left, innerHeight - bottom, width, height)
    renderer.render(scene, camera)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, innerWidth, innerHeight)
    aircraft.visible = visible
  }
}
