<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Doc, Id } from '~~/convex/_generated/dataModel'
import { RUN_STATUS, formatCost, timeAgo } from '~/utils/format'

const props = defineProps<{ windowId: string, tab?: string }>()
const desktop = useDesktop()
const { workspaceId } = useWorkspace()
const now = useNow()

const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: workspaceId.value }))
const { data: configs } = useConvexQuery(api.agents.listConfigs, () => ({ workspaceId: workspaceId.value }))
const saveConfig = useConvexMutation(api.agents.saveConfig)
const removeConfig = useConvexMutation(api.agents.removeConfig)
const control = useConvexMutation(api.agents.control)
const { demo } = useDemo()

const tab = computed({
  get: () => props.tab ?? 'runs',
  set: v => desktop.setProps(props.windowId, { tab: v })
})

const TOOLS = ['bash', 'write_file', 'read_file', 'delete_path', 'list_changes', 'update_progress', 'set_task_status', 'propose_plan', 'ask_user', 'request_approval', 'complete', 'run_check']
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']

type Role = NonNullable<Doc<'agentConfigs'>['role']>
const ROLES = [
  { label: 'None', value: 'none' },
  { label: 'Planner', value: 'planner' },
  { label: 'Implementer', value: 'implementer' },
  { label: 'Reviewer', value: 'reviewer' }
]

const editing = ref<Id<'agentConfigs'> | 'new' | null>(null)
const form = reactive({ name: '', description: '', icon: 'i-lucide-bot', model: MODELS[0]!, systemPrompt: '', approvalTools: [] as string[], maxTurns: 80, role: 'none' as Role | 'none' })

function edit(c?: Doc<'agentConfigs'>) {
  editing.value = c?._id ?? 'new'
  Object.assign(form, c
    ? { name: c.name, description: c.description, icon: c.icon, model: c.model, systemPrompt: c.systemPrompt, approvalTools: [...c.approvalTools], maxTurns: c.maxTurns, role: c.role ?? 'none' }
    : { name: '', description: '', icon: 'i-lucide-bot', model: MODELS[0], systemPrompt: '', approvalTools: [], maxTurns: 80, role: 'none' })
}

async function save() {
  if (!workspaceId.value || !form.name.trim()) return
  await saveConfig.mutate({
    workspaceId: workspaceId.value,
    agentConfigId: editing.value === 'new' ? undefined : editing.value ?? undefined,
    ...form,
    role: form.role === 'none' ? undefined : form.role,
    maxTurns: Number(form.maxTurns) || 80
  })
  editing.value = null
}

const columns = ['Agent', 'Mission', 'Status', 'Current task', 'Usage', 'Updated']
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="border-b border-default px-3 pt-2">
      <UTabs
        v-model="tab"
        :items="[{ label: 'Runs', value: 'runs', icon: 'i-lucide-activity' }, { label: 'Configurations', value: 'configs', icon: 'i-lucide-sliders-horizontal' }]"
        variant="link"
        :content="false"
        size="sm"
      />
    </div>

    <!-- Runs -->
    <div
      v-if="tab === 'runs'"
      class="min-h-0 flex-1 overflow-auto"
    >
      <p
        v-if="!runs?.length"
        class="py-12 text-center text-sm text-muted"
      >
        No agents launched yet. Launch one from a mission.
      </p>
      <table
        v-else
        class="w-full text-sm"
      >
        <thead class="sticky top-0 bg-default text-left text-xs text-muted">
          <tr>
            <th
              v-for="c in columns"
              :key="c"
              class="border-b border-default px-3 py-2 font-medium"
            >
              {{ c }}
            </th>
            <th class="border-b border-default" />
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in runs"
            :key="r._id"
            class="cursor-default border-b border-default hover:bg-elevated/60"
            title="Double-click to open"
            @dblclick="desktop.open('agent-run', { runId: r._id }, r.agentName)"
          >
            <td class="px-3 py-2 font-medium">
              {{ r.agentName }}
            </td>
            <td class="max-w-40 truncate px-3 py-2 text-muted">
              {{ r.missionTitle }}
            </td>
            <td class="px-3 py-2">
              <UBadge
                :color="RUN_STATUS[r.status]?.color"
                :icon="RUN_STATUS[r.status]?.icon"
                variant="subtle"
                size="sm"
                :ui="{ leadingIcon: r.status === 'running' ? 'animate-spin' : '' }"
              >
                {{ RUN_STATUS[r.status]?.label }}
              </UBadge>
            </td>
            <td class="max-w-56 truncate px-3 py-2 text-muted">
              {{ r.currentTask ?? r.summary ?? '—' }}
            </td>
            <td class="px-3 py-2 text-muted tabular-nums">
              {{ formatCost(r.costUsd) }}
            </td>
            <td class="px-3 py-2 text-xs text-dimmed">
              {{ timeAgo(r.updatedAt, now) }}
            </td>
            <td class="px-2 py-2 text-right whitespace-nowrap">
              <UButton
                v-if="r.status === 'running' || r.status === 'waiting'"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pause"
                aria-label="Pause"
                @click="control.mutate({ runId: r._id, action: 'pause' })"
              />
              <UButton
                v-if="!demo && ['paused', 'interrupted', 'failed'].includes(r.status)"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-play"
                aria-label="Resume"
                @click="control.mutate({ runId: r._id, action: 'resume' })"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-external-link"
                aria-label="Open"
                @click="desktop.open('agent-run', { runId: r._id }, r.agentName)"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Configurations -->
    <div
      v-else
      class="flex min-h-0 flex-1"
    >
      <div class="w-64 shrink-0 space-y-1 overflow-y-auto border-r border-default p-2">
        <button
          v-for="c in configs"
          :key="c._id"
          class="flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left"
          :class="editing === c._id ? 'border-primary/50 bg-primary/10' : 'border-transparent hover:bg-elevated'"
          @click="edit(c)"
        >
          <UIcon
            :name="c.icon"
            class="mt-0.5 size-4"
          />
          <span class="min-w-0">
            <span class="block text-sm font-medium">{{ c.name }}</span>
            <span class="line-clamp-2 text-xs text-muted">{{ c.description }}</span>
          </span>
        </button>
        <UButton
          block
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          size="sm"
          @click="edit()"
        >
          New configuration
        </UButton>
      </div>
      <div class="min-w-0 flex-1 overflow-y-auto p-4">
        <p
          v-if="!editing"
          class="py-10 text-center text-sm text-muted"
        >
          Saved configurations define an agent's role, model, and which actions need your approval.
        </p>
        <form
          v-else
          class="space-y-4"
          @submit.prevent="save"
        >
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Name">
              <UInput
                v-model="form.name"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Model">
              <USelect
                v-model="form.model"
                :items="MODELS"
                class="w-full"
              />
            </UFormField>
          </div>
          <div class="grid grid-cols-[1fr_10rem] gap-3">
            <UFormField label="Description">
              <UInput
                v-model="form.description"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Role"
              help="A reviewer's report is kept as review findings."
            >
              <USelect
                v-model="form.role"
                :items="ROLES"
                class="w-full"
              />
            </UFormField>
          </div>
          <UFormField
            label="Role & instructions"
            help="Added to the system prompt. The sandbox, inbox and reporting conventions are always included."
          >
            <UTextarea
              v-model="form.systemPrompt"
              :rows="6"
              autoresize
              class="w-full font-mono text-xs"
            />
          </UFormField>
          <div class="grid grid-cols-[1fr_8rem] gap-3">
            <UFormField
              label="Requires approval"
              help="These tools pause for an Inbox approval every time."
            >
              <USelectMenu
                v-model="form.approvalTools"
                :items="TOOLS"
                multiple
                class="w-full"
              />
            </UFormField>
            <UFormField label="Max turns">
              <UInputNumber
                v-model="form.maxTurns"
                :min="1"
                :max="500"
              />
            </UFormField>
          </div>
          <div class="flex gap-2">
            <UButton
              type="submit"
              :loading="saveConfig.isPending.value"
            >
              Save
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              @click="editing = null"
            >
              Cancel
            </UButton>
            <UButton
              v-if="editing !== 'new'"
              class="ml-auto"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              @click="removeConfig.mutate({ agentConfigId: editing as Id<'agentConfigs'> }); editing = null"
            >
              Delete
            </UButton>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
