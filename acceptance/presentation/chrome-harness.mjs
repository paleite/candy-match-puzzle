import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const candidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

export function findChromeExecutable() {
  return candidates.find(path => Boolean(path) && existsSync(path)) ?? null
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener('open', () => resolve(socket), { once: true })
    socket.addEventListener('error', () => reject(new Error('CDP websocket failed to open')), { once: true })
  })
}

export async function runBrowserHarness(url, options = {}) {
  const chrome = options.chromePath ?? findChromeExecutable()
  if (!chrome) return { available: false, status: 'SKIPPED', text: '' }
  const profile = mkdtempSync(join(tmpdir(), 'cmp-browser-harness-'))
  const timeoutMs = options.timeoutMs ?? 45000
  const windowSize = options.windowSize
  let child = null
  let socket = null
  let stderr = ''
  try {
    child = spawn(chrome, [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--mute-audio',
      ...(windowSize ? [`--window-size=${windowSize.width},${windowSize.height}`] : []),
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Chrome did not expose CDP: ${stderr.slice(-800)}`)), 15000)
      const onData = chunk => {
        stderr += String(chunk)
        const match = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)
        if (match) {
          clearTimeout(timer)
          resolve(Number(match[1]))
        }
      }
      child.stderr.on('data', onData)
      child.on('error', error => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('exit', code => {
        clearTimeout(timer)
        reject(new Error(`Chrome exited early (${code}): ${stderr.slice(-800)}`))
      })
    })
    const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
    const target = await targetResponse.json()
    socket = await openSocket(target.webSocketDebuggerUrl)
    let nextId = 0
    const pending = new Map()
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data))
      if (message.id && pending.has(message.id)) {
        const { resolve, reject } = pending.get(message.id)
        pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message ?? JSON.stringify(message.error)))
        else resolve(message.result)
      }
    })
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
    await call('Runtime.enable')
    const evaluate = async expression => {
      const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (response.exceptionDetails) return undefined
      return response.result?.value
    }
    const deadline = Date.now() + timeoutMs
    let status = ''
    while (Date.now() < deadline) {
      status = await evaluate("document.body?.dataset?.harnessResult ?? ''")
      if (status) break
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    const text = await evaluate("document.getElementById('result')?.textContent ?? ''") ?? ''
    if (!status) throw new Error(`Browser harness timed out: ${text.slice(0, 1200)}`)
    return { available: true, status, text }
  } finally {
    try { socket?.close() } catch { /* ignore */ }
    try { child?.kill('SIGKILL') } catch { /* ignore */ }
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}
