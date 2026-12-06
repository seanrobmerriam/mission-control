<script setup lang="ts">
import { Terminal } from '@wterm/vue'
import type { WTerm } from '@wterm/vue'
import { BashShell } from '@wterm/just-bash'
import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'

const props = defineProps<{ windowId: string, runId?: string, n?: string }>()
const desktop = useDesktop()
const { workspace, workspaceId } = useWorkspace()
const convex = useConvexClient()

const { data: runs } = useConvexQuery(api.agents.listRuns, () => ({ workspaceId: workspaceId.value }))
const mode = computed({
  get: () => props.runId || 'shell',
  set: v => desktop.setProps(props.windowId, { runId: v === 'shell' ? '' : v })
})
const sources = computed(() => [
  { label: 'Workspace shell', value: 'shell', icon: 'i-lucide-square-terminal' },
  ...(runs.value ?? []).map(r => ({ label: `${r.agentName} · ${r.missionTitle}`, value: r._id, icon: 'i-lucide-bot' }))
])

let term: WTerm | null = null
let shell: BashShell | null = null
const termKey = ref(0)

// ---- Interactive shell: wterm's line editor, executing in the Convex sandbox
async function startShell() {
  const ws = workspace.value
  if (!term || !ws) return
  const session = await convex.query(api.session.get, { sessionId: ws.terminalSessionId })
  const cwd = session?.cwd ?? '/project'
  shell = new BashShell({
    cwd,
    greeting: [
      `\x1b[1;33mMission Control\x1b[0m sandbox · \x1b[2m${ws.name}\x1b[0m`,
      '\x1b[2mCommands run in the shared workspace sandbox (just-bash on Convex). Agents see the same files.\x1b[0m',
      ''
    ],
    prompt: c => `\x1b[33m${ws.name}\x1b[0m:\x1b[36m${c.replace(/^\/project/, '~')}\x1b[0m$ `
  })
  const t = term
  await shell.attach(data => t.write(data))
  // Swap the in-browser interpreter for the Convex-backed sandbox.
  const remote = {
    exec: async (command: string) => {
      const r = await convex.action(api.run.exec, { sandboxId: ws.sandboxId, sessionId: ws.terminalSessionId, command })
      return { stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode, env: { PWD: r.cwd } }
    }
  };
  (shell as unknown as { _bash: unknown })._bash = remote
}

// ---- Agent output: replay a run's command log, live
const { data: runEvents } = useConvexQuery(api.events.list, () => ({ runId: (props.runId || undefined) as Id<'agentRuns'> | undefined, limit: 1000 }))
let written = 0
function writeRunEvents() {
  if (!term || !props.runId || !runEvents.value) return
  const evs = runEvents.value.filter(e => e.toolName === 'bash' || e.kind === 'status' || e.kind === 'error')
  for (const e of evs.slice(written)) {
    const body = (e.body ?? '').replace(/\n/g, '\r\n')
    if (e.kind === 'tool_call') term.write(`\x1b[33m$\x1b[0m ${body}\r\n`)
    else if (e.kind === 'tool_result') term.write(`${body}\r\n\r\n`)
    else term.write(`\x1b[2m# ${e.title}\x1b[0m\r\n`)
  }
  written = evs.length
}
watch(runEvents, writeRunEvents)

function onReady(wt: WTerm) {
  term = wt
  written = 0
  if (props.runId) {
    term.write(`\x1b[2m# Execution output (read-only). Select "Workspace shell" to type commands.\x1b[0m\r\n\r\n`)
    writeRunEvents()
  } else {
    startShell()
  }
}

function onData(data: string) {
  if (!props.runId) shell?.handleInput(data)
}

watch(() => props.runId, () => {
  shell = null
  term = null
  termKey.value++
})

watch(mode, () => {
  const run = runs.value?.find(r => r._id === props.runId)
  desktop.setTitle(props.windowId, run ? `Terminal — ${run.agentName}` : 'Terminal')
}, { immediate: true })
</script>

<template>
  <div class="flex h-full flex-col bg-muted">
    <div class="flex items-center gap-2 border-b border-default px-2 py-1">
      <USelect
        v-model="mode"
        :items="sources"
        size="xs"
        class="w-72"
      />
      <span class="ml-auto text-xs text-dimmed">{{ props.runId ? 'read-only' : 'interactive' }}</span>
    </div>
    <ClientOnly>
      <Terminal
        :key="termKey"
        class="min-h-0 flex-1 p-2"
        auto-resize
        cursor-blink
        @ready="onReady"
        @data="onData"
      />
    </ClientOnly>
  </div>
</template>
