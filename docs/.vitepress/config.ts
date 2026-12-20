import type { MarkdownRenderer } from 'vitepress'

import { GitChangelog, GitChangelogMarkdownSection } from '@nolebase/vitepress-plugin-git-changelog/vite'
import { InlineLinkPreviewElementTransform } from '@nolebase/vitepress-plugin-inline-link-preview/markdown-it'
import { transformHeadMeta } from '@nolebase/vitepress-plugin-meta/vitepress'
import { transformerTwoslash } from '@shikijs/vitepress-twoslash'
import { defineConfig } from 'vitepress'

export default defineConfig({
  cleanUrls: true,
  description: 'Hypersonic, lightweight TypeScript building blocks.',
  lang: 'en-US',
  markdown: {
    codeTransformers: [
      transformerTwoslash({
        explicitTrigger: false,
        twoslashOptions: {
          compilerOptions: {
            types: ['bun', 'node'],
          },
        },
      }),
    ],
    config: (md: MarkdownRenderer) => {
      md.use(InlineLinkPreviewElementTransform)
    },
    languages: [
      'js',
      'jsx',
      'ts',
      'tsx',
      'sh',
      'bash',
      'shell',
      'json',
    ],
  },
  themeConfig: {
    editLink: {
      pattern: 'https://github.com/kwaa/hypx/edit/main/docs/:path',
      text: 'Suggest changes to this page',
    },
    footer: {
      copyright: 'Copyright © 2026 kwaa',
      message: 'Released under the MIT License.',
    },
    nav: [
      { link: '/signal/', text: 'Signal' },
      { link: '/http/', text: 'HTTP' },
    ],
    search: { provider: 'local' },
    sidebar: [
      {
        collapsed: false,
        items: [
          { link: '/signal/', text: 'Overview' },
          { link: '/signal/polyfill', text: 'TC39 Polyfill' },
          { link: '/signal/benchmarks', text: 'Benchmarks' },
        ],
        text: 'Signal',
      },
      {
        collapsed: false,
        items: [
          { link: '/http/', text: 'Overview' },
          { link: '/http/extractors', text: 'Handlers & Request Data' },
          { link: '/http/layers', text: 'Preset Layers' },
          { link: '/http/responses', text: 'Responses' },
          { link: '/http/adapters', text: 'Runtime Adapters' },
          { link: '/http/benchmarks', text: 'Benchmarks' },
        ],
        text: 'HTTP',
      },
    ],
    socialLinks: [
      { icon: 'github', link: 'https://github.com/kwaa/hypx' },
    ],
  },
  title: 'hypx',
  transformHead: async context => [
    ...await transformHeadMeta()([...context.head], context) ?? [],
  ],
  vite: {
    optimizeDeps: {
      exclude: ['@nolebase/vitepress-plugin-inline-link-preview/client'],
    },
    plugins: [
      GitChangelog({
        include: ['**/*.md'],
        repoURL: () => 'https://github.com/kwaa/hypx',
      }),
      GitChangelogMarkdownSection(),
    ],
    ssr: {
      noExternal: [
        '@nolebase/vitepress-plugin-git-changelog',
        '@nolebase/vitepress-plugin-highlight-targeted-heading',
        '@nolebase/vitepress-plugin-inline-link-preview',
      ],
    },
  },
})
