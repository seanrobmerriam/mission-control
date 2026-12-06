import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { eventKind } from './schema'
import { logEvent } from './lib'

export const list = query({
  args: {
    workspaceId: v.optional(v.id('workspaces')),
    runId: v.optional(v.id('agentRuns')),
    missionId: v.optional(v.id('missions')),
    limit: v.optional(v.number())
  },
  handler: async (ctx, { workspaceId, runId, missionId, limit }) => {
    const n = Math.min(limit ?? 300, 1000)
    let rows
    if (runId) rows = await ctx.db.query('events').withIndex('by_runId_and_at', q => q.eq('runId', runId)).order('desc').take(n)
    else if (missionId) rows = await ctx.db.query('events').withIndex('by_missionId_and_at', q => q.eq('missionId', missionId)).order('desc').take(n)
    else if (workspaceId) rows = await ctx.db.query('events').withIndex('by_workspaceId_and_at', q => q.eq('workspaceId', workspaceId)).order('desc').take(n)
    else return []
    return rows.reverse()
  }
})

/** Worker: append an observable action to the activity record. */
export const log = mutation({
  args: {
    runId: v.id('agentRuns'),
    kind: eventKind,
    title: v.string(),
    body: v.optional(v.string()),
    toolName: v.optional(v.string())
  },
  handler: async (ctx, { runId, ...e }) => {
    const run = await ctx.db.get(runId)
    if (!run) throw new Error('Run not found')
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, ...e })
    return null
  }
})
