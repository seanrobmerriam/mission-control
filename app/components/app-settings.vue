<script setup lang="ts">
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'
import { WORKER_ONLINE_MS, timeAgo } from '~/utils/format'

defineProps<{ windowId: string }>()
const { workspace, select, workspaces } = useWorkspace()
const now = useNow()
const { data: workers } = useConvexQuery(api.workers.list, {})
const rename = useConvexMutation(api.workspaces.rename)
const connect = useConvexMutation(api.workspaces.connectWorker)
const requestImport = useConvexMutation(api.workspaces.requestImport)
const remove = useConvexMutation(api.workspaces.remove)
const setChecks = useConvexMutation(api.workspaces.setChecks)
const { demo } = useDemo()

// Checks are edited locally and saved together.
type Check = { name: string, command: string, askFirst: boolean }
const checks = ref<Check[]>([])
watch(() => workspace.value?.checks, c => (checks.value = (c ?? []).map(x => ({ ...x }))), { immediate: true })
const checksDirty = computed(() => JSON.stringify(checks.value) !== JSON.stringify(workspace.value?.checks ?? []))
function addCheck() {
  checks.value.push({ name: '', command: '', askFirst: true })
}
async function saveChecks() {
  if (!workspace.value) return
  await setChecks.mutate({ workspaceId: workspace.value._id, checks: checks.value })
}

const name = ref('')
watch(() => workspace.value?.name, n => (name.value = n ?? ''), { immediate: true })

const online = (w: { lastSeenAt: number }) => now.value - w.lastSeenAt < WORKER_ONLINE_MS
const confirmDelete = ref(false)

async function doRemove() {
  if (!workspace.value) return
  const id = workspace.value._id
  select(workspaces.value?.find(w => w._id !== id)?._id)
  await remove.mutate({ workspaceId: id })
  confirmDelete.value = false
}
</script>

<template>
  <div
    v-if="workspace"
    class="h-full space-y-6 overflow-y-auto p-5"
  >
    <section class="space-y-2">
      <h3 class="font-semibold">
        Workspace
      </h3>
      <div class="flex gap-2">
        <UInput
          v-model="name"
          class="flex-1"
        />
        <UButton
          :disabled="!name.trim() || name === workspace.name"
          @click="rename.mutate({ workspaceId: workspace._id, name: name.trim() })"
        >
          Rename
        </UButton>
      </div>
    </section>

    <section
      v-if="demo"
      class="space-y-2"
    >
      <h3 class="font-semibold">
        Project directory, worker & checks
      </h3>
      <p class="flex gap-2 rounded-lg border border-default bg-elevated/40 p-3 text-sm text-muted">
        <UIcon
          name="i-lucide-flask-conical"
          class="mt-0.5 size-4 shrink-0"
        />
        {{ DEMO_AGENTS_NOTE }}
      </p>
    </section>

    <section
      v-if="!demo"
      class="space-y-3"
    >
      <div>
        <h3 class="font-semibold">
          Project directory & worker
        </h3>
        <p class="text-sm text-muted">
          A worker runs on your machine. It imports a project directory into this workspace's sandbox, runs agents with your local Claude Code sign-in, and writes reviewed changes back to disk.
        </p>
      </div>
      <pre class="rounded-md border border-default bg-muted px-3 py-2 font-mono text-xs">pnpm worker --dir /path/to/your/project</pre>

      <div
        v-if="workspace.projectPath"
        class="flex items-center gap-2 rounded-lg border border-default p-3 text-sm"
      >
        <UIcon
          name="i-lucide-folder-git-2"
          class="size-5"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate font-mono text-xs">
            {{ workspace.projectPath }}
          </p>
          <p class="text-xs text-muted">
            <template v-if="workspace.importStatus === 'ready'">
              Imported {{ workspace.importedFiles ?? 0 }} files
            </template>
            <template v-else-if="workspace.importStatus === 'error'">
              <span class="text-error">Import failed: {{ workspace.importError }}</span>
            </template>
            <template v-else>
              Import {{ workspace.importStatus }}…
            </template>
          </p>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          @click="requestImport.mutate({ workspaceId: workspace._id })"
        >
          Re-import
        </UButton>
      </div>

      <ul class="divide-y divide-default rounded-lg border border-default">
        <li
          v-if="!workers?.length"
          class="p-3 text-sm text-muted"
        >
          No workers have connected yet.
        </li>
        <li
          v-for="w in workers"
          :key="w._id"
          class="flex items-center gap-3 p-3"
        >
          <span
            class="size-2 rounded-full"
            :class="online(w) ? 'bg-success' : 'bg-accented'"
          />
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">
              {{ w.name }}
            </p>
            <p class="truncate font-mono text-xs text-muted">
              {{ w.projectPath }}
            </p>
            <p class="text-xs text-dimmed">
              {{ online(w) ? 'online' : `last seen ${timeAgo(w.lastSeenAt, now)}` }} · v{{ w.version }}
            </p>
          </div>
          <UBadge
            v-if="workspace.workerId === w._id"
            color="success"
            variant="subtle"
          >
            Connected
          </UBadge>
          <UButton
            v-else
            size="sm"
            :disabled="!online(w)"
            @click="connect.mutate({ workspaceId: workspace._id, workerId: w._id as Id<'workers'> })"
          >
            Connect
          </UButton>
        </li>
      </ul>
    </section>

    <section
      v-if="!demo"
      class="space-y-3"
    >
      <div>
        <h3 class="font-semibold">
          Checks
        </h3>
        <p class="text-sm text-muted">
          Tests, builds and linters agents can run with <code class="font-mono text-xs">run_check</code>. They run on the worker's machine in a scratch copy of the project with the sandbox changes applied, so the code agents wrote executes there. Your project directory is not changed.
        </p>
      </div>
      <ul class="space-y-2">
        <li
          v-for="(check, i) in checks"
          :key="i"
          class="flex items-center gap-2"
        >
          <UInput
            v-model="check.name"
            placeholder="test"
            class="w-28"
          />
          <UInput
            v-model="check.command"
            placeholder="pnpm test"
            class="flex-1 font-mono"
          />
          <UTooltip text="Ask in the Inbox before every run">
            <UCheckbox
              v-model="check.askFirst"
              label="Ask first"
            />
          </UTooltip>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-trash-2"
            aria-label="Remove check"
            @click="checks.splice(i, 1)"
          />
        </li>
      </ul>
      <div class="flex gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-plus"
          @click="addCheck"
        >
          Add check
        </UButton>
        <UButton
          size="sm"
          :disabled="!checksDirty"
          :loading="setChecks.isPending.value"
          @click="saveChecks"
        >
          Save checks
        </UButton>
      </div>
    </section>

    <section
      v-if="!workspace.demo"
      class="space-y-2"
    >
      <h3 class="font-semibold text-error">
        Danger zone
      </h3>
      <div class="flex items-center gap-3 rounded-lg border border-error/40 p-3">
        <p class="flex-1 text-sm text-muted">
          Delete this workspace, its missions, agent history and sandbox files. Your project directory on disk is not touched.
        </p>
        <UButton
          v-if="!confirmDelete"
          color="error"
          variant="soft"
          @click="confirmDelete = true"
        >
          Delete
        </UButton>
        <UButton
          v-else
          color="error"
          :loading="remove.isPending.value"
          @click="doRemove"
        >
          Confirm delete
        </UButton>
      </div>
    </section>
  </div>
</template>
