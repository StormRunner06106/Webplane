import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { packAircraft } from '../scripts/aircraft.mjs'
import { unpackAircraft } from '../src/web.js'
import { aircraftModel, makePlane, modelKey, escortPaint, teammatePaint } from '../src/aircraft.js'
import { canopyGlass, markingSlot } from '../src/livery.js'
import mission from '../backend/mission.json' with { type: 'json' }

test('baked aircraft retain geometry, team colors and the complete BC4 mip chains', () => {
  const bytes = gunzipSync(packAircraft(mission))
  const { bodies, textures } = unpackAircraft(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
  )
  const models = new Map(bodies)
  assert.equal(models.size, 16)
  for (const jet of [false, true]) {
    for (const [foe, paint, heavy = false] of [
      [false, jet ? mission.jet.paint : mission.player.paint],
      [true, mission.enemyPaint],
      [false, escortPaint],
      [false, teammatePaint],
      [false, escortPaint, true],
    ]) {
      const plane = makePlane(foe, paint, jet, heavy)
      const { body, canopy } = models.get(modelKey(foe, paint, jet, heavy))
      assert.ok(canopy)
      assert.equal(plane.getObjectByName('canopy').material, canopyGlass)
      assert.equal(Boolean(plane.material.defines.ENEMY), foe)
      assert.equal(Boolean(plane.material.defines.BOMBER), heavy)
      for (const name of ['position', 'color', 'normal']) {
        assert.deepEqual(body.attributes[name].array, plane.geometry.attributes[name].array)
        assert.deepEqual(
          canopy?.attributes[name].array,
          plane.getObjectByName('canopy')?.geometry.attributes[name].array
        )
      }
      assert.equal(body.attributes.paintPosition, body.attributes.position)
      assert.equal(plane.geometry.attributes.paintPosition, plane.geometry.attributes.position)
      if (heavy || (!foe && paint !== escortPaint && paint !== teammatePaint)) continue
      const low = models.get(modelKey(foe, paint, jet, false, true))
      const distant = aircraftModel(foe, paint, jet, false, true)
      assert.ok(low.body.attributes.position.count < body.attributes.position.count * 0.65)
      for (const key of ['body', 'canopy']) {
        for (const attribute of ['position', 'normal', 'color']) {
          assert.deepEqual(
            low[key]?.attributes[attribute].array,
            distant[key]?.attributes[attribute].array
          )
        }
      }
    }
    const fighter = textures[markingSlot(jet, false)]
    const bomber = textures[markingSlot(jet, true)]
    assert.notDeepEqual(fighter[0].data, bomber[0].data)
  }
  assert.equal(textures.length, 4)
  assert.notDeepEqual(textures[2][0].data, textures[3][0].data)
  for (const levels of textures) {
    assert.equal(levels.length, 11)
    for (const [index, level] of levels.entries()) {
      const size = 1024 >> index
      assert.equal(level.width, size)
      assert.equal(level.height, size)
      assert.equal(level.data.byteLength, Math.ceil(size / 4) ** 2 * 8)
    }
    assert.ok(levels[0].data.some((v, i) => i % 8 === 0 && v > 128))
  }
})
