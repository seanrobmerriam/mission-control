<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import { APPS, DOCK_APPS } from '~/utils/apps'
import type { AppId } from '~/utils/apps'

const desktop = useDesktop()
const { workspaceId } = useWorkspace()
const { data: pending } = useConvexQuery(api.inbox.list, () => ({ workspaceId: workspaceId.value, pendingOnly: true }))
const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: workspaceId.value }))

const badges = computed<Partial<Record<AppId, number>>>(() => ({
  inbox: pending.value?.length ?? 0,
  agents: runs.value?.filter(r => r.status === 'running' || r.status === 'waiting').length ?? 0
}))

function isOpen(app: AppId) {
  return desktop.windows.value.some(w => w.app === app || (app === 'agents' && w.app === 'agent-run'))
}

function activate(app: AppId) {
  const wins = desktop.windows.value.filter(w => w.app === app)
  const top = wins.sort((a, b) => b.z - a.z)[0]
  if (top && desktop.focusedId.value === top.id) desktop.minimize(top.id)
  else if (top) desktop.focus(top.id)
  else desktop.open(app)
}

// Minimized windows that aren't dock apps (agent runs, editors…) get their own dock tiles.
const extras = computed(() => desktop.windows.value.filter(w => !APPS[w.app].inDock || (APPS[w.app].multi && desktop.windows.value.filter(o => o.app === w.app).length > 1)).filter(w => w.minimized))
</script>

<template>
  <nav class="pointer-events-none absolute inset-x-0 bottom-3 z-[100000] flex justify-center">
    <div
      data-tour="dock"
      class="pointer-events-auto flex items-end gap-1.5 rounded-2xl border border-default bg-elevated/70 px-2.5 py-2 shadow-lg shadow-(--color-sand-900)/10 backdrop-blur-xl"
    >
      <UTooltip
        v-for="app in DOCK_APPS"
        :key="app"
        :text="APPS[app].title"
        :content="{ side: 'top' }"
      >
        <button
          class="group relative grid size-12 place-items-center rounded-xl border border-default bg-default/80 transition hover:-translate-y-1 hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
          :aria-label="APPS[app].title"
          :data-tour="`dock-${app}`"
          @click="activate(app)"
        >
          <UIcon
            :name="APPS[app].icon"
            class="size-7 scale-100"
          />
          <span
            v-if="badges[app]"
            class="absolute -top-1.5 -right-1.5 grid min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold"
            :class="app === 'inbox' ? 'bg-warning text-inverted' : 'bg-primary text-inverted'"
          >{{ badges[app] }}</span>
          <span
            v-if="isOpen(app)"
            class="absolute -bottom-1.5 size-1 rounded-full bg-primary"
          />
        </button>
      </UTooltip>

      <USeparator
        orientation="vertical"
        class="mx-1 h-10"
      />
      <UTooltip
        text="All Apps"
        :content="{ side: 'top' }"
      >
        <button
          class="group relative grid size-12 place-items-center rounded-xl border border-default bg-default/80 transition hover:-translate-y-1 hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
          aria-label="All Apps"
          @click="activate('applications')"
        >
          <UIcon
            :name="APPS.applications.icon"
            class="size-7 scale-100"
          />
          <span
            v-if="isOpen('applications')"
            class="absolute -bottom-1.5 size-1 rounded-full bg-primary"
          />
        </button>
      </UTooltip>

      <template v-if="extras.length">
        <USeparator
          orientation="vertical"
          class="mx-1 h-10"
        />
        <UTooltip
          v-for="w in extras"
          :key="w.id"
          :text="w.title"
          :content="{ side: 'top' }"
        >
          <button
            class="grid size-12 place-items-center rounded-xl border border-dashed border-default bg-default/60 transition hover:-translate-y-1 hover:border-primary/60"
            :aria-label="w.title"
            @click="desktop.focus(w.id)"
          >
            <UIcon
              :name="APPS[w.app].icon"
              class="size-6 scale-100"
            />
          </button>
        </UTooltip>
      </template>
    </div>
  </nav>
</template>
