import { v } from 'convex/values'
import { internal } from './_generated/api'
import { internalMutation } from './_generated/server'
import type { Id } from './_generated/dataModel'

const BATCH = 200

/** Delete everything that belongs to a removed workspace, in batches. */
export const workspace = internalMutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    let deleted = 0
    const events = await ctx.db.query('events').withIndex('by_workspaceId_and_at', q => q.eq('workspaceId', workspaceId)).take(BATCH)
    for (const d of events) await ctx.db.delete(d._id)
    deleted += events.length
    for (const table of ['agentConfigs', 'missions', 'layouts'] as const) {
      const rows = await ctx.db.query(table).withIndex('by_workspaceId', q => q.eq('workspaceId', workspaceId)).take(BATCH)
      for (const row of rows) {
        if (table === 'missions') {
          const tasks = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', row._id as Id<'missions'>)).take(500)
          for (const t of tasks) await ctx.db.delete(t._id)
        }
        await ctx.db.delete(row._id)
      }
      deleted += rows.length
    }
    for (const status of ['queued', 'running', 'waiting', 'paused', 'completed', 'failed', 'cancelled', 'interrupted'] as const) {
      const runs = await ctx.db.query('agentRuns').withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', workspaceId).eq('status', status)).take(BATCH)
      for (const r of runs) {
        const instr = await ctx.db.query('runInstructions').withIndex('by_runId_and_delivered', q => q.eq('runId', r._id)).take(500)
        for (const i of instr) await ctx.db.delete(i._id)
        await ctx.db.delete(r._id)
      }
      deleted += runs.length
    }
    for (const status of ['pending', 'answered', 'approved', 'rejected', 'cancelled'] as const) {
      const items = await ctx.db.query('inboxItems').withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', workspaceId).eq('status', status)).take(BATCH)
      for (const i of items) await ctx.db.delete(i._id)
      deleted += items.length
    }
    for (const read of [true, false]) {
      const items = await ctx.db.query('notifications').withIndex('by_workspaceId_and_read', q => q.eq('workspaceId', workspaceId).eq('read', read)).take(BATCH)
      for (const i of items) await ctx.db.delete(i._id)
      deleted += items.length
    }
    if (deleted > 0) await ctx.scheduler.runAfter(0, internal.cleanup.workspace, { workspaceId })
    return null
  }
})
