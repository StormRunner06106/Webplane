import { MathUtils } from 'three'
import { elem } from './hud.js'

const controls = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'KeyQ',
  'KeyE',
  'KeyB',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
])

export class Controls {
  keys = new Set()
  stick = { x: 0, y: 0 }
  tapped = new Set()

  constructor(game) {
    this.game = game
    window.addEventListener('keydown', (event) => {
      if (event.altKey || event.metaKey) return
      const code = event.code
      if (game.mode === 'select') {
        if (game.combatMode === 'multi' && !game.testFlight || event.target instanceof HTMLInputElement) return
        if (!event.ctrlKey && !event.repeat && code === 'KeyT') game.chooseTest(!game.testFlight)
        if (!event.ctrlKey && !event.repeat && (code === 'Digit1' || code === 'Digit2')) {
          game.start(code === 'Digit2')
        }
        return
      }
      if (event.ctrlKey && (!game.mission.modern || !controls.has(code))) return
      if (code.startsWith('Control') && !game.mission.modern) return
      if (code === 'Escape' || code === 'KeyP') {
        event.preventDefault()
        if (!event.repeat) game.pause()
        return
      }
      if (code === 'KeyM' && !event.repeat) game.sound()
      if (code === 'KeyC' && !event.repeat && game.active) game.switchCamera()
      if (code === 'Tab' && game.mode === 'online') {
        event.preventDefault()
        if (!event.repeat) game.online.board(true)
        return
      }
      if (code === 'KeyL' && !event.repeat && game.active) game.land()
      if (!game.active) {
        if (code === 'Space' && event.repeat) event.preventDefault()
        return
      }
      if (!controls.has(code)) return
      event.preventDefault()
      if (!event.repeat) this.press(code)
    })
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'Tab' && game.mode === 'online') game.online.board(false)
    })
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
    if (!this.game.active) return
    this.keys.add(code)
    this.tapped.add(code)
    if (code !== 'KeyA' && code !== 'KeyD') this.game.begin()
  }

  get side() {
    return Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'))
  }

  sample() {
    const axis = (positive, negative) =>
      Number(this.keys.has(positive)) - Number(this.keys.has(negative))
    const modern = this.game.mission.modern
    const active = (code) => this.tapped.has(code) || this.keys.has(code)
    const fire = active('Space')
    const shift = active('ShiftLeft') || active('ShiftRight')
    const intercept = modern && (active('ControlLeft') || active('ControlRight'))
    const touchBoost = this.keys.has('TouchBoost')
    const restart = this.tapped.has('KeyW') || this.tapped.has('TouchBoost')
    const bomb = this.tapped.has('KeyB')
    this.tapped.clear()
    return {
      pitch: MathUtils.clamp(axis('ArrowDown', 'ArrowUp') - this.stick.y, -1, 1),
      turn: MathUtils.clamp(axis('ArrowRight', 'ArrowLeft') + this.stick.x, -1, 1),
      strafe: axis('KeyE', 'KeyQ'),
      throttle: Number(touchBoost || this.keys.has('KeyW')) - Number(this.keys.has('KeyS')),
      boost: touchBoost || (!modern && shift),
      restart,
      fire,
      bomb,
      gun: modern && shift,
      intercept,
    }
  }

  clear() {
    this.keys.clear()
    this.tapped.clear()
    this.releaseStick()
  }

  releaseStick() {
    this.stick.x = this.stick.y = 0
    elem('stick').firstElementChild.style.transform = ''
  }

  bindTouch() {
    for (const [id, action] of [
      ['slide-left', 'KeyQ'],
      ['slide-right', 'KeyE'],
      ['fire', 'Space'],
      ['gun', 'ShiftLeft'],
      ['intercept', 'ControlLeft'],
      ['bomb', 'KeyB'],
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
