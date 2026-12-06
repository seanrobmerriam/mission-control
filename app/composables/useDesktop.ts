import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'
import { APPS } from '~/utils/apps'
import type { AppId } from '~/utils/apps'

export interface DesktopWindow {
  id: string
  app: AppId
  title: string
  props?: Record<string, string>
  x: number
  y: number
  w: number
  h: number
  z: number
  minimized: boolean
  maximized: boolean
}

function windowKey(app: string, props?: Record<string, string>) {
  return APPS[app as AppId]?.multi ? `${app}:${JSON.stringify(props ?? {})}` : app
}

/**
 * Window manager for the current workspace's desktop.
 * The layout lives in Convex, so closing the browser and coming back restores it.
 */
export function useDesktop() {
  const windows = useState<DesktopWindow[]>('mc:windows', () => [])
  const loadedFor = useState<string | null>('mc:windowsLoadedFor', () => null)
  const focusedId = computed(() => {
    const visible = windows.value.filter(w => !w.minimized)
    return visible.length ? visible.reduce((a, b) => (a.z > b.z ? a : b)).id : null
  })

  const topZ = () => windows.value.reduce((m, w) => Math.max(m, w.z), 0)

  function focus(id: string) {
    const win = windows.value.find(w => w.id === id)
    if (!win) return
    win.minimized = false
    if (win.z !== topZ()) win.z = topZ() + 1
  }

  function open(app: AppId, props?: Record<string, string>, title?: string) {
    const key = windowKey(app, props)
    const existing = windows.value.find(w => windowKey(w.app, w.props) === key)
    if (existing) {
      if (props && !APPS[app].multi) existing.props = { ...existing.props, ...props }
      if (title) existing.title = title
      focus(existing.id)
      return existing.id
    }
    const def = APPS[app]
    const vw = import.meta.client ? window.innerWidth : 1440
    const vh = import.meta.client ? window.innerHeight : 900
    const n = windows.value.length
    const w = Math.min(def.size.w, vw - 40)
    const h = Math.min(def.size.h, vh - 140)
    const win: DesktopWindow = {
      id: `${app}-${Date.now().toString(36)}`,
      app,
      title: title ?? def.title,
      props,
      x: Math.max(12, Math.round((vw - w) / 2) + ((n % 6) - 2) * 28),
      y: Math.max(48, Math.round((vh - h) / 2) - 30 + ((n % 6) - 2) * 24),
      w,
      h,
      z: topZ() + 1,
      minimized: false,
      maximized: false
    }
    windows.value.push(win)
    return win.id
  }

  function close(id: string) {
    windows.value = windows.value.filter(w => w.id !== id)
  }

  function minimize(id: string) {
    const win = windows.value.find(w => w.id === id)
    if (win) win.minimized = true
  }

  function toggleMaximize(id: string) {
    const win = windows.value.find(w => w.id === id)
    if (win) win.maximized = !win.maximized
    if (win) focus(id)
  }

  function setProps(id: string, props: Record<string, string>) {
    const win = windows.value.find(w => w.id === id)
    if (win) win.props = { ...win.props, ...props }
  }

  function patch(id: string, fields: Partial<Pick<DesktopWindow, 'x' | 'y' | 'w' | 'h'>>) {
    const win = windows.value.find(w => w.id === id)
    if (win) Object.assign(win, fields)
  }

  function setTitle(id: string, title: string) {
    const win = windows.value.find(w => w.id === id)
    if (win && win.title !== title) win.title = title
  }

  return { windows, loadedFor, focusedId, open, close, focus, minimize, toggleMaximize, setProps, setTitle, patch }
}

/** Load the workspace's saved layout and keep saving changes. Call once, from the desktop shell. */
export function useDesktopPersistence(workspaceId: Ref<Id<'workspaces'> | undefined>) {
  const { windows, loadedFor } = useDesktop()
  const convex = useConvexClient()
  const saveLayout = useConvexMutation(api.layouts.save)
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let lastSaved = ''

  watch(workspaceId, async (id, prev) => {
    if (saveTimer && prev) {
      clearTimeout(saveTimer)
      await saveLayout.mutate({ workspaceId: prev, windows: windows.value })
    }
    clearTimeout(saveTimer)
    saveTimer = undefined
    loadedFor.value = null
    windows.value = []
    if (!id) return
    const layout = await convex.query(api.layouts.get, { workspaceId: id })
    if (workspaceId.value !== id) return
    windows.value = (layout?.windows ?? []).filter(w => w.app in APPS) as DesktopWindow[]
    lastSaved = JSON.stringify(windows.value)
    loadedFor.value = id
  }, { immediate: true })

  watch(windows, (wins) => {
    const id = workspaceId.value
    if (!id || loadedFor.value !== id) return
    const snapshot = JSON.stringify(wins)
    if (snapshot === lastSaved) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      lastSaved = snapshot
      saveTimer = undefined
      saveLayout.mutate({ workspaceId: id, windows: JSON.parse(snapshot) })
    }, 600)
  }, { deep: true })

  if (import.meta.client) {
    window.addEventListener('beforeunload', () => {
      const id = workspaceId.value
      // Only flush a layout that was actually loaded for this workspace,
      // never the empty desktop shown while it loads.
      if (saveTimer && id && loadedFor.value === id) saveLayout.mutate({ workspaceId: id, windows: windows.value })
    })
  }
}
