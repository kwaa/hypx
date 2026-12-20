<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'

import { NolebaseHighlightTargetedHeading } from '@nolebase/vitepress-plugin-highlight-targeted-heading/client'

const { Layout } = DefaultTheme
</script>

<template>
  <Layout>
    <template #layout-top>
      <NolebaseHighlightTargetedHeading />
    </template>
  </Layout>
</template>
