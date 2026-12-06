<script setup lang="ts">
import type { Doc } from '~~/convex/_generated/dataModel'
import { EVENT_ICON, clockTime } from '~/utils/format'

const props = defineProps<{ events: Doc<'events'>[], showContext?: boolean, follow?: boolean, contextLabel?: (e: Doc<'events'>) => string | undefined }>()
const expanded = ref(new Set<string>())
const scroller = useTemplateRef('scroller')

function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id)
  else expanded.value.add(id)
}

const iconColor: Record<string, string> = {
  error: 'text-error',
  question: 'text-warning',
  approval: 'text-warning',
  report: 'text-success'
}

watch(() => props.events.length, async () => {
  if (!props.follow || !scroller.value) return
  const el = scroller.value
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  await nextTick()
  if (atBottom) el.scrollTop = el.scrollHeight
}, { flush: 'pre' })

onMounted(() => {
  if (props.follow && scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
})
</script>

<template>
  <div
    ref="scroller"
    class="h-full overflow-y-auto"
  >
    <p
      v-if="!events.length"
      class="py-10 text-center text-sm text-muted"
    >
      Nothing here yet.
    </p>
    <ul class="divide-y divide-default">
      <li
        v-for="e in events"
        :key="e._id"
        class="px-3 py-1.5"
        :class="e.body ? 'cursor-pointer hover:bg-elevated/50' : ''"
        @click="e.body && toggle(e._id)"
      >
        <div class="flex items-start gap-2 text-sm">
          <span class="w-16 shrink-0 pt-0.5 font-mono text-[11px] text-dimmed tabular-nums">{{ clockTime(e.at) }}</span>
          <UIcon
            :name="EVENT_ICON[e.kind] ?? 'i-lucide-dot'"
            class="mt-0.5 size-4 shrink-0"
            :class="iconColor[e.kind] ?? ''"
          />
          <span
            class="min-w-0 flex-1"
            :class="e.kind === 'tool_call' ? 'font-mono text-xs leading-5' : ''"
          >
            <span class="break-words">{{ e.title }}</span>
            <span
              v-if="showContext && contextLabel?.(e)"
              class="ml-2 text-xs text-dimmed"
            >{{ contextLabel(e) }}</span>
          </span>
          <UIcon
            v-if="e.body"
            :name="expanded.has(e._id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
            class="mt-0.5 size-4 shrink-0 text-dimmed"
          />
        </div>
        <pre
          v-if="e.body && expanded.has(e._id)"
          class="mt-1.5 ml-[5.5rem] max-h-80 overflow-auto rounded-md border border-default bg-muted p-2 font-mono text-xs whitespace-pre-wrap"
          @click.stop
        >{{ e.body }}</pre>
      </li>
    </ul>
  </div>
</template>
