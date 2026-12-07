<script setup lang="ts">
import { ConvexError } from 'convex/values'
import { api } from '~~/convex/_generated/api'
import type { Doc, Id } from '~~/convex/_generated/dataModel'
import { MISSION_STATUS, timeAgo } from '~/utils/format'
import type { ScheduleForm } from '~/utils/schedule'
import { FREQUENCIES, HOUR_STEPS, WEEKDAYS, browserTimeZone, buildSchedule, defaultScheduleForm, formatWhen, parseSchedule } from '~/utils/schedule'

/** The Repeat card on a mission, and the dialog that sets its schedule. */
const props = defineProps<{ mission: Doc<'missions'>, configs: Doc<'agentConfigs'>[], hasTasks: boolean }>()
const emit = defineEmits<{ 'select': [id: Id<'missions'>], 'run-started': [runId: Id<'agentRuns'>] }>()
const now = useNow()
const toast = useToast()
const { demo } = useDemo()

const { data: overview } = useConvexQuery(api.schedules.overview, () => ({ missionId: props.mission._id }))
const setSchedule = useConvexMutation(api.schedules.set)
const clearSchedule = useConvexMutation(api.schedules.clear)
const runNow = useConvexMutation(api.schedules.runNow)

const schedule = computed(() => props.mission.schedule)
const agentName = computed(() => props.configs.find(c => c._id === schedule.value?.agentConfigId)?.name ?? 'a deleted agent')

function message(err: unknown) {
  return err instanceof ConvexError ? String(err.data) : err instanceof Error ? err.message : String(err)
}

// ---- dialog
const open = ref(false)
const form = reactive<ScheduleForm>(defaultScheduleForm())
const agentId = ref<Id<'agentConfigs'> | undefined>()
const tz = browserTimeZone()
const preview = computed(() => buildSchedule(form))

/** A sensible first agent: the Planner when there are no tasks yet, otherwise the Implementer. */
function defaultAgent() {
  const byRole = (role: Doc<'agentConfigs'>['role']) => props.configs.find(c => c.role === role)?._id
  return (props.hasTasks ? byRole('implementer') : byRole('planner')) ?? props.configs[0]?._id
}

function openDialog() {
  Object.assign(form, schedule.value ? parseSchedule(schedule.value.cronspec) : defaultScheduleForm())
  agentId.value = schedule.value?.agentConfigId ?? defaultAgent()
  open.value = true
}
defineExpose({ open: openDialog })

async function save() {
  if (!agentId.value) return
  const { cronspec, label } = preview.value
  try {
    await setSchedule.mutate({ missionId: props.mission._id, cronspec, label, tz, agentConfigId: agentId.value })
    open.value = false
  } catch (err) {
    toast.add({ title: 'Couldn\'t save the schedule', description: message(err), color: 'error' })
  }
}

async function start() {
  try {
    const runId = await runNow.mutate({ missionId: props.mission._id })
    if (runId) emit('run-started', runId)
  } catch (err) {
    toast.add({ title: 'Couldn\'t start it', description: message(err), color: 'error' })
  }
}
</script>

<template>
  <!-- An occurrence: point back to the recurring mission. -->
  <p
    v-if="overview?.template"
    class="flex items-center gap-1.5 text-xs text-muted"
  >
    <UIcon
      name="i-lucide-repeat"
      class="size-3.5"
    />
    Occurrence of
    <UButton
      size="xs"
      variant="link"
      class="p-0"
      @click="emit('select', overview.template._id)"
    >
      {{ overview.template.title }}
    </UButton>
  </p>

  <section
    v-else-if="schedule"
    class="space-y-3 rounded-lg border border-default p-4"
  >
    <div class="flex flex-wrap items-center gap-2">
      <UIcon
        name="i-lucide-repeat"
        class="size-5 text-primary"
      />
      <h3 class="font-semibold">
        {{ schedule.label }}
      </h3>
      <span class="text-xs text-muted">{{ schedule.tz }}</span>
      <div class="ml-auto flex gap-1">
        <UButton
          size="xs"
          icon="i-lucide-play"
          :loading="runNow.isPending.value"
          :disabled="demo"
          @click="start"
        >
          Run now
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-pencil"
          :disabled="demo"
          @click="openDialog"
        >
          Edit
        </UButton>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-repeat-off"
          @click="clearSchedule.mutate({ missionId: mission._id })"
        >
          Stop repeating
        </UButton>
      </div>
    </div>
    <p class="text-sm text-toned">
      Each time, a copy of this mission and its tasks is created and {{ agentName }} is launched on it.
      <template v-if="overview?.nextRunAt">
        Next: <span class="font-medium text-highlighted">{{ formatWhen(overview.nextRunAt) }}</span>.
      </template>
    </p>
    <p
      v-if="schedule.lastSkipped"
      class="flex items-center gap-1.5 text-xs text-warning"
    >
      <UIcon name="i-lucide-skip-forward" />
      {{ schedule.lastSkipped }}
    </p>
    <div
      v-if="overview?.occurrences.length"
      class="space-y-1"
    >
      <p class="text-xs font-semibold tracking-wide text-muted uppercase">
        Recent occurrences
      </p>
      <button
        v-for="o in overview.occurrences"
        :key="o._id"
        class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-elevated"
        @click="emit('select', o._id)"
      >
        <span class="min-w-0 flex-1 truncate">{{ o.title }}</span>
        <UBadge
          :color="MISSION_STATUS[o.status]?.color"
          variant="subtle"
          size="xs"
        >
          {{ MISSION_STATUS[o.status]?.label }}
        </UBadge>
        <span class="w-16 text-right text-xs text-dimmed">{{ timeAgo(o.createdAt, now) }}</span>
      </button>
    </div>
  </section>

  <UModal
    v-model:open="open"
    title="Repeat this mission"
    description="On each run, a copy of the mission with its tasks reset is created and the agent you pick is launched on it. A run is skipped while the previous copy is still open."
  >
    <template #body>
      <form
        class="space-y-4"
        @submit.prevent="save"
      >
        <UFormField label="Repeat">
          <USelect
            v-model="form.frequency"
            :items="FREQUENCIES"
            class="w-full"
          />
        </UFormField>
        <div class="flex gap-3">
          <UFormField
            v-if="form.frequency === 'hourly'"
            label="Every"
          >
            <USelect
              v-model="form.everyHours"
              :items="HOUR_STEPS.map(h => ({ label: h === 1 ? '1 hour' : `${h} hours`, value: h }))"
              class="w-32"
            />
          </UFormField>
          <UFormField
            v-if="form.frequency === 'weekly'"
            label="On"
          >
            <USelect
              v-model="form.weekday"
              :items="WEEKDAYS.map((d, i) => ({ label: d, value: i }))"
              class="w-36"
            />
          </UFormField>
          <UFormField
            v-if="['daily', 'weekdays', 'weekly'].includes(form.frequency)"
            label="At"
          >
            <UInput
              v-model="form.time"
              type="time"
              class="w-32"
            />
          </UFormField>
          <UFormField
            v-if="form.frequency === 'custom'"
            label="Cron schedule"
            :help="`minute hour day-of-month month day-of-week, in ${tz}`"
            class="flex-1"
          >
            <UInput
              v-model="form.cronspec"
              placeholder="0 9 * * 1"
              class="w-full font-mono"
            />
          </UFormField>
        </div>
        <UFormField
          label="Agent to start"
          help="With Hand off automatically on, the agents after it follow on their own."
        >
          <USelect
            v-model="agentId"
            :items="configs.map(c => ({ label: c.name, value: c._id, icon: c.icon }))"
            class="w-full"
          />
        </UFormField>
        <p class="flex items-center gap-1.5 text-sm text-muted">
          <UIcon name="i-lucide-calendar-clock" />
          {{ preview.label }} ({{ tz }})
        </p>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="open = false"
          >
            Cancel
          </UButton>
          <UButton
            type="submit"
            icon="i-lucide-repeat"
            :loading="setSchedule.isPending.value"
            :disabled="!agentId || !preview.cronspec"
          >
            {{ schedule ? 'Save schedule' : 'Repeat' }}
          </UButton>
        </div>
      </form>
    </template>
  </UModal>
</template>
