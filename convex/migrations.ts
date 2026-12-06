import { internalMutation } from './_generated/server'

const OLD_IMPLEMENTER_LINE = 'Work through the mission tasks in order, keeping changes focused. Use update_progress to mark tasks as you go.'
const NEW_IMPLEMENTER_LINE = 'Work through the mission tasks in order, respecting their dependencies, and keep changes focused. Mark each task with set_task_status when you start it (in_progress) and when it is finished (done), and use update_progress for short progress updates.'

/**
 * One-off: the default Implementer prompt named the wrong tool for marking tasks.
 * Fixes stored configs that still have the original wording; edited prompts are left alone.
 * Run with: npx convex run migrations:fixImplementerPrompt
 */
export const fixImplementerPrompt = internalMutation({
  args: {},
  handler: async (ctx) => {
    let fixed = 0
    for await (const config of ctx.db.query('agentConfigs')) {
      if (!config.systemPrompt.includes(OLD_IMPLEMENTER_LINE)) continue
      await ctx.db.patch(config._id, { systemPrompt: config.systemPrompt.replace(OLD_IMPLEMENTER_LINE, NEW_IMPLEMENTER_LINE) })
      fixed++
    }
    return fixed
  }
})

const DEFAULT_ROLES = { Planner: 'planner', Implementer: 'implementer', Reviewer: 'reviewer' } as const

/**
 * One-off: give the default agents in existing workspaces their role.
 * Run with: npx convex run migrations:backfillRoles
 */
export const backfillRoles = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0
    for await (const config of ctx.db.query('agentConfigs')) {
      const role = DEFAULT_ROLES[config.name as keyof typeof DEFAULT_ROLES]
      if (config.role || !role) continue
      await ctx.db.patch(config._id, { role })
      updated++
    }
    return updated
  }
})
