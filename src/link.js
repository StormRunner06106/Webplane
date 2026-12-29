import embedded from '../backend/mission.json'
import landscape from '../backend/world.json'

// File launches use the exact same scenario that is packaged into the HTML.
// Only pages served by the Rust service opt into a same-origin socket.
export const offlineMission = { ...embedded, world: landscape }

function aircraft(plane) {
  return {
    position: plane.position.toArray(),
    rotation: plane.airframe.toArray(),
    modelRotation: plane.mesh.quaternion.toArray(),
    velocity: plane.velocity.toArray(),
    speed: plane.speed,
    heading: plane.heading,
    bank: plane.bank,
    health: plane.health,
    grounded: !!plane.grounded,
    climbing: !!plane.climbing,
    landed: !!plane.landed,
  }
}

export function snapshot(game, seq) {
  const { mission, camera, controls } = game
  const { player, enemies, combat, escort } = mission
  return {
    seq,
    missionId: mission.definition.id,
    status: game.mode,
    aircraft: mission.modern ? 'modern' : 'classic',
    testFlight: mission.testFlight,
    escort: escort && {
      friendly: escort.allied,
      enemy: escort.hostiles,
      cleared: escort.cleared,
      carrierHealth: escort.carrierHealth,
      runwayHits: escort.hits,
      result: escort.result?.reason,
      friends: escort.friends.map((p) => ({
        ...aircraft(p),
        id: p.id,
        bomber: p.spec.bomber,
        waiting: p.waiting,
      })),
    },
    time: mission.time,
    wave: mission.wave,
    kills: mission.kills,
    quota: mission.quota,
    score: mission.score,
    player: {
      ...aircraft(player),
      throttle: player.throttle,
      protection: player.protection,
      engineOut: player.engineOut,
      recovering: player.recovering,
    },
    camera: {
      position: camera.position.toArray(),
      rotation: camera.quaternion.toArray(),
      side: camera.side,
      inside: camera.inside,
      fov: camera.fov,
    },
    controls: { ...game.input, look: controls.side },
    hud: { target: mission.target()?.id ?? null, message: mission.message, incoming: combat.incoming },
    weapons: { gunRounds: mission.gunRounds, reload: mission.reload },
    enemies: enemies.map((e) => ({
      ...aircraft(e),
      id: e.id,
      waiting: e.waiting,
      slot: e.slot,
      mode: e.command?.mode ?? 'form',
    })),
    rounds: combat.rounds.map((r) => ({
      id: r.id,
      kind: r.kind,
      hostile: r.hostile,
      position: r.mesh.position.toArray(),
      velocity: r.velocity.toArray(),
      ttl: r.ttl,
    })),
  }
}

export class MissionLink {
  seq = 0
  lastSent = -Infinity
  retry = 1000
  stopped = false

  constructor(start) {
    this.start = start
    this.indicator = document.getElementById('link')
    const marker = document.querySelector('meta[name="skystrike-service"]')
    if (!marker || location.protocol === 'file:') {
      this.game = start(offlineMission, this)
      return
    }
    this.url = new URL(marker.content, location.origin)
    this.url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    this.indicator.hidden = false
    this.status('Loading')
    this.connect()
    window.addEventListener('pagehide', () => {
      this.stopped = true
      clearTimeout(this.timer)
      this.socket?.close()
    })
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) {
        this.stopped = false
        this.connect()
      }
    })
  }

  status(label) {
    this.indicator.textContent = label
    this.indicator.classList.toggle('live', label === 'Tracking')
  }

  connect() {
    const socket = (this.socket = new WebSocket(this.url))
    this.accepted = false
    const timeout = setTimeout(() => socket.close(), 5000)
    socket.onmessage = (event) => {
      if (this.socket !== socket || this.stopped) return
      const message = JSON.parse(event.data)
      if (message.type === 'mission') {
        clearTimeout(timeout)
        // A reconnection must never reset an in-progress local flight.
        if (this.game && this.game.definition.id !== message.mission.id) {
          this.stop('Reload mission')
          return
        }
        this.game ??= this.start(message.mission, this)
        this.accepted = true
        this.retry = 1000
        this.track(this.game, true)
      } else if (message.type === 'tracked') {
        this.status('Tracking')
      } else if (message.type === 'error') {
        this.stop(message.code === 'superseded' ? 'Local flight' : 'Tracking error')
      }
    }
    socket.onclose = async () => {
      clearTimeout(timeout)
      if (this.socket !== socket || this.stopped) return
      this.accepted = false
      this.status('Local flight')
      if (!this.game) {
        // If WebSockets are blocked, still ask the server for its actual setup.
        const config = await fetch('/mission.json')
          .then((r) => r.json())
          .catch(() => offlineMission)
        this.game = this.start(config, this)
      }
      if (!this.stopped) this.timer = setTimeout(() => this.connect(), this.retry)
      this.retry = Math.min(15000, this.retry * 2)
    }
  }

  stop(label) {
    this.stopped = true
    this.status(label)
    this.socket.close()
  }

  track(game, force = false) {
    if (game.mode === 'select' || game.mode === 'online') return
    if (!this.accepted || this.stopped || this.socket.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    const changed = game.mode !== this.mode || game.camera.side !== this.side
    // Keep bandwidth bounded. Skip obsolete frames rather than blocking input.
    const interval = game.mode === 'flying' ? 1000 / 12 : game.mode === 'ready' ? 250 : 10000
    if (!changed && !force && now - this.lastSent < interval) return
    if (this.socket.bufferedAmount > 32768 && !changed && !force) return
    this.mode = game.mode
    this.side = game.camera.side
    this.lastSent = now
    this.socket.send(JSON.stringify({ type: 'state', state: snapshot(game, ++this.seq) }))
  }
}
