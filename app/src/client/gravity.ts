import type {Checkpoint} from './checkpoint.ts';
import './gravity.css'
import {
  closeGravityCircuit, createGravityLevels, exchangeGravityProbe, gravityCanExchange,
  gravitySwitchInReach, gravityVector, isGravitySlowed,
  startGravityRun, stepGravity, turnGravity,
} from '../shared/gravity.ts'
import type { GravityDirection, GravityLevel, GravityOptions, GravityPoint, GravityRun } from '../shared/gravity.ts'

const controls = [
  { direction: 'left', arrow: '←', label: 'Влево', key: 'ArrowLeft' },
  { direction: 'up', arrow: '↑', label: 'Вверх', key: 'ArrowUp' },
  { direction: 'down', arrow: '↓', label: 'Вниз', key: 'ArrowDown' },
  { direction: 'right', arrow: '→', label: 'Вправо', key: 'ArrowRight' },
] as const

function drawGravity(
  context: CanvasRenderingContext2D,
  level: GravityLevel,
  run: GravityRun,
  trail: readonly GravityPoint[],
  time: number,
) {
  const { width, height } = level
  const background = context.createRadialGradient(width * 0.63, 2, 0, width * 0.63, 2, width * 0.76)
  background.addColorStop(0, '#30396a')
  background.addColorStop(1, '#101327')
  context.fillStyle = background
  context.fillRect(0, 0, width, height)
  for (let star = 0; star < 100; star++) {
    const x = ((star * 1237 + level.seed % 79) % 14731) / 14731 * width
    const y = ((star * 7829 + level.seed % 97) % 13763) / 13763 * height
    context.fillStyle = star % 6 === 0 ? '#bce2efaa' : '#c4cdf249'
    context.fillRect(x, y, star % 6 === 0 ? 0.04 : 0.02, star % 6 === 0 ? 0.04 : 0.02)
  }

  level.tiles.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '.') continue
      context.fillStyle = '#303d65'
      context.fillRect(x, y, 1, 1)
      context.fillStyle = '#162037'
      context.fillRect(x + 0.07, y + 0.07, 0.86, 0.86)
      context.fillStyle = '#35496e'
      context.fillRect(x + 0.46, y + 0.46, 0.08, 0.08)
    }
  })

  const circle = (x: number, y: number, radius: number, color: string) => {
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fillStyle = color
    context.fill()
  }

  for (const tile of level.slowZones) {
    const x = tile.x + 0.5
    const y = tile.y + 0.5
    context.fillStyle = '#243d61'
    context.fillRect(tile.x + 0.08, tile.y + 0.08, 0.84, 0.84)
    for (let dot = 0; dot < 5; dot++) {
      const angle = dot * Math.PI * 2 / 5 + time * 0.7
      circle(x + Math.cos(angle) * 0.28, y + Math.sin(angle) * 0.28, 0.028, '#91c5ff')
    }
    context.font = 'bold 0.36px system-ui'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = '#c9deff'
    context.fillText('Ⅱ', x, y)
  }

  level.circuits.forEach(({ switch: plate, gate }, index) => {
    const active = run.circuits[index]
    const color = active ? '#8df4bf' : index === 0 ? '#f5aeff' : '#ffba83'
    const switchX = plate.x + 0.5
    const switchY = plate.y + 0.5
    circle(switchX, switchY, 0.41, active ? '#163839' : '#392850')
    context.lineWidth = 0.045
    context.strokeStyle = color
    context.stroke()
    context.font = 'bold 0.34px system-ui'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillStyle = color
    context.fillText(active ? '✓' : String(index + 1), switchX, switchY)
    for (let slat = 0; slat < 3; slat++) {
      const inset = active ? 0.21 : 0.83
      const x = gate.x + (active ? 0.39 : 0.085)
      const y = gate.y + 0.21 + slat * 0.25
      context.fillStyle = color
      context.fillRect(x, y, inset, 0.085)
    }
  })

  if (level.exchange && run.probePosition) {
    const { dock, probe, glass } = level.exchange
    const ready = gravityCanExchange(level, run)
    context.fillStyle = '#74d5ff3d'
    context.fillRect(glass.x + 0.12, glass.y + 0.1, 0.76, 0.8)
    context.strokeStyle = '#84d8fa'
    context.lineWidth = 0.045
    context.strokeRect(glass.x + 0.12, glass.y + 0.1, 0.76, 0.8)
    context.beginPath()
    context.moveTo(glass.x + 0.28, glass.y + 0.63)
    context.lineTo(glass.x + 0.65, glass.y + 0.26)
    context.moveTo(glass.x + 0.51, glass.y + 0.74)
    context.lineTo(glass.x + 0.73, glass.y + 0.52)
    context.stroke()

    for (const tile of [dock, probe]) {
      context.setLineDash([0.11, 0.08])
      circle(tile.x + 0.5, tile.y + 0.5, 0.43, '#ee9c3a21')
      context.strokeStyle = ready ? '#fff1aa' : '#dcad6f'
      context.stroke()
      context.setLineDash([])
    }

    const { x, y } = run.probePosition
    circle(x, y, 0.23, '#ffcb79')
    context.lineWidth = 0.05
    context.strokeStyle = '#855024'
    context.stroke()
    context.fillStyle = '#553c30'
    context.font = 'bold 0.26px system-ui'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('↔', x, y)
  }

  level.samples.forEach((sample, index) => {
    if (run.samples[index]) return
    const x = sample.x + 0.5
    const y = sample.y + 0.5 + Math.sin(time * 2 + index) * 0.05
    circle(x, y, 0.38, '#0fa18f37')
    context.beginPath()
    context.moveTo(x, y - 0.25)
    context.lineTo(x + 0.19, y)
    context.lineTo(x, y + 0.25)
    context.lineTo(x - 0.19, y)
    context.closePath()
    context.fillStyle = '#8ffbe1'
    context.fill()
    context.strokeStyle = '#d9fff6'
    context.lineWidth = 0.025
    context.stroke()
  })

  const exitOpen = run.samples.every(Boolean) && run.circuits.every(Boolean)
  const exitX = level.exit.x + 0.5
  const exitY = level.exit.y + 0.5
  circle(exitX, exitY, 0.42, exitOpen ? '#2b896e' : '#41496c')
  context.strokeStyle = exitOpen ? '#baffd2' : '#b9c3e3'
  context.lineWidth = 0.05
  context.stroke()
  context.font = 'bold 0.35px system-ui'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = '#edfff8'
  context.fillText(exitOpen ? '↗' : '⤫', exitX, exitY)

  trail.forEach((point, index) => {
    const opacity = (index + 1) / (trail.length + 1)
    circle(point.x, point.y, 0.035 + opacity * 0.06, `rgba(120, 241, 218, ${opacity * 0.52})`)
  })

  const { x, y } = run.position
  const force = gravityVector[run.direction]
  context.save()
  context.translate(x, y)
  context.rotate(Math.atan2(force.y, force.x) - Math.PI / 2)
  circle(0, 0, 0.29, '#9fffd341')
  context.fillStyle = '#eff7ff'
  context.beginPath()
  context.roundRect(-0.22, -0.22, 0.44, 0.44, 0.16)
  context.fill()
  context.fillStyle = '#1b374b'
  context.beginPath()
  context.roundRect(-0.17, -0.13, 0.34, 0.22, 0.1)
  context.fill()
  circle(-0.064, -0.023, 0.022, '#aaffd8')
  circle(0.064, -0.023, 0.022, '#aaffd8')
  context.fillStyle = '#ffcb79'
  context.fillRect(-0.073, 0.14, 0.146, 0.025)
  context.restore()
}

export function mountGravity(
  host: HTMLElement,
  seed: number,
  options?: GravityOptions,
  levels?: readonly GravityLevel[],
  checkpoint?: Checkpoint,
): () => void {
  const route = levels?.length ? levels : createGravityLevels(seed, options)
  let levelIndex = checkpoint?.stage ?? 0
  let level = route[levelIndex]
  let run = startGravityRun(level)
  const section = document.createElement('section')
  section.className = 'gravity-expedition'
  section.setAttribute('aria-label', 'Экспедиция в мир с изменяемой гравитацией')
  section.innerHTML = `
    <header class="gravity-expedition__header">
      <div>
        <p>Полевой журнал</p>
        <h2>Гравитационная экспедиция</h2>
      </div>
      <button type="button" class="gravity-expedition__reset" aria-label="Начать экспедицию сначала">↺</button>
    </header>
    <div class="gravity-expedition__stats">
      <span data-gravity-sector></span><span data-gravity-samples></span><span data-gravity-field></span>
    </div>
    <div class="gravity-expedition__map">
      <canvas aria-label="Карта пещеры с капсулой, кристаллами, выключателями и шлюзом"></canvas>
      <div class="gravity-expedition__win" hidden>
        <strong data-gravity-win-title></strong>
        <span data-gravity-result></span>
        <button type="button" data-gravity-again>Сыграть снова</button>
      </div>
    </div>
    <p class="gravity-expedition__hint" role="status" data-voice="gravity"></p>
    <div class="gravity-expedition__controls" aria-label="Направление гравитации">
      ${controls.map(({ direction, arrow, label }) => `
        <button type="button" data-gravity-direction="${direction}" aria-label="Гравитация: ${label}">
          <span aria-hidden="true">${arrow}</span><small>${label}</small>
        </button>`).join('')}
    </div>
    <div class="gravity-expedition__actions">
      <button type="button" class="gravity-expedition__switch" disabled>Замкнуть цепь</button>
      <button type="button" class="gravity-expedition__exchange" disabled hidden>Обменяться с зондом</button>
    </div>
  `
  host.append(section)
  const canvas = section.querySelector('canvas')!
  const context = canvas.getContext('2d')
  const sector = section.querySelector<HTMLElement>('[data-gravity-sector]')!
  const winTitle = section.querySelector<HTMLElement>('[data-gravity-win-title]')!
  const again = section.querySelector<HTMLButtonElement>('[data-gravity-again]')!
  const samples = section.querySelector<HTMLElement>('[data-gravity-samples]')!
  const field = section.querySelector<HTMLElement>('[data-gravity-field]')!
  const hint = section.querySelector<HTMLElement>('.gravity-expedition__hint')!
  const switchButton = section.querySelector<HTMLButtonElement>('.gravity-expedition__switch')!
  const exchangeButton = section.querySelector<HTMLButtonElement>('.gravity-expedition__exchange')!
  const win = section.querySelector<HTMLElement>('.gravity-expedition__win')!
  const result = section.querySelector<HTMLElement>('[data-gravity-result]')!
  const directionButtons = [...section.querySelectorAll<HTMLButtonElement>('[data-gravity-direction]')]
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const trail: GravityPoint[] = []
  const controller = new AbortController()
  const { signal } = controller
  let lastTime = 0
  let animation = 0
  let displayState = ''
  let pointer: { id: number; x: number; y: number } | undefined

  const paint = (time: number) => {
    if (!context) return
    const bounds = canvas.getBoundingClientRect()
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(1, Math.round(bounds.width * ratio))
    const height = Math.max(1, Math.round(bounds.height * ratio))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    context.setTransform(width / level.width, 0, 0, height / level.height, 0, 0)
    drawGravity(context, level, run, reducedMotion.matches ? [] : trail, reducedMotion.matches ? 0 : time)
  }

  const updateText = () => {
    const count = run.samples.filter(Boolean).length
    const nearbySwitch = gravitySwitchInReach(level, run)
    const slowed = isGravitySlowed(level, run.position)
    const exchangeReady = gravityCanExchange(level, run)
    const crossedGlass = level.exchange && run.probePosition && Math.floor(run.probePosition.x) === level.exchange.dock.x
    const state = [levelIndex, count, nearbySwitch, slowed, exchangeReady, crossedGlass, run.won, run.direction, run.turns].join('/')
    if (state === displayState) return
    displayState = state
    const current = controls.find(({ direction }) => direction === run.direction)!
    sector.textContent = `Сектор ${levelIndex + 1}/${route.length}`
    samples.textContent = `◆ Кристаллы ${count}/${level.samples.length}`
    field.textContent = `${current.arrow} Гравитация ${current.label.toLowerCase()}`
    switchButton.disabled = run.won || nearbySwitch < 0
    exchangeButton.hidden = !level.exchange
    exchangeButton.disabled = !exchangeReady
    switchButton.textContent = nearbySwitch < 0 ? 'Замкнуть цепь' : `Замкнуть цепь ${nearbySwitch + 1}`
    for (const button of directionButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.gravityDirection === run.direction))
      button.disabled = run.won
    }
    let instruction = run.turns === 0 ? 'Нажми стрелку к розовой плите. Капсула упадёт в эту сторону.' :
      'Собери бирюзовые кристаллы и доберись до круглого шлюза.'
    if (slowed) instruction = 'Здесь время замедляется. Капсула проходит поле медленнее.'
    if (count === level.samples.length) instruction = 'Все кристаллы собраны. Направь капсулу к шлюзу.'
    if (nearbySwitch >= 0) instruction = 'Капсула на плите. Замкни цепь, чтобы открыть ворота.'
    if (count === level.samples.length && level.exchange && !crossedGlass) {
      instruction = 'Останови капсулу в золотом круге у стекла. За ним ждёт зонд.'
    }
    if (exchangeReady && !crossedGlass) instruction = 'Обменяйся с зондом, чтобы попасть за стекло.'
    if (run.won) instruction = 'Образцы доставлены на борт.'
    if (hint.textContent !== instruction) hint.textContent = instruction
    if (run.won) {
      const final = levelIndex === route.length - 1
      winTitle.textContent = final ? 'Экспедиция завершена' : 'Сектор исследован'
      result.textContent = `Кристаллы на борту · Повороты гравитации: ${run.turns}`
      again.textContent = final ? 'Сыграть снова' : 'Следующий сектор'
    }
    win.hidden = !run.won
  }

  const turn = (direction: GravityDirection) => {
    run = turnGravity(run, direction)
    updateText()
  }
  const closeCircuit = () => {
    const previous = run
    run = closeGravityCircuit(level, run)
    updateText()
    if (previous !== run) hint.textContent = 'Цепь замкнута. Ворота открыты.'
  }
  const exchangeProbe = () => {
    const previous = run
    run = exchangeGravityProbe(level, run)
    if (run === previous) return
    trail.length = 0
    updateText()
  }
  const reset = () => {
    run = startGravityRun(level)
    trail.length = 0
    updateText()
  }

  section.querySelector('.gravity-expedition__reset')!.addEventListener('click', reset, { signal })
  again.addEventListener('click', () => {
    levelIndex = (levelIndex + 1) % route.length
    checkpoint?.change(levelIndex)
    level = route[levelIndex]
    reset()
    directionButtons[0].focus()
  }, { signal })
  switchButton.addEventListener('click', closeCircuit, { signal })
  exchangeButton.addEventListener('click', exchangeProbe, { signal })
  directionButtons.forEach((button, index) => {
    button.addEventListener('click', () => turn(controls[index].direction), { signal })
  })
  section.addEventListener('keydown', event => {
    const command = controls.find(({ key }) => key === event.key)
    if (command) {
      event.preventDefault()
      turn(command.direction)
    }
    if (event.code === 'Space' && event.target === canvas) {
      if (gravityCanExchange(level, run)) {
        event.preventDefault()
        exchangeProbe()
      } else if (gravitySwitchInReach(level, run) >= 0) {
        event.preventDefault()
        closeCircuit()
      }
    }
  }, { signal })
  canvas.tabIndex = 0
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
    canvas.setPointerCapture(event.pointerId)
  }, { signal })
  canvas.addEventListener('pointercancel', () => { pointer = undefined }, { signal })
  canvas.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y
    pointer = undefined
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return
    turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'))
  }, { signal })

  if (!context) hint.textContent = 'Карта недоступна в этом браузере.'
  else {
    let accumulator = 0
    const frame = (timestamp: number) => {
      accumulator += Math.min(lastTime ? (timestamp - lastTime) / 1000 : 0, 0.05)
      lastTime = timestamp
      while (accumulator >= 1 / 120) {
        run = stepGravity(level, run, 1 / 120)
        accumulator -= 1 / 120
      }
      if (!reducedMotion.matches && run.speed > 0.2 && !run.won) {
        trail.push(run.position)
        if (trail.length > 10) trail.shift()
      } else if (trail.length) trail.shift()
      updateText()
      paint(timestamp / 1000)
      animation = requestAnimationFrame(frame)
    }
    updateText()
    paint(0)
    animation = requestAnimationFrame(frame)
  }

  return () => {
    controller.abort()
    cancelAnimationFrame(animation)
    section.remove()
  }
}
