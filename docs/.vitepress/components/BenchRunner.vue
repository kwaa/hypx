<script setup lang="ts">
import type { BenchCase, BenchFramework, BenchProgress, BenchRowResult } from './bench-runner'

import { computed, onBeforeUnmount, ref } from 'vue'

import { benchResultCache, formatDuration, runBrowserBench } from './bench-runner'

const props = withDefaults(defineProps<{
  cacheKey?: string
  cases: readonly BenchCase[]
  description?: string
  frameworks: readonly BenchFramework[]
  minSamples?: number
  sampleMs?: number
  title?: string
  warmupMs?: number
}>(), {
  cacheKey: '',
  description: '',
  minSamples: 15,
  sampleMs: 240,
  title: 'Interactive Benchmark',
  warmupMs: 50,
})

const resolvedCacheKey = computed(() => props.cacheKey || props.title)

const running = ref(false)
const rows = ref<BenchRowResult[]>(benchResultCache.get(resolvedCacheKey.value) ?? [])
const progress = ref<BenchProgress | null>(null)
const errorMessage = ref<null | string>(null)
let controller: AbortController | null = null

const progressPercent = computed(() => {
  if (!progress.value || progress.value.total === 0)
    return 0
  return Math.round((progress.value.completed / progress.value.total) * 100)
})

const start = async () => {
  if (running.value)
    return
  controller = new AbortController()
  running.value = true
  errorMessage.value = null
  const nextRows: BenchRowResult[] = []
  rows.value = []
  benchResultCache.delete(resolvedCacheKey.value)
  progress.value = {
    caseName: props.cases[0]?.name ?? '',
    completed: 0,
    frameworkName: props.frameworks[0]?.name ?? '',
    total: props.cases.length * props.frameworks.length,
  }

  try {
    await runBrowserBench(props.frameworks, props.cases, {
      minSamples: props.minSamples,
      onProgress: (p) => {
        progress.value = p
      },
      onRow: (row) => {
        nextRows.push(row)
        rows.value = [...nextRows]
        benchResultCache.set(resolvedCacheKey.value, rows.value)
      },
      sampleMs: props.sampleMs,
      signal: controller.signal,
      warmupMs: props.warmupMs,
    })
  }
  catch (err) {
    errorMessage.value = err instanceof Error
      ? err.message
      : String(err)
  }
  finally {
    running.value = false
    progress.value = null
    controller = null
  }
}

const stop = () => {
  controller?.abort()
}

const barWidth = (row: BenchRowResult, frameworkId: string): string => {
  const cell = row.cells[frameworkId]
  if (!cell || cell.usPerOp <= 0)
    return '0%'
  const pct = Math.min(100, Math.max(8, (row.fastestUs / cell.usPerOp) * 100))
  return `${pct.toFixed(1)}%`
}

const ratioLabel = (row: BenchRowResult, frameworkId: string): string => {
  const cell = row.cells[frameworkId]
  if (!cell || row.fastestUs <= 0)
    return ''
  if (frameworkId === row.fastestId)
    return '1.00x'
  return `${(cell.usPerOp / row.fastestUs).toFixed(2)}x`
}

const cellTooltip = (row: BenchRowResult, frameworkId: string): string => {
  const cell = row.cells[frameworkId]
  if (!cell)
    return ''
  return `p50: ${formatDuration(cell.usPerOp)} · min: ${formatDuration(cell.minUs)} · p75: ${formatDuration(cell.p75Us)} (${cell.samples} samples)`
}

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <div class="hypx-bench">
    <div class="hypx-bench-head">
      <div>
        <div class="hypx-bench-title">
          {{ title }}
        </div>
        <div v-if="description" class="hypx-bench-desc">
          {{ description }}
        </div>
      </div>
      <button
        v-if="!running"
        type="button"
        class="hypx-bench-btn"
        @click="start"
      >
        {{ rows.length > 0 ? 'Re-run Benchmark' : 'Run Benchmark' }}
      </button>
      <button
        v-else
        type="button"
        class="hypx-bench-btn hypx-bench-btn--stop"
        @click="stop"
      >
        Stop
      </button>
    </div>

    <div v-if="running && progress" class="hypx-bench-progress">
      <div class="hypx-bench-progress-meta">
        <span>Running {{ progress.caseName }} · {{ progress.frameworkName }}</span>
        <span>{{ progressPercent }}%</span>
      </div>
      <div class="hypx-bench-track">
        <div class="hypx-bench-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
    </div>

    <div v-if="errorMessage" class="hypx-bench-error">
      {{ errorMessage }}
    </div>

    <div v-if="rows.length > 0" class="hypx-bench-table-wrap">
      <table class="hypx-bench-table">
        <thead>
          <tr>
            <th>Workload</th>
            <th
              v-for="fw in frameworks"
              :key="fw.id"
              :class="{ 'is-highlight': fw.highlight }"
            >
              {{ fw.name }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.caseId">
            <td class="hypx-bench-case">
              {{ row.caseName }}
            </td>
            <td
              v-for="fw in frameworks"
              :key="fw.id"
              :title="cellTooltip(row, fw.id)"
              :class="{
                'is-fastest': row.fastestId === fw.id,
                'is-highlight': fw.highlight,
              }"
            >
              <div class="hypx-bench-cell">
                <span class="hypx-bench-val">
                  {{ formatDuration(row.cells[fw.id].usPerOp) }}
                </span>
                <span class="hypx-bench-ratio">
                  {{ ratioLabel(row, fw.id) }}
                </span>
              </div>
              <div class="hypx-bench-bar-track">
                <div
                  class="hypx-bench-bar-fill"
                  :class="{ 'is-fastest': row.fastestId === fw.id }"
                  :style="{ width: barWidth(row, fw.id) }"
                />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-else-if="!running" class="hypx-bench-hint">
      Click <strong>Run Benchmark</strong> to measure live performance in your current browser tab. Lower time is faster; longer bar means higher relative speed.
    </p>
  </div>
</template>

<style scoped>
.hypx-bench {
  margin: 1.25rem 0;
  padding: 1rem 1.125rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
}

.hypx-bench-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.hypx-bench-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.hypx-bench-desc {
  margin-top: 0.15rem;
  font-size: 0.82rem;
  color: var(--vp-c-text-2);
}

.hypx-bench-btn {
  padding: 0.45rem 0.95rem;
  border: 1px solid var(--vp-c-brand-1);
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  color: var(--vp-c-white);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s ease;
}

.hypx-bench-btn:hover {
  opacity: 0.9;
}

.hypx-bench-btn--stop {
  border-color: var(--vp-c-danger-1);
  background: var(--vp-c-danger-1);
}

.hypx-bench-progress {
  margin-top: 0.85rem;
}

.hypx-bench-progress-meta {
  display: flex;
  justify-content: space-between;
  margin-bottom: 0.35rem;
  font-size: 0.78rem;
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
}

.hypx-bench-track {
  height: 6px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  overflow: hidden;
}

.hypx-bench-fill {
  height: 100%;
  background: var(--vp-c-brand-1);
  transition: width 0.12s linear;
}

.hypx-bench-error {
  margin-top: 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  background: var(--vp-c-danger-soft);
  color: var(--vp-c-danger-1);
  font-size: 0.82rem;
}

.hypx-bench-hint {
  margin: 0.75rem 0 0;
  font-size: 0.82rem;
  color: var(--vp-c-text-2);
}

.hypx-bench-table-wrap {
  margin-top: 0.9rem;
  overflow-x: auto;
}

.hypx-bench-table {
  width: 100%;
  margin: 0;
  border-collapse: collapse;
  font-size: 0.82rem;
  display: table;
}

.hypx-bench-table th,
.hypx-bench-table td {
  padding: 0.5rem 0.65rem;
  border-top: 1px solid var(--vp-c-divider);
  text-align: left;
  vertical-align: middle;
  white-space: nowrap;
}

.hypx-bench-table th {
  border-top: none;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.hypx-bench-table th.is-highlight {
  color: var(--vp-c-brand-1);
}

.hypx-bench-case {
  font-family: var(--vp-font-family-mono);
  font-size: 0.78rem;
  color: var(--vp-c-text-1);
}

.hypx-bench-cell {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-family: var(--vp-font-family-mono);
}

.hypx-bench-val {
  font-weight: 500;
  color: var(--vp-c-text-1);
}

.is-fastest .hypx-bench-val {
  font-weight: 700;
  color: var(--vp-c-brand-1);
}

.hypx-bench-ratio {
  font-size: 0.72rem;
  color: var(--vp-c-text-3);
}

.hypx-bench-bar-track {
  margin-top: 0.25rem;
  height: 4px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  overflow: hidden;
}

.hypx-bench-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-text-3);
  opacity: 0.5;
}

.hypx-bench-bar-fill.is-fastest {
  background: var(--vp-c-brand-1);
  opacity: 1;
}
</style>
