/**
 * Apps planned for Mission Control. None of these are built yet: the App Store
 * lists them so they can be picked up and made one at a time.
 */
export type StoreCategory = 'Agents' | 'Code' | 'Planning' | 'Insight' | 'Utilities'

export interface StoreApp {
  id: string
  title: string
  icon: string
  category: StoreCategory
  tagline: string
  description: string
  features: string[]
}

export const STORE_CATEGORIES: StoreCategory[] = ['Agents', 'Code', 'Planning', 'Insight', 'Utilities']

export const STORE_APPS: StoreApp[] = [
  { id: 'prompt-library', title: 'Prompt Library', icon: 'i-lucide-library', category: 'Agents', tagline: 'Reusable prompts for every agent', description: 'Save, version and share the prompts you hand to agents, then start a mission from any of them.', features: ['Folders and tags', 'Variables filled in at launch', 'Version history'] },
  { id: 'agent-builder', title: 'Agent Builder', icon: 'i-lucide-wand-sparkles', category: 'Agents', tagline: 'Design agents without editing config', description: 'Pick tools, permissions and a system prompt for a new agent, and test it against a sample task before saving.', features: ['Tool and permission picker', 'Dry-run against a sample task', 'Export as config'] },
  { id: 'skills', title: 'Skills', icon: 'i-lucide-puzzle', category: 'Agents', tagline: 'Install skills your agents can use', description: 'Browse, install and update the skills available to agents in this workspace.', features: ['Per-workspace skill sets', 'Update notices', 'Skill usage stats'] },
  { id: 'scheduler', title: 'Scheduler', icon: 'i-lucide-calendar-clock', category: 'Agents', tagline: 'Run missions on a schedule', description: 'Repeat a mission every night, every Monday, or once at a set time, and get its results in the Inbox.', features: ['Cron or plain-language times', 'Run history', 'Pause and resume'] },
  { id: 'git', title: 'Git', icon: 'i-lucide-git-branch', category: 'Code', tagline: 'Branches, commits and history', description: 'See the project\'s branches and history, commit reviewed changes, and compare what agents changed against main.', features: ['Commit graph', 'Stage and commit', 'Branch per mission'] },
  { id: 'pull-requests', title: 'Pull Requests', icon: 'i-lucide-git-pull-request', category: 'Code', tagline: 'Open and review PRs from missions', description: 'Turn a finished mission into a pull request and follow its checks and review comments.', features: ['One-click PR from a mission', 'CI status', 'Send comments back to an agent'] },
  { id: 'test-runner', title: 'Test Runner', icon: 'i-lucide-flask-conical', category: 'Code', tagline: 'Run and watch the test suite', description: 'Run the project\'s tests in the sandbox, see failures inline, and hand a failing test to an agent.', features: ['Watch mode', 'Failure diffs', 'Fix with an agent'] },
  { id: 'code-search', title: 'Code Search', icon: 'i-lucide-file-search', category: 'Code', tagline: 'Search the whole sandbox', description: 'Fast text and symbol search across every file in the workspace, with results that open in the Editor.', features: ['Regex and symbol search', 'Filter by path', 'Open in Editor'] },
  { id: 'kanban', title: 'Board', icon: 'i-lucide-square-kanban', category: 'Planning', tagline: 'Missions as a kanban board', description: 'Drag missions and tasks between columns, and assign them to agents straight from the board.', features: ['Custom columns', 'Drag to assign', 'Swimlanes per agent'] },
  { id: 'notes', title: 'Notes', icon: 'i-lucide-notebook-pen', category: 'Planning', tagline: 'Markdown notes for the workspace', description: 'Keep specs, decisions and scratch notes next to your missions, and attach them as context for agents.', features: ['Markdown editor', 'Attach to a mission', 'Backlinks'] },
  { id: 'roadmap', title: 'Roadmap', icon: 'i-lucide-milestone', category: 'Planning', tagline: 'Plan missions over time', description: 'Lay out upcoming missions on a timeline and see what depends on what.', features: ['Timeline view', 'Dependencies', 'Milestones'] },
  { id: 'usage', title: 'Usage', icon: 'i-lucide-gauge', category: 'Insight', tagline: 'Tokens and time per mission', description: 'See how much each mission and agent used, and where the time went.', features: ['Per-mission usage', 'Daily trends', 'Slowest steps'] },
  { id: 'reports', title: 'Reports', icon: 'i-lucide-file-chart-column', category: 'Insight', tagline: 'Weekly summaries of agent work', description: 'A generated digest of what agents finished, what is waiting on you, and what failed.', features: ['Weekly digest', 'Share as a page', 'Export to Markdown'] },
  { id: 'logs', title: 'Logs', icon: 'i-lucide-scroll-text', category: 'Insight', tagline: 'Raw worker and agent logs', description: 'Stream the local worker\'s logs and each agent\'s tool calls, with filters.', features: ['Live tail', 'Filter by agent or level', 'Copy as text'] },
  { id: 'secrets', title: 'Secrets', icon: 'i-lucide-key-round', category: 'Utilities', tagline: 'Environment variables for the sandbox', description: 'Manage the environment variables agents can read in the sandbox, without putting them in files.', features: ['Per-workspace variables', 'Masked values', 'Access log'] },
  { id: 'snapshots', title: 'Snapshots', icon: 'i-lucide-history', category: 'Utilities', tagline: 'Save and restore the sandbox', description: 'Take a snapshot of the sandbox before a risky mission and roll back if it goes wrong.', features: ['Manual and automatic snapshots', 'Compare two snapshots', 'One-click restore'] },
  { id: 'browser', title: 'Browser', icon: 'i-lucide-globe', category: 'Utilities', tagline: 'Preview the app agents are building', description: 'Open the project\'s dev server inside the desktop and let agents take screenshots of it.', features: ['Dev server preview', 'Agent screenshots', 'Device sizes'] },
  { id: 'clipboard', title: 'Clipboard', icon: 'i-lucide-clipboard-list', category: 'Utilities', tagline: 'History of everything you copied', description: 'Keep snippets, paths and outputs you copy around the desktop, and paste them into prompts.', features: ['Searchable history', 'Pin snippets', 'Paste into prompts'] }
]
