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
