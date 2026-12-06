<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import { timeAgo } from '~/utils/format'

const props = defineProps<{ windowId: string, itemId?: string }>()
const desktop = useDesktop()
const { workspaceId } = useWorkspace()
const now = useNow()

const { data: items } = useConvexQuery(api.inbox.list, () => ({ workspaceId: workspaceId.value }))
const pending = computed(() => items.value?.filter(i => i.status === 'pending') ?? [])
const history = computed(() => items.value?.filter(i => i.status !== 'pending') ?? [])
const selected = computed(() => items.value?.find(i => i._id === props.itemId) ?? pending.value[0] ?? null)

function pick(id: string) {
  desktop.setProps(props.windowId, { itemId: id })
}

// Pin the implicitly shown item so it stays visible after it is answered.
watch(selected, (item) => {
  if (item && item._id !== props.itemId) pick(item._id)
})

const icons = { question: 'i-lucide-message-circle-question', approval: 'i-lucide-shield-question', plan: 'i-lucide-list-checks' }
</script>

<template>
  <div class="flex h-full">
    <aside class="w-72 shrink-0 overflow-y-auto border-r border-default">
      <p class="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
        Waiting on you · {{ pending.length }}
      </p>
      <p
        v-if="!pending.length"
        class="px-3 py-4 text-sm text-muted"
      >
        Nothing needs a decision right now.
      </p>
      <button
        v-for="i in pending"
        :key="i._id"
        class="flex w-full items-start gap-2 border-l-2 px-3 py-2 text-left"
        :class="selected?._id === i._id ? 'border-warning bg-warning/10' : 'border-transparent hover:bg-elevated'"
        @click="pick(i._id)"
      >
        <UIcon
          :name="icons[i.kind]"
          class="mt-0.5 size-4 shrink-0 text-warning"
        />
        <span class="min-w-0">
          <span class="line-clamp-2 text-sm font-medium">{{ i.title }}</span>
          <span class="text-xs text-dimmed">{{ timeAgo(i._creationTime, now) }}</span>
        </span>
      </button>

      <p class="px-3 pt-4 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
        Decided
      </p>
      <button
        v-for="i in history"
        :key="i._id"
        class="flex w-full items-start gap-2 border-l-2 px-3 py-2 text-left"
        :class="selected?._id === i._id ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-elevated'"
        @click="pick(i._id)"
      >
        <UIcon
          :name="icons[i.kind]"
          class="mt-0.5 size-4 shrink-0"
        />
        <span class="min-w-0">
          <span class="line-clamp-1 text-sm text-toned">{{ i.title }}</span>
          <span class="text-xs text-dimmed">{{ i.status }} · {{ timeAgo(i.respondedAt, now) }}</span>
        </span>
      </button>
    </aside>
    <section class="min-w-0 flex-1 overflow-y-auto p-4">
      <InboxItemCard
        v-if="selected"
        :key="selected._id"
        :item="selected"
      />
      <div
        v-else
        class="grid h-full place-items-center text-center text-sm text-muted"
      >
        <div>
          <UIcon
            name="i-lucide-inbox"
            class="size-10"
          />
          <p class="mt-2">
            Questions, plans and approval requests from agents land here.
          </p>
        </div>
      </div>
    </section>
  </div>
</template>
