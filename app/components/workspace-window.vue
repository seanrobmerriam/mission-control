<script setup lang="ts">
import type { DesktopWindow } from '~/composables/useDesktop'
import { APPS } from '~/utils/apps'

const props = defineProps<{ win: DesktopWindow, focused: boolean }>()
const desktop = useDesktop()

const TASKBAR = 44
const DOCK = 84

const style = computed(() => {
  const w = props.win
  if (w.maximized) return { left: '8px', top: '8px', right: '8px', bottom: `${DOCK}px`, zIndex: w.z }
  return { left: `${w.x}px`, top: `${w.y - TASKBAR}px`, width: `${w.w}px`, height: `${w.h}px`, zIndex: w.z }
})

function startDrag(e: PointerEvent) {
  if (props.win.maximized || (e.target as HTMLElement).closest('button')) return
  desktop.focus(props.win.id)
  const startX = e.clientX
  const startY = e.clientY
  const ox = props.win.x
  const oy = props.win.y
  const move = (ev: PointerEvent) => {
    desktop.patch(props.win.id, {
      x: Math.min(window.innerWidth - 80, Math.max(-props.win.w + 120, ox + ev.clientX - startX)),
      y: Math.min(window.innerHeight - 60, Math.max(TASKBAR, oy + ev.clientY - startY))
    })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function startResize(e: PointerEvent) {
  e.preventDefault()
  e.stopPropagation()
  desktop.focus(props.win.id)
  const startX = e.clientX
  const startY = e.clientY
  const ow = props.win.w
  const oh = props.win.h
  const move = (ev: PointerEvent) => {
    desktop.patch(props.win.id, {
      w: Math.max(360, ow + ev.clientX - startX),
      h: Math.max(240, oh + ev.clientY - startY)
    })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
</script>

<template>
  <section
    v-show="!win.minimized"
    class="absolute flex flex-col overflow-hidden rounded-xl border bg-default/95 shadow-2xl backdrop-blur-xl transition-[box-shadow,border-color]"
    :class="focused ? 'border-accented shadow-(--color-sand-900)/25' : 'border-default shadow-(--color-sand-900)/10'"
    :style="style"
    role="dialog"
    :aria-label="win.title"
    @pointerdown="desktop.focus(win.id)"
  >
    <header
      class="flex h-9 shrink-0 cursor-default items-center gap-2 border-b border-default bg-elevated/60 px-3"
      @pointerdown="startDrag"
      @dblclick="desktop.toggleMaximize(win.id)"
    >
      <UIcon
        :name="APPS[win.app].icon"
        class="size-4 shrink-0"
        :class="focused ? '' : 'opacity-60'"
      />
      <span
        class="truncate text-sm font-medium"
        :class="focused ? 'text-highlighted' : 'text-muted'"
      >{{ win.title }}</span>
      <div class="ml-auto flex items-center gap-0.5">
        <UButton
          icon="i-lucide-minus"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Minimize"
          @click="desktop.minimize(win.id)"
        />
        <UButton
          :icon="win.maximized ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
          size="xs"
          color="neutral"
          variant="ghost"
          :aria-label="win.maximized ? 'Restore' : 'Maximize'"
          @click="desktop.toggleMaximize(win.id)"
        />
        <UButton
          icon="i-lucide-x"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Close"
          @click="desktop.close(win.id)"
        />
      </div>
    </header>
    <div class="relative min-h-0 flex-1 select-text">
      <slot />
    </div>
    <div
      v-if="!win.maximized"
      class="absolute right-0 bottom-0 size-4 cursor-se-resize"
      @pointerdown="startResize"
    />
  </section>
</template>
