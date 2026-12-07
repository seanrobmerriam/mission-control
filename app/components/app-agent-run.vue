<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'
import { RUN_STATUS, WORKER_ONLINE_MS, formatCost, timeAgo } from '~/utils/format'

const props = defineProps<{ windowId: string, runId: string, tab?: string }>()
const desktop = useDesktop()
const { workspace } = useWorkspace()
const now = useNow()
const runId = computed(() => props.runId as Id<'agentRuns'>)

const { data } = useConvexQuery(api.agents.getRun, () => ({ runId: runId.value }))
const { data: events } = useConvexQuery(api.events.list, () => ({ runId: runId.value, limit: 500 }))
const { data: changes } = useConvexQuery(api.file.changes, () => ({ sandboxId: workspace.value?.sandboxId }))
const control = useConvexMutation(api.agents.control)
const sendInstruction = useConvexMutation(api.agents.sendInstruction)
const { demo } = useDemo()

const run = computed(() => data.value?.run)
const status = computed(() => (run.value ? RUN_STATUS[run.value.status] : undefined))
const live = computed(() => run.value && ['queued', 'running', 'waiting'].includes(run.value.status))
const workerOnline = computed(() => !!data.value?.worker && now.value - data.value.worker.lastSeenAt < WORKER_ONLINE_MS)

const tab = computed({
  get: () => props.tab ?? 'activity',
  set: v => desktop.setProps(props.windowId, { tab: v })
})

// Files this run touched, taken from its observable tool calls.
const touched = computed(() => {
  const paths = new Set<string>()
  for (const e of events.value ?? []) {
    if (e.toolName === 'write_file' || e.toolName === 'delete_path') paths.add(e.title.replace(/^(Write|Delete) /, ''))
  }
  return paths
})

const instruction = ref('')
async function send() {
  if (!instruction.value.trim()) return
  await sendInstruction.mutate({ runId: runId.value, text: instruction.value.trim() })
  instruction.value = ''
}

watch(() => data.value, (d) => {
  if (d) desktop.setTitle(props.windowId, `${d.run.agentName} — ${d.mission?.title ?? ''}`)
})
</script>

<template>
  <div
    v-if="!data"
    class="grid h-full place-items-center text-sm text-muted"
  >
    <UIcon
      name="i-lucide-loader-circle"
      class="size-5 animate-spin"
    />
  </div>
  <div
    v-else-if="run"
    class="flex h-full flex-col"
  >
    <!-- Header: objective & execution status -->
    <header class="space-y-3 border-b border-default p-4">
      <div class="flex items-start gap-3">
        <div class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10">
          <UIcon
            :name="data.config?.icon ?? 'i-lucide-bot'"
            class="size-5"
          />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-semibold text-highlighted">
              {{ run.agentName }}
            </h2>
            <UBadge
              :color="status?.color"
              :icon="status?.icon"
              variant="subtle"
              :ui="{ leadingIcon: run.status === 'running' ? 'animate-spin' : '' }"
            >
              {{ status?.label }}
            </UBadge>
            <span class="text-xs text-dimmed">{{ data.config?.model }} · {{ run.turns ?? 0 }} turns · {{ formatCost(run.costUsd) }}</span>
          </div>
          <button
            class="mt-0.5 truncate text-sm text-muted hover:text-primary"
            @click="desktop.open('missions', { missionId: run.missionId })"
          >
            <UIcon
              name="i-lucide-target"
              class="mr-1 size-3.5 align-[-2px]"
            />{{ data.mission?.title }}
          </button>
        </div>
        <div class="flex shrink-0 gap-1">
          <UButton
            v-if="run.status === 'running' || run.status === 'waiting'"
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-pause"
            :loading="run.control === 'pause'"
            @click="control.mutate({ runId: run._id, action: 'pause' })"
          >
            Pause
          </UButton>
          <UButton
            v-if="!demo && ['paused', 'interrupted', 'failed', 'completed'].includes(run.status)"
            size="sm"
            icon="i-lucide-play"
            @click="control.mutate({ runId: run._id, action: 'resume' })"
          >
            Resume
          </UButton>
          <UButton
            v-if="live || run.status === 'paused'"
            size="sm"
            color="error"
            variant="soft"
            icon="i-lucide-square"
            :loading="run.control === 'cancel'"
            @click="control.mutate({ runId: run._id, action: 'cancel' })"
          >
            Cancel
          </UButton>
        </div>
      </div>

      <div class="rounded-lg bg-muted px-3 py-2 text-sm">
        <p class="text-xs text-muted">
          {{ run.currentTask ? 'Current task' : 'Objective' }}
        </p>
        <p class="font-medium">
          {{ run.currentTask ?? data.mission?.objective }}
        </p>
        <p
          v-if="run.summary"
          class="mt-1 text-toned"
        >
          {{ run.summary }}
        </p>
      </div>

      <p
        v-if="run.status === 'queued' && !workerOnline"
        class="flex items-center gap-2 text-xs text-warning"
      >
        <UIcon name="i-lucide-unplug" />
        Waiting for a worker. Start one with <code class="font-mono">pnpm worker --dir …</code> and connect it in Settings.
      </p>
      <p
        v-if="run.error"
        class="text-xs text-error"
      >
        {{ run.error }}
      </p>
    </header>

    <!-- Waiting on you -->
    <div
      v-if="data.pending.length"
      class="max-h-[45%] space-y-2 overflow-y-auto border-b border-default bg-warning/5 p-3"
    >
      <InboxItemCard
        v-for="item in data.pending"
        :key="item._id"
        :item="item"
        compact
      />
    </div>

    <div class="border-b border-default px-3 pt-1">
      <UTabs
        v-model="tab"
        :items="[
          { label: 'Activity', value: 'activity', icon: 'i-lucide-list' },
          { label: `Files (${changes?.length ?? 0})`, value: 'files', icon: 'i-lucide-files' },
          { label: 'Report', value: 'report', icon: 'i-lucide-file-check', disabled: !run.report }
        ]"
        variant="link"
        :content="false"
        size="sm"
      />
    </div>

    <div class="min-h-0 flex-1">
      <EventList
        v-if="tab === 'activity'"
        :events="events ?? []"
        follow
      />
      <div
        v-else-if="tab === 'files'"
        class="h-full overflow-y-auto p-2"
      >
        <p
          v-if="!changes?.length"
          class="py-8 text-center text-sm text-muted"
        >
          No changes in the sandbox yet.
        </p>
        <button
          v-for="c in changes"
          :key="c.path"
          class="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-elevated"
          @click="desktop.open('files', { tab: 'changes', path: c.path })"
        >
          <UBadge
            :color="c.change === 'added' ? 'success' : c.change === 'deleted' ? 'error' : 'warning'"
            variant="subtle"
            size="xs"
            class="w-16 justify-center"
          >
            {{ c.change }}
          </UBadge>
          <span class="truncate font-mono text-xs">{{ c.path.replace(/^\/project\//, '') }}</span>
          <UBadge
            v-if="touched.has(c.path) || touched.has(c.path.replace(/^\/project\//, ''))"
            size="xs"
            variant="outline"
            color="primary"
            class="ml-auto"
          >
            this agent
          </UBadge>
        </button>
      </div>
      <div
        v-else
        class="h-full overflow-y-auto p-4"
      >
        <p class="prose-pre text-sm">
          {{ run.report }}
        </p>
      </div>
    </div>

    <!-- Send instructions -->
    <footer
      v-if="demo"
      class="flex items-center gap-2 border-t border-default p-2 text-xs text-muted"
    >
      <UIcon name="i-lucide-flask-conical" />
      {{ DEMO_AGENTS_NOTE }}
    </footer>
    <footer
      v-else
      class="flex gap-2 border-t border-default p-2"
    >
      <UInput
        v-model="instruction"
        :placeholder="live ? 'Send an instruction to the running agent…' : 'Send an instruction (resumes the agent)…'"
        class="flex-1"
        icon="i-lucide-message-square"
        :disabled="run.status === 'cancelled'"
        @keydown.enter="send"
      />
      <UButton
        icon="i-lucide-send"
        :disabled="!instruction.trim() || run.status === 'cancelled'"
        :loading="sendInstruction.isPending.value"
        @click="send"
      >
        Send
      </UButton>
    </footer>
    <span class="sr-only">Updated {{ timeAgo(run.updatedAt, now) }}</span>
  </div>
</template>
