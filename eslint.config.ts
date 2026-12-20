import { GLOB_MARKDOWN_CODE } from '@antfu/eslint-config'
import { defineConfig } from '@moeru/eslint-config'

export default defineConfig({
  ignores: [
    'README.md/**',
    'packages/*/README.md/**',
    // Vendored TC39 signal-polyfill conformance suite, kept verbatim (imports only)
    'packages/signal/test/polyfill-conformance/**',
  ],
  pnpm: true,
  vue: true,
})
  .append({
    files: [GLOB_MARKDOWN_CODE],
    rules: {
      // Twoslash preludes declare sample context before `// ---cut---`.
      'import/first': 'off',
    },
  })
