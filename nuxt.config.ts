// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    'convex-nuxt'
  ],

  // The desktop is a client-only app: all state is live from Convex.
  ssr: false,

  devtools: {
    enabled: true
  },

  app: {
    head: {
      title: 'Mission Control',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
      link: [{ rel: 'icon', href: '/favicon.ico' }],
      htmlAttrs: { lang: 'en' }
    }
  },

  css: ['~/assets/css/main.css', '@wterm/vue/css'],

  // Light by default; the taskbar toggle switches to dark and remembers the choice.
  colorMode: {
    preference: 'light',
    fallback: 'light'
  },

  ui: {
    theme: {
      colors: ['primary', 'secondary', 'accent', 'info', 'success', 'warning', 'error']
    },
    eslint: {
      rules: {
        'no-unknown-classes': 'error',
        'no-conflicting-classes': 'error',
        'no-palette-colors': 'error'
      }
    }
  },

  compatibilityDate: '2026-06-30',

  vite: {
    optimizeDeps: {
      include: ['just-bash', '@wterm/vue', '@wterm/just-bash', 'diff']
    }
  },

  convex: {
    url: process.env.CONVEX_URL ?? process.env.NUXT_PUBLIC_CONVEX_URL ?? '',
    server: false
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
