/**
 * Watchdog, run every couple of minutes by a cron (see crons.ts). It looks for work that is stuck:
 *
 * - Runs whose worker stopped sending heartbeats (it crashed, or the machine slept or lost its
 *   connection). They're marked interrupted so they can be resumed, instead of looking busy forever.
 * - Runs still queued long after launch, because no worker is connected or the worker is offline.
 * - Questions, plans and approvals in the Inbox that have waited a long time for an answer.
 *
 * The last two get one reminder each. Nothing here answers or approves anything.
 */
import { internalMutation } from './_generated/server'
import type { MutationCtx } from './_generated/server'
import type { Doc, Id } from './_generated/dataModel'
import { interruptRun, notify } from './lib'

const MINUTE = 60_000
/** Workers send a heartbeat every 10 seconds. This long without one, the worker is gone. */
export const WORKER_GONE_MS = 5 * MINUTE
/** Remind once when a run has been queued this long. */
export const QUEUED_REMINDER_MS = 15 * MINUTE
/** Remind once when an Inbox item has been pending this long. */
export const INBOX_REMINDER_MS = 30 * MINUTE

const BATCH = 100

export const check = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now()
    const workers = new Map<Id<'workers'>, Doc<'workers'> | null>()
    const worker = async (id: Id<'workers'> | undefined) => {
      if (!id) return null
      if (!workers.has(id)) workers.set(id, await ctx.db.get(id))
      return workers.get(id)!
    }

    const interrupted = await interruptOrphanedRuns(ctx, now, worker)
    const queued = await remindQueuedRuns(ctx, now, worker)
    const inbox = await remindInbox(ctx, now)
    return { interrupted, queued, inbox }
  }
})

type WorkerLookup = (id: Id<'workers'> | undefined) => Promise<Doc<'workers'> | null>

/** Running or waiting runs whose worker hasn't been heard from in a while (or was removed). */
async function interruptOrphanedRuns(ctx: MutationCtx, now: number, worker: WorkerLookup) {
  let count = 0
  for (const status of ['running', 'waiting'] as const) {
    const runs = await ctx.db.query('agentRuns').withIndex('by_status', q => q.eq('status', status)).take(BATCH)
    for (const run of runs) {
      const w = await worker(run.workerId)
      if (w && now - w.lastSeenAt < WORKER_GONE_MS) continue
      const reason = w ? `${w.name} went offline` : 'its worker was removed'
      await interruptRun(ctx, run, reason)
      await notify(ctx, {
        workspaceId: run.workspaceId,
        kind: 'failed',
        title: `${run.agentName} was interrupted`,
        body: `${reason[0]!.toUpperCase()}${reason.slice(1)} while it was working. Resume it once the worker is back.`,
        runId: run._id,
        missionId: run.missionId
      })
      count++
    }
  }
  return count
}

/** Queued runs no worker has picked up. One reminder per launch or resume. */
async function remindQueuedRuns(ctx: MutationCtx, now: number, worker: WorkerLookup) {
  let count = 0
  const runs = await ctx.db.query('agentRuns').withIndex('by_status_and_nudgedAt', q => q.eq('status', 'queued').eq('nudgedAt', undefined)).take(BATCH)
  for (const run of runs) {
    if (now - run.updatedAt < QUEUED_REMINDER_MS) continue
    const ws = await ctx.db.get(run.workspaceId)
    if (!ws) continue
    const w = await worker(ws.workerId)
    const body = !w
      ? 'No worker is connected to this workspace. Connect one in Settings and the run starts.'
      : now - w.lastSeenAt >= WORKER_GONE_MS
        ? `${w.name} is offline. The run starts when it reconnects.`
        : `${w.name} is online but hasn't picked it up. Restarting the worker may help.`
    await ctx.db.patch(run._id, { nudgedAt: now })
    await notify(ctx, { workspaceId: run.workspaceId, kind: 'info', title: `${run.agentName} is still waiting to start`, body, runId: run._id, missionId: run.missionId })
    count++
  }
  return count
}

/** Inbox items left unanswered for a while. One reminder each; the agent keeps waiting. */
async function remindInbox(ctx: MutationCtx, now: number) {
  let count = 0
  const items = await ctx.db
    .query('inboxItems')
    .withIndex('by_status_and_nudgedAt', q => q.eq('status', 'pending').eq('nudgedAt', undefined).lt('_creationTime', now - INBOX_REMINDER_MS))
    .take(BATCH)
  for (const item of items) {
    await ctx.db.patch(item._id, { nudgedAt: now })
    const run = await ctx.db.get(item.runId)
    const what = item.kind === 'question' ? 'question' : item.kind === 'plan' ? 'plan' : 'approval request'
    await notify(ctx, {
      workspaceId: item.workspaceId,
      kind: item.kind === 'question' ? 'question' : 'approval',
      title: `Still waiting: ${item.title}`,
      body: `${run?.agentName ?? 'An agent'} has been waiting ${Math.round((now - item._creationTime) / MINUTE)} minutes for an answer to its ${what}.`,
      inboxItemId: item._id,
      runId: item.runId,
      missionId: item.missionId
    })
    count++
  }
  return count
}
