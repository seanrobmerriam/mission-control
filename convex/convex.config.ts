import { defineApp } from 'convex/server'
import { v } from 'convex/values'

const app = defineApp({
  env: {
    // "1" on a public demo deployment: turns off workers and agent runs, and seeds a sample workspace.
    DEMO_MODE: v.optional(v.string())
  }
})

export default app
