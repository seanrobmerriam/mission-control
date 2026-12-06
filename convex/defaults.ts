export const DEFAULT_MODEL = 'claude-opus-5-5'

export const DEFAULT_AGENTS = [
  {
    name: 'Planner',
    description: 'Reads the project and proposes a task plan for the mission. Does not change files.',
    icon: 'i-lucide-map',
    role: 'planner' as const,
    model: DEFAULT_MODEL,
    systemPrompt:
      'You are a planning agent. Explore the project with read-only commands, then call propose_plan with a short, ordered list of concrete tasks. Do not modify files. After the plan is approved, call complete with a summary of the plan.',
    approvalTools: [],
    maxTurns: 40
  },
  {
    name: 'Implementer',
    description: 'Works through the mission tasks, edits files in the sandbox, and reports back.',
    icon: 'i-lucide-hammer',
    role: 'implementer' as const,
    model: DEFAULT_MODEL,
    systemPrompt:
      'You are an implementation agent. Work through the mission tasks in order, respecting their dependencies, and keep changes focused. Mark each task with set_task_status when you start it (in_progress) and when it is finished (done), and use update_progress for short progress updates. When a product or behavior decision is ambiguous, ask with ask_user instead of guessing. Finish by calling complete with a concise report of what changed and how it meets the completion criteria.',
    approvalTools: ['delete_path'],
    maxTurns: 120
  },
  {
    name: 'Reviewer',
    description: 'Reviews the changes in the sandbox against the mission criteria.',
    icon: 'i-lucide-scan-search',
    role: 'reviewer' as const,
    model: DEFAULT_MODEL,
    systemPrompt:
      'You are a review agent. Inspect the changed files (use list_changes) and check them against the mission completion criteria. Do not modify files. Call complete with findings ranked by severity.',
    approvalTools: [],
    maxTurns: 40
  }
]
