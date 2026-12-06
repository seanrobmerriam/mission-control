<script setup lang="ts">
import { APPS, LAUNCHABLE_APPS } from '~/utils/apps'
import type { AppId } from '~/utils/apps'

defineProps<{ windowId: string }>()
const desktop = useDesktop()

const query = ref('')
const selected = ref<AppId | null>(null)

const apps = computed(() => {
  const q = query.value.trim().toLowerCase()
  return LAUNCHABLE_APPS
    .map(id => APPS[id])
    .filter(a => !q || a.title.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title))
})

function isRunning(id: AppId) {
  return desktop.windows.value.some(w => w.app === id)
}

function launch(id: AppId) {
  selected.value = id
  desktop.open(id)
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex items-center gap-3 border-b border-default px-4 py-2.5">
      <UIcon
        name="i-lucide-folder-open"
        class="size-5"
      />
      <span class="font-semibold text-highlighted">Applications</span>
      <span class="text-sm text-muted">{{ apps.length }} {{ apps.length === 1 ? 'app' : 'apps' }}</span>
      <UInput
        v-model="query"
        icon="i-lucide-search"
        placeholder="Search apps"
        size="sm"
        class="ml-auto w-52"
      />
    </div>

    <div
      class="min-h-0 flex-1 overflow-y-auto p-5"
      @click.self="selected = null"
    >
      <div
        v-if="apps.length"
        class="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-3"
      >
        <button
          v-for="app in apps"
          :key="app.id"
          class="group flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition focus-visible:outline-2 focus-visible:outline-primary"
          :class="selected === app.id ? 'border-primary bg-primary/15' : 'border-transparent hover:bg-elevated'"
          :title="app.description"
          @click="selected = app.id"
          @dblclick="launch(app.id)"
          @keydown.enter.prevent="launch(app.id)"
        >
          <span class="relative grid size-16 place-items-center rounded-2xl border border-default bg-elevated transition group-hover:-translate-y-0.5">
            <UIcon
              :name="app.icon"
              class="size-8"
            />
            <span
              v-if="isRunning(app.id)"
              class="absolute -bottom-1 size-1.5 rounded-full bg-primary"
            />
          </span>
          <span class="text-sm font-medium text-highlighted">{{ app.title }}</span>
          <span class="line-clamp-2 text-xs text-muted">{{ app.description }}</span>
        </button>
      </div>
      <p
        v-else
        class="pt-10 text-center text-sm text-muted"
      >
        No apps match “{{ query }}”.
      </p>
    </div>

    <div class="flex items-center justify-between border-t border-default px-4 py-2 text-xs text-muted">
      <span>Double-click an app to open it</span>
      <UButton
        v-if="selected"
        size="xs"
        icon="i-lucide-app-window"
        :label="`Open ${APPS[selected].title}`"
        @click="launch(selected)"
      />
    </div>
  </div>
</template>
