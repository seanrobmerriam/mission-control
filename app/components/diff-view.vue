<script setup lang="ts">
import { diffLines } from 'diff'

const props = defineProps<{ before: string, after: string }>()

interface Line { kind: 'add' | 'del' | 'ctx' | 'gap', text: string, a?: number, b?: number }

const lines = computed<Line[]>(() => {
  const out: Line[] = []
  let a = 1
  let b = 1
  for (const part of diffLines(props.before, props.after)) {
    const rows = part.value.replace(/\n$/, '').split('\n')
    if (part.added) rows.forEach(t => out.push({ kind: 'add', text: t, b: b++ }))
    else if (part.removed) rows.forEach(t => out.push({ kind: 'del', text: t, a: a++ }))
    else {
      const keep = 3
      if (rows.length > keep * 2 + 1) {
        rows.slice(0, keep).forEach(t => out.push({ kind: 'ctx', text: t, a: a++, b: b++ }))
        out.push({ kind: 'gap', text: `… ${rows.length - keep * 2} unchanged lines` })
        a += rows.length - keep * 2
        b += rows.length - keep * 2
        rows.slice(-keep).forEach(t => out.push({ kind: 'ctx', text: t, a: a++, b: b++ }))
      } else {
        rows.forEach(t => out.push({ kind: 'ctx', text: t, a: a++, b: b++ }))
      }
    }
  }
  // Trim leading/trailing context gaps for brand-new or deleted files.
  return out
})
</script>

<template>
  <div class="font-mono text-xs leading-5">
    <div
      v-for="(l, i) in lines"
      :key="i"
      class="flex"
      :class="{
        'bg-success/10': l.kind === 'add',
        'bg-error/10': l.kind === 'del',
        'bg-muted text-dimmed italic': l.kind === 'gap'
      }"
    >
      <span class="w-10 shrink-0 pr-2 text-right text-dimmed select-none">{{ l.a ?? '' }}</span>
      <span class="w-10 shrink-0 pr-2 text-right text-dimmed select-none">{{ l.b ?? '' }}</span>
      <span
        class="w-4 shrink-0 select-none"
        :class="l.kind === 'add' ? 'text-success' : l.kind === 'del' ? 'text-error' : ''"
      >{{ l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : '' }}</span>
      <span class="pr-3 whitespace-pre-wrap break-all">{{ l.text }}</span>
    </div>
  </div>
</template>
