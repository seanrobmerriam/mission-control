/**
 * Demo deployments (DEMO_MODE=1): a sample workspace so visitors can see the
 * whole loop (plan, implement, review) without a worker or any agent runs.
 */
import { v } from 'convex/values'
import { internal } from './_generated/api'
import { action, internalAction, internalMutation, internalQuery, query } from './_generated/server'
import type { ActionCtx, MutationCtx } from './_generated/server'
import type { Id } from './_generated/dataModel'
import { DEFAULT_AGENTS } from './defaults'
import { isDemo } from './lib'

// ---------------------------------------------------------------- sample project

const SETTINGS_BEFORE = `/** Application settings with their default values. */
export const settings = {
  profile: { name: '', email: '' },
  notifications: { email: true }
}
`

const SETTINGS_AFTER = `import { CURRENCIES, PLANS } from './billing.js'

/** Application settings with their default values. */
export const settings = {
  profile: { name: '', email: '' },
  notifications: { email: true },
  billing: { plan: PLANS[0], currency: CURRENCIES[1] }
}
`

const BILLING = `/** Plans a workspace can be on, cheapest first. */
export const PLANS = ['free', 'team', 'business']

/** Currencies invoices can be issued in. */
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD']
`

const FORMAT = `/** Format an amount in minor units (cents) for display. */
export function formatMoney(cents, currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100)
}
`

const TEST = `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settings } from '../src/settings.js'

test('profile defaults are empty', () => {
  assert.equal(settings.profile.name, '')
})
`

const PROJECT: Array<{ path: string, before?: string, after?: string }> = [
  { path: '/project/README.md', before: '# billing-app\n\nSettings and formatting for a small billing dashboard.\n' },
  { path: '/project/CLAUDE.md', before: '# billing-app\n\n- Keep settings in src/settings.js.\n- Every exported object gets a JSDoc comment.\n' },
  { path: '/project/package.json', before: '{\n  "name": "billing-app",\n  "type": "module",\n  "scripts": { "test": "node --test" }\n}\n' },
  { path: '/project/src/format.js', before: FORMAT },
  { path: '/project/src/settings.js', before: SETTINGS_BEFORE, after: SETTINGS_AFTER },
  { path: '/project/src/billing.js', after: BILLING },
  { path: '/project/test/settings.test.mjs', before: TEST }
]

async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

const storedFile = v.object({ path: v.string(), storageId: v.id('_storage'), sha: v.string(), size: v.number() })
type StoredFile = typeof storedFile.type

// ---------------------------------------------------------------- functions

/** Whether this deployment is a demo. The UI shows demo notes and calls ensureSeeded when it is. */
export const status = query({
  args: {},
  handler: async () => ({ demo: isDemo() })
})

/** On a demo deployment with no workspaces, create the sample workspace. Safe to call on every visit. */
export const ensureSeeded = action({
  args: {},
  handler: async (ctx): Promise<'disabled' | 'exists' | 'seeded'> => {
    if (!isDemo()) return 'disabled'
    if (await ctx.runQuery(internal.demo.hasWorkspaces, {})) return 'exists'
    return await ctx.runAction(internal.demo.seed, {})
  }
})

/**
 * Create the sample workspace. Only when there are no workspaces, unless `force`
 * (for trying it on a development deployment: npx convex run demo:seed '{"force":true}').
 */
export const seed = internalAction({
  args: { force: v.optional(v.boolean()) },
  handler: async (ctx, { force }): Promise<'exists' | 'seeded'> => {
    const { baseline, current } = await storeProject(ctx)
    const inserted: boolean = await ctx.runMutation(internal.demo.insertSample, { baseline, current, force })
    if (!inserted) {
      // Another visitor seeded first.
      await deleteBlobs(ctx, [...baseline, ...current])
      return 'exists'
    }
    return 'seeded'
  }
})

/**
 * Put the demo back as a first visitor finds it: every workspace is removed and a
 * fresh sample workspace takes their place, in one transaction so no visitor sees
 * an empty desktop. Runs nightly from crons.ts; does nothing outside demo mode.
 */
export const reset = internalAction({
  args: {},
  handler: async (ctx): Promise<'disabled' | 'reset'> => {
    if (!isDemo()) return 'disabled'
    const { baseline, current } = await storeProject(ctx)
    const { keep, more } = await ctx.runMutation(internal.demo.replaceWorkspaces, { baseline, current })
    // Visitors may have made many workspaces; remove the rest a batch at a time.
    let remaining = more
    while (remaining) remaining = await ctx.runMutation(internal.demo.removeWorkspaces, { keep })
    return 'reset'
  }
})

const REMOVE_BATCH = 100

/** Remove up to a batch of workspaces other than `keep`, with their sandboxes and data. Returns whether any are left. */
async function removeWorkspaceBatch(ctx: MutationCtx, keep?: Id<'workspaces'>) {
  const batch = await ctx.db.query('workspaces').take(REMOVE_BATCH + 1)
  const doomed = batch.filter(w => w._id !== keep).slice(0, REMOVE_BATCH)
  for (const ws of doomed) {
    await ctx.scheduler.runAfter(0, internal.sandbox.remove, { sandboxId: ws.sandboxId })
    await ctx.scheduler.runAfter(0, internal.cleanup.workspace, { workspaceId: ws._id })
    await ctx.db.delete(ws._id)
  }
  return batch.filter(w => w._id !== keep).length > doomed.length
}

export const replaceWorkspaces = internalMutation({
  args: { baseline: v.array(storedFile), current: v.array(storedFile) },
  handler: async (ctx, { baseline, current }) => {
    const more = await removeWorkspaceBatch(ctx)
    const keep = await insertSampleWorkspace(ctx, baseline, current)
    return { keep, more }
  }
})

export const removeWorkspaces = internalMutation({
  args: { keep: v.id('workspaces') },
  handler: async (ctx, { keep }) => await removeWorkspaceBatch(ctx, keep)
})

/** Store the sample project's files, before (baseline) and after (current) the agents' changes. */
async function storeProject(ctx: ActionCtx) {
  const store = async (text: string) => {
    const storageId = await ctx.storage.store(new Blob([text], { type: 'text/plain' }))
    return { storageId, sha: await sha256(text), size: new TextEncoder().encode(text).byteLength }
  }
  const baseline: StoredFile[] = []
  const current: StoredFile[] = []
  for (const f of PROJECT) {
    const before = f.before !== undefined ? await store(f.before) : null
    const after = f.after !== undefined ? await store(f.after) : before
    if (before) baseline.push({ path: f.path, ...before })
    if (after) current.push({ path: f.path, ...after })
  }
  return { baseline, current }
}

async function deleteBlobs(ctx: ActionCtx, files: StoredFile[]) {
  for (const id of new Set(files.map(f => f.storageId))) await ctx.storage.delete(id)
}

export const hasWorkspaces = internalQuery({
  args: {},
  handler: async ctx => (await ctx.db.query('workspaces').first()) !== null
})

export const insertSample = internalMutation({
  args: { baseline: v.array(storedFile), current: v.array(storedFile), force: v.optional(v.boolean()) },
  handler: async (ctx, { baseline, current, force }) => {
    if (!force && await ctx.db.query('workspaces').first()) return false
    await insertSampleWorkspace(ctx, baseline, current)
    return true
  }
})

/** Insert the sample workspace with its agents, missions, runs, Inbox and layout. */
async function insertSampleWorkspace(ctx: MutationCtx, baseline: StoredFile[], current: StoredFile[]) {
  const now = Date.now()
  const min = 60_000
  const ago = (minutes: number) => now - minutes * min

  // Workspace, sandbox and agents
  const sandboxId = await ctx.db.insert('sandboxes', { name: 'billing-app' })
  const terminalSessionId = await ctx.db.insert('sessions', { sandboxId, cwd: '/project', label: 'Terminal' })
  const workspaceId = await ctx.db.insert('workspaces', {
    name: 'billing-app',
    sandboxId,
    terminalSessionId,
    importStatus: 'ready',
    importedFiles: baseline.length,
    demo: true
  })
  for (const f of baseline) await ctx.db.insert('baseline', { sandboxId, ...f })
  for (const f of current) await ctx.db.insert('files', { sandboxId, ...f })

  const configs: Record<string, Id<'agentConfigs'>> = {}
  for (const agent of DEFAULT_AGENTS) configs[agent.role] = await ctx.db.insert('agentConfigs', { workspaceId, ...agent })

  const event = (missionId: Id<'missions'>, runId: Id<'agentRuns'> | undefined, at: number, kind: 'status' | 'message' | 'tool_call' | 'tool_result' | 'question' | 'approval' | 'decision' | 'instruction' | 'report' | 'error', title: string, body?: string, toolName?: string) =>
    ctx.db.insert('events', { workspaceId, missionId, runId, kind, title, body, toolName, at })

  const run = async (missionId: Id<'missions'>, role: 'planner' | 'implementer' | 'reviewer', name: string, start: number, end: number, fields: { report: string, summary: string, costUsd: number, turns: number }) => {
    const sessionId = await ctx.db.insert('sessions', { sandboxId, cwd: '/project', label: name })
    return await ctx.db.insert('agentRuns', {
      workspaceId,
      missionId,
      agentConfigId: configs[role]!,
      agentName: name,
      sessionId,
      status: 'completed',
      startedAt: ago(start),
      endedAt: ago(end),
      updatedAt: ago(end),
      ...fields
    })
  }

  // Created oldest first: the mission list shows the newest on top.
  // ---- Mission 2: a draft, ready to plan
  const m2 = await ctx.db.insert('missions', {
    workspaceId,
    title: 'Add a dark theme setting',
    objective: 'Users can choose a light or dark theme; new accounts start on light.',
    instructions: 'Keep theme settings next to the others in src/settings.js.',
    completionCriteria: 'settings.theme.mode exists, defaults to light, and is covered by a test.',
    status: 'draft',
    autoHandoff: true,
    updatedAt: ago(5)
  })
  const d1 = await ctx.db.insert('tasks', { missionId: m2, title: 'Add theme.mode to settings.js', status: 'todo', dependsOn: [], order: 1 })
  await ctx.db.insert('tasks', { missionId: m2, title: 'Test the default theme', status: 'todo', dependsOn: [d1], order: 2 })
  await event(m2, undefined, ago(5), 'status', 'Mission created: Add a dark theme setting')

  // ---- Mission 3: done
  const formatReport = 'formatMoney now takes the account currency instead of always using USD, and invoices pass settings.billing.currency. Accepted and written to the project.'
  const m3 = await ctx.db.insert('missions', {
    workspaceId,
    title: 'Format invoice amounts with the account currency',
    objective: 'Invoices show amounts in the account\'s currency.',
    instructions: '',
    completionCriteria: 'formatMoney takes a currency argument.',
    status: 'completed',
    report: formatReport,
    updatedAt: ago(60 * 26)
  })
  const formatRun = await run(m3, 'implementer', 'Implementer', 60 * 27, 60 * 26 + 20, { report: formatReport, summary: 'Report submitted', costUsd: 0.64, turns: 14 })
  await event(m3, formatRun, ago(60 * 26 + 20), 'report', 'Implementer submitted a completion report', formatReport)
  await event(m3, undefined, ago(60 * 26), 'decision', 'Mission accepted: Format invoice amounts with the account currency')

  // ---- Mission 1: in review, with the full Planner → Implementer → Reviewer history
  const implementerReport = `Added billing settings to src/settings.js.

- New src/billing.js lists the plans (free, team, business) and currencies (USD, EUR, GBP, CAD), each with a JSDoc comment as CLAUDE.md asks.
- settings.billing defaults to the free plan and EUR, the currency you picked.
- Approval: you approved the edit to src/settings.js before I made it.

Completion criteria: settings.billing exists with a plan and a currency, and the existing tests still pass (node --test: 1 passed).`
  const reviewFindings = `No blocking issues.

- Minor: settings.billing.currency uses CURRENCIES[1], which depends on the order of the list. Consider 'EUR' directly so reordering the list can't change the default.
- The tests don't cover billing yet; a test for the defaults would catch that kind of change.`
  const m1 = await ctx.db.insert('missions', {
    workspaceId,
    title: 'Add billing settings',
    objective: 'Add a billing section to the settings with a plan and a default currency.',
    instructions: 'Ask me which default currency to use before writing it. Request my approval before editing src/settings.js.',
    completionCriteria: 'settings.billing exists with plan and currency fields, and the tests still pass.',
    status: 'review',
    report: implementerReport,
    review: reviewFindings,
    autoHandoff: true,
    updatedAt: ago(12)
  })
  const t1 = await ctx.db.insert('tasks', { missionId: m1, title: 'List plans and currencies in src/billing.js', status: 'done', dependsOn: [], order: 1 })
  const t2 = await ctx.db.insert('tasks', { missionId: m1, title: 'Add billing defaults to settings.js', status: 'done', dependsOn: [t1], order: 2 })
  await ctx.db.insert('tasks', { missionId: m1, title: 'Run the tests', status: 'done', dependsOn: [t2], order: 3 })

  await event(m1, undefined, ago(95), 'status', 'Mission created: Add billing settings')
  const planner = await run(m1, 'planner', 'Planner', 90, 82, {
    report: 'Plan approved: 3 tasks. Plans and currencies go in a new src/billing.js; settings.js imports them for its defaults; then run the tests.',
    summary: 'Plan approved',
    costUsd: 0.42,
    turns: 9
  })
  await event(m1, planner, ago(90), 'status', 'Launched Planner')
  await event(m1, planner, ago(89), 'tool_call', '$ ls -R /project', 'ls -R /project', 'bash')
  await event(m1, planner, ago(88), 'tool_call', 'Read /project/src/settings.js', undefined, 'read_file')
  await event(m1, planner, ago(87), 'approval', 'Planner proposed a plan: Plan for “Add billing settings” (3 tasks)')
  await ctx.db.insert('inboxItems', {
    workspaceId,
    missionId: m1,
    runId: planner,
    kind: 'plan',
    title: 'Plan for “Add billing settings” (3 tasks)',
    body: 'Keep the lists of plans and currencies in their own module so settings.js only holds defaults.',
    planTasks: [
      { title: 'List plans and currencies in src/billing.js' },
      { title: 'Add billing defaults to settings.js' },
      { title: 'Run the tests' }
    ],
    status: 'approved',
    respondedAt: ago(84)
  })
  await event(m1, planner, ago(84), 'decision', 'Approved: Plan for “Add billing settings” (3 tasks)')
  await event(m1, planner, ago(82), 'report', 'Planner submitted a completion report')

  const implementer = await run(m1, 'implementer', 'Implementer', 82, 30, { report: implementerReport, summary: 'Tests pass; report submitted', costUsd: 1.38, turns: 31 })
  await event(m1, implementer, ago(82), 'status', 'Planner handed off to Implementer')
  await event(m1, implementer, ago(80), 'question', 'Implementer asked a question: Which currency should be the default?')
  await ctx.db.insert('inboxItems', {
    workspaceId,
    missionId: m1,
    runId: implementer,
    kind: 'question',
    title: 'Which currency should be the default?',
    body: 'The billing section needs a default currency for new workspaces.',
    options: ['USD', 'EUR', 'GBP', 'CAD'],
    status: 'answered',
    response: 'EUR',
    respondedAt: ago(70)
  })
  await event(m1, implementer, ago(70), 'decision', 'Answered: Which currency should be the default?', 'EUR')
  await event(m1, implementer, ago(66), 'tool_call', 'Write /project/src/billing.js', '149 chars', 'write_file')
  await event(m1, implementer, ago(64), 'approval', 'Implementer requested approval: Edit src/settings.js')
  await ctx.db.insert('inboxItems', {
    workspaceId,
    missionId: m1,
    runId: implementer,
    kind: 'approval',
    title: 'Edit src/settings.js',
    body: 'Add a billing section that imports PLANS and CURRENCIES, defaulting to the free plan and EUR.',
    status: 'approved',
    respondedAt: ago(55)
  })
  await event(m1, implementer, ago(55), 'decision', 'Approved: Edit src/settings.js')
  await event(m1, implementer, ago(52), 'tool_call', 'Write /project/src/settings.js', '236 chars', 'write_file')
  await event(m1, implementer, ago(40), 'tool_call', 'Check: test', 'node --test', 'run_check')
  await event(m1, implementer, ago(39), 'tool_result', 'test passed', '✔ profile defaults are empty\nℹ tests 1\nℹ pass 1\nℹ fail 0', 'run_check')
  await event(m1, implementer, ago(30), 'report', 'Implementer submitted a completion report', implementerReport)

  const reviewer = await run(m1, 'reviewer', 'Reviewer', 30, 12, { report: reviewFindings, summary: 'Findings submitted', costUsd: 0.51, turns: 12 })
  await event(m1, reviewer, ago(30), 'status', 'Implementer handed off to Reviewer')
  await event(m1, reviewer, ago(28), 'tool_call', 'List changes', undefined, 'list_changes')
  await event(m1, reviewer, ago(12), 'report', 'Reviewer submitted review findings', reviewFindings)
  await ctx.db.insert('notifications', {
    workspaceId,
    kind: 'completed',
    title: 'Reviewer finished',
    body: 'Review findings for “Add billing settings” are ready.',
    read: false,
    runId: reviewer,
    missionId: m1
  })

  // Open Mission Control on the mission in review.
  await ctx.db.insert('layouts', {
    workspaceId,
    windows: [{ id: 'missions-demo', app: 'missions', title: 'Mission Control — Add billing settings', props: { missionId: m1 }, x: 90, y: 90, w: 980, h: 620, z: 1, minimized: false, maximized: false }],
    updatedAt: now
  })
  return workspaceId
}
