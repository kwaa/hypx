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
            types: ['node'],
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
      { link: '/getting-started', text: 'Docs' },
      { link: 'https://github.com/kwaa/hypx', text: 'GitHub' },
    ],
    search: { provider: 'local' },
    sidebar: [
      {
        items: [
          { link: '/getting-started', text: 'Getting Started' },
        ],
        text: 'Guide',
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
