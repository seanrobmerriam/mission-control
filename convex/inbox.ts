import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { inboxKind } from './schema'
import type { Id } from './_generated/dataModel'
import { logEvent, notify, touchMission } from './lib'

export const list = query({
  args: { workspaceId: v.optional(v.id('workspaces')), pendingOnly: v.optional(v.boolean()) },
  handler: async (ctx, { workspaceId, pendingOnly }) => {
    if (!workspaceId) return []
    const pending = await ctx.db
      .query('inboxItems')
      .withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', workspaceId).eq('status', 'pending'))
      .order('desc')
      .take(100)
    if (pendingOnly) return pending
    const done = []
    for (const status of ['answered', 'approved', 'rejected'] as const) {
      done.push(
        ...(await ctx.db
          .query('inboxItems')
          .withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', workspaceId).eq('status', status))
          .order('desc')
          .take(30))
      )
    }
    done.sort((a, b) => (b.respondedAt ?? 0) - (a.respondedAt ?? 0))
    return [...pending, ...done]
  }
})

export const get = query({
  args: { itemId: v.id('inboxItems') },
  handler: async (ctx, { itemId }) => await ctx.db.get(itemId)
})

/** Worker: an agent asks a question, proposes a plan, or requests approval for an action. */
export const create = mutation({
  args: {
    runId: v.id('agentRuns'),
    kind: inboxKind,
    title: v.string(),
    body: v.string(),
    options: v.optional(v.array(v.string())),
    toolName: v.optional(v.string()),
    toolInput: v.optional(v.string()),
    planTasks: v.optional(v.array(v.object({ title: v.string(), detail: v.optional(v.string()) })))
  },
  handler: async (ctx, { runId, ...item }) => {
    const run = await ctx.db.get(runId)
    if (!run) throw new Error('Run not found')
    const itemId = await ctx.db.insert('inboxItems', {
      ...item,
      runId,
      workspaceId: run.workspaceId,
      missionId: run.missionId,
      status: 'pending'
    })
    await ctx.db.patch(runId, { status: 'waiting', updatedAt: Date.now() })
    await touchMission(ctx, run.missionId, { status: 'needs_input' })
    const label = item.kind === 'question' ? 'asked a question' : item.kind === 'plan' ? 'proposed a plan' : 'requested approval'
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: item.kind === 'question' ? 'question' : 'approval', title: `${run.agentName} ${label}: ${item.title}`, body: item.body })
    await notify(ctx, {
      workspaceId: run.workspaceId,
      kind: item.kind === 'question' ? 'question' : 'approval',
      title: `${run.agentName} ${label}`,
      body: item.title,
      inboxItemId: itemId,
      runId,
      missionId: run.missionId
    })
    return itemId
  }
})

export const respond = mutation({
  args: {
    itemId: v.id('inboxItems'),
    decision: v.union(v.literal('answered'), v.literal('approved'), v.literal('rejected')),
    response: v.optional(v.string())
  },
  handler: async (ctx, { itemId, decision, response }) => {
    const item = await ctx.db.get(itemId)
    if (!item) throw new Error('Item not found')
    if (item.status !== 'pending') return null
    await ctx.db.patch(itemId, { status: decision, response, respondedAt: Date.now() })

    if (item.kind === 'plan' && decision === 'approved' && item.planTasks) {
      const last = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', item.missionId)).order('desc').first()
      let order = last?.order ?? 0
      let prevTask: Id<'tasks'> | undefined
      for (const t of item.planTasks) {
        prevTask = await ctx.db.insert('tasks', {
          missionId: item.missionId,
          title: t.title,
          detail: t.detail,
          status: 'todo',
          dependsOn: prevTask ? [prevTask] : [],
          order: ++order
        })
      }
    }

    const verb = decision === 'answered' ? 'Answered' : decision === 'approved' ? 'Approved' : 'Rejected'
    await logEvent(ctx, {
      workspaceId: item.workspaceId,
      missionId: item.missionId,
      runId: item.runId,
      kind: 'decision',
      title: `${verb}: ${item.title}`,
      body: response
    })
    const run = await ctx.db.get(item.runId)
    const stillPending = await ctx.db.query('inboxItems').withIndex('by_runId_and_status', q => q.eq('runId', item.runId).eq('status', 'pending')).first()
    if (run && run.status === 'waiting' && !stillPending) {
      await ctx.db.patch(run._id, { status: 'running', updatedAt: Date.now() })
      await touchMission(ctx, item.missionId, { status: 'active' })
    }
    const notes = await ctx.db.query('notifications').withIndex('by_workspaceId_and_read', q => q.eq('workspaceId', item.workspaceId).eq('read', false)).take(100)
    for (const n of notes) if (n.inboxItemId === itemId) await ctx.db.patch(n._id, { read: true })
    return null
  }
})
