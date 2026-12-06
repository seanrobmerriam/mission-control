<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Doc } from '~~/convex/_generated/dataModel'
import { timeAgo } from '~/utils/format'

const props = defineProps<{ item: Doc<'inboxItems'>, compact?: boolean }>()
const respond = useConvexMutation(api.inbox.respond)
const desktop = useDesktop()
const now = useNow()

const answer = ref('')
const pending = computed(() => props.item.status === 'pending')

async function send(decision: 'answered' | 'approved' | 'rejected', response?: string) {
  await respond.mutate({ itemId: props.item._id, decision, response: response?.trim() || undefined })
  answer.value = ''
}

const kindLabel = computed(() => ({ question: 'Question', approval: 'Approval request', plan: 'Plan review' })[props.item.kind])
const kindIcon = computed(() => ({ question: 'i-lucide-message-circle-question', approval: 'i-lucide-shield-question', plan: 'i-lucide-list-checks' })[props.item.kind])
const statusColor = computed(() => props.item.status === 'approved' || props.item.status === 'answered' ? 'success' : props.item.status === 'rejected' ? 'error' : props.item.status === 'cancelled' ? 'neutral' : 'warning')
</script>

<template>
  <article class="space-y-3 rounded-lg border border-default bg-elevated/40 p-4">
    <header class="flex items-start gap-3">
      <UIcon
        :name="kindIcon"
        class="mt-0.5 size-5 shrink-0"
        :class="pending ? 'text-warning' : 'text-muted'"
      />
      <div class="min-w-0 flex-1">
        <p class="text-xs tracking-wide text-muted uppercase">
          {{ kindLabel }} · {{ timeAgo(item._creationTime, now) }}
        </p>
        <h3 class="font-semibold text-highlighted">
          {{ item.title }}
        </h3>
      </div>
      <UBadge
        :color="statusColor"
        variant="subtle"
        size="sm"
      >
        {{ item.status }}
      </UBadge>
    </header>

    <p
      v-if="item.body"
      class="prose-pre text-sm text-toned"
    >
      {{ item.body }}
    </p>

    <pre
      v-if="item.toolInput"
      class="max-h-56 overflow-auto rounded-md border border-default bg-muted p-3 font-mono text-xs"
    >{{ item.toolInput }}</pre>

    <ol
      v-if="item.planTasks?.length"
      class="space-y-1.5 rounded-md border border-default bg-muted p-3"
    >
      <li
        v-for="(t, i) in item.planTasks"
        :key="i"
        class="flex gap-2 text-sm"
      >
        <span class="font-mono text-xs text-muted">{{ i + 1 }}.</span>
        <span>
          <span class="font-medium">{{ t.title }}</span>
          <span
            v-if="t.detail"
            class="block text-xs text-muted"
          >{{ t.detail }}</span>
        </span>
      </li>
    </ol>

    <div
      v-if="!pending && item.response"
      class="rounded-md border-l-2 border-primary bg-primary/5 px-3 py-2 text-sm"
    >
      <span class="text-xs text-muted">Your response</span>
      <p class="prose-pre">
        {{ item.response }}
      </p>
    </div>

    <template v-if="pending">
      <div
        v-if="item.kind === 'question' && item.options?.length"
        class="flex flex-wrap gap-2"
      >
        <UButton
          v-for="opt in item.options"
          :key="opt"
          color="neutral"
          variant="outline"
          size="sm"
          :loading="respond.isPending.value"
          @click="send('answered', opt)"
        >
          {{ opt }}
        </UButton>
      </div>
      <UTextarea
        v-model="answer"
        :rows="2"
        autoresize
        class="w-full"
        :placeholder="item.kind === 'question' ? 'Type an answer…' : item.kind === 'plan' ? 'Optional note, or what to change…' : 'Optional note for the agent…'"
        @keydown.meta.enter="item.kind === 'question' ? send('answered', answer) : send('approved', answer)"
      />
      <div class="flex flex-wrap items-center gap-2">
        <template v-if="item.kind === 'question'">
          <UButton
            icon="i-lucide-send"
            :disabled="!answer.trim()"
            :loading="respond.isPending.value"
            @click="send('answered', answer)"
          >
            Answer
          </UButton>
        </template>
        <template v-else>
          <UButton
            icon="i-lucide-check"
            color="success"
            :loading="respond.isPending.value"
            @click="send('approved', answer)"
          >
            {{ item.kind === 'plan' ? 'Approve plan' : 'Approve' }}
          </UButton>
          <UButton
            icon="i-lucide-x"
            color="error"
            variant="soft"
            :loading="respond.isPending.value"
            @click="send('rejected', answer)"
          >
            {{ item.kind === 'plan' ? 'Request changes' : 'Reject' }}
          </UButton>
        </template>
        <UButton
          v-if="!compact"
          class="ml-auto"
          size="sm"
          color="neutral"
          variant="ghost"
          icon="i-lucide-bot"
          @click="desktop.open('agent-run', { runId: item.runId })"
        >
          Open agent
        </UButton>
      </div>
    </template>
  </article>
</template>
