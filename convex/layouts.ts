import { v } from 'convex/values'
import { mutation, query } from './_generated/server'
import { windowState } from './schema'

export const get = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => {
    if (!workspaceId) return null
    return await ctx.db.query('layouts').withIndex('by_workspaceId', q => q.eq('workspaceId', workspaceId)).unique()
  }
})

export const save = mutation({
  args: { workspaceId: v.id('workspaces'), windows: v.array(windowState) },
  handler: async (ctx, { workspaceId, windows }) => {
    const existing = await ctx.db.query('layouts').withIndex('by_workspaceId', q => q.eq('workspaceId', workspaceId)).unique()
    if (existing) await ctx.db.patch(existing._id, { windows, updatedAt: Date.now() })
    else await ctx.db.insert('layouts', { workspaceId, windows, updatedAt: Date.now() })
    return null
  }
})
