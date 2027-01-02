import './reference-debug.css'

import { useMemo, useState } from 'react'

import type { ImageId } from '../assets/manifest'
import { SpriteIcon } from '../assets/SpriteIcon'
import { StarRating } from '../ui/StarRating'
import {
  createReferenceGame,
  referenceObjectives,
  referenceObjectivesComplete,
  swapReferenceCells,
} from './engine'
import { orderItemLabel } from './order-items'
import type {
  ReferenceCandyModifier,
  ReferenceColor,
  ReferenceDebugLevel,
  ReferenceGameState,
  ReferenceIngredientKind,
  ReferenceObjectiveProgress,
  ReferencePiece,
  ReferenceSpecial,
} from './types'

const CANDY_SPRITES: Readonly<Record<ReferenceColor, Readonly<Record<ReferenceSpecial | 'normal', ImageId>>>> = {
  red: {
    normal: 'candy-red-normal',
    horizontal: 'candy-red-horizontal',
    vertical: 'candy-red-vertical',
    wrapped: 'candy-red-wrapped',
    fish: 'candy-red-fish',
    bomb: 'candy-color-bomb',
  },
  blue: {
    normal: 'candy-blue-normal',
    horizontal: 'candy-blue-horizontal',
    vertical: 'candy-blue-vertical',
    wrapped: 'candy-blue-wrapped',
    fish: 'candy-blue-fish',
    bomb: 'candy-color-bomb',
  },
  green: {
    normal: 'candy-green-normal',
    horizontal: 'candy-green-horizontal',
    vertical: 'candy-green-vertical',
    wrapped: 'candy-green-wrapped',
    fish: 'candy-green-fish',
    bomb: 'candy-color-bomb',
  },
  yellow: {
    normal: 'candy-yellow-normal',
    horizontal: 'candy-yellow-horizontal',
    vertical: 'candy-yellow-vertical',
    wrapped: 'candy-yellow-wrapped',
    fish: 'candy-yellow-fish',
    bomb: 'candy-color-bomb',
  },
  purple: {
    normal: 'candy-purple-normal',
    horizontal: 'candy-purple-horizontal',
    vertical: 'candy-purple-vertical',
    wrapped: 'candy-purple-wrapped',
    fish: 'candy-purple-fish',
    bomb: 'candy-color-bomb',
  },
  orange: {
    normal: 'candy-orange-normal',
    horizontal: 'candy-orange-horizontal',
    vertical: 'candy-orange-vertical',
    wrapped: 'candy-orange-wrapped',
    fish: 'candy-orange-fish',
    bomb: 'candy-color-bomb',
  },
}

const MODIFIER_LABELS: Readonly<Record<ReferenceCandyModifier, string>> = {
  lucky: 'Lucky',
  chameleon: 'Chameleon',
  mystery: 'Mystery',
  time: 'Time',
  'extra-moves': '+Moves',
  'sugar-key': 'Key',
}

const INGREDIENT_LABELS: Readonly<Record<ReferenceIngredientKind, string>> = {
  gummi: 'Gummi',
  sprinks: 'Sprinks',
}

const DIRECTION_ARROWS: Readonly<Record<0 | 1 | 2 | 3, string>> = {
  0: '↑',
  1: '→',
  2: '↓',
  3: '←',
}

type CellOverlayKind =
  | 'jelly'
  | 'frosting'
  | 'chocolate'
  | 'marmalade'
  | 'licorice-square'
  | 'licorice-lock'
  | 'order-lock'
  | 'sugar-chest'
  | 'magic-mixer'
  | 'cannon'
  | 'skull'
  | 'cobra'
  | 'wrapper'
  | 'tile-gummy-rope'
  | 'tile-heavy-layered'
  | 'tile-color-cluster'
  | 'tile-nest'
  | 'cake-bomb'
  | 'falling-icing'
  | 'frog'
  | 'portal'
  | 'gate'
  | 'rainbow-rapids'

type CellOverlay = Readonly<{
  key: string
  kind: CellOverlayKind
  label: string
  title: string
  tone?: string
}>

const EMPTY_OVERLAYS: readonly CellOverlay[] = []

function pushOverlay(overlays: Map<number, CellOverlay[]>, cell: number, overlay: CellOverlay): void {
  const existing = overlays.get(cell)
  if (existing) existing.push(overlay)
  else overlays.set(cell, [overlay])
}

function collectCellOverlays(state: ReferenceGameState): ReadonlyMap<number, readonly CellOverlay[]> {
  const overlays = new Map<number, CellOverlay[]>()
  const cellCount = state.rows * state.columns

  for (let cell = 0; cell < cellCount; cell++) {
    const jelly = state.jelly[cell] ?? 0
    if (jelly > 0) {
      pushOverlay(overlays, cell, {
        key: `jelly-${cell}`,
        kind: 'jelly',
        label: `Jelly ${jelly}`,
        title: `Jelly (${jelly} layer${jelly === 1 ? '' : 's'})`,
      })
    }
    const frosting = state.frosting[cell] ?? 0
    if (frosting > 0) {
      pushOverlay(overlays, cell, {
        key: `frosting-${cell}`,
        kind: 'frosting',
        label: `Frosting ${frosting}`,
        title: `Frosting (${frosting} layer${frosting === 1 ? '' : 's'})`,
      })
    }
    if (state.chocolate[cell]) {
      pushOverlay(overlays, cell, {
        key: `chocolate-${cell}`,
        kind: 'chocolate',
        label: 'Chocolate',
        title: 'Chocolate',
      })
    }
    const marmalade = state.marmalade[cell] ?? 0
    if (marmalade > 0) {
      pushOverlay(overlays, cell, {
        key: `marmalade-${cell}`,
        kind: 'marmalade',
        label: 'Marmalade',
        title: `Marmalade${marmalade > 1 ? ` (${marmalade} layers)` : ''}`,
      })
    }
    if (state.features.licoriceSquares[cell]) {
      pushOverlay(overlays, cell, {
        key: `licorice-square-${cell}`,
        kind: 'licorice-square',
        label: 'Licorice',
        title: 'Licorice square',
      })
    }
  }

  for (const cell of state.level.licoriceLocks ?? []) {
    pushOverlay(overlays, cell, {
      key: `licorice-lock-${cell}`,
      kind: 'licorice-lock',
      label: 'Lock',
      title: `Licorice lock (cell ${cell})`,
    })
  }

  for (const lock of state.features.orderLocks) {
    if (lock.unlocked) continue
    for (const cell of lock.cells) {
      pushOverlay(overlays, cell, {
        key: `order-lock-${lock.x}-${lock.y}-${cell}`,
        kind: 'order-lock',
        label: `Order ${lock.remaining}`,
        title: `Order lock: ${orderItemLabel(lock.item)} (${lock.remaining}/${lock.total} remaining)`,
      })
    }
  }

  for (const chest of state.features.sugarChests) {
    if (chest.removed) continue
    pushOverlay(overlays, chest.cell, {
      key: `sugar-chest-${chest.cell}`,
      kind: 'sugar-chest',
      label: `Chest ${chest.layers}`,
      title: `Sugar chest (${chest.layers} layers)`,
    })
  }

  for (const mixer of state.features.magicMixers) {
    if (mixer.removed) continue
    pushOverlay(overlays, mixer.cell, {
      key: `magic-mixer-${mixer.cell}`,
      kind: 'magic-mixer',
      label: 'Mixer',
      title: `Magic mixer (${mixer.hits}/${mixer.maxHits} hits, elements: ${mixer.elements.join(', ') || 'none'})`,
    })
  }

  for (const cannon of state.features.cannons) {
    const remaining = Math.max(0, cannon.ammo.length - cannon.cursor)
    const next = cannon.ammo[cannon.cursor]
    pushOverlay(overlays, cannon.cell, {
      key: `cannon-${cannon.cell}`,
      kind: 'cannon',
      label: `Cannon ${remaining}`,
      title: `Cannon (${remaining} shot${remaining === 1 ? '' : 's'} left${next ? `, next ${next}` : ''})`,
    })
  }

  for (const [index, gate] of state.features.gates.entries()) {
    const arrow = DIRECTION_ARROWS[gate.direction]
    const detail = `cell ${gate.from} → cell ${gate.to} (direction ${gate.direction}, portal ${gate.portal})`
    pushOverlay(overlays, gate.from, {
      key: `gate-from-${index}`,
      kind: 'gate',
      label: `Gate ${arrow}`,
      title: `Gate source: ${detail}`,
    })
    pushOverlay(overlays, gate.to, {
      key: `gate-to-${index}`,
      kind: 'gate',
      label: 'Gate',
      title: `Gate target: ${detail}`,
    })
  }

  for (const [index, portal] of state.features.portals.entries()) {
    const tag = `P${index + 1}`
    const tone = `ref-tone-${index % 4}`
    pushOverlay(overlays, portal.a, {
      key: `portal-a-${index}`,
      kind: 'portal',
      label: tag,
      title: `Portal ${tag} endpoint A ↔ cell ${portal.b} (uses ${portal.uses})`,
      tone,
    })
    pushOverlay(overlays, portal.b, {
      key: `portal-b-${index}`,
      kind: 'portal',
      label: tag,
      title: `Portal ${tag} endpoint B ↔ cell ${portal.a} (uses ${portal.uses})`,
      tone,
    })
  }

  for (const [index, skull] of state.features.skulls.entries()) {
    if (skull.destroyed) continue
    pushOverlay(overlays, skull.cell, {
      key: `skull-${index}`,
      kind: 'skull',
      label: `Skull ${Math.max(0, skull.maxHits - skull.hits)}`,
      title: `Skull (${skull.hits}/${skull.maxHits} hits, ${skull.pedestals.length} pedestals)`,
    })
    for (const pedestal of skull.pedestals) {
      if (pedestal === skull.cell) continue
      pushOverlay(overlays, pedestal, {
        key: `skull-pedestal-${index}-${pedestal}`,
        kind: 'skull',
        label: 'Pedestal',
        title: `Skull pedestal for cell ${skull.cell}`,
      })
    }
  }

  for (const [index, cobra] of state.features.cobras.entries()) {
    if (cobra.done) continue
    pushOverlay(overlays, cobra.cell, {
      key: `cobra-${index}`,
      kind: 'cobra',
      label: `Cobra ${cobra.charge}/${cobra.maxCharge}`,
      title: `Cobra (charge ${cobra.charge}/${cobra.maxCharge}, path ${cobra.path.length} cells)`,
    })
    pushOverlay(overlays, cobra.basket, {
      key: `cobra-basket-${index}`,
      kind: 'cobra',
      label: 'Basket',
      title: `Cobra basket (cell ${cobra.basket})`,
    })
  }

  for (const [index, wrapper] of state.features.wrappers.entries()) {
    if (wrapper.removed) continue
    const ribbonText = wrapper.ribbons.join(', ') || 'none'
    const revealText = wrapper.revealSpecial
      ? `, reveals ${wrapper.revealSpecial}${wrapper.revealColor ? ` ${wrapper.revealColor}` : ''}`
      : ''
    for (const cell of wrapper.cells) {
      pushOverlay(overlays, cell, {
        key: `wrapper-${index}-${cell}`,
        kind: 'wrapper',
        label: 'Wrapper',
        title: `Wrapper (ribbons: ${ribbonText}${revealText})`,
      })
    }
  }

  for (const [index, group] of state.features.tileGroups.entries()) {
    if (group.removed) continue
    switch (group.type) {
      case 'gummyRope':
        for (const cell of group.cells) {
          pushOverlay(overlays, cell, {
            key: `gummy-rope-${index}-${cell}`,
            kind: 'tile-gummy-rope',
            label: `Rope ${group.layers}`,
            title: `Gummy rope (${group.layers} layers)`,
          })
        }
        break
      case 'heavyLayered':
        for (const cell of group.cells) {
          pushOverlay(overlays, cell, {
            key: `heavy-layered-${index}-${cell}`,
            kind: 'tile-heavy-layered',
            label: `Heavy ${group.layers}`,
            title: `Heavy layered (${group.layers} layers)`,
          })
        }
        break
      case 'colorCluster':
        for (const piece of group.pieces) {
          if (piece.removed) continue
          pushOverlay(overlays, piece.cell, {
            key: `color-cluster-${index}-${piece.cell}`,
            kind: 'tile-color-cluster',
            label: 'Cluster',
            title: `Color cluster (${piece.color})`,
          })
        }
        break
      case 'nest':
        for (const cell of group.cells) {
          pushOverlay(overlays, cell, {
            key: `nest-${index}-${cell}`,
            kind: 'tile-nest',
            label: `Nest ${group.strength}`,
            title: `Nest (strength ${group.strength}${group.hatched ? ', hatched' : ''})`,
          })
        }
        break
    }
  }

  for (const [index, cakeBomb] of state.features.cakeBombs.entries()) {
    if (cakeBomb.removed) continue
    for (const cell of cakeBomb.cells) {
      pushOverlay(overlays, cell, {
        key: `cake-bomb-${index}-${cell}`,
        kind: 'cake-bomb',
        label: `Cake ${cakeBomb.layers}`,
        title: `Cake bomb (${cakeBomb.layers}/${cakeBomb.maxLayers} layers)`,
      })
    }
  }

  for (const [index, icing] of state.features.fallingIcing.entries()) {
    if (icing.removed) continue
    pushOverlay(overlays, icing.cell, {
      key: `falling-icing-${index}`,
      kind: 'falling-icing',
      label: `Icing ${icing.layers}`,
      title: `Falling icing (${icing.layers}/${icing.maxLayers} layers)`,
    })
  }

  const frog = state.features.frog
  if (frog && !frog.done) {
    pushOverlay(overlays, frog.cell, {
      key: 'frog',
      kind: 'frog',
      label: `Frog ${frog.fed}/${frog.stomachSize}`,
      title: `Frog (${frog.active ? 'active' : 'idle'}, fed ${frog.fed}/${frog.stomachSize})`,
    })
  }

  const rapids = state.features.rainbowRapids
  if (rapids) {
    const rapidsCells = new Set<number>(rapids.path)
    rapidsCells.add(rapids.faucet)
    rapidsCells.add(rapids.mold)
    for (const cell of rapidsCells) {
      const role = cell === rapids.faucet ? 'faucet' : cell === rapids.mold ? 'mold' : 'path'
      pushOverlay(overlays, cell, {
        key: `rainbow-rapids-${cell}`,
        kind: 'rainbow-rapids',
        label: role === 'faucet' ? 'Faucet' : role === 'mold' ? 'Mold' : 'Rapids',
        title: `Rainbow Rapids ${role} (${rapids.progress}/${rapids.target}, ${rapids.cleared.length} cleared)`,
      })
    }
  }

  return overlays
}

function pieceDescription(piece: ReferencePiece | null): string {
  if (!piece) return 'empty'
  if (piece.kind === 'ingredient') return `${INGREDIENT_LABELS[piece.ingredient]} ingredient`
  const parts: string[] = []
  if (piece.special === 'bomb') parts.push('color bomb')
  else if (piece.special) parts.push(`${piece.special} ${piece.color} candy`)
  else parts.push(`${piece.color} candy`)
  if (piece.modifier) parts.push(`${MODIFIER_LABELS[piece.modifier]} modifier`)
  if (piece.locked) parts.push('locked')
  if (piece.bombCountdown !== undefined) parts.push(`bomb countdown ${piece.bombCountdown}`)
  return parts.join(', ')
}

function pieceCode(piece: ReferencePiece | null): string {
  if (!piece) return 'empty'
  if (piece.kind === 'ingredient') return `ingredient-${piece.ingredient}`
  if (piece.special === 'bomb') return 'color-bomb'
  return `${piece.color}-${piece.special ?? 'normal'}`
}

function objectiveLabel(objective: ReferenceObjectiveProgress): string {
  switch (objective.type) {
    case 'ORDER':
      return objective.label
    case 'JELLY':
      return 'Jelly'
    case 'INGREDIENTS':
      return 'Ingredients'
    case 'RAINBOW_RAPIDS':
      return 'Rainbow Rapids'
  }
}

function formatSmokeSwaps(swaps: readonly (readonly [number, number])[]): string {
  if (swaps.length === 0) return 'none'
  return swaps.map(([first, second]) => `${first}↔${second}`).join(', ')
}

function ReferenceDebugLevelView({ level, onExit }: { level: ReferenceDebugLevel; onExit: () => void }) {
  const [state, setState] = useState(() => createReferenceGame(level))
  const [selected, setSelected] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const overlays = useMemo(() => collectCellOverlays(state), [state])
  const objectives = useMemo(() => referenceObjectives(state), [state])
  const objectivesComplete = useMemo(() => referenceObjectivesComplete(state), [state])
  const debugJson = useMemo(
    () =>
      JSON.stringify(
        {
          status: state.status,
          turn: state.turn,
          moves: state.moves,
          score: state.score,
          stars: state.stars,
          timeRemaining: state.timeRemaining ?? null,
          jellyRemaining: state.jellyRemaining,
          jellyTotal: state.jellyTotal,
          orders: state.orders,
          objectives,
          objectivesComplete,
          selectedCell: selected,
          metrics: state.metrics,
        },
        null,
        2,
      ),
    [objectives, objectivesComplete, selected, state],
  )

  const restart = () => {
    setState(createReferenceGame(level))
    setSelected(null)
    setMessage(null)
  }

  const handleCellClick = (cell: number) => {
    if (state.status !== 'playing') return
    if (selected === null) {
      setSelected(cell)
      return
    }
    if (selected === cell) {
      setSelected(null)
      return
    }
    const selectedRow = Math.floor(selected / state.columns)
    const selectedColumn = selected % state.columns
    const rowIndex = Math.floor(cell / state.columns)
    const columnIndex = cell % state.columns
    const adjacent = Math.abs(selectedRow - rowIndex) + Math.abs(selectedColumn - columnIndex) === 1
    if (!adjacent) {
      setSelected(cell)
      return
    }
    const result = swapReferenceCells(state, selected, cell)
    setSelected(null)
    if (result.accepted) {
      setState(result.state)
      setMessage(result.message || null)
    } else {
      setMessage(result.message || 'Swap rejected')
    }
  }

  const recentEvents = state.events.slice(-8)
  const eventCounts = new Map<string, number>()
  const eventEntries = recentEvents.map(event => {
    const occurrence = (eventCounts.get(event) ?? 0) + 1
    eventCounts.set(event, occurrence)
    return { key: `${event}#${occurrence}`, event }
  })

  return <main
    className="game game-screen reference-debug-screen"
    data-debug-id={level.id}
    data-debug-slug={level.id}
    data-status={state.status}
    data-turn={state.turn}
    data-moves={state.moves}
    data-score={state.score}
    data-stars={state.stars}
    data-rows={state.rows}
    data-columns={state.columns}
    data-selected-cell={selected ?? ''}
    data-metrics={JSON.stringify(state.metrics)}
    data-smoke-swaps={JSON.stringify(level.smoke.swaps)}
    data-smoke-description={level.smoke.description}
  >
    <header className="ref-topbar">
      <button type="button" className="ref-button ref-back-button" onClick={onExit} aria-label="Back to reference level list">
        ← Back
      </button>
      <div className="ref-heading">
        <h1 className="ref-title">{level.title}</h1>
        <p className="ref-meta">
          <span className="ref-mode">{level.gameModeName}</span>
          <span className="ref-id">{level.id}</span>
        </p>
      </div>
      <button type="button" className="ref-button ref-restart-button" onClick={restart}>
        Restart
      </button>
    </header>

    <p className="ref-smoke-hint" title="Deterministic smoke test hint">{level.smoke.description}</p>

    <section className="ref-hud" aria-label="Level status">
      <div className="ref-stat ref-stat-moves" data-stat="moves">
        <span className="ref-stat-label">Moves</span>
        <span className="ref-stat-value">{state.moves}</span>
      </div>
      {state.timeRemaining !== undefined ? (
        <div className="ref-stat ref-stat-time" data-stat="time">
          <span className="ref-stat-label">Time</span>
          <span className="ref-stat-value">{state.timeRemaining}</span>
        </div>
      ) : null}
      <div className="ref-stat ref-stat-score" data-stat="score">
        <span className="ref-stat-label">Score</span>
        <span className="ref-stat-value">{state.score}</span>
      </div>
      <div className="ref-hud-stars" title={`${state.stars} of 3 stars`}>
        <StarRating stars={state.stars} />
        <span className="ref-stars-label">{state.stars}/3</span>
      </div>
    </section>

    <section className="ref-objectives" aria-label="Objectives">
      {objectives.length === 0 ? <p className="ref-objectives-empty">No objectives</p> : (
        <ul className="ref-objective-list">
          {objectives.map(objective => {
            const done = objective.remaining <= 0
            const label = objectiveLabel(objective)
            const key = objective.type === 'ORDER' ? `ORDER-${objective.item}` : objective.type
            return <li
              key={key}
              className={`ref-objective${done ? ' is-done' : ''}`}
              data-objective-type={objective.type}
              data-remaining={objective.remaining}
              title={`${label}: ${objective.remaining} of ${objective.total} remaining`}
            >
              <span className="ref-objective-label">{label}</span>
              <span className="ref-objective-count">{done ? 'Done' : `${objective.remaining}/${objective.total}`}</span>
            </li>
          })}
        </ul>
      )}
    </section>

    <div className="ref-feedback">
      {state.status !== 'playing' ? (
        <p className={`ref-status-banner is-${state.status}`} role="status">
          {state.status === 'won'
            ? `Level won — score ${state.score} in ${state.turn} turn${state.turn === 1 ? '' : 's'}`
            : `Level lost — score ${state.score}`}
        </p>
      ) : null}
      <p className="ref-message" role="status" aria-live="polite">{message ?? ''}</p>
      {state.lastError ? <p className="ref-error" role="alert">Last error: {state.lastError}</p> : null}
    </div>

    <section className="ref-board-area" aria-label="Game board">
      <div className="ref-board-scroll">
        <div className="ref-board-shell">
          <div
            className="ref-board"
            role="group"
            aria-label={`${level.title} board, ${state.rows} rows by ${state.columns} columns`}
            data-rows={state.rows}
            data-columns={state.columns}
            style={{
              gridTemplateColumns: `repeat(${state.columns}, minmax(0, 1fr))`,
              maxWidth: `${state.columns * 66}px`,
            }}
          >
            {Array.from({ length: state.rows * state.columns }, (_, cell) => {
              const rowIndex = Math.floor(cell / state.columns)
              const columnIndex = cell % state.columns
              const piece = state.board[cell] ?? null
              const playable = state.level.playable[cell] === true
              const cellOverlays = overlays.get(cell) ?? EMPTY_OVERLAYS
              const candy = piece?.kind === 'candy' ? piece : null
              const selectedNow = selected === cell

              const pieceBadges: Readonly<{ key: string; className: string; label: string; title: string }>[] = []
              if (candy) {
                if (candy.modifier) {
                  const modifierLabel = MODIFIER_LABELS[candy.modifier]
                  pieceBadges.push({
                    key: 'modifier',
                    className: `ref-badge-modifier ref-mod-${candy.modifier}`,
                    label: modifierLabel,
                    title: `Candy modifier: ${modifierLabel}`,
                  })
                }
                if (candy.locked) {
                  pieceBadges.push({
                    key: 'lock',
                    className: 'ref-badge-lock',
                    label: 'Lock',
                    title: 'Locked candy',
                  })
                }
                if (candy.bombCountdown !== undefined) {
                  pieceBadges.push({
                    key: 'countdown',
                    className: 'ref-badge-countdown',
                    label: `Bomb ${candy.bombCountdown}`,
                    title: `Candy bomb countdown: ${candy.bombCountdown}`,
                  })
                }
              }

              const overlaySummary = cellOverlays.map(overlay => overlay.title).join('; ')
              const ariaParts = [
                `Row ${rowIndex + 1}, column ${columnIndex + 1}`,
                pieceDescription(piece),
                playable ? 'playable' : 'blocked',
              ]
              if (overlaySummary) ariaParts.push(overlaySummary)
              if (selectedNow) ariaParts.push('selected')

              return <button
                key={cell}
                type="button"
                className={[
                  'ref-cell',
                  selectedNow ? 'is-selected' : '',
                  playable ? '' : 'is-void',
                  cellOverlays.length > 0 ? 'has-overlay' : '',
                ].filter(Boolean).join(' ')}
                data-cell-index={cell}
                data-row={rowIndex}
                data-col={columnIndex}
                data-playable={playable ? 'true' : 'false'}
                data-piece={pieceCode(piece)}
                data-locked={candy?.locked ? 'true' : 'false'}
                data-blocker={cellOverlays.length > 0 ? cellOverlays.map(overlay => overlay.kind).join(' ') : 'none'}
                data-selected={selectedNow ? 'true' : 'false'}
                aria-label={ariaParts.join('. ')}
                aria-pressed={selectedNow}
                aria-disabled={playable ? undefined : 'true'}
                onClick={() => handleCellClick(cell)}
              >
                {candy ? (
                  <span className="ref-cell-art" aria-hidden="true">
                    <SpriteIcon
                      id={CANDY_SPRITES[candy.color][candy.special ?? 'normal']}
                      className="ref-candy-sprite"
                    />
                  </span>
                ) : null}
                {piece?.kind === 'ingredient' ? (
                  <span className="ref-cell-art" aria-hidden="true">
                    <span
                      className={`ref-ingredient ref-ingredient-${piece.ingredient}`}
                      title={`${INGREDIENT_LABELS[piece.ingredient]} ingredient`}
                    >
                      {INGREDIENT_LABELS[piece.ingredient]}
                    </span>
                  </span>
                ) : null}
                {pieceBadges.length > 0 ? (
                  <span className="ref-cell-badges ref-cell-badges-top">
                    {pieceBadges.map(badge => (
                      <span key={badge.key} className={`ref-badge ${badge.className}`} title={badge.title}>
                        {badge.label}
                      </span>
                    ))}
                  </span>
                ) : null}
                {cellOverlays.length > 0 ? (
                  <span className="ref-cell-badges ref-cell-badges-bottom">
                    {cellOverlays.map(overlay => (
                      <span
                        key={overlay.key}
                        className={`ref-badge ref-badge-${overlay.kind}${overlay.tone ? ` ${overlay.tone}` : ''}`}
                        data-overlay={overlay.kind}
                        title={overlay.title}
                      >
                        {overlay.label}
                      </span>
                    ))}
                  </span>
                ) : null}
              </button>
            })}
          </div>

          {state.status !== 'playing' ? (
            <div
              className={`ref-overlay ref-overlay-${state.status}`}
              role="dialog"
              aria-modal="false"
              aria-label={state.status === 'won' ? 'Level won' : 'Level lost'}
            >
              <h2 className="ref-overlay-title">{state.status === 'won' ? 'Level won!' : 'Level lost'}</h2>
              <p className="ref-overlay-score">Score {state.score}</p>
              <StarRating stars={state.stars} />
              <p className="ref-overlay-message">
                {state.status === 'won'
                  ? `Cleared in ${state.turn} turn${state.turn === 1 ? '' : 's'}.`
                  : state.lastError ?? 'No moves remaining.'}
              </p>
              <div className="ref-overlay-actions">
                <button type="button" className="ref-button ref-button-primary" onClick={restart}>Restart</button>
                <button type="button" className="ref-button" onClick={onExit}>Back</button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>

    <section className="ref-events" aria-label="Event log">
      <h2 className="ref-section-title">
        Events
        <span className="ref-event-count">{state.events.length}</span>
      </h2>
      {recentEvents.length === 0 ? (
        <p className="ref-events-empty">No events yet.</p>
      ) : (
        <ol className="ref-event-list" aria-live="polite">
          {eventEntries.map(entry => (
            <li key={entry.key}>{entry.event}</li>
          ))}
        </ol>
      )}
    </section>

    <details className="ref-debug-panel">
      <summary className="ref-debug-summary">Debug metrics &amp; smoke hint</summary>
      <div className="ref-debug-body">
        <p className="ref-debug-smoke"><strong>Smoke:</strong> {level.smoke.description}</p>
        <p className="ref-debug-swaps">
          <strong>Smoke swaps:</strong> <code>{formatSmokeSwaps(level.smoke.swaps)}</code>
        </p>
        <p className="ref-debug-ids">
          <strong>ID:</strong> <code>{level.id}</code> · <strong>Seed:</strong> <code>{level.seed}</code>
          {' · '}
          <strong>Objectives complete:</strong> {objectivesComplete ? 'yes' : 'no'}
        </p>
        <pre className="ref-debug-json">{debugJson}</pre>
      </div>
    </details>
  </main>
}

export function ReferenceDebugScreen({ level, onExit }: { level: ReferenceDebugLevel; onExit: () => void }) {
  return <ReferenceDebugLevelView key={level.id} level={level} onExit={onExit} />
}
