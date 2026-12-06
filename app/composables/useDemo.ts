import { api } from '~~/convex/_generated/api'

/**
 * Whether this is a public demo deployment (DEMO_MODE=1 on Convex).
 * Demo deployments have no workers, so anything that runs agents or touches a project directory is off.
 */
export function useDemo() {
  const { data } = useConvexQuery(api.demo.status, {})
  return {
    demo: computed(() => !!data.value?.demo),
    /** False until the deployment has said whether it's a demo. */
    known: computed(() => data.value !== undefined)
  }
}

export const DEMO_AGENTS_NOTE = 'Agents run on your own machine through a local worker, which is turned off in this demo. Run Mission Control locally to try them.'
