import './style.css'
import * as THREE from 'three'
import { makeWorld } from './world.js'
import { elem, redraw } from './hud.js'
import { makeVapor } from './effects.js'
import { engine, report, toggleAudio, unlockAudio } from './audio.js'
import { Mission } from './mission.js'
import { FlightCamera } from './camera.js'
import { Controls } from './controls.js'
import { Pilot } from './pilot.js'

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas: elem('view'), antialias: true, alpha: false })
  } catch (error) {
    elem('game').innerHTML =
      '<div id="overlay"><section><h1>Skystrike</h1>Open this game in a browser with WebGL 2 and hardware acceleration enabled.</section></div>'
    throw error
  }
}

class Game {
  renderer = createRenderer()
  scene = new THREE.Scene()
  world = makeWorld(this.scene)
  mission = new Mission(this.scene, (id) => new Pilot(id), report)
  camera = new FlightCamera(this.mission.player)
  controls = new Controls(this)
  vapor = makeVapor(this.scene, this.mission.player)
  propeller = this.mission.player.mesh.getObjectByName('propeller')
  mode = 'ready'
  time = 0

  constructor() {
    elem('pause').onclick = () => this.pause()
    elem('audio').onclick = () => this.sound()
    elem('resume').onclick = () => this.resume()
    elem('restart').onclick = () => this.reset()
    window.addEventListener('resize', () => this.resize())
    this.resize()
    this.last = performance.now()
    this.renderer.setAnimationLoop((now) => this.frame(now))
  }

  get active() {
    return this.mode === 'flying' || this.mode === 'ready'
  }

  resize() {
    this.renderer.setPixelRatio(
      Math.min(1.6, devicePixelRatio, Math.sqrt(2400000 / innerWidth / innerHeight))
    )
    this.renderer.setSize(innerWidth, innerHeight, false)
    this.camera.resize(innerWidth / innerHeight)
    this.mission.aspect = this.camera.aspect
    if (this.mode === 'ready') {
      for (const e of this.mission.enemies)
        e.form(this.mission.player, this.camera.aspect, this.mission.ground, true)
    }
    this.draw()
  }

  begin() {
    if (this.mode === 'ready') {
      this.mode = 'flying'
      unlockAudio()
    }
  }

  reset() {
    this.controls.clear()
    this.mission.reset()
    this.mode = 'ready'
    this.time = 0
    elem('overlay').hidden = true
    engine(0)
    this.draw()
  }

  pause() {
    if (this.mode === 'paused') this.resume()
    else if (this.active) this.dialog(false)
  }

  dialog(dead) {
    this.beforePause = this.mode
    this.mode = dead ? 'lost' : 'paused'
    this.controls.clear()
    engine(0)
    elem('overlay').hidden = false
    elem('title').textContent = dead ? 'Flight over' : 'Flight paused'
    elem('result').textContent = 'Wave ' + this.mission.wave + '   ·   ' + this.mission.score + ' points'
    elem('resume').textContent = dead ? 'Fly again' : 'Resume flight'
    elem('restart').hidden = dead
    elem('resume').focus({ preventScroll: true })
  }

  resume() {
    if (this.mode === 'lost') this.reset()
    else if (this.mode === 'paused') {
      elem('overlay').hidden = true
      this.mode = this.beforePause
      unlockAudio()
    }
  }

  sound() {
    const enabled = toggleAudio()
    elem('audio').classList.toggle('muted', !enabled)
    elem('audio').setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound')
  }

  frame(now) {
    const dt = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.1)
    this.last = now
    if (!this.active) return
    this.time += dt
    if (this.mode === 'flying') {
      this.mission.update(dt, this.controls.sample())
      if (!this.mission.player.health) this.dialog(true)
      else engine(this.mission.player.speed)
    }
    this.draw()
  }

  draw() {
    const { player, shake } = this.mission
    const p = player.position
    if (this.mode === 'ready') {
      player.bank = 0.043 * Math.sin(this.time * 1.24)
      player.sync(0.052 + 0.009 * Math.sin(this.time * 1.9))
    }
    this.propeller.rotation.z = this.time * 37
    this.camera.follow(this.controls.side, this.time, shake)
    this.vapor(this.time)
    this.world(-p.z, p.x, p.y)
    redraw(this.mission, this.camera, this.time)
    this.renderer.render(this.scene, this.camera)
  }
}

new Game()
