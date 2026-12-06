import { api } from '~~/convex/_generated/api'
import type { Id } from '~~/convex/_generated/dataModel'

const STORAGE_KEY = 'mission-control:workspace'

/** The workspace whose desktop is showing. Remembered across browser sessions. */
export function useWorkspace() {
  const workspaceId = useState<Id<'workspaces'> | undefined>('mc:workspaceId', () => {
    if (import.meta.client) return (localStorage.getItem(STORAGE_KEY) as Id<'workspaces'> | null) ?? undefined
    return undefined
  })
  const { data: workspaces, isPending } = useConvexQuery(api.workspaces.list, {})
  const workspace = computed(() => workspaces.value?.find(w => w._id === workspaceId.value) ?? null)

  function select(id: Id<'workspaces'> | undefined) {
    workspaceId.value = id
    if (import.meta.client) {
      if (id) localStorage.setItem(STORAGE_KEY, id)
      else localStorage.removeItem(STORAGE_KEY)
    }
  }

  return { workspaceId, workspace, workspaces, isPending, select }
}
