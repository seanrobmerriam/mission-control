export function timeAgo(ts: number | undefined, now = Date.now()) {
  if (!ts) return ''
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return new Date(ts).toLocaleDateString()
}

export function clockTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function formatCost(usd: number | undefined) {
  if (!usd) return '$0.00'
  return usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`
}

export const WORKER_ONLINE_MS = 30_000

export type BadgeColor = 'primary' | 'secondary' | 'accent' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

export const RUN_STATUS: Record<string, { label: string, color: BadgeColor, icon: string }> = {
  queued: { label: 'Queued', color: 'neutral', icon: 'i-lucide-clock' },
  running: { label: 'Running', color: 'primary', icon: 'i-lucide-loader-circle' },
  waiting: { label: 'Needs you', color: 'warning', icon: 'i-lucide-message-circle-question' },
  paused: { label: 'Paused', color: 'neutral', icon: 'i-lucide-pause' },
  completed: { label: 'Finished', color: 'success', icon: 'i-lucide-check' },
  failed: { label: 'Failed', color: 'error', icon: 'i-lucide-x' },
  cancelled: { label: 'Cancelled', color: 'neutral', icon: 'i-lucide-ban' },
  interrupted: { label: 'Interrupted', color: 'warning', icon: 'i-lucide-unplug' }
}

export const MISSION_STATUS: Record<string, { label: string, color: BadgeColor }> = {
  draft: { label: 'Draft', color: 'neutral' },
  active: { label: 'Active', color: 'primary' },
  needs_input: { label: 'Needs input', color: 'warning' },
  review: { label: 'In review', color: 'accent' },
  completed: { label: 'Completed', color: 'success' },
  archived: { label: 'Archived', color: 'neutral' }
}

export const EVENT_ICON: Record<string, string> = {
  status: 'i-lucide-circle-dot',
  message: 'i-lucide-message-square',
  tool_call: 'i-lucide-wrench',
  tool_result: 'i-lucide-corner-down-right',
  question: 'i-lucide-message-circle-question',
  approval: 'i-lucide-shield-question',
  decision: 'i-lucide-gavel',
  instruction: 'i-lucide-send',
  report: 'i-lucide-file-check',
  error: 'i-lucide-triangle-alert'
}
