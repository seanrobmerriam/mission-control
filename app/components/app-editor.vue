<script setup lang="ts">
import { api } from '~~/convex/_generated/api'

const props = defineProps<{ windowId: string, path: string }>()
const { workspace } = useWorkspace()
const convex = useConvexClient()
const toast = useToast()

const { data: file } = useConvexQuery(api.file.getByPath, () => ({ sandboxId: workspace.value?.sandboxId, path: props.path }))
const { text, loading } = useFileText(() => file.value?.url)
const draft = ref('')
const dirty = ref(false)
const saving = ref(false)

watch(text, (t) => {
  if (!dirty.value) draft.value = t ?? ''
}, { immediate: true })

async function save() {
  if (!workspace.value) return
  saving.value = true
  try {
    const r = await convex.action(api.run.writeFile, {
      sandboxId: workspace.value.sandboxId,
      sessionId: workspace.value.terminalSessionId,
      path: props.path,
      content: draft.value
    })
    if (r.exitCode !== 0) throw new Error(r.stderr)
    dirty.value = false
    toast.add({ title: 'Saved to sandbox', description: props.path, icon: 'i-lucide-check', color: 'success', duration: 2000 })
  } catch (err) {
    toast.add({ title: 'Save failed', description: String(err), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex items-center gap-2 border-b border-default px-3 py-1.5">
      <span class="truncate font-mono text-xs">{{ path.replace(/^\/project\//, '') }}</span>
      <UBadge
        v-if="file?.isNew"
        size="xs"
        color="success"
        variant="subtle"
      >
        new
      </UBadge>
      <UBadge
        v-else-if="file?.baseUrl"
        size="xs"
        color="warning"
        variant="subtle"
      >
        modified
      </UBadge>
      <span
        v-if="dirty"
        class="text-xs text-warning"
      >unsaved</span>
      <UButton
        class="ml-auto"
        size="xs"
        icon="i-lucide-save"
        :loading="saving"
        :disabled="!dirty"
        @click="save"
      >
        Save
      </UButton>
    </div>
    <div
      v-if="loading && !draft"
      class="p-4 text-sm text-muted"
    >
      Loading…
    </div>
    <p
      v-else-if="file === null"
      class="p-4 text-sm text-muted"
    >
      This file no longer exists in the sandbox.
    </p>
    <textarea
      v-else
      v-model="draft"
      spellcheck="false"
      class="min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-xs leading-5 outline-none"
      @input="dirty = true"
      @keydown.meta.s.prevent="save"
    />
  </div>
</template>
