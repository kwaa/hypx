import { defineConfig } from 'tsdown'

const shared = {
  dts: true,
  fixedExtension: false,
  format: 'esm' as const,
  minify: true,
  noExternal: ['alien-signals'],
  platform: 'neutral' as const,
  target: 'esnext' as const,
  tsconfig: '../../tsconfig.lib.json',
}

export default defineConfig([
  {
    ...shared,
    clean: true,
    entry: ['src/index.ts', 'src/polyfill.ts'],
  },
])
