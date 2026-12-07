import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { agentRole, runStatus } from './schema'
import { assertNotDemo, logEvent, notify, touchMission } from './lib'

const ACTIVE: Doc<'agentRuns'>['status'][] = ['queued', 'running', 'waiting']

// ---------- configurations ----------

export const listConfigs = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => {
    if (!workspaceId) return []
    return await ctx.db.query('agentConfigs').withIndex('by_workspaceId', q => q.eq('workspaceId', workspaceId)).take(100)
  }
})

const configFields = {
  name: v.string(),
  description: v.string(),
  icon: v.string(),
  model: v.string(),
  systemPrompt: v.string(),
  approvalTools: v.array(v.string()),
  maxTurns: v.number(),
  role: v.optional(agentRole)
}

export const saveConfig = mutation({
  args: { workspaceId: v.id('workspaces'), agentConfigId: v.optional(v.id('agentConfigs')), ...configFields },
  handler: async (ctx, { agentConfigId, workspaceId, ...fields }) => {
    if (agentConfigId) {
      await ctx.db.patch(agentConfigId, fields)
      return agentConfigId
    }
    return await ctx.db.insert('agentConfigs', { workspaceId, ...fields })
  }
})

export const removeConfig = mutation({
  args: { agentConfigId: v.id('agentConfigs') },
  handler: async (ctx, { agentConfigId }) => {
    await ctx.db.delete(agentConfigId)
    return null
  }
})

// ---------- runs ----------

export const listRuns = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => {
    if (!workspaceId) return []
    const out: Doc<'agentRuns'>[] = []
    for (const status of ['running', 'waiting', 'queued', 'paused', 'interrupted', 'failed', 'completed', 'cancelled'] as const) {
      out.push(
        ...(await ctx.db
          .query('agentRuns')
          .withIndex('by_workspaceId_and_status', q => q.eq('workspaceId', workspaceId).eq('status', status))
          .order('desc')
          .take(50))
      )
    }
    const missions = new Map<Id<'missions'>, string>()
    for (const r of out) {
      if (!missions.has(r.missionId)) missions.set(r.missionId, (await ctx.db.get(r.missionId))?.title ?? 'Deleted mission')
    }
    return out.map(r => ({ ...r, missionTitle: missions.get(r.missionId)! }))
  }
})

export const getRun = query({
  args: { runId: v.optional(v.id('agentRuns')) },
  handler: async (ctx, { runId }) => {
    if (!runId) return null
    const run = await ctx.db.get(runId)
    if (!run) return null
    const mission = await ctx.db.get(run.missionId)
    const config = await ctx.db.get(run.agentConfigId)
    const pending = await ctx.db.query('inboxItems').withIndex('by_runId_and_status', q => q.eq('runId', runId).eq('status', 'pending')).take(20)
    const worker = run.workerId ? await ctx.db.get(run.workerId) : null
    return { run, mission, config, pending, worker }
  }
})

export const launch = mutation({
  args: { missionId: v.id('missions'), agentConfigId: v.id('agentConfigs'), note: v.optional(v.string()) },
  handler: async (ctx, { missionId, agentConfigId, note }) => {
    const mission = await ctx.db.get(missionId)
    const config = await ctx.db.get(agentConfigId)
    if (!mission || !config) throw new Error('Mission or agent not found')
    return await launchRun(ctx, mission, config, note)
  }
})

/** Queue a run of `config` on `mission`. Shared by the Launch button and automatic hand-off. */
export async function launchRun(ctx: MutationCtx, mission: Doc<'missions'>, config: Doc<'agentConfigs'>, note?: string, launchedBy?: string) {
  assertNotDemo('Running agents')
  const missionId = mission._id
  const agentConfigId = config._id
  const ws = await ctx.db.get(mission.workspaceId)
  if (!ws) throw new Error('Workspace not found')
  const sessionId = await ctx.db.insert('sessions', { sandboxId: ws.sandboxId, cwd: '/project', label: config.name })
  const runId = await ctx.db.insert('agentRuns', {
    workspaceId: mission.workspaceId,
    missionId,
    agentConfigId,
    agentName: config.name,
    sessionId,
    status: 'queued',
    updatedAt: Date.now()
  })
  if (note?.trim()) await ctx.db.insert('runInstructions', { runId, text: note.trim(), delivered: false })
  if (mission.status === 'draft' || mission.status === 'review' || mission.status === 'completed') {
    await touchMission(ctx, missionId, { status: 'active' })
  }
  await logEvent(ctx, {
    workspaceId: mission.workspaceId,
    missionId,
    runId,
    kind: 'status',
    title: launchedBy ? `${launchedBy} handed off to ${config.name}` : `Launched ${config.name}`,
    body: ws.workerId ? undefined : 'No worker is connected to this workspace yet — the run will start once one connects.'
  })
  return runId
}

const NEXT_ROLE: Partial<Record<NonNullable<Doc<'agentConfigs'>['role']>, NonNullable<Doc<'agentConfigs'>['role']>>> = {
  planner: 'implementer',
  implementer: 'reviewer'
}

/** With automatic hand-off on, launch the agent that comes after `config` in Planner → Implementer → Reviewer. */
async function handOff(ctx: MutationCtx, run: Doc<'agentRuns'>, config: Doc<'agentConfigs'> | null) {
  const mission = await ctx.db.get(run.missionId)
  const nextRole = config?.role && NEXT_ROLE[config.role]
  if (!mission?.autoHandoff || !nextRole) return false
  const configs = await ctx.db.query('agentConfigs').withIndex('by_workspaceId', q => q.eq('workspaceId', run.workspaceId)).take(100)
  const next = configs.find(c => c.role === nextRole)
  if (!next) {
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId: run._id, kind: 'status', title: `No ${nextRole} agent to hand off to`, body: 'Give an agent that role in the Agents app.' })
    return false
  }
  const note = nextRole === 'implementer'
    ? `${run.agentName} planned this mission. Work through the approved tasks.`
    : `${run.agentName} finished the work. Review the changes against the completion criteria.`
  await launchRun(ctx, mission, next, note, run.agentName)
  return true
}

async function setRunStatus(ctx: MutationCtx, run: Doc<'agentRuns'>, status: Doc<'agentRuns'>['status'], title: string) {
  await ctx.db.patch(run._id, { status, control: undefined, updatedAt: Date.now(), ...(ACTIVE.includes(status) ? {} : { endedAt: Date.now() }) })
  await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId: run._id, kind: 'status', title })
}

/** Pause or cancel from the UI. Queued runs change immediately; live runs are signalled to the worker. */
export const control = mutation({
  args: { runId: v.id('agentRuns'), action: v.union(v.literal('pause'), v.literal('cancel'), v.literal('resume')) },
  handler: async (ctx, { runId, action }) => {
    const run = await ctx.db.get(runId)
    if (!run) throw new Error('Run not found')
    if (action === 'resume') {
      assertNotDemo('Running agents')
      if (ACTIVE.includes(run.status)) return null
      await ctx.db.patch(runId, { status: 'queued', control: undefined, error: undefined, endedAt: undefined, updatedAt: Date.now() })
      await touchMission(ctx, run.missionId, { status: 'active' })
      await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: 'decision', title: `Resumed ${run.agentName}` })
      return null
    }
    if (run.status === 'queued') {
      await setRunStatus(ctx, run, action === 'pause' ? 'paused' : 'cancelled', action === 'pause' ? 'Paused before start' : 'Cancelled before start')
    } else if (run.status === 'running' || run.status === 'waiting') {
      await ctx.db.patch(runId, { control: action, updatedAt: Date.now() })
      await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: 'decision', title: action === 'pause' ? 'Pause requested' : 'Cancel requested' })
    } else if (action === 'cancel' && run.status === 'paused') {
      await setRunStatus(ctx, run, 'cancelled', 'Cancelled')
    }
    {
      // Questions the stopped agent was waiting on can no longer be answered by it.
      const pending = await ctx.db.query('inboxItems').withIndex('by_runId_and_status', q => q.eq('runId', runId).eq('status', 'pending')).take(50)
      for (const item of pending) await ctx.db.patch(item._id, { status: 'cancelled' })
    }
    return null
  }
})

/** Send an instruction. A live run receives it as its next user message; a stopped run resumes with it. */
export const sendInstruction = mutation({
  args: { runId: v.id('agentRuns'), text: v.string() },
  handler: async (ctx, { runId, text }) => {
    const run = await ctx.db.get(runId)
    if (!run) throw new Error('Run not found')
    assertNotDemo('Sending instructions to agents')
    await ctx.db.insert('runInstructions', { runId, text, delivered: false })
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: 'instruction', title: 'Instruction sent', body: text })
    if (!ACTIVE.includes(run.status) && run.status !== 'cancelled') {
      await ctx.db.patch(runId, { status: 'queued', control: undefined, error: undefined, endedAt: undefined, updatedAt: Date.now() })
      await touchMission(ctx, run.missionId, { status: 'active' })
    }
    return null
  }
})

// ---------- worker-side ----------

export const pendingInstructions = query({
  args: { runId: v.id('agentRuns') },
  handler: async (ctx, { runId }) =>
    await ctx.db.query('runInstructions').withIndex('by_runId_and_delivered', q => q.eq('runId', runId).eq('delivered', false)).take(20)
})

export const markInstructionsDelivered = mutation({
  args: { ids: v.array(v.id('runInstructions')) },
  handler: async (ctx, { ids }) => {
    for (const id of ids) await ctx.db.patch(id, { delivered: true })
    return null
  }
})

export const claimRun = mutation({
  args: { runId: v.id('agentRuns'), workerId: v.id('workers') },
  handler: async (ctx, { runId, workerId }) => {
    const run = await ctx.db.get(runId)
    if (!run || run.status !== 'queued') return null
    await ctx.db.patch(runId, { status: 'running', workerId, startedAt: run.startedAt ?? Date.now(), updatedAt: Date.now(), nudgedAt: undefined })
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: 'status', title: run.claudeSessionId ? 'Agent resumed' : 'Agent started' })
    const mission = await ctx.db.get(run.missionId)
    const config = await ctx.db.get(run.agentConfigId)
    const ws = await ctx.db.get(run.workspaceId)
    const tasks = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', run.missionId)).take(200)
    // Reports from other agents that worked on this mission, oldest first, so this run can build on them.
    const earlier = await ctx.db.query('agentRuns').withIndex('by_missionId', q => q.eq('missionId', run.missionId)).order('desc').take(20)
    const earlierReports = earlier
      .filter(r => r._id !== runId && r.report)
      .reverse()
      .map(r => ({ agentName: r.agentName, report: r.report!, endedAt: r.endedAt ?? r.updatedAt }))
    return { run, mission, config, workspace: ws, tasks, earlierReports }
  }
})

export const updateRun = mutation({
  args: {
    runId: v.id('agentRuns'),
    currentTask: v.optional(v.string()),
    summary: v.optional(v.string()),
    claudeSessionId: v.optional(v.string()),
    costUsd: v.optional(v.number()),
    turns: v.optional(v.number())
  },
  handler: async (ctx, { runId, ...patch }) => {
    const clean = Object.fromEntries(Object.entries(patch).filter(([, val]) => val !== undefined))
    await ctx.db.patch(runId, { ...clean, updatedAt: Date.now() })
    return null
  }
})

/**
 * Worker: record the agent's report; the mission moves to review.
 * A reviewer's report becomes the mission's review findings, leaving the completion report intact.
 * A new completion report clears findings about the previous one.
 */
export const submitReport = mutation({
  args: { runId: v.id('agentRuns'), report: v.string() },
  handler: async (ctx, { runId, report }) => {
    const run = await ctx.db.get(runId)
    if (!run) throw new Error('Run not found')
    const mission = await ctx.db.get(run.missionId)
    const config = await ctx.db.get(run.agentConfigId)
    const isReview = config?.role === 'reviewer'
    await ctx.db.patch(runId, { report, updatedAt: Date.now() })
    await touchMission(ctx, run.missionId, isReview ? { status: 'review', review: report } : { status: 'review', report, review: undefined })
    if (await handOff(ctx, run, config)) return null
    await logEvent(ctx, {
      workspaceId: run.workspaceId,
      missionId: run.missionId,
      runId,
      kind: 'report',
      title: isReview ? `${run.agentName} submitted review findings` : `${run.agentName} submitted a completion report`,
      body: report
    })
    await notify(ctx, {
      workspaceId: run.workspaceId,
      kind: 'completed',
      title: `${run.agentName} finished`,
      body: isReview ? `Review findings for “${mission?.title}” are ready.` : `“${mission?.title}” is ready for review.`,
      runId,
      missionId: run.missionId
    })
    return null
  }
})

export const finishRun = mutation({
  args: { runId: v.id('agentRuns'), status: runStatus, error: v.optional(v.string()) },
  handler: async (ctx, { runId, status, error }) => {
    const run = await ctx.db.get(runId)
    if (!run) return null
    // A resume/instruction may have re-queued the run while it was stopping.
    const requeued = run.status === 'queued'
    if (!requeued) {
      await ctx.db.patch(runId, { status, error, control: undefined, endedAt: Date.now(), updatedAt: Date.now() })
    }
    const titles: Record<string, string> = {
      completed: 'Agent finished',
      paused: 'Agent paused',
      cancelled: 'Agent cancelled',
      failed: 'Agent failed',
      interrupted: 'Agent interrupted'
    }
    await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId, kind: status === 'failed' ? 'error' : 'status', title: titles[status] ?? status, body: error })
    if (status === 'failed') {
      await notify(ctx, { workspaceId: run.workspaceId, kind: 'failed', title: `${run.agentName} failed`, body: error ?? 'Unknown error', runId, missionId: run.missionId })
    }
    const mission = await ctx.db.get(run.missionId)
    if (mission && !requeued && (mission.status === 'active' || mission.status === 'needs_input') && status !== 'completed') {
      await touchMission(ctx, run.missionId, { status: 'active' })
    }
    return null
  }
})
