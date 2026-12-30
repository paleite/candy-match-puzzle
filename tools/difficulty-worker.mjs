import { parentPort, workerData } from 'node:worker_threads'

import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
try {
  const { assessLevelDifficulty } = await server.ssrLoadModule('/src/simulation/difficulty.ts')
  const { levels, runs } = workerData
  for (const level of levels) {
    parentPort.postMessage({ id: level.id, title: level.title, ...assessLevelDifficulty(level, runs) })
  }
} finally {
  await server.close()
}
