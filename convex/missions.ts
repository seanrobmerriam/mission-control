import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { missionStatus, taskStatus } from './schema'
import { logEvent, touchMission } from './lib'
import { stopSchedule } from './schedules'

export const list = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => {
    if (!workspaceId) return []
    const missions = await ctx.db.query('missions').withIndex('by_workspaceId', q => q.eq('workspaceId', workspaceId)).order('desc').take(200)
    return missions.filter(m => m.status !== 'archived')
  }
})

export const get = query({
  args: { missionId: v.optional(v.id('missions')) },
  handler: async (ctx, { missionId }) => {
    if (!missionId) return null
    const mission = await ctx.db.get(missionId)
    if (!mission) return null
    const tasks = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', missionId)).take(500)
    const runs = await ctx.db.query('agentRuns').withIndex('by_missionId', q => q.eq('missionId', missionId)).order('desc').take(50)
    return { mission, tasks, runs }
  }
})

export const create = mutation({
  args: {
    workspaceId: v.id('workspaces'),
    title: v.string(),
    objective: v.string(),
    instructions: v.string(),
    completionCriteria: v.string()
  },
  handler: async (ctx, args) => {
    const missionId = await ctx.db.insert('missions', { ...args, status: 'draft', updatedAt: Date.now() })
    await logEvent(ctx, { workspaceId: args.workspaceId, missionId, kind: 'status', title: `Mission created: ${args.title}` })
    return missionId
  }
})

export const update = mutation({
  args: {
    missionId: v.id('missions'),
    title: v.optional(v.string()),
    objective: v.optional(v.string()),
    instructions: v.optional(v.string()),
    completionCriteria: v.optional(v.string()),
    status: v.optional(missionStatus),
    autoHandoff: v.optional(v.boolean())
  },
  handler: async (ctx, { missionId, ...patch }) => {
    const mission = await ctx.db.get(missionId)
    if (!mission) throw new Error('Mission not found')
    const clean = Object.fromEntries(Object.entries(patch).filter(([, val]) => val !== undefined))
    await touchMission(ctx, missionId, clean)
    if (patch.status === 'archived') await stopSchedule(ctx, mission)
    if (patch.status && patch.status !== mission.status) {
      await logEvent(ctx, {
        workspaceId: mission.workspaceId,
        missionId,
        kind: patch.status === 'completed' ? 'decision' : 'status',
        title: patch.status === 'completed' ? `Mission accepted: ${mission.title}` : `Mission ${mission.title} → ${patch.status}`
      })
    }
    return null
  }
})

/**
 * Accept a mission's result: mark it completed and, when a worker is connected,
 * ask it to write the sandbox's changes to the project directory.
 */
export const accept = mutation({
  args: { missionId: v.id('missions') },
  handler: async (ctx, { missionId }) => {
    const mission = await ctx.db.get(missionId)
    if (!mission) throw new Error('Mission not found')
    const ws = await ctx.db.get(mission.workspaceId)
    const apply = !!ws?.workerId
    await touchMission(ctx, missionId, { status: 'completed' })
    if (apply) await ctx.db.patch(mission.workspaceId, { applyStatus: 'requested', applyMessage: undefined })
    await logEvent(ctx, {
      workspaceId: mission.workspaceId,
      missionId,
      kind: 'decision',
      title: `Mission accepted: ${mission.title}`,
      body: apply ? `Applying sandbox changes to ${ws!.projectPath ?? 'the project directory'}.` : 'No worker connected: changes stay in the sandbox until applied from Files.'
    })
    return { applying: apply }
  }
})

export const addTask = mutation({
  args: {
    missionId: v.id('missions'),
    title: v.string(),
    detail: v.optional(v.string()),
    dependsOn: v.optional(v.array(v.id('tasks')))
  },
  handler: async (ctx, args) => {
    const last = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', args.missionId)).order('desc').first()
    return await ctx.db.insert('tasks', {
      missionId: args.missionId,
      title: args.title,
      detail: args.detail,
      dependsOn: args.dependsOn ?? [],
      status: 'todo',
      order: (last?.order ?? 0) + 1
    })
  }
})

export const updateTask = mutation({
  args: {
    taskId: v.id('tasks'),
    title: v.optional(v.string()),
    status: v.optional(taskStatus),
    dependsOn: v.optional(v.array(v.id('tasks')))
  },
  handler: async (ctx, { taskId, ...patch }) => {
    const clean = Object.fromEntries(Object.entries(patch).filter(([, val]) => val !== undefined))
    await ctx.db.patch(taskId, clean)
    return null
  }
})

export const removeTask = mutation({
  args: { taskId: v.id('tasks') },
  handler: async (ctx, { taskId }) => {
    const task = await ctx.db.get(taskId)
    if (!task) return null
    const siblings = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', task.missionId)).take(500)
    for (const s of siblings) {
      if (s.dependsOn.includes(taskId)) await ctx.db.patch(s._id, { dependsOn: s.dependsOn.filter(d => d !== taskId) })
    }
    await ctx.db.delete(taskId)
    return null
  }
})
