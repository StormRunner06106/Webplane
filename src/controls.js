import { MathUtils } from 'three'
import { elem } from './hud.js'

const controls = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyQ',
  'KeyE',
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'Space',
  'ShiftLeft',
  'ShiftRight',
])

export class Controls {
  keys = new Set()
  stick = { x: 0, y: 0 }
  tapped = false

  constructor(game) {
    this.game = game
    window.addEventListener('keydown', (event) => {
      if (event.altKey || event.metaKey || event.ctrlKey) return
      const code = event.code
      if (code === 'Escape' || code === 'KeyP') {
        event.preventDefault()
        if (!event.repeat) game.pause()
        return
      }
      if (code === 'KeyM' && !event.repeat) game.sound()
      if (!game.active) {
        if (code === 'Space' && event.repeat) event.preventDefault()
        return
      }
      if (!controls.has(code)) return
      event.preventDefault()
      this.press(code)
    })
    window.addEventListener('keyup', (e) => this.keys.delete(e.code))
    const suspend = () => {
      this.clear()
      if (game.mode === 'flying') game.pause()
    }
    window.addEventListener('blur', suspend)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspend()
    })
    this.bindTouch()
  }

  press(code) {
    this.keys.add(code)
    if (code === 'Space') this.tapped = true
    if (code !== 'KeyA' && code !== 'KeyD') this.game.begin()
  }

  get side() {
    return Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'))
  }

  sample() {
    const axis = (positive, negative) =>
      Number(this.keys.has(positive)) - Number(this.keys.has(negative))
    const fire = this.tapped || this.keys.has('Space')
    const touchBoost = this.keys.has('TouchBoost')
    this.tapped = false
    return {
      pitch: MathUtils.clamp(axis('ArrowUp', 'ArrowDown') + this.stick.y, -1, 1),
      turn: MathUtils.clamp(axis('ArrowRight', 'ArrowLeft') + this.stick.x, -1, 1),
      roll: axis('KeyE', 'KeyQ'),
      throttle: Number(touchBoost || this.keys.has('KeyW')) - Number(this.keys.has('KeyS')),
      boost: touchBoost || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      fire,
    }
  }

  clear() {
    this.keys.clear()
    this.tapped = false
    this.releaseStick()
  }

  releaseStick() {
    this.stick.x = this.stick.y = 0
    elem('stick').firstElementChild.style.transform = ''
  }

  bindTouch() {
    for (const [id, action] of [
      ['fire', 'Space'],
      ['boost', 'TouchBoost'],
      ['brake', 'KeyS'],
      ['view', null],
    ]) {
      const button = elem(id)
      let code, pointer
      button.onpointerdown = (e) => {
        if (pointer !== undefined || (!action && e.pointerType !== 'touch')) return
        e.preventDefault()
        pointer = e.pointerId
        code = action ?? (e.clientX < innerWidth / 2 ? 'KeyA' : 'KeyD')
        button.setPointerCapture(e.pointerId)
        this.press(code)
      }
      button.onlostpointercapture = (e) => {
        if (e.pointerId !== pointer) return
        pointer = undefined
        this.keys.delete(code)
      }
    }
    const pad = elem('stick')
    const move = (e) => {
      const rect = pad.getBoundingClientRect()
      this.stick.x = MathUtils.clamp((e.clientX - rect.x - rect.width / 2) / (rect.width * 0.3), -1, 1)
      this.stick.y = MathUtils.clamp((rect.y + rect.height / 2 - e.clientY) / (rect.height * 0.3), -1, 1)
      pad.firstElementChild.style.transform =
        'translate(' + this.stick.x * 72 + '%,' + -this.stick.y * 72 + '%)'
    }
    pad.onpointerdown = (e) => {
      e.preventDefault()
      pad.setPointerCapture(e.pointerId)
      move(e)
      this.game.begin()
    }
    pad.onpointermove = (e) => {
      if (pad.hasPointerCapture(e.pointerId)) move(e)
    }
    pad.onlostpointercapture = () => this.releaseStick()
  }
}
