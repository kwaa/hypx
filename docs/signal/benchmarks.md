# Benchmarks

## Bundle size

| Entry point | Minified | Gzip |
| --- | ---: | ---: |
| `@hypx/signal` | 6.2 KB | 2.2 KB |
| `@hypx/signal/polyfill` | 6.4 KB | 2.3 KB |

Both entries share one implementation chunk; the polyfill entry only adds a thin wrapper that installs `globalThis.Signal`.

## Run in your browser

The interactive table below needs JavaScript. Without it, run `pnpm bench` in `packages/signal` to reproduce the numbers locally (Node.js or Bun).

<ClientOnly>
  <SignalBench />
</ClientOnly>

## Methodology

`@hypx/signal` is benchmarked against the official `signal-polyfill` across standard `js-reactivity-benchmark` workloads (Kairo suite and `cellx`):

- **Multi-sample median (`p50`)**: warms up the JIT, calibrates batch size to avoid browser timer clamping, collects at least 15 samples per workload, and reports the median to filter out GC spikes (hover any cell for `min` / `p75`).
- **Push-pull dependency graph**: uses intrusive doubly-linked lists and push-pull propagation (the alien-signals algorithm) to minimize GC pressure.
- **Avoidable propagation**: skips downstream recomputation when a computed value returns an equal result.
