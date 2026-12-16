export const petCare = {
  drink: { name: 'Напоить', icon: '💧' },
  groom: { name: 'Причесать', icon: '🪮' },
  play: { name: 'Поиграть', icon: '🪁' },
} as const

export const petTricks = {
  spin: { name: 'Поворот', gesture: 'Кружится на месте', icon: '↻' },
  jump: { name: 'Прыжок', gesture: 'Подпрыгивает', icon: '↑' },
  wave: { name: 'Привет', gesture: 'Машет лапкой', icon: '✦' },
} as const

export type PetCare = keyof typeof petCare
export type PetTrick = keyof typeof petTricks

const creatures = [
  { name: 'Лунозаяц', icon: '🐇', color: '#b289dc', temperament: 'quiet', care: ['drink', 'groom'] },
  { name: 'Мохолис', icon: '🦊', color: '#e48066', temperament: 'lively', care: ['play', 'drink'] },
  { name: 'Радугеккон', icon: '🦎', color: '#73ad8b', temperament: 'lively', care: ['drink', 'play'] },
  { name: 'Пухосова', icon: '🦉', color: '#c88d5a', temperament: 'quiet', care: ['groom', 'drink'] },
  { name: 'Облакоёж', icon: '🦔', color: '#8089ce', temperament: 'quiet', care: ['groom', 'play'] },
  { name: 'Искрокот', icon: '🐈', color: '#dd849b', temperament: 'lively', care: ['play', 'groom'] },
] as const

const clients = [
  { name: 'Мира', icon: '👩🏽‍🚀' },
  { name: 'Тим', icon: '🧑🏻‍🌾' },
  { name: 'Яна', icon: '👩🏾‍🎨' },
  { name: 'Лев', icon: '🧑🏼‍🍳' },
  { name: 'Ника', icon: '👩🏻‍🔧' },
] as const

const tricks: PetTrick[] = ['spin', 'jump', 'wave']
export const petShiftCount = 3

interface ShopPet {
  id: number
  name: string
  icon: string
  color: string
  temperament: 'quiet' | 'lively'
  care: readonly PetCare[]
  trick: PetTrick
  trustSteps?: 1 | 2
}

interface ShopClient {
  name: string
  icon: string
  petId: number
  arrival: number
  patience: number
}

export interface PetOptions {
  clientCount?: number
  patienceBonus?: number
}

export interface PetLevel {
  stage: number
  pets: ShopPet[]
  clients: ShopClient[]
  penCount: number
}

interface PetProgress {
  id: number
  pen: number | null
  careDone: number
  prompted: boolean
  trained: boolean
  adopted: boolean
  trust?: { distance: number; ready: boolean }
}

export interface PetState {
  turn: number
  pets: PetProgress[]
  outcome: 'playing' | 'won' | 'lost'
  message: string
}

export type PetAction =
  | { kind: 'place'; petId: number; pen: number }
  | { kind: 'wait' | 'approach'; petId: number }
  | { kind: 'care'; petId: number; care: PetCare }
  | { kind: 'cue'; petId: number; trick: PetTrick }
  | { kind: 'reward'; petId: number }
  | { kind: 'adopt'; petId: number }

function limitedInteger(value: number | undefined, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback
}

function seededRandom(seed: number) {
  let bits = seed >>> 0
  return (range: number) => {
    bits = (Math.imul(bits, 1664525) + 1013904223) >>> 0
    return Math.floor(bits / 4294967296 * range)
  }
}

function shuffled<T>(items: readonly T[], random: (range: number) => number): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    const other = random(index + 1)
    const item = result[index]
    result[index] = result[other]
    result[other] = item
  }
  return result
}

export function createPetLevel(seed: number, stage = 1, options: PetOptions = {}): PetLevel {
  stage = limitedInteger(stage, 1, petShiftCount, 1)
  const random = seededRandom(seed ^ Math.imul(stage, 0x9e3779b9))
  const count = limitedInteger(options.clientCount, 2, 4, stage + 1)
  const bonus = limitedInteger(options.patienceBonus, -2, 6, 0)
  const firstTemperament = random(2) ? 'quiet' : 'lively'
  const first = shuffled(creatures.filter(pet => pet.temperament === firstTemperament), random)
  const second = shuffled(creatures.filter(pet => pet.temperament !== firstTemperament), random)
  const selected = [first[0], second[0], first[1], second[1]].slice(0, count)
  const pets = selected.map((pet, id): ShopPet => ({
    ...pet,
    id,
    care: stage === 1 ? pet.care.slice(0, 1) : pet.care,
    trick: tricks[random(tricks.length)],
  }))
  if (stage > 1) {
    const shyPets = shuffled(pets, random)
    shyPets[0].trustSteps = stage === 3 ? 2 : 1
    if (stage === 3 && count >= 3) shyPets[1].trustSteps = 1
  }
  const adopters = shuffled(clients, random)
  const adoptionOrder = stage === 1 ? pets : shuffled(pets, random)
  return {
    stage,
    pets,
    penCount: 3,
    clients: adoptionOrder.map((pet, index) => ({
      ...adopters[index],
      petId: pet.id,
      arrival: index * (stage === 1 ? 3 : 4),
      patience: 10 - stage + bonus + index * (stage === 1 ? 2 : 3)
        + adoptionOrder.slice(0, index + 1).reduce((turns, pet) => turns + 2 * (pet.trustSteps ?? 0), 0),
    })),
  }
}

export function startPetLevel(level: PetLevel): PetState {
  return {
    turn: 0,
    pets: level.pets.map(pet => ({
      id: pet.id,
      pen: null,
      careDone: 0,
      prompted: false,
      trained: false,
      adopted: false,
      ...(pet.trustSteps ? { trust: { distance: pet.trustSteps, ready: false } } : {}),
    })),
    outcome: 'playing',
    message: 'Выбери питомца для первого гостя и посели его в свободный вольер.',
  }
}

export function activePetClient(level: PetLevel, state: PetState): ShopClient | undefined {
  return level.clients.find(client => !state.pets.find(pet => pet.id === client.petId)?.adopted)
}

export function playPetAction(level: PetLevel, state: PetState, action: PetAction): PetState {
  if (state.outcome !== 'playing') return state
  const pet = level.pets.find(item => item.id === action.petId)
  const progress = state.pets.find(item => item.id === action.petId)
  if (!pet || !progress || progress.adopted) return state
  const blocked = (message: string): PetState => ({ ...state, message })
  let next: PetProgress
  let message: string
  if (action.kind === 'place') {
    if (!Number.isInteger(action.pen) || action.pen < 0 || action.pen >= level.penCount || action.pen === progress.pen) return state
    if (state.pets.some(item => item.pen === action.pen)) return blocked('Этот вольер занят. Выбери свободный.')
    const neighborConflict = state.pets.some(item => item.id !== pet.id && item.pen !== null &&
      Math.abs(item.pen - action.pen) === 1 && level.pets.find(candidate => candidate.id === item.id)?.temperament !== pet.temperament)
    if (neighborConflict) return blocked('Шумный сосед тревожит тихого питомца. Оставь между ними пустой вольер.')
    next = { ...progress, pen: action.pen }
    if (progress.trust?.distance) {
      next.trust = { ...progress.trust, ready: false }
      message = pet.name + ' в вольере. Дай питомцу освоиться, прежде чем подойти.'
    } else {
      message = progress.pen === null ? pet.name + ' освоился. Пора заняться уходом.' : pet.name + ' переехал в другой вольер.'
    }
  } else {
    if (progress.pen === null) return blocked('Сначала посели питомца в вольер.')
    if (action.kind === 'wait' || action.kind === 'approach') {
      const trust = progress.trust
      if (!trust?.distance) return state
      if (action.kind === 'wait') {
        next = { ...progress, trust: { ...trust, ready: true } }
        message = 'Питомец протянул лапку. Можно сделать один шаг ближе.'
      } else if (trust.ready) {
        next = { ...progress, trust: { distance: trust.distance - 1, ready: false } }
        message = trust.distance === 1 ? 'Питомец подпустил тебя. Пора заняться уходом.' : 'Ты на шаг ближе. Дай питомцу привыкнуть.'
      } else {
        next = { ...progress, trust: { distance: pet.trustSteps ?? trust.distance, ready: false } }
        message = 'Питомец отступил. Остановись на расстоянии и дождись, пока он протянет лапку.'
      }
    } else if (progress.trust?.distance) {
      return blocked('Питомцу нужно привыкнуть к тебе, прежде чем начать уход.')
    } else if (action.kind === 'care') {
      if (progress.careDone === pet.care.length) return blocked('Уход закончен. Посмотри, какую команду подсказывает питомец.')
      if (action.care !== pet.care[progress.careDone]) return blocked('Сделай уход по порядку. Следующий шаг выделен.')
      next = { ...progress, careDone: progress.careDone + 1 }
      message = next.careDone === pet.care.length ? 'Питомец показывает любимое движение. Угадай команду!' : 'Готово! Теперь следующий шаг ухода.'
    } else {
      if (progress.careDone < pet.care.length) return blocked('Сначала закончи уход.')
      if (action.kind === 'cue') {
        if (progress.trained || progress.prompted) return state
        next = { ...progress, prompted: action.trick === pet.trick }
        message = next.prompted ? 'Команда получилась! Дай питомцу лакомство.' : 'Питомец показал другое движение. Попробуй ещё раз.'
      } else if (action.kind === 'reward') {
        if (progress.trained) return state
        if (!progress.prompted) return blocked('Дай лакомство после правильной команды.')
        next = { ...progress, trained: true }
        message = 'Питомец запомнил команду и готов к встрече!'
      } else {
        const client = activePetClient(level, state)
        if (!client || client.petId !== pet.id || client.arrival > state.turn) return blocked('Гость ещё не у стойки. Посмотри очередь.')
        if (!progress.trained) return blocked('Покажи команду и награди питомца. Тогда он готов к встрече.')
        next = { ...progress, adopted: true, pen: null }
        message = client.name + ' забирает питомца домой!'
      }
    }
  }

  const pets = state.pets.map(item => item.id === pet.id ? next : item)
  const turn = state.turn + 1
  if (pets.every(item => item.adopted)) return { pets, turn, outcome: 'won', message: 'Все питомцы нашли новый дом!' }
  const updated: PetState = { pets, turn, outcome: 'playing', message }
  const client = activePetClient(level, updated)
  if (client && turn > client.arrival + client.patience) {
    return { ...updated, outcome: 'lost', message: client.name + ' ушёл из очереди. В следующей попытке первым подготовь питомца для гостя у стойки.' }
  }
  return updated
}
