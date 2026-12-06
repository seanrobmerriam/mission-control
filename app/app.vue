<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import { APPS } from '~/utils/apps'

const { workspaceId, workspace, workspaces, isPending } = useWorkspace()
const desktop = useDesktop()
useDesktopPersistence(workspaceId)

const launcherOpen = ref(false)
defineShortcuts({
  meta_k: () => (launcherOpen.value = !launcherOpen.value)
})

// If the remembered workspace is gone, fall back to the first one.
const { select } = useWorkspace()
watch(workspaces, (list) => {
  if (!list) return
  if (!list.some(w => w._id === workspaceId.value)) select(list[0]?._id)
}, { immediate: true })

// Demo deployments create their sample workspace on the first visit.
const { demo, known: demoKnown } = useDemo()
const convex = useConvexClient()
watch(demo, (isDemo) => {
  if (isDemo) convex.action(api.demo.ensureSeeded, {}).catch(err => console.error('Could not set up the demo', err))
}, { immediate: true })
const settingUpDemo = computed(() => demo.value && !workspace.value)

// First visit: start the tour once the desktop (or the onboarding form) is on screen.
const tour = useGuidedTour()
const readyForTour = computed(() => !isPending.value && demoKnown.value && !settingUpDemo.value)
watch(readyForTour, (ready) => {
  if (ready) nextTick(() => setTimeout(tour.startIfNew, 400))
}, { immediate: true })

// Notifications → toasts. Only toast ones that arrive while the desktop is open.
const toast = useToast()
const seen = new Set<string>()
let primed = false
const { data: notifications } = useConvexQuery(api.notifications.unread, () => ({ workspaceId: workspaceId.value }))
const markRead = useConvexMutation(api.notifications.markRead)
watch(workspaceId, () => {
  primed = false
  seen.clear()
})
watch(notifications, (list) => {
  if (!list) return
  for (const n of list) {
    if (seen.has(n._id)) continue
    seen.add(n._id)
    if (!primed) continue
    toast.add({
      title: n.title,
      description: n.body,
      icon: n.kind === 'failed' ? 'i-lucide-triangle-alert' : n.kind === 'completed' ? 'i-lucide-check-circle' : 'i-lucide-message-circle-question',
      color: n.kind === 'failed' ? 'error' : n.kind === 'completed' ? 'success' : 'warning',
      duration: 8000,
      actions: [{
        label: n.inboxItemId ? 'Respond' : 'Open',
        color: 'neutral',
        variant: 'outline',
        onClick: () => {
          if (n.inboxItemId) desktop.open('inbox', { itemId: n.inboxItemId })
          else if (n.runId) desktop.open('agent-run', { runId: n.runId })
          if (!n.inboxItemId) markRead.mutate({ notificationId: n._id })
        }
      }]
    })
  }
  primed = true
})
</script>

<template>
  <UApp :toaster="{ position: 'top-right' }">
    <div class="desktop-wallpaper relative flex h-dvh w-dvw flex-col overflow-hidden select-none">
      <WorkspaceTaskbar @launcher="launcherOpen = true" />

      <main class="relative flex-1">
        <div
          v-if="isPending || !demoKnown || settingUpDemo"
          class="absolute inset-0 grid place-items-center text-muted"
        >
          <div class="flex flex-col items-center gap-2">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin"
            />
            <span
              v-if="settingUpDemo"
              class="text-sm"
            >Setting up the demo…</span>
          </div>
        </div>

        <WorkspaceOnboarding v-else-if="!workspace" />

        <template v-else>
          <div class="pointer-events-none absolute inset-0 grid place-items-center">
            <div class="text-center opacity-40">
              <UIcon
                name="i-lucide-target"
                class="size-14"
              />
              <p class="mt-2 text-lg font-semibold text-highlighted">
                {{ workspace.name }}
              </p>
              <p class="text-sm text-muted">
                Open an app from the dock, or press <UKbd value="meta" /> <UKbd value="K" />
              </p>
            </div>
          </div>

          <WorkspaceWindow
            v-for="win in desktop.windows.value"
            :key="win.id"
            :win="win"
            :focused="desktop.focusedId.value === win.id"
          >
            <component
              :is="APPS[win.app].component"
              :window-id="win.id"
              v-bind="win.props ?? {}"
            />
          </WorkspaceWindow>
        </template>
      </main>

      <WorkspaceDock v-if="workspace" />
      <WorkspaceLauncher v-model:open="launcherOpen" />
    </div>
  </UApp>
</template>
