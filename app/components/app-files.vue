<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import { WORKER_ONLINE_MS, formatBytes } from '~/utils/format'

const props = defineProps<{ windowId: string, tab?: string, path?: string }>()
const desktop = useDesktop()
const { workspace } = useWorkspace()
const now = useNow()

const sandboxId = computed(() => workspace.value?.sandboxId)
const { data: files } = useConvexQuery(api.file.list, () => ({ sandboxId: sandboxId.value }))
const { data: changes } = useConvexQuery(api.file.changes, () => ({ sandboxId: sandboxId.value }))
const { data: worker } = useConvexQuery(api.workers.get, () => ({ workerId: workspace.value?.workerId }))
const requestApply = useConvexMutation(api.workspaces.requestApply)
const requestImport = useConvexMutation(api.workspaces.requestImport)

const tab = computed({
  get: () => props.tab ?? 'files',
  set: v => desktop.setProps(props.windowId, { tab: v })
})
const selected = computed(() => props.path)
const filter = ref('')

const display = (p: string) => p.replace(/^\/project\//, '')
const changeByPath = computed(() => new Map((changes.value ?? []).map(c => [c.path, c])))

const listed = computed(() => {
  const q = filter.value.toLowerCase()
  if (tab.value === 'changes') return (changes.value ?? []).filter(c => c.path.toLowerCase().includes(q)).map(c => ({ path: c.path, size: undefined as number | undefined }))
  return (files.value ?? []).filter(f => f.path.toLowerCase().includes(q)).map(f => ({ path: f.path, size: f.size as number | undefined }))
})

// Preview / diff of the selected file
const { data: current } = useConvexQuery(api.file.getByPath, () => ({ sandboxId: sandboxId.value, path: selected.value && !changeByPath.value.get(selected.value)?.change.startsWith('del') ? selected.value : undefined }))
const selectedChange = computed(() => (selected.value ? changeByPath.value.get(selected.value) : undefined))
const { text: afterText, loading: loadingAfter } = useFileText(() => selectedChange.value?.url ?? current.value?.url)
const { text: beforeText, loading: loadingBefore } = useFileText(() => selectedChange.value?.baseUrl)
const showDiff = computed(() => !!selectedChange.value)
const isBinary = computed(() => (afterText.value ?? '').includes('\u0000'))

function pick(path: string) {
  desktop.setProps(props.windowId, { path })
}

// The query keeps its last result when the workspace has no worker, so check it's this workspace's.
const workerOnline = computed(() => !!worker.value && worker.value._id === workspace.value?.workerId && now.value - worker.value.lastSeenAt < WORKER_ONLINE_MS)
const applyBusy = computed(() => workspace.value?.applyStatus === 'requested' || workspace.value?.applyStatus === 'applying')
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex items-center gap-2 border-b border-default px-3 py-1.5">
      <UTabs
        v-model="tab"
        :items="[{ label: `All files (${files?.length ?? 0})`, value: 'files' }, { label: `Changes (${changes?.length ?? 0})`, value: 'changes' }]"
        variant="link"
        :content="false"
        size="sm"
      />
      <span
        v-if="workspace?.importStatus === 'importing' || workspace?.importStatus === 'requested'"
        class="flex items-center gap-1 text-xs text-muted"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="animate-spin"
        /> Importing project…
      </span>
      <div class="ml-auto flex items-center gap-2">
        <span
          v-if="workspace?.applyMessage"
          class="text-xs"
          :class="workspace.applyStatus === 'error' ? 'text-error' : 'text-muted'"
        >{{ workspace.applyMessage }}</span>
        <UButton
          v-if="workspace?.workerId"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-refresh-cw"
          :disabled="!workerOnline"
          title="Re-import project from disk"
          @click="requestImport.mutate({ workspaceId: workspace!._id })"
        />
        <UButton
          size="xs"
          icon="i-lucide-hard-drive-download"
          :disabled="!changes?.length || !workerOnline"
          :loading="applyBusy"
          :title="workerOnline ? 'Write these changes to the project directory' : 'Worker offline'"
          @click="requestApply.mutate({ workspaceId: workspace!._id })"
        >
          Apply {{ changes?.length ?? 0 }} to project
        </UButton>
      </div>
    </div>

    <div class="flex min-h-0 flex-1">
      <aside class="flex w-72 shrink-0 flex-col border-r border-default">
        <div class="p-2">
          <UInput
            v-model="filter"
            icon="i-lucide-search"
            size="sm"
            placeholder="Filter paths"
            class="w-full"
          />
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto pb-2">
          <p
            v-if="!listed.length"
            class="px-3 py-6 text-center text-sm text-muted"
          >
            {{ tab === 'changes' ? 'No changes yet.' : workspace?.workerId ? 'No files.' : 'Connect a project directory in Settings.' }}
          </p>
          <button
            v-for="f in listed"
            :key="f.path"
            class="flex w-full items-center gap-2 px-3 py-1 text-left"
            :class="f.path === selected ? 'bg-primary/15 text-highlighted' : 'hover:bg-elevated'"
            @click="pick(f.path)"
            @dblclick="desktop.open('editor', { path: f.path }, f.path.split('/').pop())"
          >
            <span
              class="size-1.5 shrink-0 rounded-full"
              :class="{
                'bg-success': changeByPath.get(f.path)?.change === 'added',
                'bg-warning': changeByPath.get(f.path)?.change === 'modified',
                'bg-error': changeByPath.get(f.path)?.change === 'deleted',
                'bg-transparent': !changeByPath.get(f.path)
              }"
            />
            <span class="truncate font-mono text-xs">{{ display(f.path) }}</span>
            <span
              v-if="f.size !== undefined"
              class="ml-auto shrink-0 text-[10px] text-dimmed"
            >{{ formatBytes(f.size) }}</span>
          </button>
        </div>
      </aside>

      <section class="flex min-w-0 flex-1 flex-col">
        <div
          v-if="!selected"
          class="grid flex-1 place-items-center text-sm text-muted"
        >
          Select a file to preview{{ tab === 'changes' ? ' its diff' : '' }}.
        </div>
        <template v-else>
          <div class="flex items-center gap-2 border-b border-default px-3 py-1.5">
            <span class="truncate font-mono text-xs">{{ display(selected) }}</span>
            <UBadge
              v-if="selectedChange"
              size="xs"
              variant="subtle"
              :color="selectedChange.change === 'added' ? 'success' : selectedChange.change === 'deleted' ? 'error' : 'warning'"
            >
              {{ selectedChange.change }}
            </UBadge>
            <UButton
              v-if="selectedChange?.change !== 'deleted'"
              class="ml-auto"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-pen"
              @click="desktop.open('editor', { path: selected }, selected.split('/').pop())"
            >
              Open in editor
            </UButton>
          </div>
          <div class="min-h-0 flex-1 overflow-auto">
            <div
              v-if="loadingAfter || loadingBefore"
              class="p-4 text-sm text-muted"
            >
              Loading…
            </div>
            <p
              v-else-if="isBinary"
              class="p-4 text-sm text-muted"
            >
              Binary file — no preview.
            </p>
            <DiffView
              v-else-if="showDiff"
              :before="beforeText ?? ''"
              :after="selectedChange?.change === 'deleted' ? '' : afterText ?? ''"
              class="py-2"
            />
            <pre
              v-else
              class="p-3 font-mono text-xs leading-5 whitespace-pre-wrap"
            >{{ afterText }}</pre>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>
