import { v } from 'convex/values'
import { internal } from './_generated/api'
import { internalMutation } from './_generated/server'

const BATCH = 200

/** Cascading delete of a sandbox: files, baseline, sessions and their storage blobs. */
export const remove = internalMutation({
  args: { sandboxId: v.id('sandboxes') },
  handler: async (ctx, { sandboxId }) => {
    const files = await ctx.db.query('files').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(BATCH)
    const base = await ctx.db.query('baseline').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(BATCH)
    const storageIds = new Set([...files.map(f => f.storageId), ...base.map(b => b.storageId)])
    for (const f of files) await ctx.db.delete(f._id)
    for (const b of base) await ctx.db.delete(b._id)
    for (const id of storageIds) {
      if (await ctx.db.system.get('_storage', id)) await ctx.storage.delete(id)
    }
    if (files.length === BATCH || base.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.sandbox.remove, { sandboxId })
      return null
    }
    const sessions = await ctx.db.query('sessions').withIndex('bySandboxId', q => q.eq('sandboxId', sandboxId)).take(1000)
    for (const s of sessions) await ctx.db.delete(s._id)
    if (await ctx.db.get(sandboxId)) await ctx.db.delete(sandboxId)
    return null
  }
})
