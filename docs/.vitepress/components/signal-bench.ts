import type { BenchCase, BenchFramework, BenchPrepared } from './bench-runner'

import { Signal as HypxSignal } from '@hypx/signal/polyfill'
import { Signal as OfficialSignal } from 'signal-polyfill'

interface ReactiveAdapter {
  readonly batch: (fn: () => void) => void
  readonly computed: <T>(fn: () => T) => () => T
  readonly effect: (fn: () => void) => () => void
  readonly signal: <T>(initial: T) => { get: () => T, set: (v: T) => void }
}

interface Tc39SignalNamespace {
  readonly Computed: new <T>(computation: () => T) => { get: () => T }
  readonly State: new <T>(initialValue: T) => { get: () => T, set: (value: T) => void }
  readonly subtle: {
    readonly Watcher: new (notify: () => void) => {
      getPending: () => { get: () => unknown }[]
      unwatch: (...signals: never[]) => void
      watch: (...signals: never[]) => void
    }
  }
}

// One Watcher per effect: a shared Watcher makes getPending() walk every
// effect from every workload built into the same process, which measures
// the harness rather than the polyfill.
type Tc39WatcherInstance = InstanceType<Tc39SignalNamespace['subtle']['Watcher']>

const createTc39Adapter = (Signal: Tc39SignalNamespace): ReactiveAdapter => {
  const pendingWatchers = new Set<Tc39WatcherInstance>()
  let scheduled = false
  let depth = 0

  const flushAll = (): void => {
    scheduled = false
    for (const watcher of Array.from(pendingWatchers)) {
      pendingWatchers.delete(watcher)
      for (const pending of watcher.getPending())
        pending.get()
      watcher.watch()
    }
  }

  return {
    batch: (fn) => {
      depth++
      try {
        fn()
      }
      finally {
        if (--depth === 0)
          flushAll()
      }
    },
    computed: (fn) => {
      const value = new Signal.Computed(fn)
      return () => value.get()
    },
    effect: (fn) => {
      let cleanup: (() => void) | void
      const effectComputed = new Signal.Computed(() => {
        if (typeof cleanup === 'function')
          cleanup()
        cleanup = fn()
      })
      const watcher = new Signal.subtle.Watcher(() => {
        pendingWatchers.add(watcher)
        if (depth > 0 || scheduled)
          return
        scheduled = true
        queueMicrotask(flushAll)
      })
      watcher.watch(effectComputed)
      effectComputed.get()
      return () => {
        pendingWatchers.delete(watcher)
        watcher.unwatch(effectComputed)
        if (typeof cleanup === 'function')
          cleanup()
      }
    },
    signal: (initial) => {
      const value = new Signal.State(initial)
      return {
        get: () => value.get(),
        set: v => value.set(v),
      }
    },
  }
}

const adapters: Record<string, ReactiveAdapter> = {
  hypx: createTc39Adapter(HypxSignal),
  official: createTc39Adapter(OfficialSignal),
}

const getAdapter = (id: string): ReactiveAdapter => adapters[id] ?? adapters.hypx

// Matches upstream Kairo `busy()` work used in `avoidablePropagation`.
const busy = (): number => {
  let a = 0
  for (let i = 0; i < 100; i++)
    a += i
  return a
}

const setupAvoidable = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  const c1 = fw.computed(() => head.get())
  const c2 = fw.computed(() => {
    c1()
    return 0
  })
  const c3 = fw.computed(() => {
    busy()
    return c2() + 1
  })
  const c4 = fw.computed(() => c3() + 2)
  const c5 = fw.computed(() => c4() + 3)
  let sink = 0
  const stop = fw.effect(() => {
    busy()
    sink += c5()
  })
  let i = 0
  return {
    run: () => {
      i += 1
      fw.batch(() => head.set(i))
      if (sink < 0)
        throw new Error('unreachable')
    },
    teardown: stop,
  }
}

const setupBroad = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  const stops: (() => void)[] = []
  let sink = 0
  for (let i = 0; i < 50; i++) {
    const c = fw.computed(() => head.get() + i)
    const c2 = fw.computed(() => c() + 1)
    stops.push(fw.effect(() => {
      sink += c2()
    }))
  }
  let n = 0
  return {
    run: () => {
      n += 1
      fw.batch(() => head.set(n))
      if (sink < 0)
        throw new Error('unreachable')
    },
    teardown: () => {
      for (const stop of stops)
        stop()
    },
  }
}

const setupDeep = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  let current: () => number = () => head.get()
  for (let i = 0; i < 50; i++) {
    const prev = current
    current = fw.computed(() => prev() + 1)
  }
  let sink = 0
  const stop = fw.effect(() => {
    sink = current()
  })
  let n = 0
  return {
    run: () => {
      n += 1
      fw.batch(() => head.set(n))
      if (sink < 0)
        throw new Error('unreachable')
    },
    teardown: stop,
  }
}

const setupDiamond = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  const branches: (() => number)[] = []
  for (let i = 0; i < 5; i++)
    branches.push(fw.computed(() => head.get() + 1))
  const sum = fw.computed(() => {
    let total = 0
    for (const b of branches)
      total += b()
    return total
  })
  let sink = 0
  const stop = fw.effect(() => {
    sink = sum()
  })
  let n = 0
  return {
    run: () => {
      n += 1
      fw.batch(() => head.set(n))
      if (sink < 0)
        throw new Error('unreachable')
    },
    teardown: stop,
  }
}

const setupTriangle = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  const nodes: (() => number)[] = [
    () => head.get(),
  ]
  for (let i = 0; i < 9; i++) {
    const prev = nodes[i]
    nodes.push(fw.computed(() => prev() + 1))
  }
  const sum = fw.computed(() => {
    let total = 0
    for (const node of nodes)
      total += node()
    return total
  })
  let sink = 0
  const stop = fw.effect(() => {
    sink = sum()
  })
  let n = 0
  return {
    run: () => {
      n += 1
      fw.batch(() => head.set(n))
      if (sink < 0)
        throw new Error('unreachable')
    },
    teardown: stop,
  }
}

const setupUnstable = (fw: ReactiveAdapter): BenchPrepared => {
  const head = fw.signal(0)
  const doubled = fw.computed(() => head.get() * 2)
  const inverse = fw.computed(() => -head.get())
  const current = fw.computed(() => {
    let result = 0
    for (let i = 0; i < 20; i++) {
      result += head.get() % 2 === 0
        ? doubled()
        : inverse()
    }
    return result
  })
  let sink = 0
  const stop = fw.effect(() => {
    sink = current()
  })
  let n = 0
  return {
    run: () => {
      n += 1
      fw.batch(() => head.set(n))
      if (Number.isNaN(sink))
        throw new TypeError('unreachable')
    },
    teardown: stop,
  }
}

const setupCellx = (fw: ReactiveAdapter): BenchPrepared => {
  const start = {
    a: fw.signal(1),
    b: fw.signal(2),
    c: fw.signal(3),
    d: fw.signal(4),
  }
  let prev = {
    a: () => start.a.get(),
    b: () => start.b.get(),
    c: () => start.c.get(),
    d: () => start.d.get(),
  }
  const stops: (() => void)[] = []
  let sink = 0
  for (let i = 0; i < 100; i++) {
    const p = prev
    const layer = {
      a: fw.computed(() => p.b()),
      b: fw.computed(() => p.a() - p.c()),
      c: fw.computed(() => p.d() + p.b()),
      d: fw.computed(() => p.c()),
    }
    stops.push(
      fw.effect(() => {
        sink = layer.a()
      }),
      fw.effect(() => {
        sink = layer.b()
      }),
      fw.effect(() => {
        sink = layer.c()
      }),
      fw.effect(() => {
        sink = layer.d()
      }),
    )
    prev = layer
  }
  let toggle = false
  return {
    run: () => {
      toggle = !toggle
      fw.batch(() => {
        start.a.set(toggle ? 4 : 1)
        start.b.set(toggle ? 3 : 2)
        start.c.set(toggle ? 2 : 3)
        start.d.set(toggle ? 1 : 4)
      })
      if (Number.isNaN(sink))
        throw new TypeError('unreachable')
    },
    teardown: () => {
      for (const stop of stops)
        stop()
    },
  }
}

export const signalFrameworks: readonly BenchFramework[] = [
  { highlight: true, id: 'hypx', name: '@hypx/signal' },
  { id: 'official', name: 'signal-polyfill (official)' },
]

export const signalCases: readonly BenchCase[] = [
  {
    id: 'avoidable',
    name: 'avoidablePropagation',
    setup: id => setupAvoidable(getAdapter(id)),
  },
  {
    id: 'broad',
    name: 'broadPropagation (50)',
    setup: id => setupBroad(getAdapter(id)),
  },
  {
    id: 'deep',
    name: 'deepPropagation (50)',
    setup: id => setupDeep(getAdapter(id)),
  },
  {
    id: 'diamond',
    name: 'diamond',
    setup: id => setupDiamond(getAdapter(id)),
  },
  {
    id: 'triangle',
    name: 'triangle (10)',
    setup: id => setupTriangle(getAdapter(id)),
  },
  {
    id: 'unstable',
    name: 'unstable',
    setup: id => setupUnstable(getAdapter(id)),
  },
  {
    id: 'cellx',
    name: 'cellx (100 layers)',
    setup: id => setupCellx(getAdapter(id)),
  },
]
