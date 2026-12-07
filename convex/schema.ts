import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'

export const runStatus = v.union(
  v.literal('queued'),
  v.literal('running'),
  v.literal('waiting'),
  v.literal('paused'),
  v.literal('completed'),
  v.literal('failed'),
  v.literal('cancelled'),
  v.literal('interrupted')
)

export const missionStatus = v.union(
  v.literal('draft'),
  v.literal('active'),
  v.literal('needs_input'),
  v.literal('review'),
  v.literal('completed'),
  v.literal('archived')
)

export const missionSchedule = v.object({
  // Standard 5-field cron spec, read in `tz` (an IANA time zone such as "Europe/London").
  cronspec: v.string(),
  tz: v.string(),
  // How the UI describes it, e.g. "Every Monday at 09:00".
  label: v.string(),
  agentConfigId: v.id('agentConfigs'),
  // The job registered with the crons component.
  cronId: v.string(),
  lastRunAt: v.optional(v.number()),
  // What happened on the last tick when it didn't start a run, e.g. the previous copy was still open.
  lastSkipped: v.optional(v.string())
})

export const taskStatus = v.union(
  v.literal('todo'),
  v.literal('in_progress'),
  v.literal('blocked'),
  v.literal('done')
)

export const eventKind = v.union(
  v.literal('status'),
  v.literal('message'),
  v.literal('tool_call'),
  v.literal('tool_result'),
  v.literal('question'),
  v.literal('approval'),
  v.literal('decision'),
  v.literal('instruction'),
  v.literal('report'),
  v.literal('error')
)

// What an agent is for. Drives where its report goes and who it hands off to.
export const agentRole = v.union(v.literal('planner'), v.literal('implementer'), v.literal('reviewer'))

export const inboxKind = v.union(v.literal('question'), v.literal('approval'), v.literal('plan'))

export const inboxStatus = v.union(
  v.literal('pending'),
  v.literal('answered'),
  v.literal('approved'),
  v.literal('rejected'),
  v.literal('cancelled')
)

export const projectCheck = v.object({
  name: v.string(),
  command: v.string(),
  // Ask in the Inbox before every run: the agent's code executes on the operator's machine.
  askFirst: v.boolean()
})

export const windowState = v.object({
  id: v.string(),
  app: v.string(),
  title: v.string(),
  props: v.optional(v.record(v.string(), v.string())),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  z: v.number(),
  minimized: v.boolean(),
  maximized: v.boolean()
})

export default defineSchema({
  // A local worker process connected to this deployment (one per machine/project dir).
  workers: defineTable({
    name: v.string(),
    hostname: v.string(),
    projectPath: v.string(),
    lastSeenAt: v.number(),
    version: v.string()
  }).index('by_projectPath', ['projectPath']),

  workspaces: defineTable({
    name: v.string(),
    sandboxId: v.id('sandboxes'),
    terminalSessionId: v.id('sessions'),
    workerId: v.optional(v.id('workers')),
    projectPath: v.optional(v.string()),
    importStatus: v.union(
      v.literal('none'),
      v.literal('requested'),
      v.literal('importing'),
      v.literal('ready'),
      v.literal('error')
    ),
    importedFiles: v.optional(v.number()),
    importError: v.optional(v.string()),
    applyStatus: v.optional(v.union(v.literal('requested'), v.literal('applying'), v.literal('done'), v.literal('error'))),
    applyMessage: v.optional(v.string()),
    // The sample workspace on a demo deployment; it can't be deleted.
    demo: v.optional(v.boolean()),
    // Commands agents may run (by name) on the worker's machine against their sandbox changes.
    checks: v.optional(v.array(projectCheck))
  }).index('by_workerId', ['workerId']),

  // ---- Sandbox (just-bash virtual filesystem backed by Convex storage) ----
  sandboxes: defineTable({
    name: v.string()
  }),

  sessions: defineTable({
    sandboxId: v.id('sandboxes'),
    cwd: v.string(),
    label: v.optional(v.string())
  }).index('bySandboxId', ['sandboxId']),

  files: defineTable({
    sandboxId: v.id('sandboxes'),
    path: v.string(),
    storageId: v.id('_storage'),
    sha: v.string(),
    size: v.number()
  })
    .index('bySandboxIdAndPath', ['sandboxId', 'path']),

  // Snapshot of the project as imported (or last applied). Changes are computed against it.
  baseline: defineTable({
    sandboxId: v.id('sandboxes'),
    path: v.string(),
    storageId: v.id('_storage'),
    sha: v.string(),
    size: v.number()
  }).index('bySandboxIdAndPath', ['sandboxId', 'path']),

  // ---- Agents & missions ----
  agentConfigs: defineTable({
    workspaceId: v.id('workspaces'),
    name: v.string(),
    description: v.string(),
    icon: v.string(),
    model: v.string(),
    systemPrompt: v.string(),
    // Tool names (e.g. "bash", "write_file") that need approval in the Inbox before they run.
    approvalTools: v.array(v.string()),
    maxTurns: v.number(),
    role: v.optional(agentRole)
  }).index('by_workspaceId', ['workspaceId']),

  missions: defineTable({
    workspaceId: v.id('workspaces'),
    title: v.string(),
    objective: v.string(),
    instructions: v.string(),
    completionCriteria: v.string(),
    status: missionStatus,
    report: v.optional(v.string()),
    // Findings from a reviewer agent, kept apart from the completion report.
    review: v.optional(v.string()),
    // Planner → Implementer → Reviewer: each report launches the next agent.
    autoHandoff: v.optional(v.boolean()),
    // Recurring missions: on each tick a copy of this mission is created and `agentConfigId` launched on it.
    schedule: v.optional(missionSchedule),
    // Set on those copies: the recurring mission they came from.
    recurringFrom: v.optional(v.id('missions')),
    updatedAt: v.number()
  }).index('by_workspaceId', ['workspaceId'])
    .index('by_recurringFrom', ['recurringFrom']),

  tasks: defineTable({
    missionId: v.id('missions'),
    title: v.string(),
    detail: v.optional(v.string()),
    status: taskStatus,
    dependsOn: v.array(v.id('tasks')),
    order: v.number()
  }).index('by_missionId_and_order', ['missionId', 'order']),

  agentRuns: defineTable({
    workspaceId: v.id('workspaces'),
    missionId: v.id('missions'),
    agentConfigId: v.id('agentConfigs'),
    agentName: v.string(),
    sessionId: v.id('sessions'),
    status: runStatus,
    control: v.optional(v.union(v.literal('pause'), v.literal('cancel'))),
    workerId: v.optional(v.id('workers')),
    claudeSessionId: v.optional(v.string()),
    currentTask: v.optional(v.string()),
    summary: v.optional(v.string()),
    report: v.optional(v.string()),
    error: v.optional(v.string()),
    costUsd: v.optional(v.number()),
    turns: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    updatedAt: v.number(),
    // When the watchdog last said this queued run is still waiting for a worker. Cleared when a worker claims it.
    nudgedAt: v.optional(v.number())
  })
    .index('by_workspaceId_and_status', ['workspaceId', 'status'])
    .index('by_missionId', ['missionId'])
    .index('by_status', ['status'])
    .index('by_status_and_nudgedAt', ['status', 'nudgedAt'])
    .index('by_workerId_and_status', ['workerId', 'status']),

  // Instructions sent to an agent while it runs (or to resume it).
  runInstructions: defineTable({
    runId: v.id('agentRuns'),
    text: v.string(),
    delivered: v.boolean()
  }).index('by_runId_and_delivered', ['runId', 'delivered']),

  events: defineTable({
    workspaceId: v.id('workspaces'),
    missionId: v.optional(v.id('missions')),
    runId: v.optional(v.id('agentRuns')),
    kind: eventKind,
    title: v.string(),
    body: v.optional(v.string()),
    toolName: v.optional(v.string()),
    at: v.number()
  })
    .index('by_workspaceId_and_at', ['workspaceId', 'at'])
    .index('by_runId_and_at', ['runId', 'at'])
    .index('by_missionId_and_at', ['missionId', 'at']),

  inboxItems: defineTable({
    workspaceId: v.id('workspaces'),
    missionId: v.id('missions'),
    runId: v.id('agentRuns'),
    kind: inboxKind,
    title: v.string(),
    body: v.string(),
    options: v.optional(v.array(v.string())),
    toolName: v.optional(v.string()),
    toolInput: v.optional(v.string()),
    planTasks: v.optional(v.array(v.object({ title: v.string(), detail: v.optional(v.string()) }))),
    status: inboxStatus,
    response: v.optional(v.string()),
    respondedAt: v.optional(v.number()),
    // When the watchdog sent a reminder that this is still waiting for an answer.
    nudgedAt: v.optional(v.number())
  })
    .index('by_workspaceId_and_status', ['workspaceId', 'status'])
    .index('by_runId_and_status', ['runId', 'status'])
    .index('by_status_and_nudgedAt', ['status', 'nudgedAt']),

  notifications: defineTable({
    workspaceId: v.id('workspaces'),
    kind: v.union(v.literal('question'), v.literal('approval'), v.literal('completed'), v.literal('failed'), v.literal('info')),
    title: v.string(),
    body: v.string(),
    read: v.boolean(),
    inboxItemId: v.optional(v.id('inboxItems')),
    runId: v.optional(v.id('agentRuns')),
    missionId: v.optional(v.id('missions'))
  }).index('by_workspaceId_and_read', ['workspaceId', 'read']),

  layouts: defineTable({
    workspaceId: v.id('workspaces'),
    windows: v.array(windowState),
    updatedAt: v.number()
  }).index('by_workspaceId', ['workspaceId'])
})
