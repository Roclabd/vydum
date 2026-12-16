import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activePetClient, createPetLevel, playPetAction, startPetLevel } from '../src/shared/pets.ts'
import type { PetLevel, PetState, PetTrick } from '../src/shared/pets.ts'

function earnTrust(level: PetLevel, state: PetState, petId: number) {
  const pet = level.pets.find(item => item.id === petId)!
  for (let distance = pet.trustSteps ?? 0; distance > 0; distance--) {
    state = playPetAction(level, state, { kind: 'wait', petId })
    state = playPetAction(level, state, { kind: 'approach', petId })
  }
  return state
}

function finishInQueueOrder(level: PetLevel) {
  let state = startPetLevel(level)
  for (const customer of level.clients) {
    const pet = level.pets.find(item => item.id === customer.petId)!
    const petId = pet.id
    assert.equal(activePetClient(level, state)?.petId, petId)
    state = playPetAction(level, state, { kind: 'place', petId, pen: 0 })
    state = earnTrust(level, state, petId)
    for (const care of pet.care) state = playPetAction(level, state, { kind: 'care', petId, care })
    state = playPetAction(level, state, { kind: 'cue', petId, trick: pet.trick })
    state = playPetAction(level, state, { kind: 'reward', petId })
    state = playPetAction(level, state, { kind: 'adopt', petId })
    assert(state.pets.find(item => item.id === petId)?.adopted)
  }
  return state
}

test('pets: seeds preserve their shifts and generate distinct queuing and training puzzles', () => {
  const layouts = Array.from({ length: 20 }, (_, seed) => createPetLevel(seed, 3))
  assert.deepEqual(layouts[5], createPetLevel(5, 3))
  assert(new Set(layouts.map(level => JSON.stringify(level.pets))).size > 10)
  assert(new Set(layouts.map(level => level.clients.map(client => client.petId).join(','))).size > 5)
  assert.equal(createPetLevel(0).pets.length, 2)
  assert.equal(createPetLevel(0, 3).pets.length, 4)
})

test('pets: every generated shift is beatable even with minimum patience', () => {
  for (let seed = -10; seed < 100; seed++) {
    for (const stage of [1, 2, 3]) {
      for (const clientCount of [2, 3, 4]) {
        const level = createPetLevel(seed, stage, { clientCount, patienceBonus: -2 })
        const state = finishInQueueOrder(level)
        assert.equal(state.outcome, 'won')
        assert(state.pets.every(pet => pet.pen === null))
        assert.equal(activePetClient(level, state), undefined)
        assert.equal(playPetAction(level, state, { kind: 'place', petId: 0, pen: 1 }), state)
      }
    }
  }
})

test('pets: neighboring temperament constrains placement and can be resolved by moving', () => {
  const level = createPetLevel(21, 3)
  const [first, second, third] = level.pets
  let state = startPetLevel(level)
  state = playPetAction(level, state, { kind: 'place', petId: first.id, pen: 1 })
  const conflict = playPetAction(level, state, { kind: 'place', petId: second.id, pen: 2 })
  assert.equal(conflict.turn, state.turn)
  assert.match(conflict.message, /шумный сосед/i)
  state = playPetAction(level, state, { kind: 'place', petId: third.id, pen: 2 })
  assert.equal(state.pets[third.id].pen, 2)
  state = playPetAction(level, state, { kind: 'place', petId: third.id, pen: 0 })
  state = playPetAction(level, state, { kind: 'place', petId: first.id, pen: 0 })
  assert.equal(state.pets[first.id].pen, 1)
  assert.match(state.message, /занят/)
  state = playPetAction(level, state, { kind: 'place', petId: third.id, pen: 2 })
  state = playPetAction(level, state, { kind: 'place', petId: first.id, pen: 0 })
  state = playPetAction(level, state, { kind: 'place', petId: third.id, pen: 1 })
  assert.equal(state.pets[third.id].pen, 1)
})

test('pets: care steps gate gesture, correct gesture gates reward and reward gates adoption', () => {
  const level = createPetLevel(21, 2, { patienceBonus: 6 })
  const petId = level.clients[0].petId
  const pet = level.pets[petId]
  let state = startPetLevel(level)
  state = playPetAction(level, state, { kind: 'place', petId, pen: 0 })
  state = earnTrust(level, state, petId)
  state = playPetAction(level, state, { kind: 'care', petId, care: pet.care[1] })
  assert.equal(state.pets[petId].careDone, 0)
  state = playPetAction(level, state, { kind: 'cue', petId, trick: pet.trick })
  assert.equal(state.pets[petId].prompted, false)
  for (const care of pet.care) state = playPetAction(level, state, { kind: 'care', petId, care })
  const wrong: PetTrick = pet.trick === 'jump' ? 'wave' : 'jump'
  const turn = state.turn
  state = playPetAction(level, state, { kind: 'cue', petId, trick: wrong })
  assert.equal(state.turn, turn + 1)
  state = playPetAction(level, state, { kind: 'reward', petId })
  assert.equal(state.pets[petId].trained, false)
  state = playPetAction(level, state, { kind: 'cue', petId, trick: pet.trick })
  state = playPetAction(level, state, { kind: 'adopt', petId })
  assert.equal(state.pets[petId].adopted, false)
  state = playPetAction(level, state, { kind: 'reward', petId })
  state = playPetAction(level, state, { kind: 'adopt', petId })
  assert.equal(state.pets[petId].adopted, true)
})

test('pets: waiting at a safe distance earns trust, while rushing into the pen costs a turn', () => {
  const level = createPetLevel(21, 3, { patienceBonus: 6 })
  const pet = level.pets.find(item => item.trustSteps === 2)!
  const petId = pet.id
  let state = startPetLevel(level)
  state = playPetAction(level, state, { kind: 'place', petId, pen: 0 })
  const blocked = playPetAction(level, state, { kind: 'care', petId, care: pet.care[0] })
  assert.equal(blocked.pets[petId].careDone, 0)
  assert.equal(blocked.turn, state.turn)
  state = playPetAction(level, state, { kind: 'wait', petId })
  assert.deepEqual(state.pets[petId].trust, { distance: 2, ready: true })
  state = playPetAction(level, state, { kind: 'approach', petId })
  assert.deepEqual(state.pets[petId].trust, { distance: 1, ready: false })
  const turn = state.turn
  state = playPetAction(level, state, { kind: 'approach', petId })
  assert.deepEqual(state.pets[petId].trust, { distance: 2, ready: false })
  assert.equal(state.turn, turn + 1)
  state = earnTrust(level, state, petId)
  state = playPetAction(level, state, { kind: 'care', petId, care: pet.care[0] })
  assert.equal(state.pets[petId].careDone, 1)
})

test('pets: old level snapshots without trustSteps still allow care immediately', () => {
  const level = JSON.parse(JSON.stringify(createPetLevel(21, 3))) as PetLevel
  for (const pet of level.pets) delete pet.trustSteps
  const state = finishInQueueOrder(level)
  assert.equal(state.outcome, 'won')
  assert(state.pets.every(pet => !('trust' in pet)))
})

test('pets: queue priority matters and changing pens spends the guest’s patience', () => {
  const level = createPetLevel(0, 1, { patienceBonus: -2 })
  const petId = level.clients[1].petId
  const pet = level.pets[petId]
  let state = startPetLevel(level)
  state = playPetAction(level, state, { kind: 'place', petId, pen: 0 })
  state = playPetAction(level, state, { kind: 'care', petId, care: pet.care[0] })
  state = playPetAction(level, state, { kind: 'cue', petId, trick: pet.trick })
  state = playPetAction(level, state, { kind: 'reward', petId })
  state = playPetAction(level, state, { kind: 'adopt', petId })
  assert.equal(state.pets[petId].adopted, false)
  for (let i = 0; i < level.clients[0].patience; i++) {
    state = playPetAction(level, state, { kind: 'place', petId, pen: i % 2 + 1 })
  }
  assert.equal(state.outcome, 'lost')
  assert.match(state.message, /ушёл из очереди/)
})
