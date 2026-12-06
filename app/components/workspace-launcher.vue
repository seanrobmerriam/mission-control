<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem } from '@nuxt/ui'
import { api } from '~~/convex/_generated/api'
import { APPS, LAUNCHABLE_APPS } from '~/utils/apps'

const open = defineModel<boolean>('open', { default: false })
const { workspaceId, workspaces, select } = useWorkspace()
const desktop = useDesktop()
const tour = useGuidedTour()
const { demo } = useDemo()
const colorMode = useColorMode()
const searchTerm = ref('')

const { data: missions } = useConvexQuery(api.missions.list, () => ({ workspaceId: open.value ? workspaceId.value : undefined }))
const { data: configs } = useConvexQuery(api.agents.listConfigs, () => ({ workspaceId: open.value ? workspaceId.value : undefined }))
const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: open.value ? workspaceId.value : undefined }))
const { workspace } = useWorkspace()
const { data: files } = useConvexQuery(api.file.list, () => ({ sandboxId: open.value ? workspace.value?.sandboxId : undefined }))
const launch = useConvexMutation(api.agents.launch)

function done() {
  open.value = false
  searchTerm.value = ''
}

/** Run an action, then close the launcher. */
function act(fn: () => unknown) {
  return async () => {
    await fn()
    done()
  }
}

const groups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => {
  const activeMissions = (missions.value ?? []).filter(m => m.status !== 'completed')
  return [
    {
      id: 'actions',
      label: 'Actions',
      items: [
        { label: 'Create mission…', icon: 'i-lucide-plus', onSelect: act(() => desktop.open('missions', { new: '1' })) },
        { label: 'New terminal', icon: 'i-lucide-square-terminal', onSelect: act(() => desktop.open('terminal', { n: String(Date.now()) })) },
        { label: 'Take the tour', icon: 'i-lucide-circle-help', onSelect: act(() => tour.start()) },
        colorMode.value === 'dark'
          ? { label: 'Switch to light mode', icon: 'i-lucide-sun', onSelect: act(() => (colorMode.preference = 'light')) }
          : { label: 'Switch to dark mode', icon: 'i-lucide-moon', onSelect: act(() => (colorMode.preference = 'dark')) }
      ]
    },
    {
      id: 'launch',
      label: 'Launch agent',
      items: demo.value
        ? []
        : activeMissions.flatMap(m => (configs.value ?? []).map(c => ({
            label: `${c.name} → ${m.title}`,
            icon: c.icon,
            onSelect: act(async () => {
              const runId = await launch.mutate({ missionId: m._id, agentConfigId: c._id })
              desktop.open('agent-run', { runId })
            })
          })))
    },
    {
      id: 'apps',
      label: 'Apps',
      items: [...LAUNCHABLE_APPS, 'applications' as const].map(id => ({
        label: APPS[id].title,
        icon: APPS[id].icon,
        onSelect: act(() => desktop.open(id))
      }))
    },
    {
      id: 'missions',
      label: 'Missions',
      items: (missions.value ?? []).map(m => ({
        label: m.title,
        suffix: m.status,
        icon: 'i-lucide-target',
        onSelect: act(() => desktop.open('missions', { missionId: m._id }))
      }))
    },
    {
      id: 'runs',
      label: 'Agent runs',
      items: (runs.value ?? []).slice(0, 30).map(r => ({
        label: `${r.agentName} · ${r.missionTitle}`,
        suffix: r.status,
        icon: 'i-lucide-bot',
        onSelect: act(() => desktop.open('agent-run', { runId: r._id }))
      }))
    },
    {
      id: 'files',
      label: 'Artifacts & files',
      ignoreFilter: false,
      items: searchTerm.value.length < 2
        ? []
        : (files.value ?? []).filter(f => f.path.toLowerCase().includes(searchTerm.value.toLowerCase())).slice(0, 30).map(f => ({
            label: f.path.replace(/^\/project\//, ''),
            icon: 'i-lucide-file',
            onSelect: act(() => desktop.open('editor', { path: f.path }, f.path.split('/').pop()))
          }))
    },
    {
      id: 'workspaces',
      label: 'Switch workspace',
      items: (workspaces.value ?? []).filter(w => w._id !== workspaceId.value).map(w => ({
        label: w.name,
        icon: 'i-lucide-monitor',
        onSelect: act(() => select(w._id))
      }))
    }
  ]
})
</script>

<template>
  <UModal
    v-model:open="open"
    :ui="{ content: 'max-w-2xl' }"
  >
    <template #content>
      <UCommandPalette
        v-model:search-term="searchTerm"
        :groups="groups"
        placeholder="Launch an agent, create a mission, find a file, switch workspace…"
        class="h-[28rem]"
        close
        @update:open="open = $event"
      />
    </template>
  </UModal>
</template>
