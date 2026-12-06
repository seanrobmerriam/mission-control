<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Doc, Id } from '~~/convex/_generated/dataModel'

const props = defineProps<{ windowId: string, missionId?: string, kind?: string }>()
const desktop = useDesktop()
const { workspaceId } = useWorkspace()

const { data: missions } = useConvexQuery(api.missions.list, () => ({ workspaceId: workspaceId.value }))
const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: workspaceId.value }))
const { data: events } = useConvexQuery(api.events.list, () => ({
  workspaceId: workspaceId.value,
  missionId: (props.missionId || undefined) as Id<'missions'> | undefined,
  limit: 800
}))

const KINDS = [
  { label: 'All events', value: 'all' },
  { label: 'Tool calls', value: 'tool_call' },
  { label: 'Messages', value: 'message' },
  { label: 'Questions & approvals', value: 'question,approval' },
  { label: 'Decisions', value: 'decision,instruction' },
  { label: 'Reports & outcomes', value: 'report,status,error' }
]

const missionFilter = computed({
  get: () => props.missionId || 'all',
  set: v => desktop.setProps(props.windowId, { missionId: v === 'all' ? '' : v })
})
const kindFilter = computed({
  get: () => props.kind || 'all',
  set: v => desktop.setProps(props.windowId, { kind: v === 'all' ? '' : v })
})
const query = ref('')

const filtered = computed(() => {
  const kinds = props.kind ? props.kind.split(',') : null
  const q = query.value.toLowerCase()
  return (events.value ?? []).filter(e =>
    (!kinds || kinds.includes(e.kind) || (kinds.includes('tool_call') && e.kind === 'tool_result'))
    && (!q || e.title.toLowerCase().includes(q) || e.body?.toLowerCase().includes(q))
  )
})

const runName = computed(() => new Map((runs.value ?? []).map(r => [r._id, r.agentName])))
const missionName = computed(() => new Map((missions.value ?? []).map(m => [m._id, m.title])))
function context(e: Doc<'events'>) {
  return [e.runId && runName.value.get(e.runId), !props.missionId && e.missionId && missionName.value.get(e.missionId)].filter(Boolean).join(' · ') || undefined
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex flex-wrap items-center gap-2 border-b border-default p-2">
      <USelect
        v-model="missionFilter"
        :items="[{ label: 'All missions', value: 'all' }, ...(missions ?? []).map(m => ({ label: m.title, value: m._id }))]"
        size="sm"
        class="w-52"
      />
      <USelect
        v-model="kindFilter"
        :items="KINDS"
        size="sm"
        class="w-48"
      />
      <UInput
        v-model="query"
        icon="i-lucide-search"
        size="sm"
        placeholder="Search"
        class="min-w-40 flex-1"
      />
      <span class="text-xs text-muted">{{ filtered.length }} events</span>
    </div>
    <div class="min-h-0 flex-1">
      <EventList
        :events="filtered"
        show-context
        :context-label="context"
        follow
      />
    </div>
  </div>
</template>
