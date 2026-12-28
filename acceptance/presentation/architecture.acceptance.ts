import { describe, expect, it } from 'vitest'

// eslint-disable-next-line @typescript-eslint/no-unsafe-call
const rawSources = import.meta.glob('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const sources = new Map(Object.entries(rawSources).map(([path, source]) => [path.replace(/^\.\.\/\.\.\//, ''), source]))

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

function runtimeImportSources(source: string): readonly string[] {
  const result: string[] = []
  const pattern = /^\s*import\s+(?!type\b)(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    if (match[1]) result.push(match[1])
  }
  return result
}

function violations(file: string, rawSource: string): readonly string[] {
  const source = stripComments(rawSource)
  const imports = runtimeImportSources(rawSource)
  const found: string[] = []
  if (file.endsWith('src/presentation/plan.ts') || file.endsWith('src/presentation/timing.ts')) {
    for (const imported of imports) {
      if (/^(gsap|pixi\.js|react|react-dom)$/.test(imported) || /(pixi-renderer|player|driver|machine|GameScreen|PixiBoard)/.test(imported) || /domain\/(resolution|recording|gameplay-rules|boosters|execute-effects)/.test(imported)) {
        found.push(`planner runtime import ${imported}`)
      }
    }
    if (/\b(gsap|window|document|setTimeout|setInterval|requestAnimationFrame|performance\.now|Date\.now|Math\.random)\b/.test(source)) found.push('planner ambient time, randomness or DOM/GSAP access')
    if (/resolveSwapTurn|resolveBoosterTurn|drainResolution|advanceResolution|enqueueCommand|submitBooster|buildTurnRecording/.test(source)) found.push('planner invokes domain resolution')
  }
  if (file.endsWith('src/presentation/player.ts')) {
    for (const imported of imports) {
      if (/(pixi-renderer|pixi\.js|react|machine|GameScreen|PixiBoard|domain\/(resolution|gameplay-rules|boosters))/.test(imported)) found.push(`player dependency ${imported}`)
    }
    if (/\b(window|document|setTimeout|setInterval|requestAnimationFrame|performance\.now|Date\.now|Math\.random)\b/.test(source)) found.push('player ambient timer/randomness/DOM access')
    if (/resolveSwapTurn|resolveBoosterTurn|drainResolution|advanceResolution|enqueueCommand|submitBooster|buildTurnRecording/.test(source)) found.push('player invokes resolution')
  }
  if (file.endsWith('src/presentation/pixi-renderer.ts')) {
    for (const imported of imports) {
      if (/(domain\/(resolution|gameplay-rules|boosters)|presentation\/plan|presentation\/player)/.test(imported)) found.push(`renderer runtime dependency ${imported}`)
    }
    if (/resolveSwapTurn|resolveBoosterTurn|drainResolution|advanceResolution|enqueueCommand|submitBooster|buildTurnRecording/.test(source)) found.push('renderer invokes resolution')
  }
  if (file.endsWith('src/PixiBoard.tsx')) {
    for (const imported of imports) {
      if (/(domain\/(resolution|gameplay-rules|boosters|recording)|presentation\/(plan|driver))/.test(imported)) found.push(`component runtime dependency ${imported}`)
    }
    if (/PresentationDriver|PresentationHost|acquireCellHold|acquireColumnHold|pendingRemoval|pendingAppearance|cellHold|columnHold|validateCommand|resolveSwapTurn|resolveBoosterTurn/.test(source)) {
      found.push('component retains gameplay or legacy presentation orchestration')
    }
  }
  if (file.endsWith('src/machine/game-machine.ts')) {
    if (/\bTICK\b|createResolution|enqueueCommand|advanceResolution|submitBooster/.test(source)) found.push('machine retains per-tick resolution')
    if (!/resolveSwapTurn/.test(source) || !/resolveBoosterTurn/.test(source)) found.push('machine does not resolve complete turns immediately')
  }
  if (file.endsWith('src/GameScreen.tsx')) {
    if (/setInterval|send\(\{\s*type:\s*'TICK'|isPageSuspended/.test(source)) found.push('screen retains tick polling or presentation suspension')
  }
  return found
}

function legacyViolations(source: string): readonly string[] {
  const patterns = [
    'PresentationDriver',
    'PresentationHost',
    'setActivePresentationDriver',
    'getActivePresentationDriver',
    'acquireCellHold',
    'acquireColumnHold',
    'pendingRemovals',
    'pendingAppearances',
    'cellHolds',
    'columnHolds',
    'setPresented',
    "send({ type: 'TICK'",
  ]
  return patterns.filter(pattern => source.includes(pattern))
}

describe('presentation architecture acceptance', () => {
  it('enforces planner, player and renderer dependency boundaries', () => {
    const checked = [
      'src/presentation/plan.ts',
      'src/presentation/timing.ts',
      'src/presentation/player.ts',
      'src/presentation/pixi-renderer.ts',
      'src/PixiBoard.tsx',
      'src/machine/game-machine.ts',
      'src/GameScreen.tsx',
    ]
    for (const file of checked) {
      const source = sources.get(file)
      expect(source, `missing source ${file}`).toBeDefined()
      expect(violations(file, source!), file).toEqual([])
    }
  })

  it('removes the old driver, hold-token orchestration and tick polling from production', () => {
    expect(sources.has('src/presentation/driver.ts')).toBe(false)
    for (const [file, source] of sources) {
      expect(legacyViolations(source), file).toEqual([])
    }
    expect(sources.get('src/lifecycle/page-lifecycle.ts')).not.toMatch(/presentation\/driver/)
  })

  it('negative control: boundary checker rejects deliberate violations', () => {
    expect(violations('src/presentation/plan.ts', "import { gsap } from 'gsap'\nconst t = Date.now()\n").length).toBeGreaterThan(0)
    expect(violations('src/presentation/plan.ts', "import { resolveSwapTurn } from '../domain/recording'\n").length).toBeGreaterThan(0)
    expect(violations('src/presentation/player.ts', 'const hidden = document.hidden\n').length).toBeGreaterThan(0)
    expect(violations('src/presentation/pixi-renderer.ts', "import { resolveSwapTurn } from '../domain/recording'\n").length).toBeGreaterThan(0)
    expect(violations('src/PixiBoard.tsx', "import { validateCommand } from './domain/interaction'\n").length).toBeGreaterThan(0)
    expect(violations('src/machine/game-machine.ts', "const stale = 'TICK'\n").length).toBeGreaterThan(0)
    expect(legacyViolations('const hold = acquireColumnHold(column, token)').length).toBeGreaterThan(0)
  })
})
