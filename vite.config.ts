import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function precacheManifest(): Plugin {
  return {
    name: 'precache-manifest',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.values(bundle)
        .map(item => item.fileName)
        .filter(fileName => /\.(?:js|css)$/.test(fileName))
        .sort()
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify({ files }),
      })
    },
  }
}

export default defineConfig({ plugins: [react(), precacheManifest()], base: '/candy-match-puzzle/' })
