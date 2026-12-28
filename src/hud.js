import { Vector3 } from 'three'
export const elem = (id) => document.getElementById(id)
const ctx = elem('radar').getContext('2d')
const compass = elem('strip').getContext('2d')
const full = 2 * Math.PI
const projected = new Vector3()
const symbols = []
elem('lives').innerHTML =
  '<svg viewBox="0 0 28 28" fill="currentColor"><path d="M12.2 4Q14-1 15.8 4l.64 6L27 16v3l-10.7-3-.6 6 3.7 2.7V27L14 25.8 8.6 27v-2.3l3.7-2.7-.6-6L1 19v-3l10.56-6Z"/></svg>'.repeat(
    3
  )

function drawCompass(deg) {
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
function circle(r, stroke, fill, line = 1.8, x = 0, y = 0) {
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
function radar(enemies, player, t) {
  ctx.setTransform(1, 0, 0, 1, 180, 180)
  ctx.clearRect(-180, -180, 360, 360)
  circle(173, '#ffffffb8', '#08253ac9', 3)
  circle(157, '#faffff5c')
  circle(103, '#e4ffff54')
  circle(54, '#e4ffff52')
  ctx.fillStyle = '#ffffff47'
  ctx.fillRect(-148, -1, 296, 2)
  ctx.fillRect(-1, -147, 2, 295)
  ctx.save()
  for (let i = 0; i < 48; i++) {
    ctx.rotate(full / 48)
    ctx.fillStyle = i % 3 === 0 ? '#ffffffc7' : '#ffffff70'
    ctx.fillRect(-1.5, 156, 3, i % 3 === 0 ? 12 : 5)
  }
  ctx.rotate(((t * 0.68) % full) - 0.38)
  const g = ctx.createConicGradient(0, 0, 0)
  g.addColorStop(0, '#75ffdb00')
  g.addColorStop(0.83, '#75ffdb00')
  g.addColorStop(1, '#75ffdb48')
  circle(156, null, g)
  ctx.fillStyle = '#a5ffed94'
  ctx.fillRect(0, -1, 156, 2)
  ctx.restore()
  ctx.fillStyle = '#fff'
  ctx.font = '700 26px Barlow'
  ctx.textAlign = 'center'
  ctx.fillText('N', 0, -124)
  for (const e of enemies) {
    const a = e.mesh.position.x - player.x,
      b = e.mesh.position.z - player.z
    const f = Math.min(1.05, 111 / Math.hypot(a, b))
    circle(9, null, '#fa463d55', 0, a * f, b * f)
    circle(6.4, '#ffd5c3', '#ff423b', 1.25, a * f, b * f)
  }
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
export function redraw(state, camera, time) {
  const { enemies, player } = state
  label('speed', String(Math.round(state.speed * 3.6)))
  label('alt', String(Math.round(player.y)))
  label('score', String(state.score).padStart(6, '0'))
  label('wave', 'Wave ' + String(state.wave).padStart(2, '0'))
  label('count', state.kills + ' / ' + state.quota)
  for (let i = 0; i < 3; i++) elem('lives').children[i].classList.toggle('lost', state.lives <= i)
  elem('lives').setAttribute('aria-label', state.lives + ' lives')
  drawCompass(state.heading)
  radar(enemies, player, time)
  while (symbols.length < enemies.length) {
    const div = document.createElement('div')
    div.className = 'marker'
    div.innerHTML =
      '<svg viewBox="0 0 28 18"><path d="M2 2 14 8 26 2v6l-12 7L2 8Z" fill="#ff382f" stroke="#fff" stroke-width="1.35" stroke-linejoin="round"/></svg>'
    elem('targets').appendChild(div)
    symbols.push(div)
  }
  let target = null,
    closest = Infinity
  for (let i = 0; i < symbols.length; i++) {
    const symbol = symbols[i],
      e = enemies[i]
    if (!e) {
      symbol.hidden = true
      continue
    }
    projected.copy(e.mesh.position).project(camera)
    const x = (projected.x * innerWidth) / 2,
      y = (projected.y * innerHeight) / 2
    const focal = innerHeight * 0.5 * camera.projectionMatrix.elements[5]
    const size = (6 * focal) / (camera.position.z - e.mesh.position.z)
    symbol.hidden =
      projected.z > 1 || projected.z < 0 || Math.abs(x) > innerWidth / 2 || Math.abs(y) > innerHeight / 2
    symbol.style.transform =
      'translate(-50%,-50%) translate(' +
      (innerWidth / 2 + x) +
      'px,' +
      (innerHeight / 2 - y - size * 0.28 - 14) +
      'px)'
    const distance = Math.hypot(x, y - innerHeight * 0.05)
    if (
      !symbol.hidden &&
      distance < Math.max(size * 0.91, innerHeight * 0.062, 24) &&
      distance < closest
    ) {
      closest = distance
      target = e
    }
  }
  elem('aim').classList.toggle('locked', !!target)
  return target
}
