export interface BenchCase {
  readonly id: string
  readonly name: string
  readonly setup: (frameworkId: string) => (() => void) | BenchPrepared
}

export interface BenchCellResult {
  readonly frameworkId: string
  readonly minUs: number
  readonly opsPerSec: number
  readonly p75Us: number
  readonly samples: number
  readonly usPerOp: number
}

export interface BenchFramework {
  readonly highlight?: boolean
  readonly id: string
  readonly name: string
}

export interface BenchPrepared {
  readonly run: () => void
  readonly teardown?: () => void
}

export interface BenchProgress {
  readonly caseName: string
  readonly completed: number
  readonly frameworkName: string
  readonly total: number
}

export interface BenchRowResult {
  readonly caseId: string
  readonly caseName: string
  readonly cells: Record<string, BenchCellResult>
  readonly fastestId: string
  readonly fastestUs: number
}

export const benchResultCache = new Map<string, BenchRowResult[]>()

const yieldFrame = async (): Promise<void> =>
  new Promise(resolve => globalThis.setTimeout(resolve, 16))

const percentile = (sorted: readonly number[], p: number): number => {
  if (sorted.length === 0)
    return 0
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p))
  return sorted[idx]
}

// Mitata-style multi-sample runner:
// 1) warmup lets JIT tier-up settle
// 2) adaptive batch size defeats browser 100us `performance.now()` clamping
// 3) collects >= minSamples sequential samples (keeping V8 IC & CPU cache hot) and reports median (p50)
const measureFn = (
  fn: () => void,
  warmupMs: number,
  sampleMs: number,
  minSamples: number,
): BenchCellResult => {
  const warmEnd = performance.now() + warmupMs
  while (performance.now() < warmEnd)
    fn()

  let batch = 1
  while (batch < 1_000_000) {
    const t0 = performance.now()
    for (let i = 0; i < batch; i++)
      fn()
    if (performance.now() - t0 >= 4)
      break
    batch *= 2
  }

  const samples: number[] = []
  const deadline = performance.now() + sampleMs
  while (samples.length < minSamples || (performance.now() < deadline && samples.length < 48)) {
    const t0 = performance.now()
    for (let i = 0; i < batch; i++)
      fn()
    const dt = performance.now() - t0
    if (dt > 0)
      samples.push((dt * 1000) / batch)
  }

  samples.sort((a, b) => a - b)
  const usPerOp = percentile(samples, 0.5)
  const minUs = samples[0] ?? usPerOp
  const p75Us = percentile(samples, 0.75)
  const opsPerSec = usPerOp > 0
    ? 1_000_000 / usPerOp
    : 0

  return {
    frameworkId: '',
    minUs,
    opsPerSec,
    p75Us,
    samples: samples.length,
    usPerOp,
  }
}

export const formatDuration = (us: number): string => {
  if (us < 1)
    return `${(us * 1000).toFixed(0)} ns`
  if (us < 1000) {
    const digits = us < 10
      ? 2
      : 1
    return `${us.toFixed(digits)} µs`
  }
  return `${(us / 1000).toFixed(2)} ms`
}

const measureEntry = (
  benchCase: BenchCase,
  fw: BenchFramework,
  warmupMs: number,
  sampleMs: number,
  minSamples: number,
): BenchCellResult => {
  const prepared = benchCase.setup(fw.id)
  const step = typeof prepared === 'function'
    ? prepared
    : prepared.run
  const teardown = typeof prepared === 'function'
    ? undefined
    : prepared.teardown

  try {
    return {
      ...measureFn(step, warmupMs, sampleMs, minSamples),
      frameworkId: fw.id,
    }
  }
  finally {
    teardown?.()
  }
}

export const runBrowserBench = async (
  frameworks: readonly BenchFramework[],
  cases: readonly BenchCase[],
  options: {
    readonly minSamples?: number
    readonly onProgress?: (progress: BenchProgress) => void
    readonly onRow?: (row: BenchRowResult) => void
    readonly sampleMs?: number
    readonly signal?: AbortSignal
    readonly warmupMs?: number
  } = {},
): Promise<BenchRowResult[]> => {
  const warmupMs = options.warmupMs ?? 50
  const sampleMs = options.sampleMs ?? 240
  const minSamples = options.minSamples ?? 15
  const total = frameworks.length * cases.length
  const rows: BenchRowResult[] = []
  let completed = 0

  for (const benchCase of cases) {
    const cells: Record<string, BenchCellResult> = {}
    let fastestId = ''
    let fastestUs = Number.POSITIVE_INFINITY

    for (const fw of frameworks) {
      if (options.signal?.aborted)
        return rows
      options.onProgress?.({
        caseName: benchCase.name,
        completed,
        frameworkName: fw.name,
        total,
      })
      await yieldFrame()
      if (options.signal?.aborted)
        return rows

      const cell = measureEntry(benchCase, fw, warmupMs, sampleMs, minSamples)
      cells[fw.id] = cell
      if (cell.usPerOp < fastestUs) {
        fastestUs = cell.usPerOp
        fastestId = fw.id
      }
      completed += 1
    }

    const row: BenchRowResult = {
      caseId: benchCase.id,
      caseName: benchCase.name,
      cells,
      fastestId,
      fastestUs,
    }
    rows.push(row)
    options.onRow?.(row)
  }

  return rows
}
