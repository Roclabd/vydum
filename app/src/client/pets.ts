import type {Checkpoint} from './checkpoint.ts';
import {
  activePetClient, createPetLevel, petCare, petShiftCount, petTricks, playPetAction, startPetLevel,
} from '../shared/pets.ts'
import type { PetAction, PetCare, PetLevel, PetOptions, PetTrick } from '../shared/pets.ts'
import './pets.css'

function htmlText(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

function petColor(value: string): string {
  return /^#[a-f\d]{6}$/i.test(value) ? value : '#e1bf80'
}

export function mountPets(host: HTMLElement, seed: number, options?: PetOptions, levels?: readonly PetLevel[], checkpoint?: Checkpoint): () => void {
  let stage = (checkpoint?.stage ?? 0) + 1
  const levelFor = (shift: number) => levels?.find(level => level.stage === shift) ?? createPetLevel(seed, shift, options)
  let level = levelFor(stage)
  let state = startPetLevel(level)
  let selected = activePetClient(level, state)?.petId ?? 0

  const root = document.createElement('section')
  root.className = 'pet-shop'
  root.setAttribute('aria-label', 'Магазин необычных питомцев')
  host.append(root)

  function render() {
    const focused = root.contains(document.activeElement) && document.activeElement instanceof HTMLElement
      ? document.activeElement.dataset.petButton
      : undefined
    const client = activePetClient(level, state)
    const pet = level.pets.find(item => item.id === selected)!
    const progress = state.pets.find(item => item.id === selected)!
    const trust = progress.trust?.distance ? progress.trust : null
    const adopted = state.pets.filter(item => item.adopted).length
    const turnsLeft = client ? client.arrival + client.patience - state.turn + 1 : 0
    const canAdopt = client?.petId === pet.id && client.arrival <= state.turn
    const careButtons = Object.entries(petCare).map(([id, care]) => `
      <button type="button" class="${id === pet.care[progress.careDone] ? 'pet-primary' : ''}" data-pet-button="care-${id}">
        <span aria-hidden="true">${care.icon}</span> ${care.name}
      </button>`).join('')
    const trickButtons = Object.entries(petTricks).map(([id, trick]) => `
      <button type="button" data-pet-button="cue-${id}"><span aria-hidden="true">${trick.icon}</span> ${trick.name}</button>`).join('')
    root.innerHTML = `
      <header class="pet-header">
        <div><p>Смена ${stage} из ${petShiftCount}</p><h2>Лавка чудо-зверей</h2></div>
        <span class="pet-counter" aria-label="Нашли дом: ${adopted} из ${level.pets.length}">🏡 ${adopted}/${level.pets.length}</span>
      </header>
      ${state.outcome === 'playing' ? `
        <div class="pet-queue" aria-label="Очередь">
          ${level.clients.map(item => {
            const requested = level.pets.find(candidate => candidate.id === item.petId)!
            const done = state.pets.find(candidate => candidate.id === item.petId)?.adopted
            return `<div class="pet-guest ${item === client ? 'pet-current' : ''} ${done ? 'pet-done' : ''}">
              <span class="pet-guest-icon" aria-hidden="true">${htmlText(item.icon)}</span>
              <div><strong>${htmlText(item.name)}</strong><small>За кем: ${htmlText(requested.name)}</small></div>
              <span class="pet-wait${item === client && turnsLeft <= 3 ? ' pet-urgent' : ''}">${done ? 'Дома' :
                item === client && item.arrival <= state.turn ? 'Ходов: ' + turnsLeft :
                item.arrival > state.turn ? 'Через ' + (item.arrival - state.turn) : 'В очереди'}</span>
            </div>`
          }).join('')}
        </div>
        <div class="pet-floor">
          <div class="pet-pens" role="group" aria-label="Вольеры">
            ${Array.from({ length: level.penCount }, (_, pen) => {
              const occupant = state.pets.find(item => item.pen === pen)
              const resident = occupant && level.pets.find(item => item.id === occupant.id)
              return `<button type="button" class="pet-pen" data-pet-button="pen-${pen}" ${resident ? `style="--pet-color:${petColor(resident.color)}"` : ''}>
                <span class="pet-pen-art" aria-hidden="true">${htmlText(resident?.icon ?? '+')}</span>
                <span>${htmlText(resident?.name ?? ('Вольер ' + (pen + 1)))}</span>
              </button>`
            }).join('')}
          </div>
          <div class="pet-roster" role="group" aria-label="Питомцы">
            ${level.pets.filter(item => !state.pets.find(candidate => candidate.id === item.id)?.adopted).map(item => `
              <button type="button" data-pet-button="select-${item.id}" aria-pressed="${item.id === selected}" style="--pet-color:${petColor(item.color)}">
                <span aria-hidden="true">${htmlText(item.icon)}</span><strong>${htmlText(item.name)}</strong>
                <small>${item.temperament === 'quiet' ? 'Тихий' : 'Шумный'}</small>
              </button>`).join('')}
          </div>
        </div>
        <div class="pet-workbench">
          <h3>${htmlText(pet.name)}</h3>
          ${progress.pen === null ? '<p>Коснись свободного вольера. Тихим и шумным питомцам нужен промежуток.</p>' : ''}
          ${progress.pen !== null && trust ? `
            <div class="pet-trust-track" data-ready="${trust.ready}" aria-hidden="true">
              ${[2, 1, 0].map(distance => `<span>${distance === trust.distance ? '👣' : distance === 0 ? htmlText(pet.icon) : '·'}</span>`).join('')}
            </div>
            <p>${trust.ready ? 'Протягивает лапку.' : 'Сжался и прислушивается.'} Шагов до питомца: ${trust.distance}.</p>
            <div class="pet-actions">
              <button type="button" data-pet-button="wait">Остаться на месте</button>
              <button type="button" data-pet-button="approach">Шагнуть ближе</button>
            </div>` : ''}
          ${progress.pen !== null && !trust && progress.careDone < pet.care.length ? `
            <p>Уход: ${pet.care.map((care, index) => `<span class="${index < progress.careDone ? 'pet-complete' : ''}">${petCare[care].name}</span>`).join(' → ')}</p>
            <div class="pet-actions">${careButtons}</div>` : ''}
          ${progress.pen !== null && progress.careDone === pet.care.length && !progress.prompted ? `
            <p><span class="pet-gesture pet-gesture-${pet.trick}" aria-hidden="true">${htmlText(pet.icon)}</span> ${petTricks[pet.trick].gesture}. Какую команду дать?</p>
            <div class="pet-actions">${trickButtons}</div>` : ''}
          ${progress.prompted && !progress.trained ? '<button type="button" class="pet-primary" data-pet-button="reward">🍓 Дать лакомство</button>' : ''}
          ${progress.trained ? (canAdopt
            ? '<button type="button" class="pet-primary" data-pet-button="adopt">🏡 Передать питомца</button>'
            : '<p>Готов к встрече. Можно заняться питомцем для гостя у стойки.</p>') : ''}
        </div>` : `
        <div class="pet-finish">
          <div aria-hidden="true">${state.outcome === 'won' ? '🏡' : '🪴'}</div>
          <h3>${state.outcome === 'won' ? (stage === petShiftCount ? 'Все смены завершены!' : 'Смена завершена!') : 'Время смены вышло'}</h3>
          ${state.outcome === 'won' ? `<p>Питомцев пристроено: ${adopted}. Ходов: ${state.turn}.</p>` : ''}
          <button type="button" class="pet-primary" data-pet-button="advance">${state.outcome === 'won' && stage < petShiftCount ? 'Следующая смена' :
            state.outcome === 'won' ? 'Начать сначала' : 'Повторить смену'}</button>
        </div>`}
      <p class="pet-message" role="status" data-voice="pets">${htmlText(state.message)}</p>`
    if (focused && document.activeElement === document.body) {
      const match = root.querySelector<HTMLButtonElement>(`[data-pet-button="${focused}"]`)
      const next = root.querySelector<HTMLButtonElement>('.pet-workbench .pet-primary, .pet-workbench button, .pet-finish button')
      const target = match ?? next
      target?.focus({ preventScroll: true })
    }
  }

  function apply(action: PetAction) {
    state = playPetAction(level, state, action)
    if (state.pets.find(item => item.id === selected)?.adopted) {
      selected = activePetClient(level, state)?.petId ?? selected
    }
  }

  function onClick(event: Event) {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement>('button[data-pet-button]')
    if (!button || !root.contains(button)) return
    const [kind, value] = (button.dataset.petButton ?? '').split('-')
    switch (kind) {
      case 'advance':
        if (state.outcome === 'won') stage = stage === petShiftCount ? 1 : stage + 1
        checkpoint?.change(stage - 1)
        level = levelFor(stage)
        state = startPetLevel(level)
        selected = activePetClient(level, state)?.petId ?? 0
        break
      case 'select':
        selected = Number(value)
        break
      case 'pen': {
        const pen = Number(value)
        const occupant = state.pets.find(item => item.pen === pen)
        if (occupant) selected = occupant.id
        else apply({ kind: 'place', petId: selected, pen })
        break
      }
      case 'care':
        apply({ kind: 'care', petId: selected, care: value as PetCare })
        break
      case 'cue':
        apply({ kind: 'cue', petId: selected, trick: value as PetTrick })
        break
      case 'reward':
      case 'adopt':
      case 'wait':
      case 'approach':
        apply({ kind, petId: selected })
        break
    }
    render()
  }

  root.addEventListener('click', onClick)
  render()
  return () => {
    root.removeEventListener('click', onClick)
    root.remove()
  }
}
