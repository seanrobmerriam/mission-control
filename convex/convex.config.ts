import { defineApp } from 'convex/server'
import { v } from 'convex/values'
import crons from '@convex-dev/crons/convex.config.js'

const app = defineApp({
  env: {
    // "1" on a public demo deployment: turns off workers and agent runs, and seeds a sample workspace.
    DEMO_MODE: v.optional(v.string())
  }
})

// Runtime-registered cron jobs, for recurring missions.
app.use(crons)

export default app
