'use node'

import { v } from 'convex/values'
import { internal } from './_generated/api'
import { action } from './_generated/server'
import { executeInSandbox } from './exec'
import type { ExecResult } from './exec'

function shellQuote(s: string) {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * Orchestration entry point: run a command in a terminal session.
 * Creates a session in the sandbox if none is given.
 */
export const exec = action({
  args: {
    sandboxId: v.id('sandboxes'),
    sessionId: v.optional(v.id('sessions')),
    command: v.string()
  },
  handler: async (ctx, args): Promise<ExecResult & { sessionId: string }> => {
    const sessionId = args.sessionId ?? await ctx.runMutation(internal.session.create, { sandboxId: args.sandboxId })
    const result = await executeInSandbox(ctx, { sandboxId: args.sandboxId, sessionId, command: args.command })
    return { ...result, sessionId }
  }
})

/** Write a whole file (used by the editor and the agent's write_file tool). */
export const writeFile = action({
  args: {
    sandboxId: v.id('sandboxes'),
    sessionId: v.id('sessions'),
    path: v.string(),
    content: v.string()
  },
  handler: async (ctx, args): Promise<ExecResult> => {
    const dir = args.path.includes('/') ? args.path.slice(0, args.path.lastIndexOf('/')) : ''
    const mkdir = dir ? `mkdir -p ${shellQuote(dir)} && ` : ''
    return await executeInSandbox(ctx, {
      sandboxId: args.sandboxId,
      sessionId: args.sessionId,
      command: `${mkdir}cat > ${shellQuote(args.path)}`,
      stdin: args.content
    })
  }
})
