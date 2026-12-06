/**
 * Mission Control local worker.
 *
 * Connects a project directory on this machine to the Agent OS:
 *  - imports the project into its workspace sandbox (Convex storage),
 *  - runs agents with the Claude Agent SDK (uses your local Claude Code login / subscription,
 *    or ANTHROPIC_API_KEY if set), with every tool acting inside the Convex sandbox,
 *  - routes questions and approvals through the Inbox and waits for your answer,
 *  - writes reviewed sandbox changes back to the project directory when you ask it to.
 *
 * Usage: pnpm worker --dir /path/to/project [--name "My laptop"]
 */
import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs'
import { copyFile, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { ConvexClient } from 'convex/browser'
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import type { CanUseTool, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { api } from '../convex/_generated/api.js'
import type { Doc, Id } from '../convex/_generated/dataModel.js'

const VERSION = '0.1.0'
const PROJECT_ROOT = '/project'
const MAX_FILE_BYTES = 1_000_000
const MAX_FILES = 4000
const IGNORED_DIRS = new Set(['node_modules', '.git', '.nuxt', '.output', '.next', 'dist', 'build', '.turbo', '.cache', 'coverage', '.venv', '__pycache__'])
// Installed dependencies are linked into check copies rather than copied.
const DEPENDENCY_DIRS = new Set(['node_modules', '.venv', 'venv', 'vendor'])
const CHECK_TIMEOUT_MS = 10 * 60_000
const MAX_CHECK_OUTPUT = 20_000

// ---------------------------------------------------------------- setup

const { values: argv } = parseArgs({
  options: {
    dir: { type: 'string' },
    name: { type: 'string' },
    url: { type: 'string' }
  }
})

function loadEnvFile(path: string) {
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(#.*)?$/.exec(line)
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '')
  }
}
loadEnvFile(join(import.meta.dirname, '..', '.env.local'))

const convexUrl = argv.url ?? process.env.CONVEX_URL ?? process.env.NUXT_PUBLIC_CONVEX_URL
if (!convexUrl) {
  console.error('CONVEX_URL is not set. Run `npx convex dev` once, or pass --url.')
  process.exit(1)
}
if (!argv.dir) {
  console.error('Usage: pnpm worker --dir /path/to/project [--name "My laptop"]')
  process.exit(1)
}
const projectDir = resolve(argv.dir)
if (!existsSync(projectDir) || !statSync(projectDir).isDirectory()) {
  console.error(`Not a directory: ${projectDir}`)
  process.exit(1)
}

const client = new ConvexClient(convexUrl)
const log = (...args: unknown[]) => console.log(`[${new Date().toLocaleTimeString()}]`, ...args)

// ---------------------------------------------------------------- helpers

function sha256(buf: Uint8Array) {
  return createHash('sha256').update(buf).digest('hex')
}

/** Wait until a reactive query returns a value matching `done`, or the signal aborts. */
function waitFor<T>(
  subscribe: (cb: (value: T) => void) => () => void,
  done: (value: T) => boolean,
  signal?: AbortSignal
): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'))
    let settled = false
    const unsub = subscribe((value) => {
      if (settled || !done(value)) return
      settled = true
      queueMicrotask(() => unsub())
      signal?.removeEventListener('abort', onAbort)
      resolvePromise(value)
    })
    function onAbort() {
      if (settled) return
      settled = true
      unsub()
      reject(new Error('aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function listProjectFiles(root: string): string[] {
  // Prefer git so .gitignore is respected.
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
    return out.toString('utf8').split('\0').filter(Boolean)
  } catch {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name)) walk(join(dir, entry.name))
        } else if (entry.isFile()) {
          files.push(relative(root, join(dir, entry.name)))
        }
        if (files.length > MAX_FILES * 2) return
      }
    }
    walk(root)
    return files
  }
}

function toProjectPath(sandboxPath: string): string | null {
  if (!sandboxPath.startsWith(PROJECT_ROOT + '/')) return null
  const rel = sandboxPath.slice(PROJECT_ROOT.length + 1)
  const abs = resolve(projectDir, rel)
  if (abs !== projectDir && !abs.startsWith(projectDir + sep)) return null
  return abs
}

// ---------------------------------------------------------------- import / apply

async function importProject(workspaceId: Id<'workspaces'>) {
  log(`Importing ${projectDir} …`)
  await client.mutation(api.workers.setImportStatus, { workspaceId, status: 'importing' })
  try {
    const rels = listProjectFiles(projectDir).filter(r => !r.split('/').some(part => IGNORED_DIRS.has(part)))
    let count = 0
    let batch: Array<{ path: string, storageId: Id<'_storage'>, sha: string, size: number }> = []
    for (const rel of rels) {
      if (count >= MAX_FILES) break
      const abs = join(projectDir, rel)
      let st
      try {
        st = statSync(abs)
      } catch {
        continue
      }
      if (!st.isFile() || st.size > MAX_FILE_BYTES) continue
      const content = await readFile(abs)
      const uploadUrl = await client.mutation(api.file.generateUploadUrl, {})
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: content
      })
      if (!res.ok) throw new Error(`Upload failed for ${rel}: ${res.status}`)
      const { storageId } = (await res.json()) as { storageId: Id<'_storage'> }
      batch.push({ path: `${PROJECT_ROOT}/${rel.split(sep).join('/')}`, storageId, sha: sha256(content), size: content.byteLength })
      count++
      if (batch.length >= 50) {
        await client.mutation(api.file.importBatch, { workspaceId, files: batch })
        batch = []
        log(`  … ${count} files`)
      }
    }
    if (batch.length) await client.mutation(api.file.importBatch, { workspaceId, files: batch })
    await client.mutation(api.workers.setImportStatus, { workspaceId, status: 'ready', importedFiles: count })
    log(`Imported ${count} files.`)
  } catch (err) {
    log('Import failed:', err)
    await client.mutation(api.workers.setImportStatus, { workspaceId, status: 'error', error: String(err) })
  }
}

/** Write the sandbox's changes (relative to the imported baseline) into a directory tree. */
async function writeSandboxChanges(sandboxId: Id<'sandboxes'>, target: (sandboxPath: string) => string | null) {
  const changes = await client.query(api.file.changes, { sandboxId })
  let written = 0
  let removed = 0
  const skipped: string[] = []
  for (const change of changes) {
    const path = target(change.path)
    if (!path) {
      skipped.push(change.path)
      continue
    }
    if (change.change === 'deleted') {
      await rm(path, { force: true })
      removed++
    } else if (change.url) {
      const res = await fetch(change.url)
      if (!res.ok) throw new Error(`Download failed for ${change.path}`)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, new Uint8Array(await res.arrayBuffer()))
      written++
    }
  }
  return { written, removed, skipped }
}

async function applyChanges(workspaceId: Id<'workspaces'>) {
  await client.mutation(api.workers.setApplyStatus, { workspaceId, status: 'applying' })
  try {
    const ws = await client.query(api.workspaces.get, { workspaceId })
    if (!ws) throw new Error('Workspace not found')
    const { written, removed, skipped } = await writeSandboxChanges(ws.sandboxId, toProjectPath)
    await client.mutation(api.file.acceptBaseline, { workspaceId })
    const message = `${written} written, ${removed} deleted${skipped.length ? `, ${skipped.length} outside ${PROJECT_ROOT} skipped` : ''}`
    await client.mutation(api.workers.setApplyStatus, { workspaceId, status: 'done', message })
    log(`Applied changes: ${message}`)
  } catch (err) {
    log('Apply failed:', err)
    await client.mutation(api.workers.setApplyStatus, { workspaceId, status: 'error', message: String(err) })
  }
}

// ---------------------------------------------------------------- checks

/** Directories of installed dependencies in the project, a few levels deep (monorepos). */
function findDependencyDirs(root: string, depth = 3): string[] {
  const found: string[] = []
  const walk = (dir: string, level: number) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const abs = join(dir, entry.name)
      if (DEPENDENCY_DIRS.has(entry.name)) found.push(relative(root, abs))
      else if (level < depth && !IGNORED_DIRS.has(entry.name) && !entry.name.startsWith('.')) walk(abs, level + 1)
    }
  }
  walk(root, 0)
  return found
}

/**
 * A scratch copy of the project with the sandbox's changes applied, for running checks.
 * The real project directory is never written to. Installed dependencies are symlinked in.
 */
async function prepareCheckCopy(workspaceId: Id<'workspaces'>, sandboxId: Id<'sandboxes'>) {
  const dir = join(homedir(), '.mission-control', 'checks', workspaceId)
  // fs.rm removes symlinks themselves, never what they point to.
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  for (const rel of listProjectFiles(projectDir)) {
    if (rel.split('/').some(part => IGNORED_DIRS.has(part))) continue
    const src = join(projectDir, rel)
    try {
      if (!statSync(src).isFile()) continue
    } catch {
      continue
    }
    await mkdir(dirname(join(dir, rel)), { recursive: true })
    await copyFile(src, join(dir, rel))
  }
  for (const rel of findDependencyDirs(projectDir)) {
    await mkdir(dirname(join(dir, rel)), { recursive: true })
    await symlink(join(projectDir, rel), join(dir, rel), 'dir').catch(() => {})
  }
  await writeSandboxChanges(sandboxId, (sandboxPath) => {
    if (!sandboxPath.startsWith(PROJECT_ROOT + '/')) return null
    const abs = resolve(dir, sandboxPath.slice(PROJECT_ROOT.length + 1))
    return abs.startsWith(dir + sep) ? abs : null
  })
  return dir
}

/** Run a configured check command in `cwd`. Output is interleaved and keeps the end when long. */
function runCommand(command: string, cwd: string, signal: AbortSignal) {
  return new Promise<{ exitCode: number, output: string, timedOut: boolean }>((resolvePromise) => {
    const child = spawn('bash', ['-lc', command], { cwd, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const append = (chunk: Buffer) => {
      output += chunk.toString('utf8')
      if (output.length > MAX_CHECK_OUTPUT * 2) output = output.slice(-MAX_CHECK_OUTPUT)
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, CHECK_TIMEOUT_MS)
    const onAbort = () => child.kill('SIGTERM')
    signal.addEventListener('abort', onAbort, { once: true })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      const tail = output.length > MAX_CHECK_OUTPUT ? `…(earlier output trimmed)\n${output.slice(-MAX_CHECK_OUTPUT)}` : output
      resolvePromise({ exitCode: code ?? 1, output: tail.trim(), timedOut })
    })
  })
}

// ---------------------------------------------------------------- agent runs

type Claimed = NonNullable<Awaited<ReturnType<typeof claim>>>
const claim = (runId: Id<'agentRuns'>, workerId: Id<'workers'>) => client.mutation(api.agents.claimRun, { runId, workerId })

const activeRuns = new Map<Id<'agentRuns'>, { abort: AbortController, reason?: 'pause' | 'cancel' }>()

/** A push-based async iterable used as the agent's streaming input. */
function messageQueue() {
  const items: SDKUserMessage[] = []
  let wake: (() => void) | null = null
  let closed = false
  return {
    push(text: string) {
      if (closed) return false
      items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null })
      wake?.()
      return true
    },
    close() {
      closed = true
      wake?.()
    },
    get closed() {
      return closed
    },
    async* [Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
      while (true) {
        if (items.length) {
          yield items.shift()!
          continue
        }
        if (closed) return
        await new Promise<void>((r) => {
          wake = r
        })
        wake = null
      }
    }
  }
}

function formatExec(r: { stdout: string, stderr: string, exitCode: number, cwd: string }) {
  let out = ''
  if (r.stdout) out += r.stdout
  if (r.stderr) out += (out ? '\n' : '') + `[stderr]\n${r.stderr}`
  out += `\n[exit ${r.exitCode} · cwd ${r.cwd}]`
  return out.trim()
}

const MAX_REPORT_CHARS = 6000
const MAX_PROJECT_INSTRUCTIONS_CHARS = 20_000
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}\n…(truncated)` : s)

function buildPrompt(c: Claimed, instructions: string[]) {
  const m = c.mission!
  const titles = new Map(c.tasks.map(t => [t._id, t.title]))
  const tasks = c.tasks.length
    ? c.tasks.map((t) => {
        const after = t.dependsOn.map(d => titles.get(d)).filter(Boolean)
        return `- [${t.status}] (task_id: ${t._id}) ${t.title}${t.detail ? ` — ${t.detail}` : ''}${after.length ? ` (after: ${after.join('; ')})` : ''}`
      }).join('\n')
    : '(no tasks yet)'
  const earlier = c.earlierReports.length
    ? c.earlierReports.map(r => `### ${r.agentName} — ${new Date(r.endedAt).toISOString()}\n${clip(r.report, MAX_REPORT_CHARS)}`).join('\n\n')
    : ''
  return [
    `# Mission: ${m.title}`,
    `## Objective\n${m.objective}`,
    m.instructions && `## Instructions\n${m.instructions}`,
    m.completionCriteria && `## Completion criteria\n${m.completionCriteria}`,
    `## Tasks\nA task marked "after" should only start once those tasks are done.\n${tasks}`,
    earlier && `## Reports from earlier runs on this mission\nBuild on this work rather than redoing it.\n\n${earlier}`,
    instructions.length ? `## Notes from the operator\n${instructions.join('\n\n')}` : '',
    'Begin.'
  ].filter(Boolean).join('\n\n')
}

/** The project's own agent instructions (CLAUDE.md, AGENTS.md) as they are in the sandbox. */
async function projectInstructions(read: (path: string) => Promise<string | null>) {
  const parts: string[] = []
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    const text = await read(`${PROJECT_ROOT}/${name}`)
    if (text?.trim()) parts.push(`### ${name}\n${clip(text.trim(), MAX_PROJECT_INSTRUCTIONS_CHARS)}`)
  }
  return parts.join('\n\n')
}

function systemPrompt(c: Claimed, projectNotes: string) {
  const checks = c.workspace?.checks ?? []
  return `${c.config!.systemPrompt}

You are running inside Mission Control, an operating environment where a human directs agents and reviews their work.
Environment:
- The project is checked out at ${PROJECT_ROOT} inside an isolated bash sandbox (a simulated bash with a virtual filesystem; common coreutils, grep, sed, awk, jq, find are available; there is no network, package manager, or compiler).
- Use the "bash" tool for shell commands; the working directory persists between calls. Use write_file for whole-file writes.
- Your changes stay in the sandbox. The human reviews them and decides whether to apply them to their real project.${checks.length
  ? `
- The project's checks can be run with run_check, on the human's machine against a copy of the project with your sandbox changes applied: ${checks.map(ch => `${ch.name} (\`${ch.command}\`)`).join(', ')}. Run the relevant ones before calling complete, and include the results in your report.`
  : ''}
- Keep the human informed with update_progress (one-line summaries of observable progress, not private reasoning).
- When something needs the human's decision, call ask_user or request_approval and wait for the answer. Don't guess on product decisions.
- When the mission's completion criteria are met (or you can go no further), call complete with a concise report: what changed, which files, how criteria are met, anything left open.${projectNotes
  ? `

## Project instructions
The project's own instructions for agents follow. Follow them where they apply inside this sandbox.

${projectNotes}`
  : ''}`
}

async function runAgent(workerId: Id<'workers'>, runId: Id<'agentRuns'>) {
  const c = await claim(runId, workerId)
  if (!c || !c.config || !c.mission || !c.workspace) return
  const run = c.run
  const ws = c.workspace
  const config = c.config
  const abort = new AbortController()
  const entry: { abort: AbortController, reason?: 'pause' | 'cancel' } = { abort }
  activeRuns.set(runId, entry)
  log(`▶ ${config.name} on “${c.mission.title}”${run.claudeSessionId ? ' (resume)' : ''}`)

  const event = (kind: Doc<'events'>['kind'], title: string, body?: string, toolName?: string) =>
    client.mutation(api.events.log, { runId, kind, title, body: body?.slice(0, 20_000), toolName }).catch(() => {})
  const exec = (command: string) =>
    client.action(api.run.exec, { sandboxId: ws.sandboxId, sessionId: run.sessionId, command })
  const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] })

  async function askInbox(item: {
    kind: 'question' | 'approval' | 'plan'
    title: string
    body: string
    options?: string[]
    toolName?: string
    toolInput?: string
    planTasks?: Array<{ title: string, detail?: string }>
  }) {
    const itemId = await client.mutation(api.inbox.create, { runId, ...item })
    log(`  ? waiting for the operator: ${item.title}`)
    const answered = await waitFor<Doc<'inboxItems'> | null>(
      cb => client.onUpdate(api.inbox.get, { itemId }, cb),
      v => !!v && v.status !== 'pending',
      abort.signal
    )
    return answered!
  }

  const checks = ws.checks ?? []
  const checkNames = checks.map(ch => ch.name)

  const os = createSdkMcpServer({
    name: 'os',
    version: VERSION,
    tools: [
      tool('bash', 'Run a bash command in the project sandbox. The working directory persists between calls.', { command: z.string() }, async ({ command }) => {
        await event('tool_call', `$ ${command.split('\n')[0]!.slice(0, 200)}`, command, 'bash')
        const r = await exec(command)
        const out = formatExec(r)
        await event('tool_result', r.exitCode === 0 ? 'Command succeeded' : `Command exited ${r.exitCode}`, out, 'bash')
        return text(out)
      }),
      tool('write_file', 'Create or overwrite a file in the sandbox with the given content.', { path: z.string(), content: z.string() }, async ({ path, content }) => {
        await event('tool_call', `Write ${path}`, `${content.length} chars`, 'write_file')
        const r = await client.action(api.run.writeFile, { sandboxId: ws.sandboxId, sessionId: run.sessionId, path, content })
        if (r.exitCode !== 0) return text(`Failed: ${r.stderr}`)
        return text(`Wrote ${r.changed.join(', ') || path}`)
      }),
      tool('read_file', 'Read a file from the sandbox.', { path: z.string() }, async ({ path }) => {
        await event('tool_call', `Read ${path}`, undefined, 'read_file')
        const r = await exec(`cat -- '${path.replace(/'/g, `'\\''`)}'`)
        return text(r.exitCode === 0 ? r.stdout : `Failed: ${r.stderr}`)
      }),
      tool('delete_path', 'Delete a file or directory (recursively) in the sandbox.', { path: z.string() }, async ({ path }) => {
        await event('tool_call', `Delete ${path}`, undefined, 'delete_path')
        const r = await exec(`rm -rf -- '${path.replace(/'/g, `'\\''`)}'`)
        return text(r.exitCode === 0 ? `Deleted ${path}` : `Failed: ${r.stderr}`)
      }),
      tool('list_changes', 'List files changed in the sandbox relative to the imported project.', {}, async () => {
        const changes = await client.query(api.file.changes, { sandboxId: ws.sandboxId })
        return text(changes.length ? changes.map(ch => `${ch.change}\t${ch.path}`).join('\n') : 'No changes.')
      }),
      tool(
        'update_progress',
        'Report a concise, observable progress summary to the operator, optionally naming the current task.',
        { summary: z.string(), current_task: z.string().optional() },
        async ({ summary, current_task }) => {
          await client.mutation(api.agents.updateRun, { runId, summary, currentTask: current_task })
          await event('message', summary)
          return text('Progress recorded.')
        }
      ),
      tool(
        'set_task_status',
        'Update the status of a mission task by its task_id.',
        { task_id: z.string(), status: z.enum(['todo', 'in_progress', 'blocked', 'done']) },
        async ({ task_id, status }) => {
          try {
            await client.mutation(api.missions.updateTask, { taskId: task_id as Id<'tasks'>, status })
            await event('status', `Task ${status.replace('_', ' ')}`, task_id)
            return text('Task updated.')
          } catch (err) {
            return text(`Could not update task: ${String(err)}`)
          }
        }
      ),
      tool(
        'propose_plan',
        'Propose an ordered task plan for the mission. Blocks until the operator approves or rejects it; rejected plans come back with feedback.',
        { rationale: z.string(), tasks: z.array(z.object({ title: z.string(), detail: z.string().optional() })).min(1) },
        async ({ rationale, tasks }) => {
          const r = await askInbox({ kind: 'plan', title: `Plan for “${c.mission!.title}” (${tasks.length} tasks)`, body: rationale, planTasks: tasks })
          return text(r.status === 'approved'
            ? `Plan approved and added to the mission's tasks.${r.response ? ` Operator note: ${r.response}` : ''}`
            : `Plan rejected. Feedback: ${r.response ?? '(none)'}`)
        }
      ),
      tool(
        'ask_user',
        'Ask the operator a question and wait for the answer. Offer short options when the choice is discrete.',
        { question: z.string(), context: z.string().optional(), options: z.array(z.string()).optional() },
        async ({ question, context, options }) => {
          const r = await askInbox({ kind: 'question', title: question, body: context ?? '', options })
          return text(`Operator answered: ${r.response ?? '(no answer)'}`)
        }
      ),
      tool(
        'request_approval',
        'Ask the operator to approve a specific proposed action before you take it. Wait for the decision.',
        { action: z.string(), details: z.string() },
        async ({ action, details }) => {
          const r = await askInbox({ kind: 'approval', title: action, body: details })
          return text(r.status === 'approved' ? `Approved.${r.response ? ` Note: ${r.response}` : ''}` : `Rejected. ${r.response ?? ''}`)
        }
      ),
      tool('complete', 'Submit the completion report for this mission. Call once, at the end.', { report: z.string() }, async ({ report }) => {
        await client.mutation(api.agents.submitReport, { runId, report })
        return text('Report submitted. Stop now.')
      }),
      ...(checkNames.length
        ? [tool(
            'run_check',
            `Run one of the project's checks (tests, builds, linters) against your sandbox changes and get its output: ${checks.map(ch => `${ch.name}: ${ch.command}`).join('; ')}.`,
            { name: z.enum(checkNames as [string, ...string[]]) },
            async ({ name }) => {
              const check = checks.find(ch => ch.name === name)!
              if (check.askFirst) {
                const r = await askInbox({
                  kind: 'approval',
                  title: `Run ${check.name}: ${check.command}`,
                  body: 'Runs on your machine in a scratch copy of the project with the sandbox changes applied, so the code the agent wrote will execute. Your project directory is not changed.',
                  toolName: 'run_check',
                  toolInput: check.command
                })
                if (r.status !== 'approved') return text(`The operator declined to run ${check.name}. ${r.response ?? ''}`)
              }
              await event('tool_call', `Check: ${check.name}`, check.command, 'run_check')
              const cwd = await prepareCheckCopy(ws._id, ws.sandboxId)
              const r = await runCommand(check.command, cwd, abort.signal)
              const status = r.timedOut ? `timed out after ${CHECK_TIMEOUT_MS / 60_000} minutes` : `exited ${r.exitCode}`
              await event('tool_result', `${check.name} ${r.exitCode === 0 && !r.timedOut ? 'passed' : status}`, r.output, 'run_check')
              return text(`$ ${check.command}\n${r.output}\n[${status}]`)
            }
          )]
        : [])
    ]
  })

  const toolNames = ['bash', 'write_file', 'read_file', 'delete_path', 'list_changes', 'update_progress', 'set_task_status', 'propose_plan', 'ask_user', 'request_approval', 'complete', ...(checkNames.length ? ['run_check'] : [])]
  const gated = new Set(config.approvalTools)
  const canUseTool: CanUseTool = async (toolName, input) => {
    const short = toolName.replace(/^mcp__os__/, '')
    if (!toolName.startsWith('mcp__os__') || !toolNames.includes(short)) {
      return { behavior: 'deny', message: 'Only the sandbox tools are available.' }
    }
    if (!gated.has(short)) return { behavior: 'allow', updatedInput: input }
    try {
      const r = await askInbox({
        kind: 'approval',
        title: `Run ${short}`,
        body: `${config.name} wants to use ${short}.`,
        toolName: short,
        toolInput: JSON.stringify(input, null, 2)
      })
      return r.status === 'approved'
        ? { behavior: 'allow', updatedInput: input }
        : { behavior: 'deny', message: `The operator rejected this action. ${r.response ?? ''}` }
    } catch {
      return { behavior: 'deny', message: 'Run stopped.', interrupt: true }
    }
  }

  // Streaming input: initial prompt, then any instructions sent while the agent works.
  const input = messageQueue()
  const pending = await client.query(api.agents.pendingInstructions, { runId })
  const delivered = new Set<string>(pending.map(p => p._id))
  await client.mutation(api.agents.markInstructionsDelivered, { ids: pending.map(p => p._id) })
  const notes = pending.map(p => p.text)
  if (run.claudeSessionId) input.push(notes.length ? notes.join('\n\n') : 'Continue the mission from where you left off.')
  else input.push(buildPrompt(c, notes))

  let busy = true
  const unsubInstructions = client.onUpdate(api.agents.pendingInstructions, { runId }, async (rows) => {
    const fresh = rows.filter(r => !delivered.has(r._id))
    if (!fresh.length || input.closed) return
    fresh.forEach(r => delivered.add(r._id))
    await client.mutation(api.agents.markInstructionsDelivered, { ids: fresh.map(r => r._id) })
    for (const r of fresh) input.push(`Operator instruction: ${r.text}`)
    busy = true
  })

  const projectNotes = await projectInstructions(async (path) => {
    const r = await exec(`cat -- '${path}' 2>/dev/null`)
    return r.exitCode === 0 ? r.stdout : null
  })

  const runDir = join(homedir(), '.mission-control', 'runs', runId)
  await mkdir(runDir, { recursive: true })

  let finalStatus: Doc<'agentRuns'>['status'] = 'completed'
  let error: string | undefined
  try {
    const q = query({
      prompt: input,
      options: {
        abortController: abort,
        cwd: runDir,
        model: config.model,
        systemPrompt: systemPrompt(c, projectNotes),
        tools: [],
        mcpServers: { os },
        canUseTool,
        permissionMode: 'default',
        settingSources: [],
        maxTurns: config.maxTurns,
        resume: run.claudeSessionId,
        env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `mission-control-agent-os/${VERSION}` }
      }
    })
    for await (const msg of q as AsyncIterable<SDKMessage>) {
      if (msg.type === 'system' && msg.subtype === 'init') {
        await client.mutation(api.agents.updateRun, { runId, claudeSessionId: msg.session_id })
      } else if (msg.type === 'assistant' && !msg.parent_tool_use_id) {
        for (const block of msg.message.content) {
          if (block.type === 'text' && block.text.trim()) await event('message', block.text.trim().split('\n')[0]!.slice(0, 160), block.text)
        }
        if (msg.error) await event('error', `Model error: ${msg.error}`)
      } else if (msg.type === 'result') {
        await client.mutation(api.agents.updateRun, { runId, costUsd: msg.total_cost_usd, turns: msg.num_turns })
        if (msg.subtype !== 'success') {
          finalStatus = 'failed'
          error = msg.subtype === 'error_max_turns' ? `Reached the turn limit (${config.maxTurns}).` : msg.subtype
        }
        busy = false
        // Give instructions that arrived during the turn a moment to land, then end the session.
        setTimeout(() => {
          if (!busy) input.close()
        }, 1500)
      }
    }
  } catch (err) {
    if (entry.reason) finalStatus = entry.reason === 'pause' ? 'paused' : 'cancelled'
    else {
      finalStatus = 'failed'
      error = err instanceof Error ? err.message : String(err)
    }
  } finally {
    unsubInstructions()
    input.close()
    activeRuns.delete(runId)
  }
  if (entry.reason && finalStatus === 'completed') finalStatus = entry.reason === 'pause' ? 'paused' : 'cancelled'
  log(`■ ${config.name}: ${finalStatus}${error ? ` — ${error}` : ''}`)
  await client.mutation(api.agents.finishRun, { runId, status: finalStatus, error })
  // An instruction that arrived after the session closed restarts it.
  const leftover = await client.query(api.agents.pendingInstructions, { runId })
  if (leftover.length && finalStatus === 'completed') await client.mutation(api.agents.control, { runId, action: 'resume' })
}

// ---------------------------------------------------------------- main loop

async function main() {
  const workerId = await client.mutation(api.workers.register, {
    name: argv.name ?? `${hostname()} · ${projectDir.split(sep).pop()}`,
    hostname: hostname(),
    projectPath: projectDir,
    version: VERSION
  })
  log(`Worker connected (${workerId})`)
  log(`Project: ${projectDir}`)
  log(`Convex:  ${convexUrl}`)
  log('Connect this worker to a workspace from Mission Control → Settings.')

  const heartbeat = setInterval(() => {
    client.mutation(api.workers.heartbeat, { workerId }).catch(err => log('heartbeat failed', err))
  }, 10_000)

  const inFlight = new Set<string>()
  const once = (key: string, fn: () => Promise<void>) => {
    if (inFlight.has(key)) return
    inFlight.add(key)
    fn().catch(err => log(`${key} failed:`, err)).finally(() => inFlight.delete(key))
  }

  client.onUpdate(api.workers.workQueue, { workerId }, (q) => {
    for (const wsId of q.imports) once(`import:${wsId}`, () => importProject(wsId))
    for (const wsId of q.applies) once(`apply:${wsId}`, () => applyChanges(wsId))
    for (const runId of q.queued) once(`run:${runId}`, () => runAgent(workerId, runId))
    for (const { runId, control } of q.controlled) {
      const active = activeRuns.get(runId)
      if (active && !active.reason) {
        active.reason = control
        active.abort.abort()
      }
    }
  })

  const shutdown = async () => {
    log('Shutting down…')
    clearInterval(heartbeat)
    for (const [, run] of activeRuns) {
      run.reason = 'pause'
      run.abort.abort()
    }
    await new Promise(r => setTimeout(r, 1500))
    await client.close()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
