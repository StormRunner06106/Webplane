import './style.css'
import './selection.css'
import './escort.css'
import './multiplayer.css'
import { Multiplayer } from './multiplayer.js'
import * as THREE from 'three'
import { Valley } from './world.js'
import { MissionLink } from './link.js'
import { elem, redraw, setupHud } from './hud.js'
import { makeVapor } from './effects.js'
import { makeRoundBatches } from './combat.js'
import { engine, report, toggleAudio, unlockAudio } from './audio.js'
import { Mission } from './mission.js'
import { FlightCamera } from './camera.js'
import { BombView } from './bomb-view.js'
import { Controls } from './controls.js'
import { Pilot } from './pilot.js'
import { makePlane } from './aircraft.js'
import { fighterBatches } from './formation.js'
import { prepareWeb } from './web.js'

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({
      canvas: elem('view'),
      powerPreference: 'high-performance',
      antialias: true,
      alpha: true,
    })
  } catch (error) {
    elem('game').innerHTML =
      '<div id="overlay"><section><h1>Skystrike</h1>Open this game in a browser with WebGL 2 and hardware acceleration enabled.</section></div>'
    throw error
  }
}

// Draw the actual aircraft into the two selection buttons once, sharing
// the game's WebGL context. No mission, pilots or flight clock run here.
function previewAircraft(renderer, definition) {
  const scene = new THREE.Scene()
  const sun = new THREE.DirectionalLight(0xfff5e1, 2.65)
  sun.position.set(-3, 6, -4)
  scene.add(sun, new THREE.HemisphereLight(0xeaf7ff, 0xb5c7de, 1.75))
  const camera = new THREE.OrthographicCamera(-7.8, 7.8, 4.2, -4.2, 0.1, 60)
  camera.position.set(-14, 10, -10)
  camera.lookAt(0, 0, 0)
  for (const modern of [false, true]) {
    const canvas = elem(modern ? 'jet-preview' : 'prop-preview')
    const model = makePlane(false, modern ? definition.jet.paint : definition.player.paint, modern)
    model.rotation.z = 0.14
    if (modern) {
      model.position.y = -0.65
      model.scale.setScalar(0.96)
    } else {
      // The propeller is stationary on the selection screen.
      const prop = model.getObjectByName('propeller')
      prop.clear()
      const blade = new THREE.BoxGeometry(0.23, 1.42, 0.08).translate(0, 1.02, 0)
      const paint = new THREE.MeshPhongMaterial({ color: 0x192330 })
      for (let i = 0; i < 3; i++) {
        const mesh = new THREE.Mesh(blade, paint)
        mesh.rotation.z = (i * Math.PI * 2) / 3 + 0.22
        prop.add(mesh)
      }
    }
    scene.add(model)
    renderer.setSize(canvas.width, canvas.height, false)
    renderer.render(scene, camera)
    canvas.getContext('2d').drawImage(renderer.domElement, 0, 0)
    model.removeFromParent()
  }
}

class Game {
  renderer = createRenderer()
  scene = new THREE.Scene()
  mode = 'select'
  aircraft = new THREE.Group()
  bombView = new BombView(elem('bomb-feed'))
  time = 0

  constructor(definition, link) {
    this.link = link
    this.definition = definition
    previewAircraft(this.renderer, definition)
    this.world = new Valley(this.scene, definition.world)
    this.scene.add(this.aircraft)
    this.controls = new Controls(this)
    this.vapor = makeVapor(this.aircraft)
    const batches = makeRoundBatches(this.aircraft)
    const fighters = fighterBatches(this.aircraft)
    this.scene.onBeforeRender = (renderer, scene, camera) => {
      const frustum = this.world.cull(camera)
      if (!this.aircraft.visible) return
      batches(this.mission.combat, camera, frustum)
      fighters.prepare(renderer, this.mission, camera, frustum)
    }
    this.scene.onAfterRender = fighters.restore
    elem('pause').onclick = () => this.pause()
    elem('camera').onclick = () => this.switchCamera()
    elem('audio').onclick = () => this.sound()
    elem('resume').onclick = () => this.resume()
    elem('restart').onclick = () => this.select()
    const mode = new URLSearchParams(location.search).get('mode')
    this.online = new Multiplayer(this)
    this.configureForces()
    this.chooseMode(['test', 'waves', 'multi'].includes(mode) ? mode : 'single')
    for (const id of ['single', 'waves', 'multi']) elem(id).onclick = () => this.chooseMode(id)
    elem('test-flight').onclick = () => this.chooseTest(!this.testFlight)
    elem('classic').onclick = () => this.start(false)
    elem('modern').onclick = () => this.start(true)
    elem('land').onclick = () => {
      if (this.active) this.land()
    }
    window.addEventListener('resize', () => this.resize())
    this.select()
    this.last = performance.now()
    this.renderer.setAnimationLoop((now) => this.frame(now))
  }

  get active() {
    return this.mode === 'flying' || this.mode === 'ready' || (this.mode === 'online' && this.online.playing)
  }

  land() {
    if (this.mode === 'online') this.online.assist = true
    else this.mission.assistLanding()
  }

  resize() {
    this.renderer.setPixelRatio(
      Math.min(1.6, devicePixelRatio, Math.sqrt(2400000 / innerWidth / innerHeight))
    )
    this.renderer.setSize(innerWidth, innerHeight, false)
    if (this.mode === 'select') {
      const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.45, 4000)
      camera.position.set(0, 118, 0)
      camera.rotation.x = -0.15
      this.world.stream(0, 0, camera.position.y)
      this.renderer.render(this.scene, camera)
      return
    }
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
      const keys = this.controls.keys
      if (
        this.mission.player.grounded &&
        !keys.has('KeyW') &&
        !keys.has('TouchBoost') &&
        (this.mission.modern || (!keys.has('ShiftLeft') && !keys.has('ShiftRight')))
      )
        return
      this.mode = 'flying'
      unlockAudio()
    }
  }

  select() {
    this.mode = 'select'
    this.controls.clear()
    this.mission?.clear()
    this.aircraft.visible = false
    elem('hud').hidden = elem('targets').hidden = elem('overlay').hidden = elem('warning').hidden = true
    elem('damage').style.opacity = 0
    elem('mist').hidden = true
    elem('versions').hidden = false
    this.resize()
  }

  chooseTest(enabled) {
    this.chooseMode(enabled ? 'test' : this.combatMode || 'waves')
  }

  configureForces() {
    const rules = this.definition.escort
    const show = () => {
      const escorts = Math.max(0, Number(elem('friendly').value) - 2)
      elem('roster').textContent =
        'You fly last · 1 bomber + ' +
        escorts +
        ' escort' +
        (escorts === 1 ? '' : 's') +
        ' · Max ' +
        rules.limit +
        ' per side'
    }
    for (const id of ['friendly', 'enemy']) {
      const field = elem(id)
      field.value = rules[id]
      field.max = rules.limit
      field.oninput = show
      field.onchange = () => {
        field.value = THREE.MathUtils.clamp(
          Math.round(field.valueAsNumber || 0),
          Number(field.min),
          rules.limit
        )
        show()
      }
      for (const button of field.parentElement.querySelectorAll('button'))
        button.onclick = () => {
          field.stepUp(Number(button.dataset.step))
          field.onchange()
        }
    }
    show()
  }

  chooseMode(mode) {
    this.online.show(mode === 'multi')
    this.testFlight = mode === 'test'
    if (!this.testFlight) this.combatMode = mode
    this.single = mode === 'single'
    elem('briefing').hidden = !this.single
    elem('mode-note').hidden = this.single || mode === 'multi'
    elem('mode-note').textContent = this.testFlight
      ? 'Practice takeoffs, combat controls and landings without enemies.'
      : 'Survive successive waves of enemy fighters in the alpine valley.'
    elem('test-flight').setAttribute('aria-checked', String(this.testFlight))
    elem('single').setAttribute('aria-pressed', String(this.single))
    elem('waves').setAttribute('aria-pressed', String(mode === 'waves'))
  }

  start(modern, arena = false) {
    if (this.mode !== 'select') return
    const forces = arena ? {arena:true} : this.single
      ? { friendly: elem('friendly').valueAsNumber, enemy: elem('enemy').valueAsNumber }
      : null
    if (!this.mission) {
      this.mission = new Mission(
        this.aircraft,
        this.definition,
        (id, local) => new Pilot(id, local),
        this.world.floor,
        report,
        modern,
        this.world,
        this.testFlight,
        forces
      )
      this.camera = new FlightCamera(this.mission.player)
    } else {
      this.mission.reset(modern, this.testFlight, forces)
      this.camera.attachPlane(this.mission.player)
    }
    this.input = this.controls.sample()
    this.aircraft.visible = true
    setupHud(this.mission.definition, this.testFlight)
    this.mode = arena ? 'online' : this.single ? 'flying' : 'ready'
    if (this.single || arena) unlockAudio()
    this.time = 0
    elem('versions').hidden = true
    elem('hud').hidden = elem('targets').hidden = false
    this.resize()
    this.link.track(this, true)
  }

  pause() {
    if (this.mode === 'online') return this.online.pause()
    if (this.mode === 'paused') this.resume()
    else if (this.active) this.dialog(false)
  }

  switchCamera() {
    if (!this.active) return
    this.camera.follow(this.controls.side, !this.camera.inside)
    this.draw()
    this.link.track(this, true)
  }

  beginCrash() {
    this.mode = 'exploding'
    this.controls.clear()
    this.input = this.controls.sample()
    engine(0)
    this.camera.follow(0, false)
    // Show only the wreck and the valley while combat is stopped.
    this.scene.add(this.mission.wreckage)
    this.aircraft.visible = false
    elem('hud').hidden = elem('targets').hidden = elem('warning').hidden = true
    elem('mist').hidden = true
    elem('damage').style.opacity = 0
  }

  dialog(finished) {
    const result = this.mission.escort?.result
    this.beforePause = this.mode
    this.mode = !finished ? 'paused' : result?.won ? 'won' : 'lost'
    this.controls.clear()
    this.input = this.controls.sample()
    engine(0)
    this.link.track(this, true)
    elem('overlay').hidden = false
    elem('title').textContent = result
      ? result.won
        ? 'Mission complete'
        : 'Mission failed'
      : finished
        ? 'Flight over'
        : 'Flight paused'
    const cause = this.mission.crash ? this.mission.crashDescription + ' · ' : ''
    elem('result').textContent = this.mission.escort
      ? (result?.reason || this.mission.crashDescription || 'Bomber escort') +
        ' · ' +
        this.mission.escort.hits +
        ' runway hits · ' +
        this.mission.kills +
        ' kills'
      : cause +
        (this.testFlight
          ? 'Test flight'
          : 'Wave ' + this.mission.wave + '   ·   ' + this.mission.score + ' points')
    elem('resume').textContent = finished ? 'Fly again' : 'Resume flight'
    elem('restart').hidden = finished
    elem('resume').focus({ preventScroll: true })
  }

  resume() {
    if (this.mode === 'lost' || this.mode === 'won') this.select()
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
    if (this.mode === 'online') {
      this.online.tick(dt)
      return
    }
    if (this.mode === 'outcome') {
      this.mission.escort.aftermath(dt)
      this.draw()
      if (this.mission.escort.result.time >= 2.4) this.dialog(true)
      return
    }
    if (this.mode === 'exploding') {
      const { wreckage } = this.mission
      wreckage.advance(dt)
      this.draw()
      if (wreckage.time >= 1.65) this.dialog(true)
      return
    }
    if (!this.active) {
      this.link.track(this)
      return
    }
    this.time += dt
    if (this.mode === 'flying') {
      this.input = this.controls.sample()
      this.mission.update(dt, this.input)
      if (!this.mission.player.health) this.beginCrash()
      else if (this.mission.escort?.result) {
        this.mode = 'outcome'
        this.controls.clear()
        engine(0)
        this.camera.follow(0, false)
        elem('hud').hidden = elem('targets').hidden = elem('warning').hidden = elem('mist').hidden = true
        elem('damage').style.opacity = 0
      } else engine(this.mission.player.speed, this.mission.modern)
    }
    this.draw()
    this.link.track(this)
  }

  draw() {
    const escort = this.mission.escort
    const wreck = this.mission.wreckage || escort?.debris
    if (wreck) {
      const point = wreck.focus
      this.world.stream(-point.z, point.x, point.y)
      this.camera.watchImpact(wreck)
      this.renderer.render(this.scene, this.camera)
      return
    }
    if (escort?.result) {
      const { point, time } = escort.result
      this.world.stream(-point.z, point.x, point.y)
      const back = 105 + time * 16
      this.camera.position.set(point.x + back * 0.45, point.y + back * 0.56, point.z + back)
      this.camera.lookAt(point)
      this.renderer.render(this.scene, this.camera)
      return
    }
    const { player } = this.mission
    const p = player.position
    if (this.mode === 'ready' && !player.grounded) {
      player.bank = 0.043 * Math.sin(this.time * 1.24)
      player.sync(0.052 + 0.009 * Math.sin(this.time * 1.9))
    }
    player.animateEngine(this.time)
    if (escort) for (const ally of escort.friends) ally.animateEngine(this.time)
    for (const enemy of this.mission.enemies) enemy.animateEngine(this.time)
    this.camera.follow(this.controls.side)
    this.vapor(this.time, player)
    this.world.stream(-p.z, p.x, p.y)
    elem('mist').hidden = !this.world.mist
    elem('mist').style.opacity = this.world.mist
    redraw(this.mission, this.camera, this.time)
    this.renderer.render(this.scene, this.camera)
    this.bombView.render(this.renderer, this.scene, this.mission)
  }
}

function launch() {
  new MissionLink((definition, link) => new Game(definition, link))
}

if (import.meta.env.MODE === 'web') prepareWeb(__AIRCRAFT_URL__, __DETAIL_VERSION__).then(launch)
else launch()
