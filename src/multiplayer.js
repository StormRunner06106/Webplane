import { Vector3 } from 'three'
import { Battle, matchResult, validName } from './battle.js'
import { Replica } from './replica.js'
import { RoomLink } from './room-link.js'
import { elem } from './hud.js'
import { engine, unlockAudio } from './audio.js'

function label(id, text) {
  const el = elem(id)
  if (el.textContent !== text) el.textContent = text
}
function node(tag, text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}
const teamName = (team) => (team === 'A' ? 'Team A · Carrier' : 'Team B · Airstrip')
const lifeCount = (n) => n + (n === 1 ? ' life' : ' lives')
const teamLives = (pilots) => pilots.reduce((n, p) => n + p.lives, 0)
const bearing = new Vector3()

// A public callsign alone cannot claim someone else's aircraft. Keep the
// seat key across reloads and send it only on joins, never in scoreboards.
function seatKey(room) {
  const key = 'skystrike.seat.' + room
  const fresh = crypto.getRandomValues(new Uint32Array(4)).join('-')
  try {
    const existing = sessionStorage.getItem(key)
    if (existing) return existing
    sessionStorage.setItem(key, fresh)
  } catch {
    // Storage can be unavailable for standalone files.
  }
  return fresh
}

function setupInvite() {
  const field = elem('invite-url')
  const button = elem('copy-invite')
  let reset
  field.value = new URL('/?mode=multi', location.href).href
  field.onclick = () => field.select()
  button.onclick = async () => {
    clearTimeout(reset)
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(field.value)
        copied = true
      }
    } catch {
      // Clipboard access can be denied even on a secure page.
    }
    if (!copied) {
      // HTTP on a LAN typically has no asynchronous clipboard API.
      field.focus({ preventScroll: true })
      field.select()
      try {
        copied = document.execCommand('copy')
      } catch {
        // Keep the link selected for manual copying.
      }
    }
    if (!copied) {
      label('lobby-message', 'Link selected. Use your device’s Copy command to share it.')
      return
    }
    button.focus({ preventScroll: true })
    label('copy-label', 'Copied!')
    reset = setTimeout(() => label('copy-label', 'Copy'), 1800)
  }
}

export class Multiplayer {
  rooms = new Map()
  markers = []
  constructor(game) {
    this.game = game
    const server = document.querySelector('meta[name="skystrike-rooms"]')
    this.endpoint = server ? new URL(server.content, location.href).href.replace(/^http/, 'ws') : ''
    if (server && !/^(localhost$|127\.|0\.0\.0\.0$|\[::1\]$)/i.test(location.hostname)) {
      this.inviteEndpoint = this.endpoint
      setupInvite()
    }
    const custom = new URLSearchParams(location.search).get('server')
    elem('endpoint').value = custom || this.endpoint
    if (custom) elem('network').open = true
    elem('connect').onclick = () => this.connect(elem('endpoint').value.trim())
    elem('local-rooms').onclick = () => this.connect('')
    for (const team of ['A', 'B']) {
      elem('team-' + team.toLowerCase()).onclick = () => {
        this.team = team
        for (const side of ['a', 'b'])
          elem('team-' + side).setAttribute('aria-pressed', String(this.team.toLowerCase() === side))
      }
    }
    elem('create-room').onclick = () => this.enter()
    elem('exit-match').onclick = elem('board-exit').onclick = () => this.leave()
    elem('board-close').onclick = () => this.board(false)
    elem('show-board').onclick = () => this.board(elem('board').hidden)
    elem('match-resume').onclick = () => this.pause()
    document.addEventListener('visibilitychange', () => {
      if (this.battle) this.syncPause()
      if (document.hidden && this.view) {
        // Hidden tabs can stop receiving animation frames immediately.
        engine(0)
        game.controls.clear()
        this.board(false)
        if (!this.battle) this.link.send({ type: 'input', to: this.room, input: {} })
      }
    })
    window.addEventListener('beforeunload', (event) => {
      if (this.battle && !this.battle.winner) {
        event.preventDefault()
        event.returnValue = true
      }
    })
    window.addEventListener('pagehide', () => {
      this.close()
      this.disconnect()
    })
    window.addEventListener('pageshow', (event) => {
      if (event.persisted && !elem('lobby').hidden) this.connect(this.endpoint)
    })
  }

  show(visible) {
    elem('multi').setAttribute('aria-pressed', String(visible))
    elem('lobby').hidden = !visible
    elem('versions').classList.toggle('networked', visible)
    if (visible) this.connect(this.endpoint)
    else this.disconnect()
  }

  disconnect() {
    elem('invite').hidden = true
    clearInterval(this.heartbeat)
    clearTimeout(this.timer)
    this.pending = null
    this.link?.close()
    this.link = null
    this.rooms.clear()
  }

  connect(endpoint) {
    this.disconnect()
    this.list()
    try {
      this.link = new RoomLink(
        endpoint,
        (msg) => this.receive(msg),
        (text) => {
          label('connection', text)
          elem('invite').hidden = !this.link?.id || this.link.socket?.url !== this.inviteEndpoint
        },
      )
      this.endpoint = endpoint
      label('lobby-message', 'Enter a pilot ID and choose your team to create or join.')
      if (this.link.local) {
        this.heartbeat = setInterval(() => {
          if (this.battle) this.advertise()
          else if (!this.view) {
            for (const [id, room] of this.rooms)
              if (Date.now() - room.seen > 10000) this.rooms.delete(id)
            this.link.send({ type: 'discover' })
            this.list()
          }
        }, 3000)
      }
    } catch {
      label('connection', 'Unavailable')
      label('lobby-message', 'Choose a valid WebSocket server in Connection settings.')
    }
  }

  list() {
    const list = elem('rooms')
    list.replaceChildren()
    label('room-count', String(this.rooms.size))
    if (!this.rooms.size) {
      list.append(
        node(
          'p',
          this.endpoint
            ? 'No open sessions on this server.'
            : 'Open the game in a second window of this browser to join, or connect to a shared server.',
        ),
      )
    }
    for (const [id, r] of this.rooms) {
      const row = node('div', '')
      const title = node('b', r.name)
      title.append(
        node(
          'small',
          (r.modern ? 'Modern' : 'Classic') +
            ' · A ' +
            r.a +
            ' / B ' +
            r.b +
            (r.waitingFor ? ' · Waiting for ' + r.waitingFor : r.paused ? ' · Paused' : ''),
        ),
      )
      const join = node('button', 'Join')
      join.onclick = () => this.enter(id)
      row.append(title, join)
      list.append(row)
    }
  }

  enter(id) {
    const name = elem('callsign').value.trim()
    const team = this.team
    if (!validName(name))
      return label('lobby-message', 'Use 1–16 letters, digits, underscores or hyphens for your ID.')
    if (!team) return label('lobby-message', 'Choose Team A or Team B first.')
    if (!this.link?.id)
      return label('lobby-message', 'Connect to a server or select browser tabs first.')
    if (this.pending) return
    unlockAudio()
    if (id) {
      this.pending = id
      if (this.seatRoom !== id) {
        this.seatRoom = id
        this.seat = seatKey(id)
      }
      this.link.send({ type: 'join', to: id, name, team, seat: this.seat })
      label('lobby-message', 'Joining ' + this.rooms.get(id).name + '…')
      this.timer = setTimeout(() => this.cancelJoin('Host unavailable. Try another session.'), 8000)
    } else {
      this.room = this.link.id
      this.battle = new Battle(this.game.definition, this.game.world, elem('era').value === 'jet')
      this.battle.join(this.room, name, team)
      this.battle.setPaused(document.hidden)
      this.begin(this.battle.modern)
      this.advertise()
      this.publish()
    }
  }

  cancelJoin(message) {
    clearTimeout(this.timer)
    if (this.pending) this.link?.send({ type: 'leave', to: this.pending })
    this.pending = null
    label('lobby-message', message)
  }

  advertise() {
    const b = this.battle
    if (!b || b.winner) return
    this.link.send({
      type: 'room',
      name: b.pilots.get(this.room).name,
      modern: b.modern,
      a: b.count('A'),
      b: b.count('B'),
      paused: b.paused,
      waitingFor: b.waitingFor,
    })
  }

  receive(msg) {
    const { type, from, to } = msg
    if (to && to !== this.link.id) return
    if (type === 'disconnect') {
      this.close('Server disconnected. Reconnect in Connection settings.')
      this.rooms.clear()
      this.list()
      return
    }
    if (type === 'room' && validName(msg.name)) {
      this.rooms.set(from, { ...msg, seen: Date.now() })
      this.list()
    } else if (type === 'closed') {
      this.rooms.delete(from)
      this.list()
      if (this.pending === from) this.cancelJoin('Session closed.')
      if (this.room === from && !this.battle && !this.view?.state?.winner)
        this.close('The host closed the session.')
    } else if (type === 'discover') this.advertise()
    else if (type === 'join' && this.battle && to === this.room) {
      const error = this.battle.join(from, msg.name, msg.team, msg.seat)
      this.link.send({
        type: error ? 'reject' : 'accept',
        to: from,
        error,
        modern: this.battle.modern,
      })
      if (!error) {
        this.advertise()
        this.publish()
      }
    } else if (type === 'reject' && this.pending === from) this.cancelJoin(msg.error)
    else if (type === 'accept' && this.pending === from) {
      clearTimeout(this.timer)
      this.pending = null
      this.room = from
      this.begin(msg.modern)
    } else if (type === 'leave' && this.battle && !this.finished && this.battle.pilots.has(from)) {
      this.battle.remove(from)
      this.advertise()
      this.publish()
    } else if (type === 'input' && this.battle) this.battle.controls(from, msg.input)
    else if (type === 'frame' && from === this.room && !this.battle && this.view) {
      if (msg.state?.pilots?.some((p) => p.id === this.link.id)) this.apply(msg.state)
    }
  }

  begin(modern) {
    this.menu = false
    this.awaitingImpact = false
    this.assist = false
    this.lastEvent = 0
    this.feedUntil = 0
    this.nextSend = this.nextFrame = 0
    this.game.start(modern, true)
    this.view = new Replica(this.game.mission, this.link.id)
    this.game.controls.clear()
    elem('game').classList.add('arena')
    elem('match-ui').hidden = false
    elem('match-resume').hidden = true
    elem('exit-match').textContent = this.battle ? 'End' : 'Leave'
    elem('board-exit').textContent = this.battle ? 'End session' : 'Leave session'
    this.board(false)
    for (const site of [
      this.game.world.config.airfields.locations[1],
      ...this.game.world.config.arena.passes,
    ]) {
      const mark = node('div', '')
      mark.className = 'course-mark' + (site.repair ? ' heal' : '')
      elem('route').append(mark)
      this.markers.push({
        mark,
        site,
        point: new Vector3(site.x, site.height + (site.repair ? 1 : 9), -site.s),
      })
    }
  }

  publish() {
    const state = this.battle.snapshot()
    this.link.send({ type: 'frame', state })
    this.apply(state)
    if (state.winner && this.link.local) this.link.send({ type: 'closed' })
  }

  apply(state) {
    // A late or inconsistent announcement must never freeze a guest's game.
    if (state.winner) {
      const previous = this.view.state
      const roster = [...state.pilots, ...state.departed]
      const missing =
        previous &&
        [...previous.pilots, ...previous.departed].some(
          (p) => !roster.some((next) => next.name === p.name && next.team === p.team),
        )
      if (!state.started || missing || state.winner !== matchResult(roster))
        state = { ...state, winner: null }
    }
    this.dirty = true
    const alive = this.view.me?.hp
    this.view.apply(state)
    if (alive && !this.view.me.hp) {
      this.game.controls.clear()
      this.game.camera.follow(0, false)
      elem('mist').hidden = true
      elem('damage').style.opacity = 0
    }
    for (const event of state.events) {
      if (event.id <= this.lastEvent) continue
      this.lastEvent = event.id
      label('feed', event.text)
      this.feedUntil = performance.now() + 3300
    }
    if (state.winner && !this.finished) {
      this.finished = true
      this.menu = false
      this.awaitingImpact = this.game.mission.wreckage?.time < 1.65
      if (!this.awaitingImpact) this.board(true)
    }
    if (!elem('board').hidden) this.scoreboard()
    const me = this.view.me
    const title = state.winner
      ? state.winner === 'Draw'
        ? 'Draw'
        : 'Team ' + state.winner + ' wins'
      : state.paused
        ? 'Session paused'
        : !state.started || state.waitingFor
          ? 'Waiting for Team ' + (state.waitingFor || (me.team === 'A' ? 'B' : 'A'))
          : !me.lives
            ? 'Out of lives'
            : !me.hp
              ? 'Respawn in ' + me.wait + 's'
              : ''
    const info = state.winner
      ? 'Match complete · Tab for results'
      : state.paused
        ? this.battle
          ? 'Return to the host window to continue.'
          : 'Waiting for the host to return.'
        : state.waitingFor
          ? 'Lives saved. Waiting for a pilot to reconnect.'
          : !state.started
            ? 'Invite an opponent to join ' + state.pilots[0].name + ' from Multiplayer.'
            : !me.lives
              ? 'Match continues · Tab for standings'
              : me.reason + ' · ' + lifeCount(me.lives) + ' left'
    this.title = title
    this.info = info
    this.status()
  }

  status() {
    const me = this.view.me
    if (!me) return
    elem('match-status').hidden = !this.title && !this.menu
    elem('match-status').classList.toggle(
      'watching',
      !this.menu && !this.view.state.paused && this.game.mission.wreckage?.time < 1.65,
    )
    label('match-title', this.menu ? (this.battle ? 'Session paused' : 'Flight menu') : this.title)
    label(
      'match-info',
      this.menu
        ? this.battle
          ? 'The clock is stopped for both teams.'
          : 'The match continues while your menu is open.'
        : this.info,
    )
    elem('match-resume').hidden = !this.menu
    elem('hud').hidden = elem('targets').hidden = !me.hp || !!this.title || this.menu
    if (elem('hud').hidden) elem('warning').hidden = true
  }

  get playing() {
    return !!this.view?.me && !this.menu && !this.title
  }

  pause() {
    if (!this.view || this.finished) return
    this.menu = !this.menu
    this.game.controls.clear()
    if (this.battle) this.syncPause()
    this.status()
  }

  syncPause() {
    if (this.finished) return
    this.battle.setPaused(this.menu || document.hidden)
    this.advertise()
    this.publish()
  }

  board(open) {
    elem('board').hidden = !open
    if (open && this.view?.state) this.scoreboard()
  }

  scoreboard() {
    const { state, me } = this.view
    const roster = [...state.pilots, ...state.departed]
    const key = JSON.stringify([
      state.winner,
      ...roster.map((p) => [p.name, p.hp, p.wait, p.kills, p.lives, p.left]),
    ])
    if (key === this.tableKey) return
    this.tableKey = key
    label(
      'board-title',
      state.winner
        ? state.winner === 'Draw'
          ? 'Draw'
          : 'Team ' + state.winner + ' wins'
        : 'River Pass · ' + (state.modern ? 'Modern' : 'Classic'),
    )
    const teams = elem('teams')
    teams.replaceChildren()
    const seconds = Math.floor(state.time)
    const clock = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    label(
      'board-note',
      state.winner
        ? 'Finished at ' +
            clock +
            ' · ' +
            (state.winner === 'Draw'
              ? 'Both teams are out of lives.'
              : 'Team ' + (state.winner === 'A' ? 'B' : 'A') + ' is out of lives.')
        : 'Three lives per pilot. Pilots waiting to respawn still count toward their team total.',
    )
    for (const team of [me.team, me.team === 'A' ? 'B' : 'A']) {
      const pilots = roster.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills)
      const table = node('table', '')
      const caption = node('caption', teamName(team) + (team === me.team ? ' · Your team' : ''))
      caption.append(node('span', lifeCount(teamLives(pilots))))
      table.append(caption)
      const head = table.insertRow()
      for (const text of ['Pilot', 'K', 'D', 'Lives', 'Status']) head.append(node('th', text))
      for (const p of pilots) {
        const row = table.insertRow()
        if (p === me) row.className = 'self'
        for (const text of [
          p.name,
          p.kills,
          p.deaths,
          p.lives,
          !p.lives ? 'Eliminated' : p.left ? 'Offline' : p.wait ? p.wait + 's' : p.hp + ' HP',
        ])
          row.insertCell().textContent = text
      }
      teams.append(table)
    }
  }

  tick(dt) {
    const g = this.game,
      now = performance.now()
    const input = this.playing ? g.controls.sample() : {}
    if (this.assist) {
      input.assist = true
      this.assist = false
    }
    if (this.battle) {
      const b = this.battle
      b.controls(this.room, input)
      if (b.running) {
        b.update(dt)
        if (now >= this.nextFrame || !b.running) {
          if (b.waitingFor) this.advertise()
          this.nextFrame = now + 40
          this.publish()
        }
      }
    } else if (!this.finished) {
      const key = JSON.stringify(input)
      if (key !== this.previous || (this.playing && now >= this.nextSend)) {
        this.previous = key
        this.nextSend = now + 120
        this.link.send({ type: 'input', to: this.room, input })
      }
    }
    if (!this.view?.state) return
    const { me, state } = this.view
    elem('feed').hidden = now > this.feedUntil
    if (
      !this.dirty &&
      (!state.started || state.paused || state.waitingFor || (state.winner && !this.awaitingImpact))
    )
      return
    this.dirty = false
    if (this.playing && !document.hidden) engine(me.speed, state.modern)
    else engine(0)
    this.view.animate(dt)
    if (this.awaitingImpact && g.mission.wreckage.time >= 1.65) {
      this.awaitingImpact = false
      this.board(true)
    }
    g.time = state.time + this.view.elapsed
    g.draw()
    this.status()
    label('wave', me.team + ' · ' + lifeCount(me.lives))
    label('count', me.kills + (me.kills === 1 ? ' kill' : ' kills'))
    this.route()
  }

  route() {
    const { camera, mission } = this.game
    const a = mission.player
    for (const { mark, point, site } of this.markers) {
      const d = a.position.distanceTo(point)
      bearing.copy(point).project(camera)
      mark.hidden =
        !this.playing ||
        camera.side ||
        bearing.z > 1 ||
        bearing.z < 0 ||
        Math.abs(bearing.x) > 0.87 ||
        (!site.repair &&
          Math.abs(bearing.x) * innerWidth < 185 &&
          elem('aim').classList.contains('locked')) ||
        Math.abs(bearing.y) > 0.67 ||
        (!site.repair && (d > 1250 || d < 85))
      if (mark.hidden) continue
      mark.style.left = 50 + 50 * bearing.x + '%'
      mark.style.top = 50 - 50 * bearing.y + '%'
      mark.textContent = (site.repair ? '✚ Repair' : site.name) + ' ' + Math.round(d) + ' m'
    }
    if (a.grounded && a.strip?.repair && this.playing)
      label(
        'launch-help',
        a.speed > 20
          ? 'Slow to 20 m/s to repair'
          : a.healthPercent < 100
            ? 'Repairing · ' + a.healthPercent + '%'
            : 'Repaired · Ready for takeoff',
      )
  }

  leave() {
    if (
      !this.finished &&
      !confirm(this.battle ? 'End this session for both teams?' : 'Leave this session?')
    )
      return
    this.close()
  }

  close(message) {
    if (this.view) {
      if (!this.finished)
        this.link?.send({
          type: this.battle && this.link.local ? 'closed' : 'leave',
          to: this.battle ? undefined : this.room,
        })
      this.view.clear()
      this.battle?.clear()
      this.view = this.battle = null
      this.room = this.tableKey = null
      this.finished = false
      this.markers = []
      elem('route').replaceChildren()
      elem('game').classList.remove('arena')
      elem('match-ui').hidden = true
      engine(0)
      this.game.select()
    }
    this.cancelJoin(message || 'Enter a pilot ID and choose your team to create or join.')
  }
}
