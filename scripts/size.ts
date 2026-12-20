import process from 'node:process'

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGETS: Record<string, number> = {
  'packages/server/dist/bun.js': 1024,
  'packages/server/dist/index.js': 4352,
  'packages/server/dist/layers/auth.js': 1024,
  'packages/server/dist/layers/body-limit.js': 1024,
  'packages/server/dist/layers/compress.js': 1024,
  'packages/server/dist/layers/cors.js': 1024,
  'packages/server/dist/layers/etag.js': 1024,
  'packages/server/dist/layers/logger.js': 1024,
  'packages/server/dist/layers/request-id.js': 1024,
  'packages/server/dist/layers/secure-headers.js': 1024,
  'packages/server/dist/layers/timeout.js': 1024,
  'packages/server/dist/node.js': 2304,
  'packages/signal/dist/index.js': 2560,
  'packages/signal/dist/polyfill.js': 2560,
}

interface SizeEntry {
  budget?: number
  file: string
  gzip: number
  raw: number
}

const root = process.cwd()
const packagesDir = join(root, 'packages')

const collectJsFiles = (dir: string): string[] => {
  if (!existsSync(dir))
    return []
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      files.push(...collectJsFiles(path))
    else if (entry.isFile() && entry.name.endsWith('.js'))
      files.push(path)
  }
  return files
}

const scanFiles = (args: string[]): string[] => {
  if (args.length > 0) {
    const files: string[] = []
    for (const arg of args) {
      const path = resolve(root, arg)
      if (!existsSync(path)) {
        console.error(`size: file not found: ${arg}`)
        process.exitCode = 1
        continue
      }
      if (statSync(path).isDirectory())
        files.push(...collectJsFiles(path))
      else
        files.push(path)
    }
    return files
  }
  if (!existsSync(packagesDir))
    return []
  const files: string[] = []
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (entry.isDirectory())
      files.push(...collectJsFiles(join(packagesDir, entry.name, 'dist')))
  }
  return files
}

const files = scanFiles(process.argv.slice(2)).sort((a, b) => a.localeCompare(b))

if (files.length === 0) {
  if (!process.argv.slice(2).length)
    console.error('size: no built .js files found under packages/*/dist (run `pnpm build` first)')
  process.exit(1)
}

const formatBudget = (bytes: number): string => {
  const kb = (bytes / 1024).toFixed(1).replace(/\.0$/, '')
  return `${kb} KB`
}

const entries: SizeEntry[] = files.map((file) => {
  const rel = relative(root, file)
  const content = readFileSync(file)
  return {
    budget: BUDGETS[rel],
    file: rel,
    gzip: gzipSync(content, { level: 9 }).length,
    raw: content.length,
  }
})

const fileWidth = Math.max(...entries.map(entry => entry.file.length), 'file'.length)
const rawWidth = Math.max(...entries.map(entry => String(entry.raw).length), 'raw'.length)
const gzipWidth = Math.max(...entries.map(entry => String(entry.gzip).length), 'gzip'.length)

console.log(`${'file'.padEnd(fileWidth)}  ${'raw'.padStart(rawWidth)}  ${'gzip'.padStart(gzipWidth)}  budget`)
for (const entry of entries) {
  const budget = entry.budget === undefined
    ? '-'
    : formatBudget(entry.budget)
  const mark = entry.budget !== undefined && entry.gzip > entry.budget
    ? '  over budget'
    : ''
  console.log(`${entry.file.padEnd(fileWidth)}  ${String(entry.raw).padStart(rawWidth)}  ${String(entry.gzip).padStart(gzipWidth)}  ${budget}${mark}`)
}

const exceeded = entries.filter(entry => entry.budget !== undefined && entry.gzip > entry.budget)
if (exceeded.length > 0) {
  console.error(`size: ${exceeded.length} file(s) exceed their gzip budget`)
  process.exit(1)
}
