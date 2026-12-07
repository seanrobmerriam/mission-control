<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { api } from '~~/convex/_generated/api'
import { WORKER_ONLINE_MS, formatCost, timeAgo } from '~/utils/format'

const emit = defineEmits<{ launcher: [] }>()
const { workspaceId, workspace, workspaces, select } = useWorkspace()
const desktop = useDesktop()
const tour = useGuidedTour()
const { demo } = useDemo()
const colorMode = useColorMode()
const isDark = computed(() => colorMode.value === 'dark')
function toggleDark() {
  colorMode.preference = isDark.value ? 'light' : 'dark'
}
const now = useNow(1000)

const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: workspaceId.value }))
const { data: pending } = useConvexQuery(api.inbox.list, () => ({ workspaceId: workspaceId.value, pendingOnly: true }))
const { data: workerResult } = useConvexQuery(api.workers.get, () => ({ workerId: workspace.value?.workerId }))
// The query keeps its last result when the workspace has no worker, so check it's this workspace's.
const worker = computed(() => (workerResult.value && workerResult.value._id === workspace.value?.workerId ? workerResult.value : null))
const { data: notifications } = useConvexQuery(api.notifications.unread, () => ({ workspaceId: workspaceId.value }))
const markRead = useConvexMutation(api.notifications.markRead)
const markAllRead = useConvexMutation(api.notifications.markAllRead)

const running = computed(() => runs.value?.filter(r => r.status === 'running') ?? [])
const waiting = computed(() => runs.value?.filter(r => r.status === 'waiting') ?? [])
const usage = computed(() => (runs.value ?? []).reduce((sum, r) => sum + (r.costUsd ?? 0), 0))
const workerOnline = computed(() => !!worker.value && now.value - worker.value.lastSeenAt < WORKER_ONLINE_MS)

const createOpen = ref(false)

const workspaceItems = computed<DropdownMenuItem[][]>(() => [
  (workspaces.value ?? []).map(w => ({
    label: w.name,
    icon: w._id === workspaceId.value ? 'i-lucide-check' : 'i-lucide-monitor',
    onSelect: () => select(w._id)
  })),
  [
    { label: 'New workspace…', icon: 'i-lucide-plus', onSelect: () => (createOpen.value = true) },
    { label: 'Workspace settings', icon: 'i-lucide-settings', disabled: !workspace.value, onSelect: () => desktop.open('settings') }
  ]
])

function openNotification(n: NonNullable<typeof notifications.value>[number]) {
  if (n.inboxItemId) desktop.open('inbox', { itemId: n.inboxItemId })
  else if (n.runId) desktop.open('agent-run', { runId: n.runId })
  if (!n.inboxItemId) markRead.mutate({ notificationId: n._id })
}
</script>

<template>
  <header class="z-[100001] flex h-11 shrink-0 items-center gap-2 border-b border-default bg-default/70 px-2 backdrop-blur-xl">
    <UDropdownMenu
      :items="workspaceItems"
      :content="{ align: 'start' }"
    >
      <UButton
        color="neutral"
        variant="ghost"
        trailing-icon="i-lucide-chevrons-up-down"
        class="font-semibold"
        data-tour="workspace-menu"
      >
        <span class="grid size-6 place-items-center rounded-md bg-primary text-inverted">
          <UIcon
            name="i-lucide-target"
            class="size-4"
          />
        </span>
        {{ workspace?.name ?? 'Mission Control' }}
      </UButton>
    </UDropdownMenu>

    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      icon="i-lucide-search"
      class="ml-2 hidden w-64 justify-start text-muted md:flex"
      data-tour="launcher"
      :disabled="!workspace"
      @click="emit('launcher')"
    >
      Launch, create, find…
      <span class="ml-auto flex gap-0.5">
        <UKbd value="meta" /><UKbd value="K" />
      </span>
    </UButton>

    <div
      v-if="workspace"
      class="ml-auto flex items-center gap-1"
    >
      <UTooltip :text="`${running.length} running · ${waiting.length} waiting on you`">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          :icon="running.length ? 'i-lucide-loader-circle' : 'i-lucide-bot'"
          :ui="{ leadingIcon: running.length ? 'animate-spin text-primary' : '' }"
          @click="desktop.open('agents')"
        >
          {{ running.length + waiting.length }}
        </UButton>
      </UTooltip>

      <UTooltip :text="`${pending?.length ?? 0} pending decisions`">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-gavel"
          :class="pending?.length ? 'text-warning' : ''"
          @click="desktop.open('inbox')"
        >
          {{ pending?.length ?? 0 }}
        </UButton>
      </UTooltip>

      <UPopover
        v-if="demo"
        :content="{ align: 'end' }"
      >
        <UButton
          color="neutral"
          variant="soft"
          size="sm"
          icon="i-lucide-flask-conical"
          data-tour="worker-status"
        >
          Demo
        </UButton>
        <template #content>
          <div class="w-72 space-y-1.5 p-3 text-sm">
            <p class="font-medium text-highlighted">
              This is a demo
            </p>
            <p class="text-muted">
              Look around freely: missions, the Inbox, file changes and the terminal sandbox all work. {{ DEMO_AGENTS_NOTE }}
            </p>
          </div>
        </template>
      </UPopover>
      <UTooltip
        v-else
        :text="worker ? `${worker.name} · ${workerOnline ? 'online' : `last seen ${timeAgo(worker.lastSeenAt, now)}`}` : 'No worker connected'"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          :icon="workerOnline ? 'i-lucide-plug-zap' : 'i-lucide-unplug'"
          :class="workerOnline ? 'text-success' : 'text-muted'"
          data-tour="worker-status"
          @click="desktop.open('settings')"
        >
          <span class="hidden lg:inline">{{ workerOnline ? 'Worker' : 'Offline' }}</span>
        </UButton>
      </UTooltip>

      <UTooltip text="Estimated agent usage in this workspace">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-gauge"
          @click="desktop.open('agents')"
        >
          {{ formatCost(usage) }}
        </UButton>
      </UTooltip>

      <UTooltip :text="isDark ? 'Switch to light mode' : 'Switch to dark mode'">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          :icon="isDark ? 'i-lucide-sun' : 'i-lucide-moon'"
          :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
          @click="toggleDark"
        />
      </UTooltip>

      <UTooltip text="Take the tour">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-circle-help"
          aria-label="Take the tour"
          @click="tour.start()"
        />
      </UTooltip>

      <UPopover :content="{ align: 'end' }">
        <UChip
          :show="!!notifications?.length"
          :text="notifications?.length"
          size="2xl"
          color="warning"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-bell"
            aria-label="Notifications"
          />
        </UChip>
        <template #content>
          <div class="w-80">
            <div class="flex items-center justify-between border-b border-default px-3 py-2">
              <span class="text-sm font-medium">Notifications</span>
              <UButton
                v-if="notifications?.length"
                size="xs"
                color="neutral"
                variant="link"
                @click="markAllRead.mutate({ workspaceId: workspace._id })"
              >
                Mark all read
              </UButton>
            </div>
            <div class="max-h-96 overflow-y-auto">
              <p
                v-if="!notifications?.length"
                class="px-3 py-6 text-center text-sm text-muted"
              >
                All caught up.
              </p>
              <button
                v-for="n in notifications"
                :key="n._id"
                class="flex w-full gap-2 border-b border-default px-3 py-2 text-left last:border-0 hover:bg-elevated"
                @click="openNotification(n)"
              >
                <UIcon
                  :name="n.kind === 'failed' ? 'i-lucide-triangle-alert' : n.kind === 'completed' ? 'i-lucide-check-circle' : n.kind === 'info' ? 'i-lucide-info' : 'i-lucide-message-circle-question'"
                  class="mt-0.5 size-4 shrink-0"
                  :class="n.kind === 'failed' ? 'text-error' : n.kind === 'completed' ? 'text-success' : n.kind === 'info' ? 'text-info' : 'text-warning'"
                />
                <span class="min-w-0">
                  <span class="block truncate text-sm font-medium">{{ n.title }}</span>
                  <span class="block truncate text-xs text-muted">{{ n.body }}</span>
                  <span class="text-xs text-dimmed">{{ timeAgo(n._creationTime, now) }}</span>
                </span>
              </button>
            </div>
          </div>
        </template>
      </UPopover>

      <span class="ml-1 hidden font-mono text-xs text-muted tabular-nums sm:inline">
        {{ new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
      </span>
    </div>

    <UModal
      v-model:open="createOpen"
      title="New workspace"
      description="Each workspace has its own agents, files, missions, and desktop."
    >
      <template #body>
        <WorkspaceCreateForm @created="createOpen = false" />
      </template>
    </UModal>
  </header>
</template>
