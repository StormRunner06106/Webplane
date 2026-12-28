import { test } from 'node:test'
import assert from 'node:assert/strict'
import definition from '../backend/mission.json' with { type: 'json' }
import { Scene, Vector3 } from 'three'
import { Mission } from '../src/mission.js'
import { readFileSync } from 'node:fs'
import { controller } from '../src/pilot-worker.js'

const wasm = new WebAssembly.Module(readFileSync(new URL('../src/pilot.wasm', import.meta.url)))
const input = { turn: 0, pitch: 0, roll: 0, throttle: 0, fire: false }
function setup() {
  const pilots = new Set()
  const mission = new Mission(
    new Scene(),
    definition,
    (id) => {
      pilots.add(id)
      return {
        decide: controller(wasm),
        dispose() {
          pilots.delete(id)
        },
      }
    },
    () => 0
  )
  return { mission, pilots }
}
test('live Rust steering, burst fire, and mission restart clean up pilots and rounds', () => {
  const { mission, pilots } = setup()
  assert.equal(pilots.size, 3)
  const original = [...mission.enemies]
  for (let i = 0; i < 90; i++) mission.update(1 / 30, { ...input, fire: true })
  assert.ok(mission.score > 0)
  assert.ok(original.some((e) => !e.mesh.parent))
  assert.ok(original.some((e) => e.velocity.x !== 0))
  assert.equal(pilots.size, mission.enemies.length)
  mission.reset()
  assert.equal(mission.score, 0)
  assert.equal(pilots.size, 3)
  assert.equal(mission.combat.rounds.length, 0)
  assert.ok(original.every((e) => !e.mesh.parent))
  assert.equal(mission.scene.children.length, 4)
})
test('a target behind the original spawn is hittable after turning around', () => {
  const { mission } = setup()
  const p = mission.player
  p.attitude.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)
  p.sync()
  const enemy = mission.enemies[0]
  enemy.position.copy(p.position).addScaledVector(p.forward, 100)
  enemy.velocity.set(0, 0, 0)
  assert.equal(mission.target(), enemy)
  mission.combat.fire(p, enemy)
  for (let i = 0; i < 36; i++) mission.combat.advance(1 / 90, mission)
  assert.equal(enemy.health, 1)
})
test('hits advance waves and restore one life, terrain damages and recovers', () => {
  const { mission } = setup()
  mission.player.position.y = 1
  mission.update(0.02, input)
  assert.equal(mission.player.health, 2)
  for (let i = 0; i < 5; i++) {
    const e = mission.enemies[0]
    for (let k = 0; k < 3; k++) mission.hit(e)
    mission.update(1.4, input)
  }
  assert.equal(mission.enemies.length, 0)
  assert.equal(mission.score, 1000)
  mission.update(1.4, input)
  assert.equal(mission.wave, 2)
  assert.equal(mission.kills, 0)
  assert.equal(mission.player.health, 3)
})
test('an enemy can lead and hit the player from behind', () => {
  const { mission } = setup()
  const e = mission.enemies[0]
  e.position.copy(mission.player.position)
  e.position.z += 80
  e.command = { fire: true }
  mission.nextAttack = 0
  mission.attack(e)
  assert.equal(mission.combat.rounds.length, 1)
  for (let i = 0; i < 100; i++) {
    mission.player.fly(1 / 90, input)
    mission.combat.advance(1 / 90, mission)
  }
  assert.equal(mission.player.health, 2)
})

test('a pilot reversing its command must first unwind its current turn', () => {
  const { mission } = setup()
  const enemy = mission.enemies[0]
  const command = { direction: [1, 0, 0], speed: 105 }
  enemy.pilot.decide = () => command
  mission.update(0.8, input)
  assert.ok(enemy.yawRate < -0.4)
  assert.ok(enemy.speed < enemy.spec.speed)
  command.direction = [-1, 0, 0]
  const heading = enemy.heading
  mission.update(0.15, input)
  assert.ok(enemy.heading > heading)
  mission.update(1, input)
  assert.ok(enemy.heading < heading)
})
