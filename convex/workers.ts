import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import type { Doc } from './_generated/dataModel'
import { assertNotDemo, interruptRun, logEvent } from './lib'

export const list = query({
  args: {},
  handler: async ctx => await ctx.db.query('workers').take(50)
})

export const get = query({
  args: { workerId: v.optional(v.id('workers')) },
  handler: async (ctx, { workerId }) => (workerId ? await ctx.db.get(workerId) : null)
})

/** Called by a local worker on startup. One worker record per project directory. */
export const register = mutation({
  args: { name: v.string(), hostname: v.string(), projectPath: v.string(), version: v.string() },
  handler: async (ctx, args) => {
    assertNotDemo('Connecting a worker')
    const existing = await ctx.db.query('workers').withIndex('by_projectPath', q => q.eq('projectPath', args.projectPath)).unique()
    const workerId = existing
      ? (await ctx.db.patch(existing._id, { ...args, lastSeenAt: Date.now() }), existing._id)
      : await ctx.db.insert('workers', { ...args, lastSeenAt: Date.now() })

    // Anything this worker was running before it restarted can't still be running.
    for (const status of ['running', 'waiting'] as const) {
      const stale = await ctx.db.query('agentRuns').withIndex('by_workerId_and_status', q => q.eq('workerId', workerId).eq('status', status)).take(50)
      for (const run of stale) await interruptRun(ctx, run, 'worker restarted')
    }
    const workspaces = await ctx.db.query('workspaces').withIndex('by_workerId', q => q.eq('workerId', workerId)).take(50)
    for (const ws of workspaces) {
      if (ws.importStatus === 'importing') await ctx.db.patch(ws._id, { importStatus: 'requested' })
      if (ws.applyStatus === 'applying') await ctx.db.patch(ws._id, { applyStatus: 'requested' })
    }
    return workerId
  }
})

export const heartbeat = mutation({
  args: { workerId: v.id('workers') },
  handler: async (ctx, { workerId }) => {
    await ctx.db.patch(workerId, { lastSeenAt: Date.now() })
    return null
  }
})

/** Everything a worker should act on: imports, applies, queued runs, and control signals. */
export const workQueue = query({
  args: { workerId: v.id('workers') },
  handler: async (ctx, { workerId }) => {
    const workspaces = await ctx.db.query('workspaces').withIndex('by_workerId', q => q.eq('workerId', workerId)).take(50)
    const queued: Doc<'agentRuns'>[] = []
    const controlled: Array<{ runId: Doc<'agentRuns'>['_id'], control: 'pause' | 'cancel' }> = []
    for (const ws of workspaces) {
      queued.push(...(await ctx.db.query('agentRuns').withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', ws._id).eq('status', 'queued')).take(20)))
    }
    for (const status of ['running', 'waiting'] as const) {
      const runs = await ctx.db.query('agentRuns').withIndex('by_workerId_and_status', q => q.eq('workerId', workerId).eq('status', status)).take(50)
      for (const r of runs) if (r.control) controlled.push({ runId: r._id, control: r.control })
    }
    // Runs the watchdog interrupted while this worker was out of touch (e.g. the machine slept).
    // If the worker still has one going when it reconnects, it pauses it, so it can be resumed cleanly.
    const interrupted = await ctx.db.query('agentRuns').withIndex('by_workerId_and_status', q => q.eq('workerId', workerId).eq('status', 'interrupted')).order('desc').take(20)
    for (const r of interrupted) controlled.push({ runId: r._id, control: 'pause' })
    return {
      imports: workspaces.filter(w => w.importStatus === 'requested').map(w => w._id),
      applies: workspaces.filter(w => w.applyStatus === 'requested').map(w => w._id),
      queued: queued.map(r => r._id),
      controlled
    }
  }
})

export const setImportStatus = mutation({
  args: {
    workspaceId: v.id('workspaces'),
    status: v.union(v.literal('importing'), v.literal('ready'), v.literal('error')),
    importedFiles: v.optional(v.number()),
    error: v.optional(v.string())
  },
  handler: async (ctx, { workspaceId, status, importedFiles, error }) => {
    await ctx.db.patch(workspaceId, { importStatus: status, importedFiles, importError: error })
    if (status !== 'importing') {
      await logEvent(ctx, {
        workspaceId,
        kind: status === 'ready' ? 'status' : 'error',
        title: status === 'ready' ? `Project imported into sandbox (${importedFiles ?? 0} files)` : 'Project import failed',
        body: error
      })
    }
    return null
  }
})

export const setApplyStatus = mutation({
  args: {
    workspaceId: v.id('workspaces'),
    status: v.union(v.literal('applying'), v.literal('done'), v.literal('error')),
    message: v.optional(v.string())
  },
  handler: async (ctx, { workspaceId, status, message }) => {
    await ctx.db.patch(workspaceId, { applyStatus: status, applyMessage: message })
    if (status !== 'applying') {
      await logEvent(ctx, {
        workspaceId,
        kind: status === 'done' ? 'decision' : 'error',
        title: status === 'done' ? 'Changes applied to project directory' : 'Applying changes failed',
        body: message
      })
    }
    return null
  }
})
