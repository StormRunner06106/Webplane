import { Vector3 } from 'three'
import { bombAim, gunAim } from './combat.js'
export const elem = (id) => document.getElementById(id)
const radarCanvas = elem('radar')
const radarContext = radarCanvas.getContext('2d')
const sweep = radarContext.createConicGradient(0, 0, 0)
sweep.addColorStop(0, '#75ffdb00')
sweep.addColorStop(0.83, '#75ffdb00')
sweep.addColorStop(1, '#75ffdb48')
let northFont = '700 26px Barlow'
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width
  if (width > 0) northFont = `700 ${Math.max(26, Math.ceil((11 * radarCanvas.width) / width))}px Barlow`
}).observe(radarCanvas)
const compass = elem('strip').getContext('2d')
const coarsePointer = matchMedia('(pointer: coarse)')
let compassHeading
document.fonts.addEventListener('loadingdone', () => { compassHeading = undefined })
compass.canvas.addEventListener('contextrestored', () => { compassHeading = undefined })
const full = 2 * Math.PI
const projected = new Vector3()
const symbols = []
export function setupHud(definition, testFlight) {
  const modern = !!definition.modern
  elem('game').classList.toggle('modern', modern)
  elem('game').classList.toggle('test-flight', testFlight)
  elem('view').setAttribute(
    'aria-label',
    modern ? 'Jet fighter in an alpine valley' : 'Propeller fighter in an alpine valley',
  )
  elem('radar').hidden = !modern
  elem('fire').setAttribute('aria-label', modern ? 'Fire missile' : 'Fire guns')
  label('primary', modern ? 'Missile' : 'Fire')
  label('primary-hint', modern ? 'Missile' : 'Fire')
  label('gun-help', modern ? 'Shift' : 'Space')
  label('gun-key', modern ? 'Shift' : 'Space')
  document.title = 'Skystrike · ' + definition.title
}

function drawCompass(deg) {
  if (deg === compassHeading) return
  compassHeading = deg
  compass.clearRect(0, 0, 820, 108)
  compass.textAlign = 'center'
  const marks = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  for (let i = Math.round(deg / 3) - 18; i <= Math.round(deg / 3) + 18; i++) {
    const x = 410 + (i * 3 - deg) * 8
    const a = (360 + i * 3) % 360
    compass.globalAlpha = Math.min(1, Math.max(0, (410 - Math.abs(x - 410)) / 127))
    compass.fillStyle = 'white'
    const major = i % 5 === 0
    compass.fillRect(x - 1.5, 67, major ? 4 : 2.7, major ? 23 : 11)
    if (!major) continue
    const cardinal = a % 45 === 0
    compass.font = cardinal ? '700 43px Condensed' : '700 28px Barlow'
    if (!a) compass.fillStyle = '#ffd237'
    compass.fillText(cardinal ? marks[a / 45] : String(a).padStart(3, '0'), x, cardinal ? 55 : 52)
  }
  compass.globalAlpha = 1
  compass.fillStyle = '#ffd237'
  compass.beginPath()
  compass.moveTo(397, 1)
  compass.lineTo(423, 1)
  compass.lineTo(410, 16)
  compass.fill()
}
function circle(ctx, r, stroke, fill, line = 1.8, x = 0, y = 0) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, full)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = line
    ctx.stroke()
  }
}
// Only the sweep, heading and contacts move. Keep the dial at the exact
// backing-store resolution so it blits without scaling or interpolation.
let dial
function radarDial() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 360
  canvas.addEventListener('contextrestored', () => { dial = undefined })
  const ctx = canvas.getContext('2d')
  ctx.translate(180, 180)
  circle(ctx, 173, '#ffffffb8', '#08253ac9', 3)
  circle(ctx, 157, '#faffff5c')
  circle(ctx, 103, '#e4ffff54')
  circle(ctx, 54, '#e4ffff52')
  ctx.fillStyle = '#ffffff47'
  ctx.fillRect(-148, -1, 296, 2)
  ctx.fillRect(-1, -147, 2, 295)
  for (let i = 0; i < 48; i++) {
    ctx.rotate(full / 48)
    ctx.fillStyle = i % 3 === 0 ? '#ffffffc7' : '#ffffff70'
    ctx.fillRect(-1.5, 156, 3, i % 3 === 0 ? 12 : 5)
  }
  return canvas
}

function radar({ enemies, player, combat, definition, escort, teammates }, lock, t) {
  const ctx = radarContext
  ctx.setTransform(1, 0, 0, 1, 180, 180)
  ctx.clearRect(-180, -180, 360, 360)
  dial ??= radarDial()
  ctx.drawImage(dial, -180, -180)
  ctx.save()
  ctx.rotate(((t * 0.68) % full) - 0.38)
  circle(ctx, 156, null, sweep)
  ctx.fillStyle = '#a5ffed94'
  ctx.fillRect(0, -1, 156, 2)
  ctx.restore()
  ctx.fillStyle = '#fff'
  ctx.font = northFont
  ctx.textAlign = 'center'
  const azimuth = (player.heading * Math.PI) / 180
  const c = Math.cos(azimuth),
    s = Math.sin(azimuth)
  ctx.fillText('N', -133 * s, -133 * c + 9)
  function contact(position, locked, hostile, friend) {
    const dx = position.x - player.position.x,
      dz = position.z - player.position.z
    const a = dx * c + dz * s,
      b = dz * c - dx * s
    const range = definition.jet.radarRange
    if (position.distanceToSquared(player.position) > range * range) return
    // Expand the center of the scope so close contacts remain distinct.
    const f = 150 / Math.sqrt(range * Math.max(36, Math.hypot(a, b)))
    if (friend) {
      circle(
        ctx,
        friend.spec.bomber ? 11 : 5,
        '#ccffff',
        friend.spec.bomber ? '#ffcf36' : '#15cedb',
        2,
        a * f,
        b * f,
      )
      return
    }
    if (hostile) {
      circle(ctx, 12, '#ff402f', '#ffeee6', 5, a * f, b * f)
      return
    }
    if (locked) circle(ctx, 15, '#ffda3b', null, 3, a * f, b * f)
    circle(ctx, 9, null, '#fa463d55', 0, a * f, b * f)
    circle(ctx, 7.8, '#ffd5c3', '#ff423b', 1.6, a * f, b * f)
  }
  for (const e of enemies) if (!e.waiting) contact(e.position, e === lock, false)
  if (escort) for (const p of escort.friends) if (!p.waiting) contact(p.position, false, false, p)
  if (teammates) for (const p of teammates) contact(p.position, false, false, p)
  for (const r of combat.rounds) if (r.kind === 'hostile') contact(r.position, false, true)
  ctx.beginPath()
  ctx.moveTo(0, -20)
  ctx.lineTo(14, 16)
  ctx.lineTo(0, 9)
  ctx.lineTo(-14, 16)
  ctx.closePath()
  ctx.fillStyle = '#fff'
  ctx.fill()
}

function label(id, content) {
  if (elem(id).textContent !== content) elem(id).textContent = content
}

function weaponStatus(mission, weapon, touch, value = touch) {
  const remaining = mission.reload[weapon]
  const status =
    remaining > 0
      ? (Math.ceil(remaining * 10) / 10).toFixed(1) + 's'
      : weapon === 'gun'
        ? String(mission.gunRounds)
        : 'Ready'
  label(weapon + '-status', status)
  label(value + '-status', status)
  elem(weapon + '-status').classList.toggle('charging', remaining > 0)
  elem(touch).classList.toggle('charging', remaining > 0)
}

function healthBar(element, plane) {
  const percent = String(plane.healthPercent)
  if (element.getAttribute('aria-valuenow') === percent) return
  element.setAttribute('aria-valuenow', percent)
  element.style.setProperty('--health', percent + '%')
  element.style.setProperty('--health-color', plane.healthColor)
}

function marker(i, enemy, camera, locked, width, height) {
  if (!symbols[i]) {
    const div = document.createElement('div')
    div.className = 'marker'
    div.innerHTML =
      '<svg viewBox="0 0 28 18"><path d="M2 2 14 8 26 2v6l-12 7L2 8Z" fill="#ff382f" stroke="#fff" stroke-width="1.35" stroke-linejoin="round"/></svg><i class="health-bar" role="meter" aria-label="Enemy health" aria-valuemin="0" aria-valuemax="100"></i><span></span>'
    elem('targets').appendChild(div)
    symbols.push({ symbol: div, bar: div.querySelector('.health-bar') })
  }
  const { symbol, bar } = symbols[i]
  projected.copy(enemy.position).applyMatrix4(camera.matrixWorldInverse)
  const depth = -projected.z
  const focal = height * 0.5 * camera.projectionMatrix.elements[5]
  const size = (6 * focal) / Math.max(1, depth)
  const x = (projected.x * focal) / Math.max(1, depth)
  const y = (-projected.y * focal) / Math.max(1, depth)
  const out = depth <= 0 || Math.abs(x) > width * 0.49 || Math.abs(y) > height * 0.48
  let angle = 0,
    mx = x,
    my = y - size * 0.28 - 14
  if (out) {
    // Point to opponents beyond the canopy, including those on our six.
    const bearing = Math.atan2(y, x)
    angle = bearing - Math.PI / 2
    mx = Math.cos(bearing) * width * 0.435
    my = Math.sin(bearing) * height * 0.355
  }
  symbol.classList.toggle('offscreen', out)
  symbol.classList.toggle('tracking', locked && !out)
  const hideBar = out || (!locked && enemy.health === enemy.spec.health)
  if (bar.hidden !== hideBar) bar.hidden = hideBar
  if (!bar.hidden) healthBar(bar, enemy)
  if (locked && !out) {
    my = y
    symbol.style.setProperty('--width', Math.min(170, Math.max(46, size * 2.4)) + 'px')
    symbol.lastElementChild.textContent =
      (enemy.name ? enemy.name + ' · ' : '') + Math.round(enemy.position.distanceTo(camera.plane.position)) + ' m'
  }
  symbol.style.transform =
    'translate(-50%,-50%) translate(' +
    (width / 2 + mx) +
    'px,' +
    (height / 2 + my) +
    'px) rotate(' +
    angle +
    'rad)'
}

const bombPoint = new Vector3()
function objectiveBoard(escort, camera, sightX, sightY, width, height) {
  elem('objectives').hidden = !escort
  elem('game').classList.toggle('escort', !!escort)
  for (const id of ['bomber-mark', 'strip-mark', 'ship-mark']) elem(id).hidden = true
  if (!escort) return
  const { bomber, rules, hits, carrierHealth } = escort
  const meter = (id, progress, text) => {
    label(id, text)
    elem(id).parentElement.style.setProperty('--fill', progress + '%')
  }
  const ship = Math.ceil((100 * carrierHealth) / rules.carrierHealth)
  meter('bomber-hp', bomber.healthPercent, bomber.healthPercent + '%')
  meter('carrier-hp', ship, ship + '%')
  meter('sorties', (100 * hits) / rules.runwayHits, hits + ' / ' + rules.runwayHits)
  if (camera.plane.grounded || camera.side) return
  function mark(id, point, name) {
    const el = elem(id)
    const distance = camera.plane.position.distanceTo(point)
    const v = projected.copy(point).applyMatrix4(camera.matrixWorldInverse)
    const behind = v.z >= 0
    const angle = Math.atan2(-v.y, v.x)
    v.applyMatrix4(camera.projectionMatrix)
    const outside = behind || Math.abs(v.x) > 0.83 || Math.abs(v.y) > 0.66
    if (outside && id !== 'bomber-mark') return
    el.hidden = false
    // Leave the moving gunsight clear even when aiming straight at the runway.
    const close =
      !outside && Math.abs(v.x - sightX) * width < 200 && Math.abs(v.y - sightY) * height < 165
    const side = id === 'bomber-mark' ? -1 : 1
    el.classList.toggle('beside', close)
    el.style.left = close
      ? 'calc(' + (50 + 50 * sightX) + '% + ' + side * 62 + 'px)'
      : 50 + (outside ? 35 * Math.cos(angle) : v.x * 50) + '%'
    const y = 50 + (outside ? 30 * Math.sin(angle) : -v.y * 50)
    const above = !close && id === 'bomber-mark' && y < 32 && (height < 550 || width < 670)
    el.classList.toggle('above', above)
    el.style.top = above ? 'max(' + y + '%, var(--guide-top))' : y + '%'
    el.style.setProperty('--bearing', (outside ? angle + Math.PI / 2 : above ? 0 : Math.PI) + 'rad')
    label(
      id,
      name +
        ' ' +
        (distance >= 1000 ? (distance / 1000).toFixed(1) + ' km' : Math.round(distance) + ' m'),
    )
  }
  mark('bomber-mark', bomber.position, 'Bomber')
  mark('strip-mark', escort.base, 'Runway')
  mark('ship-mark', escort.ship, 'Carrier')
}
function groundTargets(mission, camera, hidden) {
  const aim = elem('bomb-aim')
  const marker = elem('gun-site')
  aim.hidden = marker.hidden = true
  if (hidden) return
  function place(el, position) {
    projected.copy(position).project(camera)
    if (
      projected.z > 1 ||
      projected.z < -1 ||
      Math.abs(projected.x) > 0.97 ||
      Math.abs(projected.y) > 0.95
    )
      return
    el.hidden = false
    el.style.left = 50 + 50 * projected.x + '%'
    el.style.top = 50 - 50 * projected.y + '%'
    return true
  }
  const ready = !mission.reload.bomb && bombAim(mission, bombPoint)
  if (ready) place(aim, bombPoint)
  if (!mission.defenses) return
  let closest = 1000
  for (const gun of mission.defenses.active) {
    const distance = gun.position.distanceTo(mission.player.position)
    if (!gun.health || distance >= closest || !place(marker, gun.position)) continue
    closest = distance
    const inRange = ready && bombPoint.distanceTo(gun.position) <= mission.rules.bombRadius
    marker.classList.toggle('in-range', inRange)
    marker.firstElementChild.textContent = inRange ? 'Drop bomb' : 'AA · ' + Math.round(distance) + ' m'
  }
}

export function redraw(mission, camera, time) {
  // Read viewport geometry once, before writing styles for individual contacts.
  const width = innerWidth, height = innerHeight
  const { player, enemies, escort } = mission
  elem('hud').classList.toggle('inside', camera.inside)
  elem('camera').setAttribute('aria-pressed', String(camera.inside))
  const ground = player.grounded
  const launching = ground || player.climbing
  const { ceiling, restartBelow } = player.definition.flight
  const high = player.stalled || player.engineOut || player.recovering || player.position.y >= ceiling * 0.9
  const guide = !player.approach && !mission.combat.incoming && !mission.message && mission.landingGuide
  elem('launch').hidden = !high && ((!launching && !guide) || !!camera.side)
  elem('land').hidden = launching || player.offDeck || high || !!camera.side || !mission.world
  elem('launch').classList.toggle('stable', player.recovering || (!!guide && !guide.issue))
  elem('launch').classList.toggle('engine-out', player.engineOut || player.stalled)
  elem('takeoff-speed').parentElement.hidden = !launching
  if (escort && !escort.cleared) {
    const remaining = escort.friends.filter((p) => p.grounded).length
    label('runway', 'Carrier 03 · Launching ' + (escort.allied - remaining) + ' / ' + escort.allied)
    label('launch-help', 'Hold position · You launch last')
    elem('takeoff-speed').style.width = 100 * (1 - remaining / (escort.allied - 1)) + '%'
  } else if (player.stalled) {
    label('runway', 'Stall · ↓ ' + Math.round(-player.velocity.y) + ' m/s')
    label('launch-help', coarsePointer.matches ? 'Pull stick down to recover' : 'Hold ↓ to pull out')
  } else if (player.engineOut) {
    const key = coarsePointer.matches ? 'Boost' : 'W'
    label('runway', 'Engine out · ↓ ' + Math.round(-player.velocity.y) + ' m/s')
    label(
      'launch-help',
      !player.restartArmed
        ? 'Release ' + key
        : player.position.y > restartBelow
          ? 'Restart below ' + restartBelow + ' m'
          : 'Press ' + key + ' to restart',
    )
  } else if (player.recovering) {
    label('runway', 'Engine restarted')
    label('launch-help', 'Pulling out of dive')
  } else if (high) {
    label('runway', 'Flight ceiling · ' + ceiling + ' m')
    label('launch-help', 'Descend to avoid engine cutoff')
  } else if (launching) {
    const rotation = player.definition.flight.rotationSpeed
    const touch = coarsePointer.matches
    const name = player.strip === mission.world.config.carrier ? 'Carrier 03' : 'Airstrip'
    label(
      'runway',
      name +
        ' · ' +
        (player.climbing ? 'Climbing' : player.landed ? 'Landed' : 'Takeoff at ' + rotation + ' m/s'),
    )
    label(
      'launch-help',
      player.landed && player.speed > 0
        ? touch
          ? 'Rolling · Hold Brake to slow'
          : 'Rolling · Hold S to brake'
        : player.climbing
          ? touch
            ? 'Center stick'
            : 'Release controls'
          : player.speed >= rotation
            ? touch
              ? 'Pull stick down'
              : 'Pull up ↓'
            : touch
              ? 'Hold Boost + pull stick down'
              : 'Hold W + ↓ to take off',
    )
    elem('takeoff-speed').style.width = Math.min(100, (100 * player.speed) / rotation) + '%'
  } else {
    label('land-text', player.approach ? 'Cancel' : 'Assist')
    if (guide) {
      const name = guide.strip === mission.world.config.carrier ? 'Carrier 03' : 'Airstrip'
      const distance = guide.range > 0 ? Math.ceil(guide.range) + ' m' : 'Over runway'
      label('runway', name + ' · ' + distance)
      const sink = Math.max(0, -player.velocity.y).toFixed(1)
      label('launch-help', guide.issue || 'Hold level · ↓ ' + sink + ' m/s')
    }
  }
  label('speed', String(player.speed > 0 ? Math.max(1, Math.round(player.speed)) : 0))
  elem('speed').classList.toggle('slow', !ground && player.speed < player.definition.flight.lowSpeed)
  label('alt', String(Math.round(player.position.y)))
  label('score', String(mission.score).padStart(6, '0'))
  label(
    'wave',
    escort
      ? 'Allies ' + (escort.friends.length + 1)
      : mission.testFlight
        ? 'Test flight'
        : 'Wave ' + String(mission.wave).padStart(2, '0'),
  )
  label('count', escort ? 'Foes ' + enemies.length : mission.kills + ' / ' + mission.quota)
  label('message', ground || high ? '' : mission.message)
  weaponStatus(mission, 'bomb', 'bomb', 'touch-bomb')
  groundTargets(mission, camera, launching || camera.side || player.approach || mission.onFinal)
  if (mission.modern) {
    weaponStatus(mission, 'missile', 'fire')
    weaponStatus(mission, 'gun', 'gun', 'touch-gun')
    weaponStatus(mission, 'interceptor', 'intercept')
  } else weaponStatus(mission, 'gun', 'fire')
  const warning = elem('warning')
  const missiles = mission.combat.incomingCount
  warning.hidden = !missiles
  if (missiles) {
    label('threat-title', missiles === 1 ? 'Missile' : missiles + ' missiles')
    const threat = mission.combat.nearestThreat(player)
    const range = threat ? Math.round(threat.position.distanceTo(player.position)) + ' m' : 'diverted'
    label('threat-range', range)
    warning.classList.toggle('diverted', !threat)
  }
  elem('damage').style.opacity = Math.min(
    0.8,
    Math.max(0, (player.protection - mission.rules.protection + 0.65) * 1.3),
  )
  healthBar(elem('health'), player)
  label('health-value', player.healthPercent + '%')
  elem('strip').setAttribute('aria-label', 'Heading ' + ((Math.round(player.heading) + 360) % 360) + '°')
  elem('strip').setAttribute(
    'aria-description',
    'Bank ' + Math.round((player.roll * 180) / Math.PI) + '°',
  )
  drawCompass(player.heading)
  const lock = ground ? null : mission.target()
  if (mission.modern) radar(mission, lock, time)
  let contacts = ground ? [] : enemies
  if (escort && !ground) {
    const range = (e) => (e === lock ? -1 : e.position.distanceToSquared(player.position))
    contacts = enemies
      .filter((e) => !e.waiting && range(e) < 2300 ** 2)
      .sort((a, b) => range(a) - range(b))
      .slice(0, 8)
  }
  contacts.forEach((enemy, i) =>
    marker(i, enemy, camera, (mission.modern || mission.arena) && enemy === lock, width, height)
  )
  while (symbols.length > contacts.length) symbols.pop().symbol.remove()
  const side = camera.side
  elem('look').hidden = !side
  elem('aim').style.display = side || (ground && !camera.inside) ? 'none' : 'block'
  elem('hints').classList.toggle(
    'fade',
    !!side ||
      launching ||
      mission.time > mission.definition.hud.hintSeconds ||
      Math.abs(player.turn) > 0.6,
  )
  if (side) label('look', side < 0 ? 'Left view' : 'Right view')
  else {
    const gunLock = ground ? null : mission.modern ? mission.target(false) : lock
    gunAim(player, gunLock, mission, projected).project(camera)
    elem('aim').style.left = 50 + 50 * projected.x + '%'
    elem('aim').style.top = 50 - 50 * projected.y + '%'
    elem('aim').classList.toggle('locked', (mission.modern || mission.time > 0) && !!lock)
  }
  objectiveBoard(escort, camera, projected.x, projected.y, width, height)
}
