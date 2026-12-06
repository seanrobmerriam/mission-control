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
