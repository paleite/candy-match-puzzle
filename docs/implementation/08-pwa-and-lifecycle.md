# Implementation Plan: PWA and page lifecycle

## Goal

Make the deployed GitHub Pages build installable as a Progressive Web App and make page suspension safe. The deployed app loads and updates through an explicitly versioned service worker without a reload during an active attempt. Hidden tabs pause logical time, presentation, and audio. Visible tabs reconcile presentation and resume without losing terminal presentation. No new package dependency is added.

## Current state (repository-confirmed facts with exact paths/symbols)

- `vite.config.ts` sets `base: '/candy-match-puzzle/'` and registers only `@vitejs/plugin-react`. The deployed asset prefix is `/candy-match-puzzle/`.
- `index.html` contains only `charset`, `viewport`, `title`, `<div id="root">`, and `<script type="module" src="/src/main.tsx">`. It has no manifest link, theme color, or icon link.
- `public/` does not exist. Vite copies files from `public/` into `dist/` at the site root, so `public/sw.js` becomes `dist/sw.js` and `public/manifest.webmanifest` becomes `dist/manifest.webmanifest`.
- `package.json` has no PWA dependency or `vite-plugin-pwa`. Scripts are `dev`, `typecheck`, `lint`, `build`, and `preview`. `build` runs `pnpm typecheck && vite build`.
- `.github/workflows/pages.yml` builds on `main`, runs `pnpm run lint` and `pnpm run build`, uploads `dist` with `actions/upload-pages-artifact@v4`, and deploys with `actions/deploy-pages@v4`. It has no `.nojekyll` step and sets no headers.
- `src/main.tsx` gets `#root`, then calls `createRoot(root).render(...)` with a ternary that selects the evidence workbench, `LevelEditor`, or `Overworld`. It does not install page lifecycle coordination, register a service worker, or render an update prompt. The evidence workbench in `App` is local to `src/main.tsx`.
- `src/GameScreen.tsx` owns attempt timing. Its tick effect calls `window.setInterval` at 100 ms and currently guards each tick with `if (!document.hidden) send({ type: 'TICK' })`. The effect runs only while `busy || game.status === 'playing'`. The component saves progress through `onWin(level.id)` in an effect when `game.status === 'won'`. It renders a React victory overlay, a status paragraph, and `PixiBoard`. It does not report attempt activity to the surrounding page.
- `src/PixiBoard.tsx` owns a Pixi `Application`, retained `Graphics` sprites, GSAP tweens, and a `swapTimeline`. Its local `visibilityChanged()` listener pauses and resumes the swap timeline, effect tweens, and sprite tweens. `render()` checks `document.hidden`. Package 03 moves presentation ownership and suspension into `src/presentation/driver.ts`. That module does not exist in the current tree.
- `src/campaign/progress.ts` stores progress under `candy-match-puzzle:progress:v1` with `loadProgress()`, `completeLevel()`, and `saveProgress()`. It does not depend on page visibility.
- Package 03 contract (confirmed by peer plan message): `src/presentation/driver.ts` exports `class PresentationDriver` with idempotent `suspend(): void`, `resume(): void`, `isSuspended(): boolean`, and `dispose(): void`. It also exports module-level `suspendActivePresentation(): void`, `resumeActivePresentation(): void`, and `getActivePresentationDriver(): PresentationDriver | null`. `PixiBoard` sets and clears the active driver. `resumeActivePresentation()` reconciles against the latest authoritative snapshot and unseen event log.
- Package 07 contract (confirmed by peer plan message): `src/audio/audio-manager.ts` exports singleton `audioManager`, type `AudioManager`, and `getAudioManager(): AudioManager`. Methods `pause(): void` and `resume(): void` are idempotent and safe before user-gesture unlock. Package 07 owns creation and use inside `GameScreen`.
- Package 07 owns these icon files at agreed paths: `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png`. These files do not exist in the current tree.
- No active attempt signal exists today. Any page reload triggered while `GameScreen` is mounted can interrupt an unfinished attempt or its terminal presentation.
- `AGENTS.md` requires `pnpm typecheck`, `pnpm lint`, and `pnpm build`, forbids new automated tests unless requested, and keeps authoritative game state separate from presentation.

## Target design

Add one no-dependency PWA layer and one lifecycle coordinator.

### PWA layer

- Add `public/manifest.webmanifest` with relative `start_url`, relative `scope`, `display: "standalone"`, theme color `#793f81`, background color `#fff3fa`, and the three agreed icon paths. Relative URLs resolve under `/candy-match-puzzle/` when the manifest is served from that directory.
- Add `index.html` metadata with Vite `%BASE_URL%` prefixes for the manifest, favicon, and Apple touch icon.
- Add `public/sw.js` as a classic service worker. It is not bundled by Vite and has no imports.
- Tie cache names to one constant in `public/sw.js`:

```js
const CACHE_VERSION = '1'
const CACHE_PREFIX = 'candy-match-puzzle-'
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${CACHE_VERSION}`
```

- Increment `CACHE_VERSION` when service worker logic or shell asset requirements change. The browser installs a new worker when `sw.js` bytes change. Vite hashed asset URLs make cache-first safe across same-version deployments. Runtime caching adds new hashed URLs. On activation, the worker deletes every cache with `CACHE_PREFIX` except the two current versioned names.
- Install fetches `index.html` with `cache: 'reload'`, stores it under `index.html` and the scope URL, discovers built `.js` and `.css` URLs from `src` and `href` attributes, and precaches mandatory shell assets. It precaches `manifest.webmanifest` as mandatory and icons as best-effort. Install does not call `skipWaiting()`.
- Activate deletes stale versioned caches and calls `self.clients.claim()` so first installation controls the open page without a reload.
- Fetch handles only same-origin `GET` requests within the service worker scope and ignores the service worker script itself.
  - Navigation requests use network-first, refresh the cached shell index on success, and fall back to cached `index.html` or scope shell when offline.
  - `/candy-match-puzzle/assets/` requests use cache-first with runtime cache population on a miss.
  - Other same-origin in-scope requests use network-first with cache fallback.
  - Cross-origin requests and non-GET requests pass through untouched.
  - Missing offline responses return a 503 text response.
- Update flow:
  - `src/pwa/register.ts` registers the worker only in production (`import.meta.env.DEV` returns early) with `scope: import.meta.env.BASE_URL` and `updateViaCache: 'none'`.
  - The registration layer never calls `skipWaiting()` automatically. It tracks `registration.installing`, announces `registration.waiting`, and shows an update prompt.
  - User acceptance calls `applyUpdate()`. When no attempt is active, `applyUpdate()` posts `{ type: 'SKIP_WAITING' }` to the waiting worker. The worker handles `SKIP_WAITING` with `self.skipWaiting()`.
  - `controllerchange` reloads the page once. The initial `clients.claim()` on first installation never reloads because `hadController` is false.
  - While an attempt is active, `applyUpdate()` queues the update as `status: 'queued'` and does not post `SKIP_WAITING`. If `controllerchange` fires during an active attempt (for example, another tab activated the worker), the registration layer sets `reloadPending` and waits instead of reloading. When the attempt ends, a pending activation posts `SKIP_WAITING`, and a pending controller reload reloads. Both trigger one reload after `GameScreen` unmounts.
  - The registration layer rechecks for updates with `registration.update()` when the document becomes visible. Failed checks and failed registration are ignored so offline use continues.
- `src/pwa/UpdatePrompt.tsx` renders a fixed status region with a button. It uses `useSyncExternalStore` against the registration store and the lifecycle attempt store.

### Page lifecycle layer

- Add `src/lifecycle/page-lifecycle.ts`. It listens to `visibilitychange`, `pagehide`, and `pageshow`. `installPageLifecycle()` is idempotent and called from `src/main.tsx` before rendering.
- Hidden transition:
  - Set the suspended flag before notifying participants, so no new tick passes the guard.
  - Call `suspendActivePresentation()` from `src/presentation/driver.ts`.
  - Call `getAudioManager().pause()` from `src/audio/audio-manager.ts`.
- Visible or `pageshow` transition:
  - Call `getAudioManager().resume()`.
  - Call `resumeActivePresentation()` to reconcile presentation with authoritative state and schedule unseen events.
  - Clear the suspended flag after both calls return, so the tick guard stays closed during resume.
- Tracks attempt activity with `setAttemptActive(boolean)`, `isAttemptActive()`, `onAttemptActiveChange(listener)`, and `subscribeAttemptActive(listener)`.
- `src/GameScreen.tsx` receives only additive package 08 changes on top of the finalized package 03, 04, 06, and 07 component. The change adds one lifecycle import, one mount effect that calls `setAttemptActive(true)` and cleans up with `setAttemptActive(false)`, and one condition addition inside the existing 100 ms interval callback. All package 03 terminal presentation code, package 04 scoring and `AttemptResult` code, package 06 booster code, and package 07 audio, mute, and artwork code remains unchanged.
- The attempt stays active for the entire `GameScreen` mount, including the package 03 terminal presentation gate and the visible victory overlay. Reload waits until `GameScreen` unmounts.
- `src/GameScreen.tsx` keeps the existing 100 ms interval and interval cleanup. The tick callback becomes `if (!document.hidden && !isPageSuspended()) send({ type: 'TICK' })`. Logical time therefore does not advance while hidden or suspended, and no catch-up ticks occur on resume because the interval is not accumulated or replayed.
- Terminal presentation is not lost. Domain state cannot reach a new terminal state while ticks are blocked. Package 03 gates the victory overlay and final status text on `terminalPresented` for the current generation and status. Package 03 `resumeActivePresentation()` reconciles retained sprites and unseen presentation events, then calls `terminalPresented` when the remaining log settles. Package 04 `onWin(attemptResult(game))` remains independent of animation timing. Reload is deferred until `GameScreen` unmounts, so an update cannot cut off a victory, failure, or booster state.

### Deployment

- No change to `vite.config.ts` is required. Existing `base: '/candy-match-puzzle/'` makes `import.meta.env.BASE_URL` equal `/candy-match-puzzle/`. Vite copies `public/` contents into `dist/`.
- Modify `.github/workflows/pages.yml` to verify the built PWA files exist before `actions/upload-pages-artifact@v4`.
- `.nojekyll` is not required with the current `actions/deploy-pages` artifact deployment because the artifact is served directly without Jekyll processing. If deployment later switches to branch-based Jekyll builds, add an empty `public/.nojekyll`.
- GitHub Pages does not support custom response headers such as `_headers` or long-lived immutable caching for hashed assets. The service worker owns runtime caching, `updateViaCache: 'none'` prevents stale service worker script checks, and Vite hashed filenames prevent collisions.

### Decisions and unresolved questions

Provisional project decisions:

- **Provisional project decision:** The app is hosted under the `/candy-match-puzzle/` Vite base on GitHub Pages. Service worker scope, manifest URLs, and icon links resolve relative to that base.
- **Provisional project decision:** `CACHE_VERSION` is a manual constant in `public/sw.js`. Increment the constant for each deployment that must drop old caches. Same-version deployments remain safe because Vite hashes asset filenames and the fetch handler caches hashed URLs independently.
- **Provisional project decision:** Navigation uses network-first with cached shell fallback. Hashed build assets use cache-first. Other same-origin in-scope GET requests use network-first with cache fallback.
- **Provisional project decision:** An attempt is active from `GameScreen` mount until `GameScreen` unmount, including the victory overlay. Updates and controller reloads never run during that interval.
- **Provisional project decision:** The service worker does not activate automatically. The user sees an update prompt and accepts explicitly. Update acceptance during an active attempt is queued.
- **Provisional project decision:** `.nojekyll` is omitted because the current Pages workflow deploys a static artifact directly. Custom headers are unavailable on GitHub Pages.
- **Provisional project decision:** Package 07 icon paths are `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png`. Package 08 references these paths and does not create the image binaries.
- **Provisional project decision:** Package 03 owns presentation suspension through `suspendActivePresentation()` and `resumeActivePresentation()`. Package 08 does not edit `src/PixiBoard.tsx`.
- **Provisional project decision:** Package 08 treats the composed package 03, 04, 06, and 07 `src/GameScreen.tsx` as the finalized base. Step 6 is an additive patch with one import, one mount effect, and one tick condition extension. Package 08 never replaces the component wholesale.

Unresolved King parity evidence:

- None. PWA caching, update prompts, and page lifecycle coordination are product and infrastructure decisions. They do not assert any King gameplay behavior and do not block implementation under the 2026-12-25 maintainer authorization.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Create | `public/manifest.webmanifest` | Web app manifest | Declares app name, scope, display mode, theme colors, and agreed icons |
| Create | `public/sw.js` | `CACHE_VERSION`, install/activate/fetch/message listeners | Precaches shell, applies fetch strategies, prunes versioned caches, handles explicit `SKIP_WAITING` |
| Create | `src/pwa/register.ts` | `registerServiceWorker`, `applyUpdate`, `checkForUpdate`, `getUpdateState`, `subscribeToUpdates` | Registers the service worker in production and owns safe update state, queueing, and `controllerchange` handling |
| Create | `src/pwa/UpdatePrompt.tsx` | `UpdatePrompt` | Renders update status and explicit update action |
| Create | `src/lifecycle/page-lifecycle.ts` | `installPageLifecycle`, `isPageSuspended`, `setAttemptActive`, `isAttemptActive`, `onAttemptActiveChange`, `subscribeAttemptActive` | Coordinates visibility and pagehide/pageshow suspension with presentation, audio, and attempt state |
| Modify | `index.html` | head metadata | Adds manifest, theme color, favicon, and Apple touch icon links with `%BASE_URL%` |
| Modify | `src/main.tsx` | `Root`, module bootstrap | Installs lifecycle, registers service worker, and renders `UpdatePrompt` beside existing routes |
| Modify | `src/GameScreen.tsx` | `GameScreen` | Adds lifecycle import, mount/unmount attempt activity effect, and lifecycle suspension term to the existing tick guard without changing package 03, 04, 06, or 07 APIs or JSX |
| Modify | `src/game.css` | `.update-prompt` rules | Styles the update prompt |
| Modify | `.github/workflows/pages.yml` | build job step | Verifies PWA outputs exist in `dist` before artifact upload |

Unchanged files: `package.json`, `pnpm-lock.yaml`, `vite.config.ts`, `src/PixiBoard.tsx`, `src/campaign/progress.ts`, and `src/machine/game-machine.ts`.

## Dependencies

- Work package 03, `docs/implementation/03-presentation-and-input.md`, is required. It provides `src/presentation/driver.ts` with `suspendActivePresentation()`, `resumeActivePresentation()`, and `getActivePresentationDriver()` and makes `PixiBoard` register its active driver. It also adds `PresentationLog`, `attempt={generation}`, `onTerminalPresented`, the `terminalPresented` overlay gate, and the `Resolving...` status to `src/GameScreen.tsx`. Package 03 must initialize its driver paused when `document.hidden` is true. Step 6 preserves all of these additions.
- Work package 04, `docs/implementation/04-scoring-and-objectives.md`, is required. It provides `src/domain/scoring.ts` with `AttemptResult`, `objectiveState()`, and `attemptResult()`. It changes `src/GameScreen.tsx` `onWin` to `(result: AttemptResult) => void`, adds score and star HUD and victory fields, and adds the per-generation `reported` ref guard. Step 6 preserves the entire scoring HUD, victory details, win effect, and prop signature.
- Work package 06, `docs/implementation/06-campaign-and-boosters.md`, is required. It provides `src/domain/boosters.ts` and updates `src/GameScreen.tsx` with optional `boosters` and `onBoosterUsed` props, `{ level, boosters }` machine input, booster receipt effect, booster controls, hammer targeting, and `boosterError` display. It also updates `src/campaign/Overworld.tsx` to pass these props and persist `AttemptResult` and booster receipts. Step 6 preserves every booster prop, state value, effect, handler, and JSX node.
- Work package 07, `docs/implementation/07-artwork-and-audio.md`, is required. It provides `src/audio/audio-manager.ts` with `getAudioManager()`, `pause()`, and `resume()`, provides `src/audio/sound-events.ts` and `src/assets/manifest.ts`, places the three PNG files at `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png`, and updates `src/GameScreen.tsx` with audio attach, presentation sounds, win/lose sounds, restart music, mute state, UI artwork, and imports from `./assets/manifest`, `./audio/audio-manager`, and `./audio/sound-events`. Step 6 applies the additive patch to this finalized `GameScreen` and preserves every package 07 import, effect, handler, and JSX element.
- The finalized `src/GameScreen.tsx` passed to step 6 must contain the combined package 03, 04, 06, and 07 implementation. If package 07's replacement text omits an earlier package surface listed above, reconcile the component by retaining the earlier package API, hooks, handlers, and JSX while adding the package 07 audio, mute, and artwork changes. Do not let step 6 or a package 07 replacement revert package 03 `PresentationLog` and terminal presentation, package 04 scoring and `AttemptResult`, or package 06 boosters.
- Work package 05, `docs/implementation/05-editor-and-calibration.md`, renders `GameScreen` from `src/editor/LevelEditor.tsx` with required `level`, `onWin`, and `onExit` only. The optional package 06 booster props keep this caller compatible. Package 08 does not edit `LevelEditor.tsx`.
- Current source dependencies are `vite.config.ts` (`base: '/candy-match-puzzle/'`), `src/main.tsx` route selection, the finalized `GameScreen` tick effect and attempt mount lifecycle, the package 06 `Overworld` caller, the package 04/06 progress storage contract, and `.github/workflows/pages.yml` Pages artifact upload.
- `src/lifecycle/page-lifecycle.ts` imports package 03 and package 07 modules directly. Apply packages 03, 04, 06, and 07 before package 08 so the imports resolve and the finalized `GameScreen` contains every required API. Do not reorder package 08 before package 03 or package 07.
- No dependency is added to `package.json` or `pnpm-lock.yaml`.

## Implementation steps

### 1. Add the web app manifest and HTML metadata

**Files**

- Create: `public/manifest.webmanifest`
- Modify: `index.html`

**Changes**

- Create the manifest with relative URLs so GitHub Pages base `/candy-match-puzzle/` resolves scope, start URL, and icons correctly.
- Add theme color, manifest link, favicon, and Apple touch icon links in `index.html`. Use Vite `%BASE_URL%` replacement so links follow `vite.config.ts` base.
- Do not add a service worker registration script tag to `index.html`. Registration stays in `src/main.tsx` through `src/pwa/register.ts`.

**Code shape**

`public/manifest.webmanifest`:

```json
{
  "name": "Candy Match Puzzle",
  "short_name": "Candy Match",
  "description": "Original match-three puzzle campaign.",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#fff3fa",
  "theme_color": "#793f81",
  "icons": [
    {
      "src": "assets/icons/icon-192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "assets/icons/icon-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "assets/icons/maskable-512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

`index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#793f81" />
    <meta name="mobile-web-app-capable" content="yes" />
    <title>Candy Match Puzzle</title>
    <link rel="manifest" href="%BASE_URL%manifest.webmanifest" />
    <link rel="icon" type="image/png" href="%BASE_URL%assets/icons/icon-192.png" />
    <link rel="apple-touch-icon" href="%BASE_URL%assets/icons/icon-192.png" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

**Validation**

- Run `pnpm build`. Expected result: build succeeds and `dist/manifest.webmanifest` exists.
- Run `grep -n 'manifest' dist/index.html`. Expected result: the line contains `/candy-match-puzzle/manifest.webmanifest`.
- Run `pnpm dev` and open `/candy-match-puzzle/`. Expected result: DevTools Application panel shows the manifest name and icons after package 07 icons exist.

### 2. Add the versioned service worker

**Files**

- Create: `public/sw.js`

**Changes**

- Implement install, activate, fetch, and message handlers with complete logic from the code shape.
- Keep `CACHE_VERSION` as the single cache-version constant. Build cache names from `CACHE_VERSION` and `CACHE_PREFIX`.
- Do not call `self.skipWaiting()` in install. Call it only for a `SKIP_WAITING` message.
- Handle first-install `clients.claim()` in activate without a page reload.
- Cache only same-origin in-scope GET requests. Do not intercept cross-origin requests, non-GET requests, or the service worker script itself.
- Return a 503 text response when no cached fallback exists offline.

**Code shape**

`public/sw.js`:

```js
const CACHE_VERSION = '1'
const CACHE_PREFIX = 'candy-match-puzzle-'
const SHELL_CACHE = `${CACHE_PREFIX}shell-${CACHE_VERSION}`
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${CACHE_VERSION}`
const SCOPE_URL = new URL('./', self.location.href)
const SCOPE_PATH = SCOPE_URL.pathname
const INDEX_URL = new URL('index.html', SCOPE_URL).href
const MANIFEST_URL = new URL('manifest.webmanifest', SCOPE_URL).href
const SW_PATH = new URL('sw.js', SCOPE_URL).pathname
const OPTIONAL_STATIC_PATHS = [
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/maskable-512.png',
]

function offlineResponse() {
  return new Response('Offline', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

function extractAssetUrls(html) {
  const urls = new Set()
  const pattern = /<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g
  for (const match of html.matchAll(pattern)) {
    const value = match[1]
    if (!value) {
      continue
    }
    const resolved = new URL(value, SCOPE_URL)
    if (resolved.origin !== self.location.origin) {
      continue
    }
    if (!resolved.pathname.startsWith(`${SCOPE_PATH}assets/`)) {
      continue
    }
    urls.add(resolved.href)
  }
  return [...urls]
}

async function cachedMatch(request) {
  const shell = await caches.open(SHELL_CACHE)
  const shellHit = await shell.match(request)
  if (shellHit) {
    return shellHit
  }
  const runtime = await caches.open(RUNTIME_CACHE)
  return runtime.match(request)
}

async function cacheShellIndex(response) {
  if (!response.ok || response.type !== 'basic') {
    return
  }
  const shell = await caches.open(SHELL_CACHE)
  await shell.put(INDEX_URL, response.clone())
  await shell.put(SCOPE_URL.href, response.clone())
}

async function handleNavigation(request) {
  try {
    const response = await fetch(request)
    await cacheShellIndex(response)
    return response
  } catch {
    const shell = await caches.open(SHELL_CACHE)
    const cached = (await shell.match(INDEX_URL)) ?? (await shell.match(SCOPE_URL.href))
    if (cached) {
      return cached
    }
    const runtime = await caches.open(RUNTIME_CACHE)
    const fallback = await runtime.match(INDEX_URL)
    if (fallback) {
      return fallback
    }
    return offlineResponse()
  }
}

async function handleAsset(request) {
  const cached = await cachedMatch(request)
  if (cached) {
    return cached
  }
  try {
    const response = await fetch(request)
    if (response.ok) {
      const runtime = await caches.open(RUNTIME_CACHE)
      await runtime.put(request, response.clone())
    }
    return response
  } catch {
    return offlineResponse()
  }
}

async function handleOther(request) {
  try {
    const response = await fetch(request)
    if (response.ok) {
      const runtime = await caches.open(RUNTIME_CACHE)
      await runtime.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await cachedMatch(request)
    return cached ?? offlineResponse()
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE)
    const response = await fetch(INDEX_URL, { cache: 'reload' })
    if (!response.ok) {
      throw new Error(`Shell request failed: ${response.status}`)
    }
    const html = await response.clone().text()
    await shell.put(INDEX_URL, response.clone())
    await shell.put(SCOPE_URL.href, response)
    const discovered = extractAssetUrls(html)
    const mandatory = new Set([
      MANIFEST_URL,
      ...discovered.filter(url => /\.(?:js|css)$/.test(new URL(url).pathname)),
    ])
    const optional = new Set([
      ...OPTIONAL_STATIC_PATHS.map(path => new URL(path, SCOPE_URL).href),
      ...discovered,
    ])
    for (const url of mandatory) {
      optional.delete(url)
    }
    await Promise.all([...mandatory].map(url => shell.add(new Request(url, { cache: 'reload' }))))
    await Promise.allSettled([...optional].map(url => shell.add(new Request(url, { cache: 'reload' }))))
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const expected = new Set([SHELL_CACHE, RUNTIME_CACHE])
    const keys = await caches.keys()
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && !expected.has(key))
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') {
    return
  }
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) {
    return
  }
  if (!url.pathname.startsWith(SCOPE_PATH)) {
    return
  }
  if (url.pathname === SW_PATH) {
    return
  }
  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }
  if (url.pathname.startsWith(`${SCOPE_PATH}assets/`)) {
    event.respondWith(handleAsset(request))
    return
  }
  event.respondWith(handleOther(request))
})
```

**Validation**

- Run `pnpm lint`. Expected result: `public/sw.js` passes without warnings.
- Run `pnpm build`. Expected result: `dist/sw.js` exists and matches `public/sw.js`.
- After deployment or preview, DevTools Application panel must show `candy-match-puzzle-shell-1` and `candy-match-puzzle-runtime-1` caches after the worker activates.

### 3. Add the page lifecycle coordinator

**Files**

- Create: `src/lifecycle/page-lifecycle.ts`

**Changes**

- Import `getAudioManager` from `../audio/audio-manager` and `resumeActivePresentation` plus `suspendActivePresentation` from `../presentation/driver`.
- Suspend on `visibilitychange` when `document.hidden` is true and on `pagehide`. Resume on `visibilitychange` when visible and on `pageshow` when not hidden.
- Set the suspended flag before suspension calls and clear it after resume calls.
- Track attempt activity and notify listeners after state changes. Expose both argument listeners for the registration module and zero-argument subscriptions for `useSyncExternalStore`.
- Do not send domain events from this module.

**Code shape**

`src/lifecycle/page-lifecycle.ts`:

```ts
import { getAudioManager } from '../audio/audio-manager'
import { resumeActivePresentation, suspendActivePresentation } from '../presentation/driver'

let installed = false
let suspended = false
let attemptActive = false
const attemptListeners = new Set<(active: boolean) => void>()

function suspend(): void {
  if (suspended) return
  suspended = true
  suspendActivePresentation()
  getAudioManager().pause()
}

function resume(): void {
  if (!suspended) return
  getAudioManager().resume()
  resumeActivePresentation()
  suspended = false
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    suspend()
    return
  }
  resume()
}

function handlePageHide(): void {
  suspend()
}

function handlePageShow(): void {
  if (!document.hidden) resume()
}

export function installPageLifecycle(): void {
  if (installed) return
  installed = true
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pagehide', handlePageHide)
  window.addEventListener('pageshow', handlePageShow)
  if (document.hidden) suspend()
}

export function isPageSuspended(): boolean {
  return suspended
}

export function isAttemptActive(): boolean {
  return attemptActive
}

export function setAttemptActive(active: boolean): void {
  if (attemptActive === active) return
  attemptActive = active
  for (const listener of attemptListeners) listener(active)
}

export function onAttemptActiveChange(listener: (active: boolean) => void): () => void {
  attemptListeners.add(listener)
  return () => {
    attemptListeners.delete(listener)
  }
}

export function subscribeAttemptActive(listener: () => void): () => void {
  const wrapper = () => listener()
  attemptListeners.add(wrapper)
  return () => {
    attemptListeners.delete(wrapper)
  }
}
```

**Validation**

- Run `pnpm typecheck` after packages 03 and 07 exist. Expected result: no errors.
- In manual testing, add a breakpoint or inspect presentation and audio state while switching tabs. Expected result: `suspendActivePresentation()` pauses presentation, `getAudioManager().pause()` pauses audio, and `isPageSuspended()` stays true until resume completes.

### 4. Add service worker registration and safe update state

**Files**

- Create: `src/pwa/register.ts`

**Changes**

- Register only when `import.meta.env.DEV` is false and `navigator.serviceWorker` exists.
- Use `scope: import.meta.env.BASE_URL` and `updateViaCache: 'none'`.
- Track `hadController` so the first `clients.claim()` never reloads the page.
- Announce a waiting worker when `registration.waiting` exists or an installing worker reaches `installed` while a controller exists.
- Export `applyUpdate()` that queues during an active attempt, posts `{ type: 'SKIP_WAITING' }` to the waiting worker otherwise, and handles pending controller reloads.
- Export `checkForUpdate()` and call it when the document becomes visible. Ignore update check failures.
- Subscribe to `onAttemptActiveChange` so queued activation or queued controller reload runs after the attempt ends.
- Clear the waiting state when the candidate worker becomes redundant and the prompt is not already applying or queued.

**Code shape**

`src/pwa/register.ts`:

```ts
import { isAttemptActive, onAttemptActiveChange } from '../lifecycle/page-lifecycle'

export type UpdateStatus = 'idle' | 'waiting' | 'queued' | 'applying' | 'reloading'
export type UpdateState = { status: UpdateStatus }

let state: UpdateState = { status: 'idle' }
const listeners = new Set<() => void>()
let registered = false
let activeRegistration: ServiceWorkerRegistration | null = null
let hadController = false
let reloading = false
let pendingUpdate = false
let reloadPending = false

function setState(next: UpdateState): void {
  state = next
  for (const listener of listeners) listener()
}

export function getUpdateState(): UpdateState {
  return state
}

export function subscribeToUpdates(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function announceUpdate(): void {
  if (state.status !== 'idle') return
  setState({ status: 'waiting' })
}

function finishReload(): void {
  if (reloading) return
  reloading = true
  pendingUpdate = false
  reloadPending = false
  setState({ status: 'reloading' })
  window.location.reload()
}

export function applyUpdate(): void {
  if (state.status === 'applying' || state.status === 'reloading') return
  const waiting = activeRegistration?.waiting ?? null
  if (!waiting) {
    if (reloadPending) {
      reloadPending = false
      finishReload()
      return
    }
    if (state.status !== 'idle') setState({ status: 'idle' })
    return
  }
  if (isAttemptActive()) {
    pendingUpdate = true
    setState({ status: 'queued' })
    return
  }
  pendingUpdate = false
  setState({ status: 'applying' })
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

function handleControllerChange(): void {
  if (!hadController) {
    hadController = true
    return
  }
  if (reloading) return
  if (isAttemptActive()) {
    reloadPending = true
    pendingUpdate = false
    setState({ status: 'queued' })
    return
  }
  finishReload()
}

function handleAttemptActiveChange(active: boolean): void {
  if (active) return
  if (reloadPending) {
    reloadPending = false
    finishReload()
    return
  }
  if (pendingUpdate) {
    pendingUpdate = false
    applyUpdate()
  }
}

function trackInstalling(worker: ServiceWorker | null): void {
  if (!worker) return
  if (worker.state === 'installed' && navigator.serviceWorker.controller) {
    announceUpdate()
    return
  }
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') {
      if (navigator.serviceWorker.controller) announceUpdate()
      return
    }
    if (worker.state === 'redundant' && (state.status === 'waiting' || state.status === 'applying')) {
      setState({ status: 'idle' })
    }
  })
}

export function checkForUpdate(): void {
  if (!activeRegistration) return
  void activeRegistration.update().catch(() => {
    /* Update checks can fail while offline. */
  })
}

function handleVisibilityForUpdate(): void {
  if (!document.hidden) checkForUpdate()
}

export function registerServiceWorker(): void {
  if (import.meta.env.DEV) return
  if (!('serviceWorker' in navigator)) return
  if (registered) return
  registered = true
  hadController = navigator.serviceWorker.controller !== null
  navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
  onAttemptActiveChange(handleAttemptActiveChange)
  document.addEventListener('visibilitychange', handleVisibilityForUpdate)
  void navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    })
    .then(registrationState => {
      activeRegistration = registrationState
      trackInstalling(registrationState.installing)
      if (registrationState.waiting) announceUpdate()
      registrationState.addEventListener('updatefound', () => {
        trackInstalling(registrationState.installing)
      })
    })
    .catch(() => {
      /* Service worker registration is optional. */
    })
}
```

**Validation**

- Run `pnpm typecheck` and `pnpm lint`. Expected result: no errors or warnings.
- In `pnpm dev`, confirm Application panel shows no registered service worker because `import.meta.env.DEV` returns before registration.
- In `pnpm build && pnpm preview`, confirm the worker registers under scope `/candy-match-puzzle/` and the first load does not reload.

### 5. Add the update prompt and styles

**Files**

- Create: `src/pwa/UpdatePrompt.tsx`
- Modify: `src/game.css`

**Changes**

- Render the prompt only for `waiting`, `queued`, and `applying` states. Return `null` for `idle` and `reloading`.
- Read update state and attempt activity with `useSyncExternalStore`.
- In `waiting`, show a button with label `Reload to update` or `Update after level` when an attempt is active. Clicking calls `applyUpdate()`.
- In `queued`, show text that the update applies after leaving the current level.
- In `applying`, show text that the update is applying.
- Append `.update-prompt` styles to `src/game.css` without changing existing rules.

**Code shape**

`src/pwa/UpdatePrompt.tsx`:

```tsx
import { useSyncExternalStore } from 'react'

import { isAttemptActive, subscribeAttemptActive } from '../lifecycle/page-lifecycle'
import { applyUpdate, getUpdateState, subscribeToUpdates } from './register'

export function UpdatePrompt() {
  const state = useSyncExternalStore(subscribeToUpdates, getUpdateState, getUpdateState)
  const attemptActive = useSyncExternalStore(subscribeAttemptActive, isAttemptActive, isAttemptActive)
  if (state.status === 'idle' || state.status === 'reloading') return null
  if (state.status === 'queued') {
    return (
      <aside className="update-prompt" role="status">
        <p>Update ready. It will apply after you leave the current level.</p>
      </aside>
    )
  }
  if (state.status === 'applying') {
    return (
      <aside className="update-prompt" role="status">
        <p>Applying update…</p>
      </aside>
    )
  }
  return (
    <aside className="update-prompt" role="status">
      <p>{attemptActive ? 'Update ready after this level.' : 'A new version is ready.'}</p>
      <button type="button" onClick={() => applyUpdate()}>
        {attemptActive ? 'Update after level' : 'Reload to update'}
      </button>
    </aside>
  )
}
```

Append to `src/game.css` after the existing `.victory .next-level` rule:

```css
.update-prompt { position: fixed; left: 12px; right: 12px; bottom: 12px; z-index: 10; max-width: 480px; margin: 0 auto; padding: 12px 16px; border-radius: 12px; background: #482344; color: white; box-shadow: 0 4px 16px #00000040; text-align: center; }
.update-prompt p { margin: 0 0 8px; }
.update-prompt button { padding: 8px 14px; border-radius: 10px; border: 0; background: white; color: #482344; font: inherit; font-weight: 700; }
```

**Validation**

- Run `pnpm typecheck` and `pnpm lint`. Expected result: no errors or warnings.
- Temporarily set update state to `waiting` in browser DevTools or via a modified service worker during preview. Expected result: the prompt renders with no layout shift to the board, and the button label follows attempt activity.

### 6. Connect lifecycle and PWA bootstrap in the app entry and attempt screen

**Files**

- Modify: `src/main.tsx`
- Modify: `src/GameScreen.tsx`

**Changes**

- In `src/main.tsx`, import `installPageLifecycle`, `registerServiceWorker`, and `UpdatePrompt`. Add a `Root` component that renders the existing route selection together with `UpdatePrompt`. Call `installPageLifecycle()` and `registerServiceWorker()` before `createRoot(root).render(<Root />)`.
- In `src/GameScreen.tsx`, apply exactly three additive edits to the finalized `GameScreen.tsx` delivered by package 07 on top of packages 03, 04, and 06. Do not replace the file and do not reorder or rewrite existing hooks, props, effects, handlers, imports, or JSX. If the package 07 replacement text lacks an earlier package surface from the checklist below, restore that surface before applying edits 1 to 3.
- Edit 1: add the lifecycle import at the sorted position between the `./levels/schema` import and the `./machine/game-machine` import. Keep the package 04 `./domain/scoring`, package 06 `./domain/boosters`, package 07 `./assets/manifest`, `./audio/audio-manager`, and `./audio/sound-events`, package 03 `./domain/core`, React `useRef`/`useState`, and all other imports unchanged.
- Edit 2: insert one `useEffect` immediately before the finalized tick `useEffect` that contains `window.setInterval`. The new effect calls `setAttemptActive(true)` on mount and returns a cleanup that calls `setAttemptActive(false)`. Keep the package 07 audio attach effect, package 03 terminal state, package 06 booster receipt effect, package 04 win reporting effect, and package 07 sound and status effects in their existing order.
- Edit 3: inside the existing 100 ms `window.setInterval` callback, change only `if (!document.hidden)` to `if (!document.hidden && !isPageSuspended())`. Keep the interval period, cleanup, `busy` condition, `game.status !== 'playing'` condition, and dependency array `[busy, game.status, send, generation]` unchanged.
- Preserve every finalized package 03, 04, 06, and 07 line. The required preserved API surface is listed after the code shape.
- The lifecycle effect cleanup runs on every `GameScreen` unmount, including exit to `Overworld`, return to `LevelEditor`, and level change through `key={selected.id}`. `setAttemptActive(false)` notifies the service worker registration module, which applies a queued update or queued controller reload only after the unmount begins.
- Verify the tick guard and attempt-active lifecycle after editing: the timer callback reads `document.hidden` first, then `isPageSuspended()`. The mount effect has an empty dependency array and returns cleanup calling `setAttemptActive(false)`. No other `setAttemptActive` call exists in `GameScreen`. No cleanup other than this effect is removed from package 03, 04, 06, or 07 effects.

**Code shape**

`src/main.tsx` (complete file):

```tsx
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { Overworld } from './campaign/Overworld'
import { LevelEditor } from './editor/LevelEditor'
import { type Evidence,EvidenceListSchema, missingRules } from './evidence'
import { installPageLifecycle } from './lifecycle/page-lifecycle'
import { registerServiceWorker } from './pwa/register'
import { UpdatePrompt } from './pwa/UpdatePrompt'
function App() {
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [variant, setVariant] = useState('')
  const [error, setError] = useState('')
  const missing = missingRules(evidence, variant)
  return <main style={{maxWidth: 760, margin: '2rem auto', fontFamily: 'system-ui', padding: 16}}>
    <h1>Mechanical evidence workbench</h1>
    <label>Client variant <input value={variant} onChange={event => setVariant(event.target.value)} /></label>
    <p><label>Import evidence JSON <input type="file" accept="application/json,.json" onChange={event => {
      const file = event.target.files?.[0]
      if (!file) return
      void (async () => {
        try {
          const parsed = EvidenceListSchema.parse(JSON.parse(await file.text()))
          setEvidence(parsed)
          setError('')
        } catch (failure) { setError(String(failure)) }
      })()
    }} /></label></p>
    {error && <p role="alert">{error}</p>}
    <p>{missing.length} rule groups lack approved evidence for this variant.</p>
    <ul>{missing.map(ruleId => <li key={ruleId}>{ruleId}</li>)}</ul>
    <p>Evidence coverage is not proof of parity. Review all discriminating cases before enabling gameplay.</p>
  </main>
}
function Root() {
  const params = new URLSearchParams(location.search)
  return (
    <>
      {params.has('evidence') ? <App /> : params.has('editor') ? <LevelEditor /> : <Overworld />}
      <UpdatePrompt />
    </>
  )
}
installPageLifecycle()
registerServiceWorker()
const root = document.getElementById('root')
if (!root) throw new Error('Missing root element')
createRoot(root).render(<Root />)
```

`src/GameScreen.tsx` additive edits. The anchors below are exact source strings in the finalized package 03, 04, 06, and 07 component. Do not replace the file.

Edit 1, import insertion between existing imports:

```tsx
// unchanged: existing package 03, 04, 06, and 07 imports, including
// useMachine, useEffect, useRef, useState, imageUrl, audioManager,
// playPresentationSounds, boosters, Game, scoring, Level, gameMachine, PixiBoard
import type { Level } from './levels/schema'
import { isPageSuspended, setAttemptActive } from './lifecycle/page-lifecycle'
import { gameMachine } from './machine/game-machine'
// unchanged: remaining existing imports
```

Edit 2, insert the lifecycle effect immediately before the existing tick effect. Keep the tick effect body and dependency array from packages 03, 04, and 07:

```tsx
  useEffect(() => {
    setAttemptActive(true)
    return () => { setAttemptActive(false) }
  }, [])
  // unchanged: existing finalized tick effect follows immediately after this insertion
  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, PRESENTATION_TIMING.domainTickMilliseconds)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])
```

Edit 3, exact one-line replacement inside the existing tick callback:

```diff
-    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, PRESENTATION_TIMING.domainTickMilliseconds)
+    const timer = window.setInterval(() => { if (!document.hidden && !isPageSuspended()) send({ type: 'TICK' }) }, PRESENTATION_TIMING.domainTickMilliseconds)
```

Preserved `GameScreen` API and JSX checklist. Confirm the finalized file still contains every item after edits 1 to 3:

- Props from packages 04 and 06: `level: Level`, `onWin: (result: AttemptResult) => void`, `onExit: () => void`, `onNext?: () => void`, `boosters?: BoosterInventory` defaulting to `emptyBoosterInventory`, and `onBoosterUsed?: (booster: BoosterId) => void`.
- Machine input from package 06: `useMachine(gameMachine, { input: { level, boosters } })`. Destructured context includes `resolution`, `selected`, `generation`, and package 06 `boosterReceipt` and `boosterError`.
- Package 07 state and effects: `muted`, `muteWarning`, the audio attach/preload/music effect with release cleanup, the `playPresentationSounds(resolution.presentation)` effect, and the win/loss/failed music and sound effect keyed on `game.status` and `generation`.
- Package 03 terminal presentation: `presented` state, `terminalPresented` calculation, `'Resolving...'` status branch, and the victory overlay condition including `terminalPresented && game.status === 'won'`.
- Package 03 board props: `presentation={resolution.presentation}`, `attempt={generation}`, `game`, `moving`, `selected`, `onSwap`, `onPress`, and `onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })}`. Keep `key={generation}` if the finalized file retains it.
- Package 04 scoring: `objectiveState(game)`, `attemptResult(game)`, the `reported` ref guard, `onWin(attemptResult(game))` once per generation, score and objective HUD values, stars in the HUD, and the victory stars, score, thresholds, and moves remaining fields.
- Package 06 boosters: `targeting`, `lastReceipt`, the receipt effect calling `onBoosterUsed?.(boosterReceipt.booster)`, `canUseBooster`, `toggleHammer`, `useImmediateBooster`, the booster button group, hammer targeting status and error alert, the targeting-aware `selected`, `onSwap`, and `onPress` handlers, and the `restart` handler that clears targeting before sending `RESTART`.
- Package 07 UI and audio handlers: `restart` calling `audioManager.restartMusic('music-gameplay')` before `RESTART`, the `toggleMute` handler with `setMuted`, `setMuteWarning(!audioManager.setMuted(next))`, and `sfx-ui-click`, the top-actions campaign button, the mute toggle with `aria-pressed`, the `sound-icon` background image URL, the mute warning alert with `role="alert"`, and the victory panel background image URL from `imageUrl('ui-panel')`.
- Package 03 win persistence and package 04 reporting stay independent of the terminal overlay. Do not move `onWin`, `playPresentationSounds`, audio effects, or package 03 terminal callback logic into the new lifecycle effect.
- The only package 08 additions to this component are the `./lifecycle/page-lifecycle` import, the single mount/unmount `useEffect`, and the `!isPageSuspended()` term in the existing tick condition.

**Validation**

- Run `pnpm typecheck`, `pnpm lint`, and `pnpm build`. Expected result: all three commands pass.
- In a level, switch tabs while a cascade runs. Expected result: the move count and board state do not change while hidden, and presentation and audio pause.
- Return to the tab. Expected result: presentation reconciles and continues without duplicate clear events or skipped terminal dialogs.
- Complete a level while the victory overlay is visible and trigger an update. Expected result: the page does not reload until the player returns to the campaign or moves to the next level. Confirm the victory overlay still waits for package 03 terminal presentation, shows package 04 score and stars, reports `AttemptResult` to `Overworld`, and keeps package 06 booster inventory and package 07 audio controls functional.
- While a level is active, confirm package 06 booster buttons, hammer targeting, package 07 mute and sound controls, package 03 `Resolving...` status, and package 04 score and star HUD remain unchanged after the lifecycle patch.
- Exit a level while an update is queued. Expected result: `GameScreen` cleanup calls `setAttemptActive(false)`, then the registration layer activates the waiting worker or reloads once. Confirm no reload happens while the level or its victory overlay remains mounted.

### 7. Verify PWA outputs in the GitHub Pages workflow

**Files**

- Modify: `.github/workflows/pages.yml`

**Changes**

- Add a build step after `pnpm run build` and before `actions/configure-pages@v5` that fails when required PWA outputs are missing from `dist`.
- Do not add `.nojekyll` under the current Pages artifact deployment. Do not add `_headers` because GitHub Pages does not honor it.
- Keep the existing permissions, concurrency, upload, and deploy actions unchanged.

**Code shape**

Insert after `- run: pnpm run build` in `.github/workflows/pages.yml`:

```yaml
      - name: Verify PWA build output
        run: |
          test -f dist/index.html
          test -f dist/sw.js
          test -f dist/manifest.webmanifest
          test -f dist/assets/icons/icon-192.png
          test -f dist/assets/icons/icon-512.png
          test -f dist/assets/icons/maskable-512.png
```

**Validation**

- Run `pnpm build`. Then run the same `test -f` commands locally. Expected result: every path exists.
- After merge to `main`, confirm the GitHub Pages workflow succeeds and `https://<owner>.github.io/candy-match-puzzle/manifest.webmanifest` plus `https://<owner>.github.io/candy-match-puzzle/sw.js` return status 200.

## Invariants

- Domain state remains authoritative. Page lifecycle and service worker code never mutates game state, RNG state, or progress directly.
- Logical ticks run only when the page is visible and the lifecycle is not suspended. The 100 ms interval remains the timer source. Suspension never schedules catch-up ticks.
- `suspendActivePresentation()` runs before page hide completes. `resumeActivePresentation()` runs before logical ticks can resume.
- `getAudioManager().pause()` runs on suspension and `getAudioManager().resume()` runs on resume. Both calls are idempotent and safe before audio unlock.
- Service worker installation never calls `skipWaiting()` automatically. Activation requires a `SKIP_WAITING` message sent after explicit user action and outside an active attempt.
- No page reload occurs while an attempt is active. A controller change during an attempt sets `reloadPending` and reloads only after `GameScreen` unmounts.
- First service worker installation that claims an uncontrolled page never reloads the page.
- A reload after update happens at most once per page lifetime because `reloading` is set before `window.location.reload()`.
- Cache names derive only from `CACHE_VERSION` and `CACHE_PREFIX`. Activation deletes only caches with `CACHE_PREFIX` that are not the two current names.
- Service worker scope and registration scope remain `/candy-match-puzzle/`. The service worker ignores requests outside that path and cross-origin requests.
- Progress storage key `candy-match-puzzle:progress:v1` and its schema remain unchanged. Update flow never clears `localStorage`.
- No new runtime or development dependency is added to `package.json` or `pnpm-lock.yaml`.
- Original assets only. Package 08 references package 07 icon files and creates no generated art.

## Edge cases and failure behavior

- Service worker unsupported or blocked: `registerServiceWorker()` returns without error. The app continues to run online.
- Development server: `import.meta.env.DEV` disables registration so stale caches do not affect `pnpm dev`.
- First install: activate calls `self.clients.claim()`. `hadController` is false, so `controllerchange` records control and does not reload.
- Update ready with no active attempt: the prompt shows `Reload to update`. Clicking posts `SKIP_WAITING`, the new worker activates and claims, and `controllerchange` reloads once.
- Update ready during an active attempt: clicking the button sets `status` to `queued` without posting `SKIP_WAITING`. Exiting the attempt posts `SKIP_WAITING`. Reload runs after `GameScreen` unmounts.
- Controller change from another tab during an active attempt: `handleControllerChange` sets `reloadPending` and `status` to `queued`. No reload occurs until the active attempt ends.
- Worker becomes redundant while waiting or applying: the prompt returns to `idle` so the user is not stuck on a dead update state.
- Update check fails while offline: `activeRegistration.update()` rejects and the failure is ignored. The current worker continues serving cached content.
- Offline navigation to `/candy-match-puzzle/` or query routes such as `?editor` or `?evidence`: network-first fails, then the cached shell `index.html` serves the app.
- Offline asset request with no cached entry: fetch handler returns status 503 text. Online retry populates the runtime cache.
- Offline manifest or icon request: cached shell or runtime copy serves when present. Missing icon during install does not fail installation because optional static assets use `Promise.allSettled`.
- Missing mandatory manifest or built script or style during install: install rejects, the old worker remains active, and the next update check retries.
- Page hidden during active resolution: interval callback does not send `TICK`, presentation suspends in place, and audio pauses. No logical time passes.
- Page restored from bfcache: `pageshow` resumes when the page is visible. `visibilitychange` and `pageshow` both call idempotent resume, so only the first call resumes participants.
- Page loads while already hidden: `installPageLifecycle()` suspends immediately. Package 03 driver initialization must also respect `document.hidden`. Logical ticks remain blocked by the lifecycle guard.
- Resume during pending terminal state: domain cannot advance while hidden. Package 03 may reach terminal status before the page hides while presentation is still settling. On resume, `resumeActivePresentation()` reconciles unseen events and calls `terminalPresented` when the remaining log settles. The victory overlay stays gated until that callback for the current generation and status. Package 04 `onWin(attemptResult(game))` still runs from authoritative game status independent of presentation.
- Update reload during victory overlay: the attempt remains active while `GameScreen` is mounted, including the package 03 terminal presentation gate and visible victory overlay. The update or controller reload waits until the player exits the result or advances to another level. Package 04 win reporting and package 06 progress and booster persistence already ran before reload.
- Cache version bump deployment: the new worker precaches the new shell and mandatory hashed assets during install. Activation deletes old caches. If the network fails during install, the previous worker and cache remain usable.

## Verification

Automated repository gates:

- Run `pnpm typecheck`. Expected result: zero TypeScript errors with strict mode and `noUncheckedIndexedAccess`.
- Run `pnpm lint`. Expected result: zero errors and zero warnings, including `public/sw.js`.
- Run `pnpm build`. Expected result: `pnpm typecheck` passes, Vite builds, and `dist/sw.js`, `dist/manifest.webmanifest`, and the three icon paths exist in `dist`.

Deployment artifact check:

```sh
pnpm build
test -f dist/index.html
test -f dist/sw.js
test -f dist/manifest.webmanifest
test -f dist/assets/icons/icon-192.png
test -f dist/assets/icons/icon-512.png
test -f dist/assets/icons/maskable-512.png
grep -n 'manifest' dist/index.html
```

Expected result: every `test` exits 0 and `grep` shows `/candy-match-puzzle/manifest.webmanifest`.

Manual scenarios with `pnpm preview` after `pnpm build`:

1. Open `http://localhost:4173/candy-match-puzzle/`. In DevTools Application panel, verify manifest name, icon URLs under `/candy-match-puzzle/assets/icons/`, registered worker scope `/candy-match-puzzle/`, and caches `candy-match-puzzle-shell-1` and `candy-match-puzzle-runtime-1`. Expect one load and no extra reload.
2. Reload with Network throttling set to Offline. Expect the app shell and board to load from cache. Navigate to `/candy-match-puzzle/?editor` offline and expect the editor shell to load from cached `index.html`.
3. Start a level, trigger a cascade, and switch to another tab for longer than one second. Return and verify that move count, board state, and logical resolution did not advance while hidden. Verify presentation animations resume from their paused state and audio resumes when previously unlocked.
4. With browser devtools open, hide and show the tab during a cascade. Verify `suspendActivePresentation()` and `resumeActivePresentation()` run through the driver and no duplicate or skipped presentation events occur.
5. Deploy or serve a build with changed `public/sw.js` bytes, for example a different `CACHE_VERSION`. Keep the app open, switch away and back to trigger `checkForUpdate()`. Verify a waiting worker exists and the update prompt appears without automatic activation. While no attempt is active, click `Reload to update`. Verify the new worker activates, the old cache version is deleted, and the page reloads once.
6. Repeat scenario 5 while inside a level. Verify clicking `Update after level` shows the queued message, DevTools still shows the old controller, and no reload occurs. Exit to campaign and verify activation and one reload occur after `GameScreen` unmounts.
7. Repeat scenario 5 with two tabs open. In tab A accept the update while tab B is inside a level. Verify tab B sets the queued state and does not reload until tab B leaves the level.
8. Complete a level, leave the victory overlay visible, and accept an update. Verify the overlay waits for package 03 terminal presentation, package 04 score and stars are visible, `onWin(AttemptResult)` reported once, and package 06 progress and rewards persist. Verify the page does not reload during the overlay and progress remains present after exit reload. Verify package 06 booster inventory and package 07 mute and audio state survive the exit and reload.
9. Rotate the device or resize the window during an active resolution. Verify no lifecycle suspension occurs and presentation scales without input loss.
10. Run `pnpm dev` and confirm no service worker is registered.

## Acceptance criteria

- `index.html` links `/candy-match-puzzle/manifest.webmanifest` and icon URLs through Vite base handling. `public/manifest.webmanifest` declares name, standalone display, scope, start URL, theme colors, and the three agreed icons.
- `public/sw.js` is deployed at `/candy-match-puzzle/sw.js` with scope `/candy-match-puzzle/`, uses `CACHE_VERSION` for cache names, precaches the shell, applies navigation, asset, and other GET strategies, provides offline fallback, and deletes stale versioned caches on activation.
- The service worker never activates automatically. The update prompt appears for a waiting worker. Explicit acceptance posts `SKIP_WAITING`. First installation does not reload. `controllerchange` reloads at most once.
- No update activation or reload occurs while `GameScreen` is mounted. Queued updates and queued controller reloads apply only after `GameScreen` unmounts.
- Switching tabs hides logical time: `GameScreen` preserves its 100 ms interval and hidden guard plus lifecycle suspension guard. No extra ticks run on resume.
- `src/lifecycle/page-lifecycle.ts` calls `suspendActivePresentation()` and `getAudioManager().pause()` on hidden or pagehide. It calls `resumeActivePresentation()` and `getAudioManager().resume()` on visible or pageshow before clearing suspension.
- Resume reconciles presentation and does not lose terminal presentation. Package 03 gates the victory overlay and final status text on `terminalPresented` for the current generation and status. Package 04 score, stars, and `AttemptResult` reporting, package 06 booster controls and receipts, and package 07 audio, mute, and artwork remain intact after the lifecycle edit.
- `src/GameScreen.tsx` contains only the package 08 import, mount/unmount `useEffect`, and `!isPageSuspended()` tick term in addition to the finalized package 03, 04, 06, and 07 implementation. No package 03, 04, 06, or 07 prop, effect, handler, import, or JSX line is removed or reordered.
- Progress storage key and schema remain unchanged. No new package dependency appears in `package.json` or `pnpm-lock.yaml`.
- `.github/workflows/pages.yml` verifies required PWA build outputs before artifact upload. `.nojekyll` and custom headers are unnecessary under the current artifact deployment and are documented as such.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass. Manual scenarios above produce the stated observable results.

## Known limits and parity evidence

- PWA behavior and page lifecycle coordination are project infrastructure decisions. They make no claim about King Candy Crush Saga behavior. No parity evidence is required or blocking under the 2026-12-25 maintainer authorization.
- `CACHE_VERSION` is updated manually. A deployment that changes only hashed app assets without changing `sw.js` still serves the new build through network-first navigation and runtime caching, but old hashed assets remain cached until the next `CACHE_VERSION` bump.
- Shell asset discovery reads `src` and `href` attributes from the built `index.html`. If the build later injects assets through runtime code rather than HTML tags, those assets still populate the runtime cache on first use but are not precached during install.
- GitHub Pages does not provide custom HTTP cache or service worker headers. Update freshness depends on browser service worker update checks and `updateViaCache: 'none'`.
- Offline asset misses return a 503 response rather than a full offline page.
- Icon binaries are owned by work package 07. Until those files exist at `public/assets/icons/`, install still succeeds because icons are optional precache entries, but the app is not fully installable and the Pages verification step fails.
- Package 03 driver suspension and reconciliation quality bounds what `resumeActivePresentation()` can restore. This plan relies on package 03's lossless `PresentationLog`, terminal presentation callback, and reconciliation contract.
- Step 6 depends on packages 03, 04, 06, and 07 already composing the finalized `src/GameScreen.tsx`. If another package later changes this component, the implementer must preserve the package 08 lifecycle import, attempt activity effect, and `isPageSuspended()` tick guard.
- Package 07 audio resume after suspension cannot start audio before a user gesture. The audio manager enforces this constraint.
- Package 04 `AttemptResult` reporting, package 06 progress and booster persistence, and package 07 audio preferences are owned by their packages. Package 08 delays reloads during an active attempt but does not replace their persistence logic.
- Automatic update checks run on visibility change and browser navigation. There is no background polling or push update channel.
- Device installation, iOS standalone behavior, and real mobile audio unlock require manual acceptance on target devices because the documentation pull request does not run runtime verification.
