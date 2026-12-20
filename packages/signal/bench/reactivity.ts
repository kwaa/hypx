// Workload shapes adapted from transitive-bullshit/js-reactivity-benchmark:
// the kairo propagation cases, the cellx perf graph, and the $mol_wire bench.
import assert from 'node:assert/strict'
import process from 'node:process'

import { bench, boxplot, group, run, summary } from 'mitata'
import { Signal as OfficialSignal } from 'signal-polyfill'

// Benchmarks measure the built output, not the sources.
/* eslint-disable antfu/no-import-dist */
import { Signal as HypxSignal } from '../dist/polyfill.js'
/* eslint-enable antfu/no-import-dist */

interface Framework {
  computed: <T>(fn: () => T) => FrameworkComputed<T>
  dispose: () => void
  effect: (fn: () => void) => void
  name: string
  signal: <T>(initialValue: T) => FrameworkSignal<T>
  withBatch: <T>(fn: () => T) => T
  withBuild: <T>(fn: () => T) => T
}

interface FrameworkComputed<T> {
  read: () => T
}

interface FrameworkSignal<T> {
  read: () => T
  write: (value: T) => void
}

interface Tc39SignalNamespace {
  readonly Computed: new <T>(computation: () => T) => { get: () => T }
  readonly State: new <T>(initialValue: T) => { get: () => T, set: (value: T) => void }
  readonly subtle: {
    readonly Watcher: new (notify: (this: Tc39Watcher) => void) => Tc39Watcher
  }
}

interface Tc39Watcher {
  getPending: () => { get: () => unknown }[]
  unwatch: (...signals: never[]) => void
  watch: (...signals: never[]) => void
}

interface Workload {
  build: (framework: Framework) => () => void
  name: string
}

// One Watcher per effect: a shared Watcher makes getPending() walk every
// effect from every workload built into the same process, which measures
// the harness rather than the polyfill.
const createPolyfillFramework = (Signal: Tc39SignalNamespace, name: string): Framework => {
  const cleanups: (() => void)[] = []
  const pendingWatchers = new Set<Tc39Watcher>()
  let scheduled = false
  let depth = 0

  const flushWatcher = (watcher: Tc39Watcher): void => {
    for (const pending of watcher.getPending())
      pending.get()
    watcher.watch()
  }

  const flushAll = (): void => {
    scheduled = false
    for (const watcher of Array.from(pendingWatchers)) {
      pendingWatchers.delete(watcher)
      flushWatcher(watcher)
    }
  }

  return {
    computed: (fn) => {
      const value = new Signal.Computed(fn)
      return {
        read: () => value.get(),
      }
    },
    dispose: () => {
      for (const cleanup of cleanups.reverse())
        cleanup()
      cleanups.length = 0
      pendingWatchers.clear()
      scheduled = false
    },
    effect: (callback) => {
      let cleanup: (() => void) | void
      const effectComputed = new Signal.Computed(() => {
        if (typeof cleanup === 'function')
          cleanup()
        cleanup = callback()
      })
      const watcher = new Signal.subtle.Watcher(() => {
        pendingWatchers.add(watcher)
        if (depth > 0 || scheduled)
          return
        scheduled = true
        queueMicrotask(flushAll)
      })
      watcher.watch(effectComputed as never)
      effectComputed.get()
      cleanups.push(() => {
        pendingWatchers.delete(watcher)
        watcher.unwatch(effectComputed as never)
        if (typeof cleanup === 'function')
          cleanup()
      })
    },
    name,
    signal: (initialValue) => {
      const value = new Signal.State(initialValue)
      return {
        read: () => value.get(),
        write: next => value.set(next),
      }
    },
    withBatch: <T>(fn: () => T): T => {
      depth++
      try {
        return fn()
      }
      finally {
        if (--depth === 0)
          flushAll()
      }
    },
    withBuild: fn => fn(),
  }
}

const polyfillFramework = createPolyfillFramework(HypxSignal, '@hypx/signal/polyfill')
const officialPolyfillFramework = createPolyfillFramework(OfficialSignal, 'signal-polyfill (official)')
// The alien-signals-based PR44 polyfill is unpublished and its git-dep
// prepare build fails under pnpm; it is compared externally (see bench notes).

const frameworks = [
  polyfillFramework,
  officialPolyfillFramework,
]

const busy = (): number => {
  let total = 0
  for (let i = 0; i < 100; i++)
    total++
  return total
}

const avoidablePropagation: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    const computed1 = framework.computed(() => head.read())
    const computed2 = framework.computed(() => {
      computed1.read()
      return 0
    })
    const computed3 = framework.computed(() => {
      busy()
      return computed2.read() + 1
    })
    const computed4 = framework.computed(() => computed3.read() + 2)
    const computed5 = framework.computed(() => computed4.read() + 3)
    framework.effect(() => {
      computed5.read()
      busy()
    })
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      assert.equal(computed5.read(), 6)
      for (let i = 0; i < 1000; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(computed5.read(), 6)
      }
    }
  },
  name: 'avoidablePropagation',
}

const broadPropagation: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    let last = framework.computed(() => head.read())
    for (let i = 0; i < 50; i++) {
      const current = framework.computed(() => head.read() + i)
      const current2 = framework.computed(() => current.read() + 1)
      framework.effect(() => {
        current2.read()
      })
      last = current2
    }
    const tail = last
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      for (let i = 0; i < 50; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(tail.read(), i + 50)
      }
    }
  },
  name: 'broadPropagation',
}

const deepPropagation: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    let current = framework.computed(() => head.read())
    for (let i = 0; i < 50; i++) {
      const previous = current
      current = framework.computed(() => previous.read() + 1)
    }
    const tail = current
    framework.effect(() => {
      tail.read()
    })
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      for (let i = 0; i < 50; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(tail.read(), 50 + i)
      }
    }
  },
  name: 'deepPropagation',
}

const diamond: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    const branches: FrameworkComputed<number>[] = []
    for (let i = 0; i < 5; i++)
      branches.push(framework.computed(() => head.read() + 1))
    const sum = framework.computed(() => branches.map(branch => branch.read()).reduce((total, value) => total + value, 0))
    framework.effect(() => {
      sum.read()
    })
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      assert.equal(sum.read(), 10)
      for (let i = 0; i < 500; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(sum.read(), (i + 1) * 5)
      }
    }
  },
  name: 'diamond',
}

const muxWorkload: Workload = {
  build: (framework) => {
    const heads = Array.from({ length: 100 }, () => framework.signal(0))
    const combined = framework.computed(() => Object.fromEntries(heads.map(head => head.read()).entries()))
    const splited = heads
      .map((_, index) => framework.computed(() => combined.read()[index]))
      .map(part => framework.computed(() => part.read() + 1))
    for (const part of splited) {
      framework.effect(() => {
        part.read()
      })
    }
    return () => {
      for (let i = 0; i < 10; i++) {
        framework.withBatch(() => {
          heads[i].write(i)
        })
        assert.equal(splited[i].read(), i + 1)
      }
      for (let i = 0; i < 10; i++) {
        framework.withBatch(() => {
          heads[i].write(i * 2)
        })
        assert.equal(splited[i].read(), i * 2 + 1)
      }
    }
  },
  name: 'mux',
}

const repeatedObservers: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    const current = framework.computed(() => {
      let result = 0
      for (let i = 0; i < 30; i++)
        result += head.read()
      return result
    })
    framework.effect(() => {
      current.read()
    })
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      assert.equal(current.read(), 30)
      for (let i = 0; i < 100; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(current.read(), i * 30)
      }
    }
  },
  name: 'repeatedObservers',
}

const triangle: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    let current = framework.computed(() => head.read())
    const list: FrameworkComputed<number>[] = []
    for (let i = 0; i < 10; i++) {
      const previous = current
      list.push(current)
      current = framework.computed(() => previous.read() + 1)
    }
    const sum = framework.computed(() => list.map(node => node.read()).reduce((total, value) => total + value, 0))
    framework.effect(() => {
      sum.read()
    })
    return () => {
      const constant = Array.from({ length: 10 }, (_, i) => i + 1).reduce((total, value) => total + value, 0)
      framework.withBatch(() => {
        head.write(1)
      })
      assert.equal(sum.read(), constant)
      for (let i = 0; i < 100; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.equal(sum.read(), constant - 10 + i * 10)
      }
    }
  },
  name: 'triangle',
}

const unstable: Workload = {
  build: (framework) => {
    const head = framework.signal(0)
    const double = framework.computed(() => head.read() * 2)
    const inverse = framework.computed(() => -head.read())
    const current = framework.computed(() => {
      let result = 0
      for (let i = 0; i < 20; i++) {
        result += head.read() % 2
          ? double.read()
          : inverse.read()
      }
      return result
    })
    framework.effect(() => {
      current.read()
    })
    return () => {
      framework.withBatch(() => {
        head.write(1)
      })
      assert.equal(current.read(), 40)
      for (let i = 0; i < 100; i++) {
        framework.withBatch(() => {
          head.write(i)
        })
        assert.ok(current.read() === (i % 2
          ? i * 40
          : i * -20))
      }
    }
  },
  name: 'unstable',
}

interface CellLayer {
  prop1: FrameworkComputed<number>
  prop2: FrameworkComputed<number>
  prop3: FrameworkComputed<number>
  prop4: FrameworkComputed<number>
}

const cellxReference = (depth: number, initial: readonly [number, number, number, number]): readonly number[] => {
  let [a, b, c, d] = initial
  for (let i = 0; i < depth; i++)
    [a, b, c, d] = [b, a - c, b + d, c]
  return [a, b, c, d]
}

const cellx1000: Workload = {
  build: (framework) => {
    const start = {
      prop1: framework.signal(1),
      prop2: framework.signal(2),
      prop3: framework.signal(3),
      prop4: framework.signal(4),
    }
    let layer: CellLayer = start
    for (let i = 0; i < 1000; i++) {
      const previous = layer
      const current: CellLayer = {
        prop1: framework.computed(() => previous.prop2.read()),
        prop2: framework.computed(() => previous.prop1.read() - previous.prop3.read()),
        prop3: framework.computed(() => previous.prop2.read() + previous.prop4.read()),
        prop4: framework.computed(() => previous.prop3.read()),
      }
      framework.effect(() => {
        current.prop1.read()
      })
      framework.effect(() => {
        current.prop2.read()
      })
      framework.effect(() => {
        current.prop3.read()
      })
      framework.effect(() => {
        current.prop4.read()
      })
      current.prop1.read()
      current.prop2.read()
      current.prop3.read()
      current.prop4.read()
      layer = current
    }
    const end = layer
    const before = cellxReference(1000, [1, 2, 3, 4])
    const after = cellxReference(1000, [4, 3, 2, 1])
    const readEnd = (): number[] => [
      end.prop1.read(),
      end.prop2.read(),
      end.prop3.read(),
      end.prop4.read(),
    ]
    let flipped = false
    return () => {
      assert.deepEqual(readEnd(), flipped ? after : before)
      framework.withBatch(() => {
        if (flipped) {
          start.prop1.write(1)
          start.prop2.write(2)
          start.prop3.write(3)
          start.prop4.write(4)
        }
        else {
          start.prop1.write(4)
          start.prop2.write(3)
          start.prop3.write(2)
          start.prop4.write(1)
        }
      })
      flipped = !flipped
      assert.deepEqual(readEnd(), flipped ? after : before)
    }
  },
  name: 'cellx1000',
}

const fib = (n: number): number => (n < 2
  ? 1
  : fib(n - 1) + fib(n - 2))
const hard = (n: number): number => n + fib(16)
const molNumbers = [0, 1, 2, 3, 4]

const molWire: Workload = {
  build: (framework) => {
    const observed = { g: 0, h: 0, j: 0 }
    const a = framework.signal(0)
    const b = framework.signal(0)
    const c = framework.computed(() => (a.read() % 2) + (b.read() % 2))
    const d = framework.computed(() => molNumbers.map(i => ({ x: i + (a.read() % 2) - (b.read() % 2) })))
    const e = framework.computed(() => hard(c.read() + a.read() + d.read()[0].x))
    const f = framework.computed(() => hard(d.read()[2].x || b.read()))
    const g = framework.computed(() => c.read() + (c.read() || e.read() % 2) + d.read()[4].x + f.read())
    framework.effect(() => {
      observed.h = hard(g.read())
    })
    framework.effect(() => {
      observed.g = g.read()
    })
    framework.effect(() => {
      observed.j = hard(f.read())
    })
    return () => {
      for (let i = 0; i < 1000; i++) {
        framework.withBatch(() => {
          b.write(1)
          a.write(1 + i * 2)
        })
        framework.withBatch(() => {
          a.write(2 + i * 2)
          b.write(2)
        })
      }
      assert.deepEqual(observed, { g: 1604, h: 3201, j: 3196 })
    }
  },
  name: 'molWire',
}

const workloads: Workload[] = [
  avoidablePropagation,
  broadPropagation,
  deepPropagation,
  diamond,
  muxWorkload,
  repeatedObservers,
  triangle,
  unstable,
  cellx1000,
  molWire,
]

const main = async (): Promise<void> => {
  for (const framework of frameworks) {
    for (const workload of workloads) {
      const step = framework.withBuild(() => workload.build(framework))
      step()
      framework.dispose()
      process.stdout.write(`ok ${framework.name} ${workload.name}\n`)
    }
  }
  process.stdout.write('correctness: all workloads passed\n')

  boxplot(() => {
    summary(() => {
      for (const workload of workloads) {
        group(workload.name, () => {
          for (const framework of frameworks) {
            // Build graph ahead of timing so graph construction is excluded from samples.
            const step = framework.withBuild(() => workload.build(framework))
            bench(framework.name, () => {
              step()
            })
          }
        })
      }
    })
  })

  await run()

  for (const framework of frameworks)
    framework.dispose()
}

export const mainPromise = main()
