import { defineConfig } from 'tsdown'

const shared = {
  deps: {
    alwaysBundle: ['@standard-schema/spec', 'cors-edge'],
  },
  dts: true,
  fixedExtension: false,
  format: 'esm' as const,
  minify: true,
  platform: 'neutral' as const,
  target: 'esnext' as const,
  tsconfig: '../../tsconfig.lib.json',
}

export default defineConfig([
  {
    ...shared,
    clean: true,
    entry: ['src/index.ts'],
  },
  {
    ...shared,
    clean: false,
    entry: {
      'layers/auth': 'src/layers/auth.ts',
      'layers/body-limit': 'src/layers/body-limit.ts',
      'layers/compress': 'src/layers/compress.ts',
      'layers/cors': 'src/layers/cors.ts',
      'layers/etag': 'src/layers/etag.ts',
      'layers/logger': 'src/layers/logger.ts',
      'layers/request-id': 'src/layers/request-id.ts',
      'layers/secure-headers': 'src/layers/secure-headers.ts',
      'layers/timeout': 'src/layers/timeout.ts',
    },
  },
  {
    ...shared,
    clean: false,
    entry: ['src/bun.ts'],
    tsconfig: '../../tsconfig.bun.json',
  },
  {
    ...shared,
    clean: false,
    entry: ['src/node.ts'],
    platform: 'node',
    tsconfig: '../../tsconfig.node.json',
  },
])
