import { GLOB_MARKDOWN_CODE } from '@antfu/eslint-config'
import { defineConfig } from '@moeru/eslint-config'

export default defineConfig({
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
