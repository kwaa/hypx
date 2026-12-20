<script setup lang="ts">
import BenchRunner from './BenchRunner.vue'

import { signalCases, signalFrameworks } from './signal-bench'
</script>

<template>
  <BenchRunner
    title="Browser Reactivity Benchmark"
    description="Runs Kairo & cellx workloads live in your browser against the official signal-polyfill."
    :frameworks="signalFrameworks"
    :cases="signalCases"
  />
</template>
