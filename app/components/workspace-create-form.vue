<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'
import { WORKER_ONLINE_MS } from '~/utils/format'

const emit = defineEmits<{ created: [id: Id<'workspaces'>] }>()
const { select } = useWorkspace()
const now = useNow()
const { data: workers } = useConvexQuery(api.workers.list, {})
const create = useConvexMutation(api.workspaces.create)
const { demo } = useDemo()

const name = ref('')
const workerId = ref<Id<'workers'> | undefined>()
const items = computed(() => (workers.value ?? []).map(w => ({
  label: `${w.name} — ${w.projectPath}`,
  value: w._id,
  icon: now.value - w.lastSeenAt < WORKER_ONLINE_MS ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'
})))

watch(workers, (list) => {
  if (!workerId.value && list?.length) {
    const online = list.find(w => now.value - w.lastSeenAt < WORKER_ONLINE_MS)
    if (online) {
      workerId.value = online._id
      if (!name.value) name.value = online.projectPath.split('/').pop() ?? ''
    }
  }
}, { immediate: true })

async function submit() {
  if (!name.value.trim()) return
  const id = await create.mutate({ name: name.value.trim(), workerId: workerId.value })
  select(id)
  emit('created', id)
}
</script>

<template>
  <form
    class="space-y-4"
    @submit.prevent="submit"
  >
    <UFormField
      label="Workspace name"
      required
      data-tour="workspace-name"
    >
      <UInput
        v-model="name"
        placeholder="billing-app"
        class="w-full"
        autofocus
      />
    </UFormField>
    <div
      v-if="!demo"
      class="space-y-4"
      data-tour="workspace-worker"
    >
      <UFormField
        label="Project directory"
        help="Directories are connected through a local worker. Start one with the command below, then pick it here."
      >
        <USelect
          v-model="workerId"
          :items="items"
          placeholder="No worker yet — connect later in Settings"
          class="w-full"
        />
      </UFormField>
      <pre class="rounded-md border border-default bg-muted px-3 py-2 font-mono text-xs text-toned">pnpm worker --dir /path/to/your/project</pre>
    </div>
    <UButton
      type="submit"
      data-tour="workspace-create"
      block
      :loading="create.isPending.value"
      :disabled="!name.trim()"
      icon="i-lucide-plus"
    >
      Create workspace
    </UButton>
  </form>
</template>
