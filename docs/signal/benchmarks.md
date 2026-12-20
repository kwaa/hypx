# Benchmarks

## Bundle size

| Entry point | Minified | Gzip |
| --- | ---: | ---: |
| `@hypx/signal` | 6.2 KB | 2.2 KB |

## Run in your browser

<ClientOnly>
  <SignalBench />
</ClientOnly>

## Methodology

`@hypx/signal` is benchmarked against the official `signal-polyfill` across standard `js-reactivity-benchmark` workloads (Kairo suite and `cellx`):

- **Multi-sample median (`p50`)**: warms up the JIT, calibrates batch size to avoid browser timer clamping, collects at least 15 samples per workload, and reports the median to filter out GC spikes (hover any cell for `min` / `p75`).
- **Push-pull dependency graph**: uses intrusive doubly-linked lists and push-pull propagation (the alien-signals algorithm) to minimize GC pressure.
- **Avoidable propagation**: skips downstream recomputation when a computed value returns an equal result.
