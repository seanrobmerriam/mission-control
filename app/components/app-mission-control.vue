<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Doc, Id } from '~~/convex/_generated/dataModel'
import { MISSION_STATUS, RUN_STATUS, formatCost, timeAgo } from '~/utils/format'

const props = defineProps<{ windowId: string, missionId?: string, new?: string }>()
const desktop = useDesktop()
const { workspaceId, workspace } = useWorkspace()
const now = useNow()

const { data: missions } = useConvexQuery(api.missions.list, () => ({ workspaceId: workspaceId.value }))
const selectedId = computed(() => props.missionId as Id<'missions'> | undefined)
const { data: detail } = useConvexQuery(api.missions.get, () => ({ missionId: selectedId.value }))
const { data: configs } = useConvexQuery(api.agents.listConfigs, () => ({ workspaceId: workspaceId.value }))
const { data: changes } = useConvexQuery(api.file.changes, () => ({ sandboxId: workspace.value?.sandboxId }))

const createMission = useConvexMutation(api.missions.create)
const acceptMission = useConvexMutation(api.missions.accept)
const updateMission = useConvexMutation(api.missions.update)
const addTask = useConvexMutation(api.missions.addTask)
const updateTask = useConvexMutation(api.missions.updateTask)
const removeTask = useConvexMutation(api.missions.removeTask)
const launch = useConvexMutation(api.agents.launch)
const sendInstruction = useConvexMutation(api.agents.sendInstruction)
const { demo } = useDemo()
const scheduleCard = ref<{ open: () => void } | null>(null)

function select(id: string) {
  desktop.setProps(props.windowId, { missionId: id, new: '' })
}

watch(missions, (list) => {
  if (list?.length && !selectedId.value && !props.new) select(list[0]!._id)
}, { immediate: true })

// ---- create / edit
const editorOpen = ref(!!props.new)
watch(() => props.new, v => v && (editorOpen.value = true))
const editing = ref<Id<'missions'> | null>(null)
const form = reactive({ title: '', objective: '', instructions: '', completionCriteria: '' })

function openCreate() {
  editing.value = null
  Object.assign(form, { title: '', objective: '', instructions: '', completionCriteria: '' })
  editorOpen.value = true
}
function openEdit(m: Doc<'missions'>) {
  editing.value = m._id
  Object.assign(form, { title: m.title, objective: m.objective, instructions: m.instructions, completionCriteria: m.completionCriteria })
  editorOpen.value = true
}
watch(editorOpen, (open) => {
  if (!open && props.new) desktop.setProps(props.windowId, { new: '' })
})
async function saveMission() {
  if (!workspaceId.value || !form.title.trim()) return
  if (editing.value) {
    await updateMission.mutate({ missionId: editing.value, ...form })
  } else {
    const id = await createMission.mutate({ workspaceId: workspaceId.value, ...form })
    select(id)
  }
  editorOpen.value = false
}

// ---- tasks
const newTask = ref('')
const newTaskDeps = ref<Id<'tasks'>[]>([])
async function submitTask() {
  if (!selectedId.value || !newTask.value.trim()) return
  await addTask.mutate({ missionId: selectedId.value, title: newTask.value.trim(), dependsOn: newTaskDeps.value })
  newTask.value = ''
  newTaskDeps.value = []
}
const tasksById = computed(() => new Map((detail.value?.tasks ?? []).map(t => [t._id, t])))
function isBlocked(t: Doc<'tasks'>) {
  return t.status !== 'done' && t.dependsOn.some(d => tasksById.value.get(d)?.status !== 'done')
}
const taskStatusItems = [
  { label: 'To do', value: 'todo' },
  { label: 'In progress', value: 'in_progress' },
  { label: 'Blocked', value: 'blocked' },
  { label: 'Done', value: 'done' }
]
const progress = computed(() => {
  const t = detail.value?.tasks ?? []
  return t.length ? Math.round((t.filter(x => x.status === 'done').length / t.length) * 100) : 0
})

// ---- launch
const launchConfig = ref<Id<'agentConfigs'> | undefined>()
const launchNote = ref('')
watch(configs, (c) => {
  if (!launchConfig.value && c?.length) launchConfig.value = c[0]!._id
}, { immediate: true })
async function launchAgent() {
  if (!selectedId.value || !launchConfig.value) return
  const runId = await launch.mutate({ missionId: selectedId.value, agentConfigId: launchConfig.value, note: launchNote.value })
  launchNote.value = ''
  const cfg = configs.value?.find(c => c._id === launchConfig.value)
  desktop.open('agent-run', { runId }, cfg?.name)
}

// ---- review
const feedback = ref('')
const latestRun = computed(() => detail.value?.runs[0])
async function accept() {
  if (!selectedId.value) return
  await acceptMission.mutate({ missionId: selectedId.value })
}
async function requestChanges() {
  if (!latestRun.value || !feedback.value.trim()) return
  await sendInstruction.mutate({ runId: latestRun.value._id, text: `Review feedback: ${feedback.value.trim()}` })
  feedback.value = ''
}

watch(() => detail.value?.mission.title, t => desktop.setTitle(props.windowId, t ? `Mission Control — ${t}` : 'Mission Control'))
</script>

<template>
  <div class="flex h-full">
    <!-- Mission list -->
    <aside class="flex w-64 shrink-0 flex-col border-r border-default bg-muted/40">
      <div class="flex items-center justify-between p-2">
        <span class="px-1 text-xs font-semibold tracking-wide text-muted uppercase">Missions</span>
        <UButton
          size="xs"
          icon="i-lucide-plus"
          data-tour="mission-new"
          @click="openCreate"
        >
          New
        </UButton>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <p
          v-if="!missions?.length"
          class="px-2 py-6 text-center text-sm text-muted"
        >
          No missions yet. A mission holds an objective, tasks, agents and their results.
        </p>
        <button
          v-for="m in missions"
          :key="m._id"
          class="mb-1 w-full rounded-lg border px-3 py-2 text-left transition"
          :class="m._id === selectedId ? 'border-primary/50 bg-primary/10' : 'border-transparent hover:bg-elevated'"
          @click="select(m._id)"
        >
          <span class="block truncate text-sm font-medium">{{ m.title }}</span>
          <span class="mt-1 flex items-center gap-2">
            <UBadge
              :color="MISSION_STATUS[m.status]?.color"
              variant="subtle"
              size="xs"
            >{{ MISSION_STATUS[m.status]?.label }}</UBadge>
            <UIcon
              v-if="m.schedule"
              name="i-lucide-repeat"
              class="size-3.5 text-primary"
              aria-label="Repeats"
            />
            <span class="text-xs text-dimmed">{{ timeAgo(m.updatedAt, now) }}</span>
          </span>
        </button>
      </div>
    </aside>

    <!-- Mission detail -->
    <div class="min-w-0 flex-1 overflow-y-auto">
      <div
        v-if="!detail"
        class="grid h-full place-items-center text-sm text-muted"
      >
        <div class="text-center">
          <UIcon
            name="i-lucide-target"
            class="size-10"
          />
          <p class="mt-2">
            Select or create a mission.
          </p>
        </div>
      </div>

      <div
        v-else
        class="space-y-6 p-5"
      >
        <header class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <h2 class="truncate text-xl font-semibold text-highlighted">
                {{ detail.mission.title }}
              </h2>
              <UBadge
                :color="MISSION_STATUS[detail.mission.status]?.color"
                variant="subtle"
              >
                {{ MISSION_STATUS[detail.mission.status]?.label }}
              </UBadge>
            </div>
            <p class="mt-1 text-sm whitespace-pre-wrap text-toned">
              {{ detail.mission.objective }}
            </p>
          </div>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide-pencil"
            @click="openEdit(detail.mission)"
          />
          <UDropdownMenu
            :items="[[
              { label: 'Activity for this mission', icon: 'i-lucide-activity', onSelect: () => desktop.open('activity', { missionId: detail!.mission._id }) },
              ...(!detail.mission.recurringFrom && !demo ? [{ label: detail.mission.schedule ? 'Change schedule…' : 'Repeat…', icon: 'i-lucide-repeat', onSelect: () => scheduleCard?.open() }] : []),
              { label: 'Mark completed', icon: 'i-lucide-check', onSelect: accept },
              { label: 'Archive', icon: 'i-lucide-archive', onSelect: () => updateMission.mutate({ missionId: detail!.mission._id, status: 'archived' }) }
            ]]"
          >
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-ellipsis"
            />
          </UDropdownMenu>
        </header>

        <div
          v-if="detail.mission.instructions || detail.mission.completionCriteria"
          class="grid gap-3 md:grid-cols-2"
        >
          <div
            v-if="detail.mission.instructions"
            class="rounded-lg border border-default p-3"
          >
            <p class="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              Instructions
            </p>
            <p class="text-sm whitespace-pre-wrap">
              {{ detail.mission.instructions }}
            </p>
          </div>
          <div
            v-if="detail.mission.completionCriteria"
            class="rounded-lg border border-default p-3"
          >
            <p class="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              Completion criteria
            </p>
            <p class="text-sm whitespace-pre-wrap">
              {{ detail.mission.completionCriteria }}
            </p>
          </div>
        </div>

        <MissionSchedule
          ref="scheduleCard"
          :mission="detail.mission"
          :configs="configs ?? []"
          :has-tasks="detail.tasks.length > 0"
          @select="select"
          @run-started="runId => desktop.open('agent-run', { runId })"
        />

        <!-- Review -->
        <section
          v-if="detail.mission.report || detail.mission.review"
          class="space-y-3 rounded-lg border p-4"
          :class="detail.mission.status === 'review' ? 'border-(--ui-accent)/50 bg-(--ui-accent)/5' : 'border-default'"
        >
          <div class="flex items-center gap-2">
            <UIcon
              name="i-lucide-file-check"
              class="size-5 text-(--ui-accent)"
            />
            <h3 class="font-semibold">
              {{ detail.mission.report ? 'Completion report' : 'Review findings' }}
            </h3>
            <UButton
              class="ml-auto"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-git-compare"
              @click="desktop.open('files', { tab: 'changes' })"
            >
              Review {{ changes?.length ?? 0 }} changed files
            </UButton>
          </div>
          <p
            v-if="detail.mission.report"
            class="prose-pre text-sm"
          >
            {{ detail.mission.report }}
          </p>
          <div
            v-if="detail.mission.review"
            class="rounded-md border border-default bg-default/60 p-3"
          >
            <p
              v-if="detail.mission.report"
              class="mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase"
            >
              <UIcon
                name="i-lucide-scan-search"
                class="size-3.5"
              />
              Review findings
            </p>
            <p class="prose-pre text-sm">
              {{ detail.mission.review }}
            </p>
          </div>
          <div
            v-if="detail.mission.status === 'review'"
            class="flex flex-wrap items-end gap-2"
          >
            <UTooltip
              :text="workspace?.workerId
                ? `Marks the mission complete and writes ${changes?.length ?? 0} changed files to ${workspace.projectPath ?? 'the project directory'}`
                : 'No worker connected: changes stay in the sandbox until you apply them from Files'"
            >
              <UButton
                icon="i-lucide-check"
                color="success"
                :loading="acceptMission.isPending.value"
                @click="accept"
              >
                {{ workspace?.workerId && changes?.length ? `Accept and apply ${changes.length} ${changes.length === 1 ? 'file' : 'files'}` : 'Accept mission' }}
              </UButton>
            </UTooltip>
            <UInput
              v-model="feedback"
              placeholder="…or describe what to change"
              class="min-w-60 flex-1"
              @keydown.enter="requestChanges"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-undo-2"
              :disabled="!feedback.trim() || !latestRun || demo"
              @click="requestChanges"
            >
              Request changes
            </UButton>
          </div>
        </section>

        <!-- Tasks -->
        <section data-tour="mission-tasks">
          <div class="mb-2 flex items-center gap-3">
            <h3 class="font-semibold">
              Tasks
            </h3>
            <UProgress
              v-if="detail.tasks.length"
              :model-value="progress"
              size="xs"
              class="w-32"
            />
            <span
              v-if="detail.tasks.length"
              class="text-xs text-muted"
            >{{ progress }}%</span>
          </div>
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li
              v-for="t in detail.tasks"
              :key="t._id"
              class="group flex items-center gap-3 px-3 py-2"
            >
              <UCheckbox
                :model-value="t.status === 'done'"
                @update:model-value="v => updateTask.mutate({ taskId: t._id, status: v ? 'done' : 'todo' })"
              />
              <div class="min-w-0 flex-1">
                <p
                  class="text-sm"
                  :class="t.status === 'done' ? 'text-muted line-through' : ''"
                >
                  {{ t.title }}
                </p>
                <p
                  v-if="t.detail"
                  class="text-xs text-muted"
                >
                  {{ t.detail }}
                </p>
                <p
                  v-if="t.dependsOn.length"
                  class="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-dimmed"
                >
                  <UIcon
                    name="i-lucide-link"
                    class="size-3"
                  />
                  after
                  <span
                    v-for="d in t.dependsOn"
                    :key="d"
                    class="rounded bg-elevated px-1"
                  >{{ tasksById.get(d)?.title ?? 'removed task' }}</span>
                </p>
              </div>
              <UBadge
                v-if="isBlocked(t)"
                color="warning"
                variant="subtle"
                size="xs"
              >
                waiting on dependency
              </UBadge>
              <USelect
                :model-value="t.status"
                :items="taskStatusItems"
                size="xs"
                class="w-32"
                @update:model-value="v => updateTask.mutate({ taskId: t._id, status: v as Doc<'tasks'>['status'] })"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-trash-2"
                class="opacity-0 group-hover:opacity-100"
                aria-label="Remove task"
                @click="removeTask.mutate({ taskId: t._id })"
              />
            </li>
            <li class="flex items-center gap-2 px-3 py-2">
              <UIcon
                name="i-lucide-plus"
                class="size-4"
              />
              <UInput
                v-model="newTask"
                variant="none"
                placeholder="Add a task…"
                class="flex-1"
                @keydown.enter="submitTask"
              />
              <USelectMenu
                v-if="detail.tasks.length"
                v-model="newTaskDeps"
                multiple
                :items="detail.tasks.map(t => ({ label: t.title, value: t._id }))"
                value-key="value"
                placeholder="Depends on…"
                size="xs"
                class="w-44"
              />
              <UButton
                size="xs"
                :disabled="!newTask.trim()"
                @click="submitTask"
              >
                Add
              </UButton>
            </li>
          </ul>
        </section>

        <!-- Agents -->
        <section>
          <div class="mb-2 flex items-center gap-3">
            <h3 class="font-semibold">
              Agents
            </h3>
            <UTooltip text="When an agent reports, the next one starts on its own: Planner, then Implementer, then Reviewer. You still approve the plan and accept the result.">
              <USwitch
                :model-value="!!detail.mission.autoHandoff"
                label="Hand off automatically"
                size="sm"
                class="ml-auto"
                @update:model-value="v => updateMission.mutate({ missionId: detail!.mission._id, autoHandoff: v })"
              />
            </UTooltip>
          </div>
          <div
            class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-default bg-elevated/30 p-3"
            data-tour="mission-launch"
          >
            <USelect
              v-model="launchConfig"
              :items="(configs ?? []).map(c => ({ label: c.name, value: c._id, icon: c.icon }))"
              class="w-44"
            />
            <UInput
              v-model="launchNote"
              placeholder="Optional note for this run"
              class="min-w-48 flex-1"
              @keydown.enter="launchAgent"
            />
            <UButton
              icon="i-lucide-rocket"
              data-tour="mission-launch-button"
              :loading="launch.isPending.value"
              :disabled="!launchConfig || demo"
              @click="launchAgent"
            >
              Launch
            </UButton>
          </div>
          <p
            v-if="demo"
            class="mb-3 flex items-center gap-2 text-xs text-muted"
          >
            <UIcon name="i-lucide-flask-conical" />
            {{ DEMO_AGENTS_NOTE }}
          </p>
          <p
            v-else-if="!workspace?.workerId"
            class="mb-3 flex items-center gap-2 text-xs text-warning"
          >
            <UIcon name="i-lucide-unplug" />
            No worker connected — runs will wait in the queue.
            <UButton
              size="xs"
              variant="link"
              @click="desktop.open('settings')"
            >
              Connect one
            </UButton>
          </p>
          <ul class="space-y-1.5">
            <li
              v-for="r in detail.runs"
              :key="r._id"
            >
              <button
                class="flex w-full items-center gap-3 rounded-lg border border-default px-3 py-2 text-left hover:bg-elevated"
                @click="desktop.open('agent-run', { runId: r._id }, r.agentName)"
              >
                <UIcon
                  :name="RUN_STATUS[r.status]?.icon ?? 'i-lucide-bot'"
                  class="size-4"
                  :class="r.status === 'running' ? 'animate-spin' : r.status === 'waiting' ? 'text-warning' : ''"
                />
                <span class="text-sm font-medium">{{ r.agentName }}</span>
                <span class="min-w-0 flex-1 truncate text-xs text-muted">{{ r.summary ?? r.currentTask ?? '' }}</span>
                <UBadge
                  :color="RUN_STATUS[r.status]?.color"
                  variant="subtle"
                  size="xs"
                >
                  {{ RUN_STATUS[r.status]?.label }}
                </UBadge>
                <span class="w-14 text-right text-xs text-dimmed">{{ formatCost(r.costUsd) }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <UModal
      v-model:open="editorOpen"
      :title="editing ? 'Edit mission' : 'New mission'"
      description="Missions keep the objective, instructions and history while agents stop and resume."
      :ui="{ content: 'max-w-xl' }"
    >
      <template #body>
        <form
          class="space-y-4"
          data-tour="mission-form"
          @submit.prevent="saveMission"
        >
          <UFormField
            label="Title"
            required
          >
            <UInput
              v-model="form.title"
              placeholder="Build the billing settings page"
              class="w-full"
              autofocus
            />
          </UFormField>
          <UFormField label="Objective">
            <UTextarea
              v-model="form.objective"
              :rows="3"
              autoresize
              class="w-full"
              placeholder="What should be true when this mission is done?"
            />
          </UFormField>
          <UFormField label="Instructions">
            <UTextarea
              v-model="form.instructions"
              :rows="3"
              autoresize
              class="w-full"
              placeholder="Constraints, conventions, files to look at…"
            />
          </UFormField>
          <UFormField label="Completion criteria">
            <UTextarea
              v-model="form.completionCriteria"
              :rows="2"
              autoresize
              class="w-full"
              placeholder="How you'll judge the result"
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="editorOpen = false"
            >
              Cancel
            </UButton>
            <UButton
              type="submit"
              :disabled="!form.title.trim()"
            >
              {{ editing ? 'Save' : 'Create mission' }}
            </UButton>
          </div>
        </form>
      </template>
    </UModal>
  </div>
</template>
