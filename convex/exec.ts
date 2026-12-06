'use node'

import { createHash } from 'node:crypto'
import { Bash } from 'just-bash'
import type { InitialFiles } from 'just-bash'
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { internalAction } from './_generated/server'
import type { ActionCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'

export const PROJECT_ROOT = '/project'
const CWD_MARKER = '\x00__CWD__\x00'
const MAX_OUTPUT = 64_000

export type ExecResult = {
  stdout: string
  stderr: string
  exitCode: number
  cwd: string
  changed: string[]
  deleted: string[]
}

function truncate(text: string) {
  return text.length > MAX_OUTPUT ? text.slice(0, MAX_OUTPUT) + `\n… [truncated ${text.length - MAX_OUTPUT} chars]` : text
}

/**
 * Run one bash command inside a sandbox.
 *
 * 1. Hydrate a just-bash virtual FS lazily from Convex storage.
 * 2. Intercept mutating FS calls to track what changed.
 * 3. Execute, recovering the working directory via a hidden `pwd`.
 * 4. Persist written/deleted paths and the new cwd back to Convex.
 */
export async function executeInSandbox(
  ctx: ActionCtx,
  args: { sandboxId: Id<'sandboxes'>, sessionId: Id<'sessions'>, command: string, stdin?: string }
): Promise<ExecResult> {
  const session = await ctx.runQuery(internal.session.getInternal, { sessionId: args.sessionId })
  if (!session || session.sandboxId !== args.sandboxId) throw new Error('Session not found in sandbox')
  const files = await ctx.runQuery(internal.file.listForSandbox, { sandboxId: args.sandboxId })

  // 1. Lazy filesystem hydration
  const initialFiles: InitialFiles = {}
  const knownSha = new Map<string, string>()
  for (const file of files) {
    knownSha.set(file.path, file.sha)
    initialFiles[file.path] = async () => {
      const blob = await ctx.storage.get(file.storageId)
      if (!blob) return ''
      return new Uint8Array(await blob.arrayBuffer())
    }
  }

  const bash = new Bash({ files: initialFiles, cwd: session.cwd, env: { HOME: '/', PWD: session.cwd } })
  const fs = bash.fs
  await fs.mkdir(PROJECT_ROOT, { recursive: true })

  // 2. Filesystem mutation tracking
  const writtenPaths = new Set<string>()
  const deletedPaths = new Set<string>()
  const resolve = (p: string) => fs.resolvePath(bash.getCwd(), p)
  const markWritten = (p: string) => {
    const path = resolve(p)
    writtenPaths.add(path)
    deletedPaths.delete(path)
  }
  const markDeleted = (p: string) => {
    const path = resolve(p)
    deletedPaths.add(path)
    for (const w of [...writtenPaths]) {
      if (w === path || w.startsWith(path + '/')) writtenPaths.delete(w)
    }
  }

  const origWriteFile = fs.writeFile.bind(fs)
  fs.writeFile = async (...fsArgs) => {
    markWritten(fsArgs[0])
    return origWriteFile(...fsArgs)
  }
  const origAppendFile = fs.appendFile.bind(fs)
  fs.appendFile = async (...fsArgs) => {
    markWritten(fsArgs[0])
    return origAppendFile(...fsArgs)
  }
  const origRm = fs.rm.bind(fs)
  fs.rm = async (...fsArgs) => {
    markDeleted(fsArgs[0])
    return origRm(...fsArgs)
  }
  const origMv = fs.mv.bind(fs)
  fs.mv = async (src, dest) => {
    const result = await origMv(src, dest)
    markDeleted(src)
    markWritten(dest)
    return result
  }
  const origCp = fs.cp.bind(fs)
  fs.cp = async (...fsArgs) => {
    const result = await origCp(...fsArgs)
    markWritten(fsArgs[1])
    return result
  }

  // 3. Execute, persisting cwd through a hidden marker
  const result = await bash.exec(
    `${args.command}\n__exit_code=$?\necho "${CWD_MARKER}$(pwd)"\nexit $__exit_code`,
    { cwd: session.cwd, stdin: args.stdin }
  )

  let stdout = result.stdout
  let cwd = session.cwd
  const markerAt = stdout.lastIndexOf(CWD_MARKER)
  if (markerAt !== -1) {
    cwd = stdout.slice(markerAt + CWD_MARKER.length).trim() || cwd
    stdout = stdout.slice(0, markerAt)
  }

  // Expand written directories (cp -r, mv dir) into their files.
  const allPaths = fs.getAllPaths()
  const toPersist = new Set<string>()
  for (const path of writtenPaths) {
    const stat = await fs.stat(path).catch(() => null)
    if (!stat) continue
    if (stat.isDirectory) {
      for (const p of allPaths) {
        if (p.startsWith(path + '/')) {
          const s = await fs.stat(p).catch(() => null)
          if (s?.isFile) toPersist.add(p)
        }
      }
    } else if (stat.isFile) {
      toPersist.add(path)
    }
  }

  // 4. Persist the diff
  const writes: Array<{ path: string, storageId: Id<'_storage'>, sha: string, size: number }> = []
  for (const path of toPersist) {
    const content = await fs.readFileBuffer(path)
    const sha = createHash('sha256').update(content).digest('hex')
    if (knownSha.get(path) === sha) continue
    const storageId = await ctx.storage.store(new Blob([new Uint8Array(content)], { type: 'application/octet-stream' }))
    writes.push({ path, storageId, sha, size: content.byteLength })
  }
  const deletes = [...deletedPaths].filter(p => !toPersist.has(p))
  await ctx.runMutation(internal.file.applyDiff, {
    sandboxId: args.sandboxId,
    sessionId: args.sessionId,
    cwd,
    writes,
    deletes
  })

  return {
    stdout: truncate(stdout),
    stderr: truncate(result.stderr),
    exitCode: result.exitCode,
    cwd,
    changed: writes.map(w => w.path),
    deleted: deletes
  }
}

export const exec = internalAction({
  args: { sandboxId: v.id('sandboxes'), sessionId: v.id('sessions'), command: v.string() },
  handler: async (ctx, args) => await executeInSandbox(ctx, args)
})
