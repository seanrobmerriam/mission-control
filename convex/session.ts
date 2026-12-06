import { v } from 'convex/values'
import { internalMutation, internalQuery, query } from './_generated/server'

export const get = query({
  args: { sessionId: v.optional(v.id('sessions')) },
  handler: async (ctx, { sessionId }) => (sessionId ? await ctx.db.get(sessionId) : null)
})

export const getInternal = internalQuery({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => await ctx.db.get(sessionId)
})

export const create = internalMutation({
  args: { sandboxId: v.id('sandboxes'), label: v.optional(v.string()) },
  handler: async (ctx, { sandboxId, label }) => await ctx.db.insert('sessions', { sandboxId, cwd: '/project', label })
})
