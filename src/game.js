import './style.css'
import * as THREE from 'three'
import { makeWorld, river, terrain } from './world'
import { makePlane } from './aircraft'
import { elem, redraw } from './hud'
import { makeEffects, makeVapor } from './effects'
import { engine, report, toggleAudio, unlockAudio } from './audio'

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas: elem('view'), antialias: true, alpha: false })
  } catch (error) {
    elem('game').innerHTML =
      '<div id="overlay"><section><h1>Skystrike</h1>Open this game in a browser with WebGL 2 and hardware acceleration enabled.</section></div>'
    throw error
  }
}
const renderer = createRenderer()
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(54, 1, 0.3, 4000)
const world = makeWorld(scene)
const hero = makePlane()
scene.add(hero)
const state = {
  player: hero.position,
  speed: 68,
  heading: 0,
  enemies: [],
  wave: 1,
  kills: 0,
  quota: 5,
  score: 0,
  lives: 3,
}
const { player, enemies } = state
const h = 66
const effects = makeEffects(scene)
const vapor = makeVapor(scene, hero)
const layout = [
  [-41, -3, 85],
  [29, -8, 68],
  [4, 9, 147],
  [74, 4, 141],
  [-86, 10, 191],
]
let distance = 15,
  trigger = false
function resize() {
  const aspect = innerWidth / innerHeight
  renderer.setPixelRatio(Math.min(1.6, devicePixelRatio, Math.sqrt(2400000 / innerWidth / innerHeight)))
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = aspect
  distance = Math.max(16.25, 14.4 / aspect)
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', () => {
  resize()
  if (mode === 'paused' || mode === 'lost') {
    view()
    renderer.render(scene, camera)
  }
})
resize()

const { sin, cos, exp, abs, min, max, atan2, PI } = Math
const { clamp, damp } = THREE.MathUtils
const keys = new Set()
const stick = { x: 0, y: 0 }
const axis = (a, b) => Number(keys.has(a) || keys.has(b))
const turnInput = () => clamp(axis('ArrowRight', 'KeyD') - axis('ArrowLeft', 'KeyA') + stick.x, -1, 1)
const pitchInput = () => clamp(axis('ArrowUp', 'KeyW') - axis('ArrowDown', 'KeyS') + stick.y, -1, 1)
let mode = 'ready',
  beforePause,
  time,
  flight,
  nextShot,
  warning,
  attack,
  nextWave,
  nextSpawn
let vx, vy, throttle, hitTime, aim, shake, enemyIndex
const origin = new THREE.Vector3(),
  direction = new THREE.Vector3(),
  dest = new THREE.Vector3()

function announce(text, seconds = 1.4) {
  elem('message').textContent = text
  elem('message').style.opacity = 1
  warning = time + seconds
}
function spawn(slot, initial = false) {
  const id = enemyIndex++
  const [x, y, d] = layout[slot]
  const mesh = makePlane(true)
  mesh.position.set(x * min(1, camera.aspect * 1.005), h + y, player.z - d - (initial ? 0 : 120))
  const e = { mesh, id, slot, age: 0, initial, velocity: new THREE.Vector3(0, 0, -68), health: 3 }
  enemies.push(e)
  scene.add(mesh)
}
function reset() {
  for (const e of enemies) scene.remove(e.mesh)
  enemies.length = 0
  effects.clear()
  player.set(0, h, 0)
  Object.assign(state, { speed: 68, heading: 0, wave: 1, kills: 0, score: 0, lives: 3, quota: 5 })
  flight = time = 0
  vx = vy = throttle = 0
  hitTime = shake = warning = 0
  nextShot = nextWave = nextSpawn = 0
  enemyIndex = 0
  attack = 5
  mode = 'ready'
  aim = null
  for (let i = 0; i < 3; i++) spawn(i, true)
  clearInput()
  elem('overlay').hidden = true
  elem('hints').classList.remove('fade')
  elem('damage').style.opacity = 0
  elem('message').style.opacity = 0
  elem('message').textContent = ''
  engine(0)
}
function begin() {
  if (mode === 'ready') {
    mode = 'flying'
    unlockAudio()
  }
}
function dialog(dead) {
  beforePause = mode
  mode = dead ? 'lost' : 'paused'
  clearInput()
  engine(0)
  elem('overlay').hidden = false
  elem('title').textContent = dead ? 'Flight over' : 'Flight paused'
  elem('result').textContent = 'Wave ' + state.wave + '   ·   ' + state.score + ' points'
  elem('resume').textContent = dead ? 'Fly again' : 'Resume flight'
  elem('restart').hidden = dead
  elem('resume').focus({ preventScroll: true })
}
function resume() {
  if (mode === 'lost') reset()
  else if (mode === 'paused') {
    elem('overlay').hidden = true
    mode = beforePause
    unlockAudio()
  }
}
function pause() {
  if (mode === 'paused') resume()
  else if (mode !== 'lost') dialog(false)
}
function sound() {
  const enabled = toggleAudio()
  elem('audio').classList.toggle('muted', !enabled)
  elem('audio').setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound')
}
function clearInput() {
  keys.clear()
  trigger = false
  stick.x = stick.y = 0
  elem('stick').firstElementChild.style.transform = ''
}

function damage(ground = false) {
  if (hitTime > 0 || mode !== 'flying') return
  state.lives--
  hitTime = 2.3
  shake = 0.42
  report('boom')
  if (state.lives === 0) {
    elem('damage').style.opacity = 0.75
    dialog(true)
    return
  }
  announce(ground ? 'Terrain hit' : 'Taking fire', 0.92)
}
function hit(enemy) {
  if (--enemy.health > 0) return
  effects.explode(enemy.mesh.position)
  report('boom')
  scene.remove(enemy.mesh)
  enemies.splice(enemies.indexOf(enemy), 1)
  state.kills++
  state.score += 100 * state.wave
  announce('+' + 100 * state.wave, 0.64)
  if (state.kills === state.quota) {
    state.score += 500
    nextWave = flight + 2.7
    announce('Wave clear   +500', 2.1)
  } else {
    nextSpawn = flight + 1.3
  }
}
function guns() {
  if ((!trigger && !keys.has('Space')) || flight < nextShot) return
  trigger = false
  nextShot = flight + 0.104
  shake = max(shake, 0.032)
  report('shoot')
  direction.set(0, 0.1, 0.5).unproject(camera).sub(camera.position).normalize()
  dest.copy(camera.position).addScaledVector(direction, 120)
  for (const side of [-1, 1]) {
    origin
      .set(side * 1.9, 0.025, -2.1)
      .applyQuaternion(hero.quaternion)
      .add(player)
    effects.shoot(origin, dest, false, aim)
  }
}

function movePlayer(dt) {
  throttle = damp(throttle, axis('ShiftLeft', 'ShiftRight'), 4, dt)
  vx = damp(vx, turnInput() * 45, 6.75, dt)
  vy = damp(vy, pitchInput() * 32, 6, dt)
  state.speed = 68 + throttle * 39
  player.z -= state.speed * dt
  player.x = clamp(player.x + vx * dt, -143, 143)
  player.y = clamp(player.y + vy * dt, 2, 148)
  const floor = terrain(player.x, -player.z) + 5
  hitTime = max(0, hitTime - dt)
  if (player.y < floor) {
    damage(true)
    player.y = floor + 0.25
    vy = 26
  }
  if (hitTime > 1.45) player.y = max(player.y, floor + 3)
  if (player.y >= 148) vy = min(0, vy)
  if (abs(player.x) >= 143) vx = 0
  state.heading = (atan2(vx, state.speed) * 180) / PI
  engine(mode === 'flying' ? state.speed : 0)
  elem('damage').style.opacity = clamp((hitTime - 1.65) * 1.3, 0, 0.8)
  if (flight > 2 || abs(vx) > 32 || abs(vy) > 24) elem('hints').classList.add('fade')
}
function moveEnemies(dt) {
  if (nextWave && flight >= nextWave) {
    nextWave = 0
    state.wave++
    state.kills = 0
    state.quota = min(10, 4 + state.wave)
    state.lives = min(3, state.lives + 1)
    announce('Wave ' + String(state.wave).padStart(2, '0'))
    attack = flight + 4
    nextSpawn = 0
  }
  const simultaneous = min(5, 3 + Math.floor(state.wave / 3))
  while (
    !nextWave &&
    flight >= nextSpawn &&
    enemies.length < simultaneous &&
    state.kills + enemies.length < state.quota
  ) {
    const slot = layout.findIndex((_, i) => !enemies.some((e) => e.slot === i))
    spawn(slot)
  }
  for (const e of enemies) {
    const [x, y, d] = layout[e.slot]
    const p = e.mesh.position
    e.age += dt
    const phase = e.age * (1 + min(0.5, 0.045 * (state.wave - 1)))
    const blend = 1 - exp(-e.age * 0.61)
    const approach = e.initial ? 0 : 120 * exp(-e.age * 0.61)
    const offset = phase * 0.53 + e.slot * 2.5
    const depth = d + approach + (19 * sin(offset) + 9 * sin(phase * 0.74 + e.id) - 24) * blend
    const targetZ = player.z - max(32, depth + 21 * (1 - throttle) * blend)
    const targetX =
      x * min(1, camera.aspect * 1.005) * (1 - blend) +
      blend * (43 * sin(offset - 0.75) + 18 * sin(phase * 0.88 + e.id) + river(-targetZ) * 0.21)
    const base = h + y + sin(time * 1.5 + e.id) * 0.5
    const targetY = max(
      terrain(targetX, -targetZ) + 14,
      base + blend * (14 * cos(phase * 0.85 + e.slot * 1.75) - 9 - y + (player.y - h) * 0.36)
    )
    if (dt > 0) e.velocity.set(targetX - p.x, targetY - p.y, targetZ - p.z).multiplyScalar(1 / dt)
    p.set(targetX, targetY, targetZ)
    e.mesh.rotation.set(
      0.14 + 0.046 * sin(offset),
      clamp(-e.velocity.x * 0.006, -0.21, 0.21),
      [0.22, -0.29, 0.18, -0.2, 0.22][e.slot] * (1 - blend) -
        blend * 0.38 * cos(offset) +
        0.034 * sin(time + e.id),
      'YXZ'
    )
  }
  if (flight >= attack && enemies.length) {
    const e = enemies[Math.floor((flight * 0.59) % enemies.length)]
    const p = e.mesh.position
    // Lead the forward motion. Banking or changing altitude evades the burst.
    dest.copy(player)
    dest.z -= ((player.z - p.z) * state.speed) / (state.speed + 65)
    effects.shoot(p, dest, true)
    attack = flight + max(1.4, 3.85 - 0.27 * state.wave)
  }
}
function view() {
  const turn = vx / 45,
    climb = vy / 32
  const idle = sin(time * 1.9)
  const tilt = mode === 'ready' ? 0.043 * sin(time * 1.24) : 0
  hero.rotation.set(0.052 + climb * 0.18 + idle * 0.009, -turn * 0.21, -turn * 0.765 + tilt, 'YXZ')
  hero.children[0].rotation.z = time * 37
  const back = distance + throttle * 0.84
  const jitter = shake * sin(time * 87)
  camera.position.set(
    player.x - turn * back * 0.111 + jitter,
    player.y + back * (0.398 - climb * 0.068 - 0.021 * abs(turn)) + 0.073 * idle + jitter,
    player.z + back
  )
  camera.rotation.set(-0.153 + climb * 0.068, -turn * 0.111, -turn * 0.058, 'YXZ')
  camera.updateMatrixWorld()
  vapor(time, turn, climb, state.speed)
  world(-player.z, player.x, player.y)
  if (time >= warning) elem('message').style.opacity = 0
  aim = redraw(state, camera, time)
}

const controls = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'ShiftLeft',
  'ShiftRight',
]
window.addEventListener('keydown', (event) => {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  const code = event.code
  if (code === 'Escape' || code === 'KeyP') {
    event.preventDefault()
    if (!event.repeat) pause()
    return
  }
  if (code === 'KeyM' && !event.repeat) sound()
  if (mode === 'paused' || mode === 'lost') {
    if (code === 'Space' && event.repeat) event.preventDefault()
    return
  }
  if (!controls.includes(code)) return
  event.preventDefault()
  keys.add(code)
  if (code === 'Space') trigger = true
  begin()
})
window.addEventListener('keyup', (event) => keys.delete(event.code))
window.addEventListener('blur', () => {
  clearInput()
  if (mode === 'flying') pause()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'flying') pause()
})
elem('pause').onclick = pause
elem('audio').onclick = sound
elem('resume').onclick = resume
elem('restart').onclick = reset
for (const [id, code] of [
  ['fire', 'Space'],
  ['boost', 'ShiftLeft'],
]) {
  const button = elem(id)
  button.onpointerdown = (e) => {
    e.preventDefault()
    button.setPointerCapture(e.pointerId)
    keys.add(code)
    if (code === 'Space') trigger = true
    begin()
  }
  button.onlostpointercapture = () => keys.delete(code)
}
const pad = elem('stick')
function moveStick(e) {
  const rect = pad.getBoundingClientRect()
  stick.x = clamp((e.clientX - rect.x - rect.width / 2) / (rect.width * 0.3), -1, 1)
  stick.y = clamp((rect.y + rect.height / 2 - e.clientY) / (rect.height * 0.3), -1, 1)
  pad.firstElementChild.style.transform = 'translate(' + stick.x * 72 + '%,' + -stick.y * 72 + '%)'
}
pad.onpointerdown = (e) => {
  e.preventDefault()
  pad.setPointerCapture(e.pointerId)
  moveStick(e)
  begin()
}
pad.onpointermove = (e) => {
  if (pad.hasPointerCapture(e.pointerId)) moveStick(e)
}
pad.onlostpointercapture = () => {
  stick.x = stick.y = 0
  pad.firstElementChild.style.transform = ''
}

let last = performance.now()
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.09)
  last = now
  if (mode === 'flying' || mode === 'ready') {
    time += dt
    shake = max(0, shake - dt * 0.93)
    const live = mode === 'flying'
    if (live) {
      flight += dt
      movePlayer(dt)
    }
    moveEnemies(live ? dt : 0)
    if (mode === 'flying') {
      // Keep projectiles from crossing the player between slower frames.
      const steps = Math.max(1, Math.ceil(dt * 90))
      for (let i = 0; i < steps; i++) effects.advance(dt / steps, player, hit, damage)
    }
    view()
    if (mode === 'flying') guns()
    renderer.render(scene, camera)
  }
  requestAnimationFrame(frame)
}
reset()
requestAnimationFrame(frame)
