import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts'],
    // Date logic is local-time based: pin a zone with DST so tests are
    // reproducible on any machine / CI runner.
    env: { TZ: 'Australia/Melbourne' },
  },
})
