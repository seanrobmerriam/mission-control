import { v } from 'convex/values'
import { internalMutation, internalQuery, mutation, query } from './_generated/server'
import type { MutationCtx, QueryCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'

const MAX_FILES = 5000

const fileEntry = v.object({
  path: v.string(),
  storageId: v.id('_storage'),
  sha: v.string(),
  size: v.number()
})

export function normalizePath(path: string): string {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return '/' + parts.join('/')
}

async function getFile(ctx: QueryCtx, sandboxId: Id<'sandboxes'>, path: string) {
  return await ctx.db
    .query('files')
    .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId).eq('path', path))
    .unique()
}

async function upsert(
  ctx: MutationCtx,
  table: 'files' | 'baseline',
  sandboxId: Id<'sandboxes'>,
  entry: { path: string, storageId: Id<'_storage'>, sha: string, size: number }
) {
  const existing = await ctx.db
    .query(table)
    .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId).eq('path', entry.path))
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, { storageId: entry.storageId, sha: entry.sha, size: entry.size })
  } else {
    await ctx.db.insert(table, { sandboxId, ...entry })
  }
}

/** Files under a path prefix (the path itself plus everything below it). */
async function filesUnder(ctx: QueryCtx, sandboxId: Id<'sandboxes'>, prefix: string) {
  const exact = await getFile(ctx, sandboxId, prefix)
  const dir = prefix === '/' ? '/' : prefix + '/'
  const below = await ctx.db
    .query('files')
    .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId).gte('path', dir).lt('path', dir + '￿'))
    .take(MAX_FILES)
  return exact ? [exact, ...below] : below
}

// ---------- used by the exec engine ----------

export const listForSandbox = internalQuery({
  args: { sandboxId: v.id('sandboxes') },
  handler: async (ctx, { sandboxId }) => {
    const files = await ctx.db
      .query('files')
      .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId))
      .take(MAX_FILES)
    return files.map(f => ({ path: f.path, storageId: f.storageId, sha: f.sha }))
  }
})

export const applyDiff = internalMutation({
  args: {
    sandboxId: v.id('sandboxes'),
    sessionId: v.id('sessions'),
    cwd: v.string(),
    writes: v.array(fileEntry),
    deletes: v.array(v.string())
  },
  handler: async (ctx, args) => {
    for (const path of args.deletes) {
      for (const file of await filesUnder(ctx, args.sandboxId, path)) {
        await ctx.db.delete(file._id)
      }
    }
    for (const entry of args.writes) {
      await upsert(ctx, 'files', args.sandboxId, entry)
    }
    const session = await ctx.db.get(args.sessionId)
    if (session && session.cwd !== args.cwd) {
      await ctx.db.patch(args.sessionId, { cwd: args.cwd })
    }
    return null
  }
})

// ---------- public API ----------

export const list = query({
  args: { sandboxId: v.optional(v.id('sandboxes')) },
  handler: async (ctx, { sandboxId }) => {
    if (!sandboxId) return []
    const files = await ctx.db
      .query('files')
      .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId))
      .take(MAX_FILES)
    return files.map(f => ({ _id: f._id, path: f.path, size: f.size, sha: f.sha }))
  }
})

export const getByPath = query({
  args: { sandboxId: v.optional(v.id('sandboxes')), path: v.optional(v.string()) },
  handler: async (ctx, { sandboxId, path }) => {
    if (!sandboxId || !path) return null
    const file = await getFile(ctx, sandboxId, normalizePath(path))
    if (!file) return null
    const base = await ctx.db
      .query('baseline')
      .withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId).eq('path', file.path))
      .unique()
    return {
      path: file.path,
      size: file.size,
      sha: file.sha,
      url: await ctx.storage.getUrl(file.storageId),
      baseUrl: base && base.sha !== file.sha ? await ctx.storage.getUrl(base.storageId) : null,
      isNew: !base
    }
  }
})

/** Changes in the sandbox relative to the imported project baseline. */
export const changes = query({
  args: { sandboxId: v.optional(v.id('sandboxes')) },
  handler: async (ctx, { sandboxId }) => {
    if (!sandboxId) return []
    const [files, base] = await Promise.all([
      ctx.db.query('files').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(MAX_FILES),
      ctx.db.query('baseline').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(MAX_FILES)
    ])
    const baseByPath = new Map(base.map(b => [b.path, b]))
    const out: Array<{
      path: string
      change: 'added' | 'modified' | 'deleted'
      url: string | null
      baseUrl: string | null
    }> = []
    for (const f of files) {
      const b = baseByPath.get(f.path)
      baseByPath.delete(f.path)
      if (!b) out.push({ path: f.path, change: 'added', url: await ctx.storage.getUrl(f.storageId), baseUrl: null })
      else if (b.sha !== f.sha) {
        out.push({
          path: f.path,
          change: 'modified',
          url: await ctx.storage.getUrl(f.storageId),
          baseUrl: await ctx.storage.getUrl(b.storageId)
        })
      }
    }
    for (const b of baseByPath.values()) {
      out.push({ path: b.path, change: 'deleted', url: null, baseUrl: await ctx.storage.getUrl(b.storageId) })
    }
    return out.sort((a, b) => a.path.localeCompare(b.path))
  }
})

export const generateUploadUrl = mutation({
  args: {},
  handler: async ctx => await ctx.storage.generateUploadUrl()
})

/** Worker: record a batch of imported project files as both current state and baseline. */
export const importBatch = mutation({
  args: { workspaceId: v.id('workspaces'), files: v.array(fileEntry) },
  handler: async (ctx, { workspaceId, files }) => {
    const ws = await ctx.db.get(workspaceId)
    if (!ws) throw new Error('Workspace not found')
    for (const f of files) {
      const entry = { ...f, path: normalizePath(f.path) }
      await upsert(ctx, 'files', ws.sandboxId, entry)
      await upsert(ctx, 'baseline', ws.sandboxId, entry)
    }
    return null
  }
})

/** Worker: after writing changes to disk, the current sandbox state becomes the new baseline. */
export const acceptBaseline = mutation({
  args: { workspaceId: v.id('workspaces') },
  handler: async (ctx, { workspaceId }) => {
    const ws = await ctx.db.get(workspaceId)
    if (!ws) throw new Error('Workspace not found')
    const sandboxId = ws.sandboxId
    const files = await ctx.db.query('files').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(MAX_FILES)
    const base = await ctx.db.query('baseline').withIndex('bySandboxIdAndPath', q => q.eq('sandboxId', sandboxId)).take(MAX_FILES)
    const current = new Set(files.map(f => f.path))
    for (const b of base) {
      if (!current.has(b.path)) await ctx.db.delete(b._id)
    }
    for (const f of files) {
      await upsert(ctx, 'baseline', sandboxId, { path: f.path, storageId: f.storageId, sha: f.sha, size: f.size })
    }
    return null
  }
})
