import type { Theme } from 'vitepress'
import type { Component } from 'vue'

import TwoslashFloatingVue from '@shikijs/vitepress-twoslash/client'
import DefaultTheme from 'vitepress/theme'

import { NolebaseGitChangelogPlugin } from '@nolebase/vitepress-plugin-git-changelog/client'
import { NolebaseInlineLinkPreviewPlugin } from '@nolebase/vitepress-plugin-inline-link-preview/client'

import BenchRunner from '../components/BenchRunner.vue'
import SignalBench from '../components/SignalBench.vue'
import Layout from './Layout.vue'

import '@nolebase/vitepress-plugin-git-changelog/client/style.css'
import '@nolebase/vitepress-plugin-highlight-targeted-heading/client/style.css'
import '@nolebase/vitepress-plugin-inline-link-preview/client/style.css'
import '@shikijs/vitepress-twoslash/style.css'

export default {
  ...DefaultTheme,
  enhanceApp: ({ app }) => {
    app.use(TwoslashFloatingVue)
    app.use(NolebaseGitChangelogPlugin, { commitsRelativeTime: true })
    app.use(NolebaseInlineLinkPreviewPlugin)
    app.component('BenchRunner', BenchRunner)
    app.component('SignalBench', SignalBench)
  },
  Layout: Layout as Component,
} satisfies Theme
