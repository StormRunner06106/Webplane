import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { controller } from '../src/pilot-worker.js'

const module = new WebAssembly.Module(readFileSync(new URL('../src/pilot.wasm', import.meta.url)))
const chase = {
  age: 8,
  wave: 1,
  slot: 0,
  position: [0, 104, 115],
  velocity: [0, 0, -71],
  target: [0, 104, 0],
  targetVelocity: [0, 0, -68],
  threat: false,
  floor: 0,
}

test('the bundled module gives each pilot independent memory', () => {
  const first = controller(module)
  const second = controller(module)
  assert.equal(first({ ...chase, threat: true }).mode, 'evade')
  assert.equal(first({ ...chase, age: 8.4 }).fire, false)
  assert.equal(second(chase).fire, true)
  assert.equal(first({ ...chase, age: 10 }).mode, 'attack')
})

test('a pilot attacks on the inbound pass and breaks off before crossing the player', () => {
  for (const modern of [false, true]) {
    const think = controller(module)
    const inbound = { ...chase, modern, velocity: [0, 0, -103], targetVelocity: [0, 0, 91] }
    assert.equal(think({ ...inbound, position: [0, 104, 405] }).mode, 'attack')
    assert.equal(think({ ...inbound, position: [0, 104, 280], age: 8.7 }).mode, 'extend')
    assert.equal(think({ ...inbound, searching: true, age: 12 }).mode, 'patrol')
  }
})

test('an unseen attacker prompts an evasive break without revealing its position', () => {
  const unseen = { ...chase, searching: true, threat: true, targetVelocity: [0, 0, 0] }
  const one = controller(module)(unseen)
  const two = controller(module)({ ...unseen, target: [730, 90, -300] })
  assert.equal(one.mode, 'evade')
  assert.equal(one.fire, false)
  assert.deepEqual(one.direction, two.direction)
})

test('steering stays finite when reversing, climbing vertically, and crossing paths', () => {
  const think = controller(module)
  for (const velocity of [[0, 70, 0], [0, 0, 0], [0, 0, 80]]) {
    for (const position of [chase.position, chase.target]) {
      const action = think({ ...chase, position, velocity })
      assert.ok(Math.abs(Math.hypot(...action.direction) - 1) < 1e-5)
      assert.ok(action.speed >= 52 && action.speed <= 108)
    }
  }
})
