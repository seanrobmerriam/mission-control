import { v } from 'convex/values'
import { mutation, query } from './_generated/server'

export const unread = query({
  args: { workspaceId: v.optional(v.id('workspaces')) },
  handler: async (ctx, { workspaceId }) => {
    if (!workspaceId) return []
    return await ctx.db
      .query('notifications')
      .withIndex('by_workspaceId_and_read', q => q.eq('workspaceId', workspaceId).eq('read', false))
      .order('desc')
      .take(50)
  }
})

export const markRead = mutation({
  args: { notificationId: v.id('notifications') },
  handler: async (ctx, { notificationId }) => {
    await ctx.db.patch(notificationId, { read: true })
    return null
  }
})

export const markAllRead = mutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    const rows = await ctx.db
      .query('notifications')
      .withIndex('by_workspaceId_and_read', q => q.eq('workspaceId', workspaceId).eq('read', false))
      .take(200)
    for (const r of rows) await ctx.db.patch(r._id, { read: true })
    return null
  }
})
