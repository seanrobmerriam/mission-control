import type { Component } from 'vue'

export type AppId
  = | 'missions'
    | 'agents'
    | 'agent-run'
    | 'files'
    | 'terminal'
    | 'inbox'
    | 'activity'
    | 'settings'
    | 'editor'
    | 'applications'
    | 'app-store'

export interface AppDefinition {
  id: AppId
  title: string
  icon: string
  inDock: boolean
  size: { w: number, h: number }
  /** Apps that can be opened several times, one window per distinct props. */
  multi?: boolean
  /** Opened from something else (a run, a file), never on its own. */
  needsContext?: boolean
  description: string
  component: Component
}

export const APPS: Record<AppId, AppDefinition> = {
  'missions': { id: 'missions', description: 'Plan missions, tasks and review results', title: 'Mission Control', icon: 'i-lucide-target', inDock: true, size: { w: 980, h: 620 }, component: defineAsyncComponent(() => import('~/components/app-mission-control.vue')) },
  'agents': { id: 'agents', description: 'Launch agents and manage their configurations', title: 'Agents', icon: 'i-lucide-bot', inDock: true, size: { w: 860, h: 560 }, component: defineAsyncComponent(() => import('~/components/app-agents.vue')) },
  'agent-run': { id: 'agent-run', description: 'One running agent', title: 'Agent', icon: 'i-lucide-bot-message-square', inDock: false, needsContext: true, multi: true, size: { w: 760, h: 640 }, component: defineAsyncComponent(() => import('~/components/app-agent-run.vue')) },
  'files': { id: 'files', description: 'Browse the sandbox and review changes', title: 'Files', icon: 'i-lucide-folder-tree', inDock: true, size: { w: 940, h: 600 }, component: defineAsyncComponent(() => import('~/components/app-files.vue')) },
  'terminal': { id: 'terminal', description: 'A shell in the project sandbox', title: 'Terminal', icon: 'i-lucide-square-terminal', inDock: true, multi: true, size: { w: 780, h: 480 }, component: defineAsyncComponent(() => import('~/components/app-terminal.vue')) },
  'inbox': { id: 'inbox', description: 'Questions and approvals waiting on you', title: 'Inbox', icon: 'i-lucide-inbox', inDock: true, size: { w: 860, h: 580 }, component: defineAsyncComponent(() => import('~/components/app-inbox.vue')) },
  'activity': { id: 'activity', description: 'Everything agents have done', title: 'Activity', icon: 'i-lucide-activity', inDock: true, size: { w: 820, h: 600 }, component: defineAsyncComponent(() => import('~/components/app-activity.vue')) },
  'settings': { id: 'settings', description: 'Workspace, worker and project connection', title: 'Settings', icon: 'i-lucide-settings', inDock: false, size: { w: 680, h: 560 }, component: defineAsyncComponent(() => import('~/components/app-settings.vue')) },
  'editor': { id: 'editor', description: 'View and edit one file', title: 'Editor', icon: 'i-lucide-file-code', inDock: false, needsContext: true, multi: true, size: { w: 820, h: 600 }, component: defineAsyncComponent(() => import('~/components/app-editor.vue')) },
  'applications': { id: 'applications', description: 'Every app on this desktop', title: 'Applications', icon: 'i-lucide-layout-grid', inDock: true, size: { w: 720, h: 460 }, component: defineAsyncComponent(() => import('~/components/app-applications.vue')) },
  'app-store': { id: 'app-store', description: 'Browse apps planned for Mission Control', title: 'App Store', icon: 'i-lucide-store', inDock: false, size: { w: 960, h: 620 }, component: defineAsyncComponent(() => import('~/components/app-app-store.vue')) }
}

export const DOCK_APPS: AppId[] = ['missions', 'agents', 'files', 'terminal', 'inbox', 'activity']

/** Apps that can be opened by themselves, as listed in the Applications folder. */
export const LAUNCHABLE_APPS = (Object.keys(APPS) as AppId[]).filter(id => !APPS[id].needsContext && id !== 'applications')
