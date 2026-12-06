import { driver } from 'driver.js'
import type { DriveStep, Driver } from 'driver.js'

const SEEN_KEY = 'mc:tour-seen'

let tour: Driver | undefined

const at = (name: string) => `[data-tour="${name}"]`

/**
 * The guided tour: create a workspace, connect a worker, create a mission,
 * add tasks, assign an agent, then review the result.
 *
 * Steps that ask the user to do something (create the workspace, click New,
 * fill in the mission) advance when they do it. Everything else uses Next.
 */
export function useGuidedTour() {
  const desktop = useDesktop()
  const { workspace } = useWorkspace()
  const active = useState('mc:tourActive', () => false)
  const { demo } = useDemo()

  function buildSteps(): DriveStep[] {
    const hasWorkspace = !!workspace.value
    const steps: DriveStep[] = [{
      popover: {
        title: 'Welcome to Mission Control',
        description: 'This tour walks through the whole loop: a workspace for your project, a mission for the work, an agent to do it, and the review at the end. It takes about two minutes.',
        nextBtnText: 'Start'
      }
    }]

    if (!hasWorkspace) {
      steps.push(
        {
          element: at('workspace-name'),
          popover: {
            title: 'Name your workspace',
            description: 'A workspace is one project: its own missions, agents, files and desktop. Name it after the project.',
            side: 'right'
          }
        },
        {
          element: at('workspace-worker'),
          popover: {
            title: 'Connect your project',
            description: 'Agents run on your machine through a <b>worker</b>. Start one in your project directory with the command below, then pick it here. You can also skip this and connect one later in Settings.',
            side: 'right'
          }
        },
        {
          element: at('workspace-create'),
          advanceOn: 'click',
          popover: {
            title: 'Create it',
            description: 'Your desktop opens as soon as the workspace exists.',
            instruction: 'Click Create workspace.',
            showButtons: ['previous', 'close'],
            side: 'bottom'
          }
        }
      )
    }

    steps.push(
      {
        element: at('workspace-menu'),
        waitForElement: 10000,
        popover: {
          title: 'Your workspaces',
          description: 'Switch between projects here. <b>New workspace…</b> adds another, and <b>Workspace settings</b> renames it or connects a worker.',
          side: 'bottom',
          align: 'start',
          // The onboarding form is gone once the workspace exists.
          ...(!hasWorkspace && { showButtons: ['next', 'close'] })
        }
      },
      {
        element: at('worker-status'),
        waitForElement: 5000,
        popover: {
          title: demo.value ? 'This is a demo' : 'Worker status',
          description: demo.value
            ? `Agents normally run on your machine through a local worker, shown here. ${DEMO_AGENTS_NOTE} The sample workspace shows a finished run from start to end.`
            : 'Shows whether the worker on your machine is online. Agents only run while it is; runs launched without one wait in the queue. Click it to open Settings.',
          side: 'bottom',
          align: 'end'
        }
      },
      {
        element: at('dock'),
        waitForElement: 5000,
        popover: {
          title: 'The dock',
          description: 'Every app lives here. Windows open side by side and stay where you left them, even after you close the browser.',
          side: 'top'
        }
      },
      {
        element: at('dock-missions'),
        advanceOn: 'click',
        popover: {
          title: 'Mission Control',
          description: 'Missions are the main unit of work. Each one keeps its objective, tasks, agents and results together. Click <b>Mission Control</b> to open it, or press Next.',
          side: 'top',
          onNextClick: (_el, _step, { driver: d }) => {
            desktop.open('missions')
            d.moveNext()
          }
        },
        // A dock click on an app that's already in front minimizes it, so bring it back.
        onDeselected: () => {
          desktop.open('missions')
        }
      },
      {
        element: at('mission-new'),
        waitForElement: 5000,
        advanceOn: 'click',
        popover: {
          title: 'Create a mission',
          description: 'Start with what you want done. Click <b>New</b>, or press Next to use an existing mission.',
          side: 'right'
        }
      },
      {
        element: at('mission-form'),
        // Pressing Next instead of New means the form never opens: skip this step.
        waitForElement: 1500,
        skipMissingElement: true,
        advanceOn: 'submit',
        focus: 'none',
        allowPageInteraction: true,
        // Closing the form without saving goes back to the New step.
        onElementMissing: (_el, _step, { cause, driver: d, index }) => {
          if (cause === 'removed') d.moveTo((index ?? 1) - 1)
        },
        popover: {
          title: 'Describe the mission',
          description: 'The <b>title</b> and <b>objective</b> say what should be true when it\'s done. <b>Instructions</b> and <b>completion criteria</b> tell the agent how to work and how you\'ll judge the result.',
          instruction: 'Fill it in and click Create mission.',
          showButtons: [],
          side: 'left'
        }
      },
      {
        element: at('mission-tasks'),
        waitForElement: 5000,
        popover: {
          title: 'Break it into tasks',
          description: 'Add tasks for the steps you expect. A task can depend on others, and agents tick them off as they go. You can add some now: the tour waits.',
          side: 'left',
          // Back past the form, which is closed by now.
          onPrevClick: (_el, _step, { driver: d, index }) => d.moveTo((index ?? 2) - 2)
        }
      },
      {
        element: at('mission-launch'),
        waitForElement: 5000,
        advanceOn: {
          event: 'click',
          when: (_el, _step, { event }) => !!(event.target as Element | null)?.closest(at('mission-launch-button'))
        },
        popover: {
          title: 'Assign an agent',
          description: 'Pick an agent and add an optional note, then click <b>Launch</b>. The agent works in the workspace\'s sandbox using your Claude sign-in, and its run opens in its own window. Press Next to launch later.',
          side: 'top'
        }
      },
      {
        element: at('dock-agents'),
        popover: {
          title: 'Agents',
          description: 'Every run, live or finished, and the agent configurations you can launch: their tools, model and instructions.',
          side: 'top'
        }
      },
      {
        element: at('dock-inbox'),
        popover: {
          title: 'Inbox',
          description: 'When an agent has a question or needs approval, it lands here and the run pauses until you answer. The gavel in the taskbar counts what\'s waiting on you.',
          side: 'top'
        }
      },
      {
        element: at('dock-files'),
        popover: {
          title: 'Review the result',
          description: 'When the agent finishes, the mission moves to <b>Review</b> with a completion report. Check the changed files here, then <b>Accept</b> the mission or <b>Request changes</b> to send the agent back with feedback. Accepted changes are written to your project directory.',
          side: 'top'
        }
      },
      {
        element: at('dock-activity'),
        popover: {
          title: 'Activity',
          description: 'A timeline of everything agents have done, across all missions.',
          side: 'top'
        }
      },
      {
        element: at('launcher'),
        popover: {
          title: 'The launcher',
          description: 'Press <kbd>⌘K</kbd> to open apps, create missions, launch agents or find files. You can restart this tour from the <b>?</b> button in the taskbar.',
          side: 'bottom',
          align: 'start'
        }
      }
    )
    return steps
  }

  function start() {
    if (!import.meta.client) return
    tour?.destroy()
    tour = driver({
      steps: buildSteps(),
      showProgress: true,
      progressText: '{{current}} of {{total}}',
      popoverClass: 'mc-tour',
      stageRadius: 12,
      stagePadding: 6,
      overlayOpacity: 0.5,
      overlayColor: '#2A2221',
      overlayClickBehavior: 'none',
      doneBtnText: 'Finish',
      onDestroyed: () => {
        active.value = false
        localStorage.setItem(SEEN_KEY, '1')
      }
    })
    active.value = true
    tour.drive()
  }

  /** Start the tour for anyone who hasn't seen it yet. */
  function startIfNew() {
    if (import.meta.client && !localStorage.getItem(SEEN_KEY)) start()
  }

  return { start, startIfNew, active }
}
