import { ConvexError } from 'convex/values'
import { env } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'

export async function logEvent(
  ctx: MutationCtx,
  e: {
    workspaceId: Id<'workspaces'>
    missionId?: Id<'missions'>
    runId?: Id<'agentRuns'>
    kind: Doc<'events'>['kind']
    title: string
    body?: string
    toolName?: string
  }
) {
  await ctx.db.insert('events', { ...e, at: Date.now() })
}

export async function notify(
  ctx: MutationCtx,
  n: Omit<Doc<'notifications'>, '_id' | '_creationTime' | 'read'>
) {
  await ctx.db.insert('notifications', { ...n, read: false })
}

export async function touchMission(ctx: MutationCtx, missionId: Id<'missions'>, patch: Partial<Doc<'missions'>> = {}) {
  await ctx.db.patch(missionId, { ...patch, updatedAt: Date.now() })
}

/** A public demo deployment (DEMO_MODE=1): no workers, so no agent runs or project access. */
export function isDemo() {
  return env.DEMO_MODE === '1' || env.DEMO_MODE === 'true'
}

/** Refuse something that needs a local worker. Without sign-in, a worker on a public demo would be anyone's. */
export function assertNotDemo(what: string) {
  if (isDemo()) throw new ConvexError(`${what} is turned off in this demo. Run Mission Control locally to try it.`)
}

/**
 * The worker running `run` stopped (it restarted, or the watchdog saw it go offline): mark the run
 * interrupted so it can be resumed. Questions it was waiting on can't be answered by it any more.
 */
export async function interruptRun(ctx: MutationCtx, run: Doc<'agentRuns'>, reason: string) {
  const now = Date.now()
  await ctx.db.patch(run._id, { status: 'interrupted', control: undefined, endedAt: now, updatedAt: now })
  const pending = await ctx.db.query('inboxItems').withIndex('by_runId_and_status', q => q.eq('runId', run._id).eq('status', 'pending')).take(50)
  for (const item of pending) await ctx.db.patch(item._id, { status: 'cancelled' })
  if (pending.length) {
    const notes = await ctx.db.query('notifications').withIndex('by_workspaceId_and_read', q => q.eq('workspaceId', run.workspaceId).eq('read', false)).take(200)
    for (const n of notes) if (n.inboxItemId && pending.some(p => p._id === n.inboxItemId)) await ctx.db.patch(n._id, { read: true })
  }
  const mission = await ctx.db.get(run.missionId)
  if (mission?.status === 'needs_input') await touchMission(ctx, mission._id, { status: 'active' })
  await logEvent(ctx, { workspaceId: run.workspaceId, missionId: run.missionId, runId: run._id, kind: 'status', title: `Agent interrupted (${reason}). Resume to continue.` })
}
