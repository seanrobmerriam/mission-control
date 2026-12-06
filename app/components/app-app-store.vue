<script setup lang="ts">
import { STORE_APPS, STORE_CATEGORIES } from '~/utils/app-store'
import type { StoreApp, StoreCategory } from '~/utils/app-store'

defineProps<{ windowId: string }>()

const query = ref('')
const category = ref<StoreCategory | 'All'>('All')
const selected = ref<StoreApp | null>(null)

const CATEGORY_ICONS: Record<StoreCategory, string> = {
  Agents: 'i-lucide-bot',
  Code: 'i-lucide-code-xml',
  Planning: 'i-lucide-list-checks',
  Insight: 'i-lucide-chart-line',
  Utilities: 'i-lucide-wrench'
}

const categories = computed(() => [
  { id: 'All' as const, icon: 'i-lucide-sparkles', count: STORE_APPS.length },
  ...STORE_CATEGORIES.map(c => ({ id: c, icon: CATEGORY_ICONS[c], count: STORE_APPS.filter(a => a.category === c).length }))
])

const apps = computed(() => {
  const q = query.value.trim().toLowerCase()
  return STORE_APPS.filter(a =>
    (category.value === 'All' || a.category === category.value)
    && (!q || a.title.toLowerCase().includes(q) || a.tagline.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
  )
})

function pickCategory(c: StoreCategory | 'All') {
  category.value = c
  selected.value = null
}
</script>

<template>
  <div class="flex h-full min-h-0">
    <aside class="flex w-48 shrink-0 flex-col gap-1 border-r border-default bg-muted/50 p-3">
      <p class="px-2 pb-1 text-xs font-semibold tracking-wide text-dimmed uppercase">
        Categories
      </p>
      <button
        v-for="c in categories"
        :key="c.id"
        class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition"
        :class="category === c.id ? 'bg-primary/20 font-medium text-highlighted' : 'hover:bg-elevated'"
        @click="pickCategory(c.id)"
      >
        <UIcon
          :name="c.icon"
          class="size-4"
        />
        <span class="flex-1">{{ c.id }}</span>
        <span class="text-xs text-muted">{{ c.count }}</span>
      </button>
    </aside>

    <!-- App details -->
    <section
      v-if="selected"
      class="min-w-0 flex-1 overflow-y-auto p-6"
    >
      <UButton
        variant="ghost"
        color="neutral"
        size="sm"
        icon="i-lucide-chevron-left"
        label="Back"
        class="-ml-2 mb-4"
        @click="selected = null"
      />
      <div class="flex items-start gap-5">
        <span class="grid size-20 shrink-0 place-items-center rounded-2xl border border-default bg-elevated">
          <UIcon
            :name="selected.icon"
            class="size-10"
          />
        </span>
        <div class="min-w-0 flex-1">
          <h2 class="text-xl font-semibold text-highlighted">
            {{ selected.title }}
          </h2>
          <p class="text-muted">
            {{ selected.tagline }}
          </p>
          <div class="mt-3 flex items-center gap-2">
            <UBadge
              color="neutral"
              variant="subtle"
            >
              {{ selected.category }}
            </UBadge>
            <UBadge
              color="accent"
              variant="subtle"
            >
              Coming soon
            </UBadge>
          </div>
        </div>
        <UButton
          disabled
          icon="i-lucide-download"
          label="Get"
        />
      </div>

      <p class="mt-6 max-w-prose text-sm">
        {{ selected.description }}
      </p>

      <h3 class="mt-6 mb-2 text-sm font-semibold text-highlighted">
        Planned features
      </h3>
      <ul class="space-y-1.5 text-sm">
        <li
          v-for="f in selected.features"
          :key="f"
          class="flex items-center gap-2"
        >
          <UIcon
            name="i-lucide-check"
            class="size-4"
          />
          {{ f }}
        </li>
      </ul>
    </section>

    <!-- Catalog -->
    <section
      v-else
      class="flex min-w-0 flex-1 flex-col"
    >
      <div class="flex items-center gap-3 border-b border-default px-4 py-2.5">
        <span class="font-semibold text-highlighted">{{ category === 'All' ? 'All apps' : category }}</span>
        <span class="text-sm text-muted">{{ apps.length }} {{ apps.length === 1 ? 'app' : 'apps' }}</span>
        <UInput
          v-model="query"
          icon="i-lucide-search"
          placeholder="Search the App Store"
          size="sm"
          class="ml-auto w-60"
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto p-4">
        <div
          v-if="apps.length"
          class="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3"
        >
          <button
            v-for="app in apps"
            :key="app.id"
            class="flex items-start gap-3 rounded-xl border border-default bg-default p-3 text-left transition hover:-translate-y-0.5 hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
            @click="selected = app"
          >
            <span class="grid size-12 shrink-0 place-items-center rounded-xl border border-default bg-elevated">
              <UIcon
                :name="app.icon"
                class="size-6"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-medium text-highlighted">{{ app.title }}</span>
              <span class="line-clamp-2 text-xs text-muted">{{ app.tagline }}</span>
              <span class="mt-1.5 inline-block rounded-full bg-(--ui-accent)/10 px-2 py-0.5 text-[11px] font-medium text-(--ui-accent)">Coming soon</span>
            </span>
          </button>
        </div>
        <p
          v-else
          class="pt-10 text-center text-sm text-muted"
        >
          No apps match “{{ query }}”.
        </p>
      </div>
    </section>
  </div>
</template>
