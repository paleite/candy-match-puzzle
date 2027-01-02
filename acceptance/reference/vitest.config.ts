import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['acceptance/reference/**/*.acceptance.ts'] },
})
