/**
 * Recurring missions. A mission with a schedule is a template: on each tick a
 * copy of it (with its tasks reset) is created and the chosen agent launched on
 * the copy, so every occurrence keeps its own report, review and history.
 *
 * Schedules are registered at runtime with the crons component, one job per
 * mission, named `mission:<id>`.
 */
import { Crons } from '@convex-dev/crons'
import parser from 'cron-parser'
import { ConvexError, v } from 'convex/values'
import { components, internal } from './_generated/api'
import { internalMutation, mutation, query } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { launchRun } from './agents'
import { assertNotDemo, isDemo, logEvent, notify, touchMission } from './lib'

const crons = new Crons(components.crons)

const jobName = (missionId: Id<'missions'>) => `mission:${missionId}`

async function unregister(ctx: MutationCtx, missionId: Id<'missions'>) {
  if (await crons.get(ctx, { name: jobName(missionId) })) await crons.delete(ctx, { name: jobName(missionId) })
}

/** Stop a mission's schedule, e.g. when it's archived. */
export async function stopSchedule(ctx: MutationCtx, mission: Doc<'missions'>) {
  await unregister(ctx, mission._id)
  if (mission.schedule) await touchMission(ctx, mission._id, { schedule: undefined })
}

/** When the schedule fires next, or null if the spec can't be read. */
function nextRun(cronspec: string, tz: string, after = new Date()) {
  try {
    return parser.parseExpression(cronspec, { tz, currentDate: after }).next().toDate().getTime()
  } catch {
    return null
  }
}

/** Missions that are still open, so a new occurrence would pile up behind them. */
const OPEN: Doc<'missions'>['status'][] = ['draft', 'active', 'needs_input', 'review']

export const set = mutation({
  args: {
    missionId: v.id('missions'),
    cronspec: v.string(),
    tz: v.string(),
    label: v.string(),
    agentConfigId: v.id('agentConfigs')
  },
  handler: async (ctx, { missionId, cronspec, tz, label, agentConfigId }) => {
    assertNotDemo('Recurring missions')
    const mission = await ctx.db.get(missionId)
    if (!mission) throw new ConvexError('Mission not found')
    if (mission.recurringFrom) throw new ConvexError('This mission is an occurrence of a recurring mission. Set the schedule on the original instead.')
    const config = await ctx.db.get(agentConfigId)
    if (!config || config.workspaceId !== mission.workspaceId) throw new ConvexError('Agent not found in this workspace')
    if (nextRun(cronspec.trim(), tz) === null) throw new ConvexError(`"${cronspec}" isn't a valid cron schedule.`)

    await unregister(ctx, missionId)
    const cronId = await crons.register(ctx, { kind: 'cron', cronspec: cronspec.trim(), tz }, internal.schedules.fire, { missionId }, jobName(missionId))
    await touchMission(ctx, missionId, {
      schedule: { cronspec: cronspec.trim(), tz, label, agentConfigId, cronId, lastRunAt: mission.schedule?.lastRunAt }
    })
    await logEvent(ctx, { workspaceId: mission.workspaceId, missionId, kind: 'decision', title: `Mission repeats: ${label}`, body: `${config.name} starts each occurrence.` })
    return null
  }
})

export const clear = mutation({
  args: { missionId: v.id('missions') },
  handler: async (ctx, { missionId }) => {
    const mission = await ctx.db.get(missionId)
    if (!mission?.schedule) return null
    await unregister(ctx, missionId)
    await touchMission(ctx, missionId, { schedule: undefined })
    await logEvent(ctx, { workspaceId: mission.workspaceId, missionId, kind: 'decision', title: `Mission no longer repeats: ${mission.title}` })
    return null
  }
})

/** Start an occurrence now, outside the schedule. */
export const runNow = mutation({
  args: { missionId: v.id('missions') },
  handler: async (ctx, { missionId }) => {
    assertNotDemo('Recurring missions')
    const mission = await ctx.db.get(missionId)
    if (!mission?.schedule) throw new ConvexError('This mission has no schedule.')
    return await startOccurrence(ctx, mission, mission.schedule)
  }
})

/** Called by the cron job on each tick. */
export const fire = internalMutation({
  args: { missionId: v.id('missions') },
  handler: async (ctx, { missionId }) => {
    const mission = await ctx.db.get(missionId)
    // The mission was deleted (its workspace removed), archived or unscheduled: stop the job.
    if (!mission || mission.status === 'archived' || !mission.schedule) {
      if (mission) await stopSchedule(ctx, mission)
      else await unregister(ctx, missionId)
      return null
    }
    if (isDemo()) return null
    const schedule = mission.schedule

    const last = await ctx.db.query('missions').withIndex('by_recurringFrom', q => q.eq('recurringFrom', missionId)).order('desc').first()
    if (last && OPEN.includes(last.status)) {
      const reason = `Skipped: "${last.title}" is still ${last.status === 'review' ? 'waiting for review' : 'open'}.`
      await touchMission(ctx, missionId, { schedule: { ...schedule, lastRunAt: Date.now(), lastSkipped: reason } })
      await logEvent(ctx, { workspaceId: mission.workspaceId, missionId, kind: 'status', title: `Recurring mission skipped: ${mission.title}`, body: reason })
      await notify(ctx, { workspaceId: mission.workspaceId, kind: 'info', title: `Skipped ${mission.title}`, body: reason, missionId: last._id })
      return null
    }
    await startOccurrence(ctx, mission, schedule)
    return null
  }
})

/** Copy the mission and its tasks (reset to todo), then launch the scheduled agent on the copy. */
async function startOccurrence(ctx: MutationCtx, mission: Doc<'missions'>, schedule: NonNullable<Doc<'missions'>['schedule']>) {
  const now = Date.now()
  const config = await ctx.db.get(schedule.agentConfigId)
  if (!config) {
    const reason = 'Skipped: the agent this schedule starts was deleted. Pick another one.'
    await touchMission(ctx, mission._id, { schedule: { ...schedule, lastRunAt: now, lastSkipped: reason } })
    await notify(ctx, { workspaceId: mission.workspaceId, kind: 'failed', title: `Couldn't start ${mission.title}`, body: reason, missionId: mission._id })
    return null
  }

  const copyId = await ctx.db.insert('missions', {
    workspaceId: mission.workspaceId,
    title: `${mission.title} · ${formatDate(now, schedule.tz)}`,
    objective: mission.objective,
    instructions: mission.instructions,
    completionCriteria: mission.completionCriteria,
    autoHandoff: mission.autoHandoff,
    recurringFrom: mission._id,
    status: 'draft',
    updatedAt: now
  })
  const tasks = await ctx.db.query('tasks').withIndex('by_missionId_and_order', q => q.eq('missionId', mission._id)).take(500)
  const ids = new Map<Id<'tasks'>, Id<'tasks'>>()
  for (const t of tasks) {
    ids.set(t._id, await ctx.db.insert('tasks', { missionId: copyId, title: t.title, detail: t.detail, status: 'todo', dependsOn: [], order: t.order }))
  }
  for (const t of tasks) {
    const deps = t.dependsOn.map(d => ids.get(d)).filter((d): d is Id<'tasks'> => !!d)
    if (deps.length) await ctx.db.patch(ids.get(t._id)!, { dependsOn: deps })
  }

  await touchMission(ctx, mission._id, { schedule: { ...schedule, lastRunAt: now, lastSkipped: undefined } })
  await logEvent(ctx, { workspaceId: mission.workspaceId, missionId: copyId, kind: 'status', title: `Recurring mission started: ${mission.title}`, body: schedule.label })
  const copy = (await ctx.db.get(copyId))!
  return await launchRun(ctx, copy, config)
}

function formatDate(at: number, tz: string) {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
  try {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: tz }).format(at)
  } catch {
    return new Intl.DateTimeFormat('en-US', opts).format(at)
  }
}

/** For a recurring mission: when it runs next and its recent occurrences. */
export const overview = query({
  args: { missionId: v.optional(v.id('missions')) },
  handler: async (ctx, { missionId }) => {
    if (!missionId) return null
    const mission = await ctx.db.get(missionId)
    if (!mission) return null
    const occurrences = await ctx.db.query('missions').withIndex('by_recurringFrom', q => q.eq('recurringFrom', missionId)).order('desc').take(10)
    const template = mission.recurringFrom ? await ctx.db.get(mission.recurringFrom) : null
    return {
      nextRunAt: mission.schedule ? nextRun(mission.schedule.cronspec, mission.schedule.tz) : null,
      occurrences: occurrences.map(m => ({ _id: m._id, title: m.title, status: m.status, createdAt: m._creationTime })),
      template: template ? { _id: template._id, title: template.title } : null
    }
  }
})
