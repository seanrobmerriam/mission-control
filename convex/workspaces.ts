import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import { mutation, query } from './_generated/server'
import { DEFAULT_AGENTS } from './defaults'
import { projectCheck } from './schema'
import { assertNotDemo, isDemo } from './lib'

export const list = query({
  args: {},
  handler: async ctx => await ctx.db.query('workspaces').order('asc').take(100)
})

export const get = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => (workspaceId ? await ctx.db.get(workspaceId) : null)
})

export const create = mutation({
  args: { name: v.string(), workerId: v.optional(v.id('workers')) },
  handler: async (ctx, { name, workerId }) => {
    const sandboxId = await ctx.db.insert('sandboxes', { name })
    const terminalSessionId = await ctx.db.insert('sessions', { sandboxId, cwd: '/project', label: 'Terminal' })
    const worker = workerId ? await ctx.db.get(workerId) : null
    const workspaceId = await ctx.db.insert('workspaces', {
      name,
      sandboxId,
      terminalSessionId,
      workerId: worker?._id,
      projectPath: worker?.projectPath,
      importStatus: worker ? 'requested' : 'none'
    })
    for (const agent of DEFAULT_AGENTS) {
      await ctx.db.insert('agentConfigs', { workspaceId, ...agent })
    }
    return workspaceId
  }
})

export const rename = mutation({
  args: { workspaceId: v.id('workspaces'), name: v.string() },
  handler: async (ctx, { workspaceId, name }) => {
    await ctx.db.patch(workspaceId, { name })
    return null
  }
})

/** Connect a project directory (through a running local worker) to the workspace and import it. */
export const connectWorker = mutation({
  args: { workspaceId: v.id('workspaces'), workerId: v.id('workers') },
  handler: async (ctx, { workspaceId, workerId }) => {
    assertNotDemo('Connecting a worker')
    const worker = await ctx.db.get(workerId)
    if (!worker) throw new Error('Worker not found')
    await ctx.db.patch(workspaceId, {
      workerId,
      projectPath: worker.projectPath,
      importStatus: 'requested',
      importError: undefined
    })
    return null
  }
})

export const requestImport = mutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    assertNotDemo('Importing a project')
    await ctx.db.patch(workspaceId, { importStatus: 'requested', importError: undefined })
    return null
  }
})

/** Ask the worker to write the sandbox's changes back to the project directory. */
export const requestApply = mutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    assertNotDemo('Writing changes to a project directory')
    const ws = await ctx.db.get(workspaceId)
    if (!ws?.workerId) throw new Error('No worker connected to this workspace')
    await ctx.db.patch(workspaceId, { applyStatus: 'requested', applyMessage: undefined })
    await ctx.db.insert('events', {
      workspaceId,
      kind: 'decision',
      title: 'Requested: apply sandbox changes to project directory',
      at: Date.now()
    })
    return null
  }
})

/** The checks (tests, builds, linters) agents may run on the worker's machine. */
export const setChecks = mutation({
  args: { workspaceId: v.id('workspaces'), checks: v.array(projectCheck) },
  handler: async (ctx, { workspaceId, checks }) => {
    assertNotDemo('Running checks')
    const seen = new Set<string>()
    const clean = checks
      .map(c => ({ name: c.name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-'), command: c.command.trim(), askFirst: c.askFirst }))
      .filter(c => c.name && c.command && !seen.has(c.name) && seen.add(c.name))
    await ctx.db.patch(workspaceId, { checks: clean })
    return null
  }
})

export const remove = mutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    const ws = await ctx.db.get(workspaceId)
    if (!ws) return null
    if (ws.demo && isDemo()) throw new ConvexError('The sample workspace can\'t be deleted in this demo.')
    await ctx.scheduler.runAfter(0, internal.sandbox.remove, { sandboxId: ws.sandboxId })
    await ctx.scheduler.runAfter(0, internal.cleanup.workspace, { workspaceId })
    await ctx.db.delete(workspaceId)
    return null
  }
})
