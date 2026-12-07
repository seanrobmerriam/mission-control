# Mission Control

A desktop in the browser for directing AI agents and reviewing their work.

You describe the work as a **mission**. Agents plan it, carry it out in a sandboxed copy of your project and report back. You answer their questions, approve what needs approving, review the changes, and decide what gets written to your real project.

Agents run on your own machine through a small **worker** process, using your Claude Code sign-in. The desktop and all its state live in [Convex](https://convex.dev), so you can close the browser and come back to the same windows, missions and runs.

## How it works

```
 Browser (Nuxt desktop)  ⇄  Convex (state, sandbox files, terminal)  ⇄  Worker on your machine
                                                                          ├─ Claude Agent SDK
                                                                          └─ your project directory
```

1. **Workspace.** One per project. Connecting a worker imports the project directory into the workspace's sandbox, a virtual filesystem stored in Convex.
2. **Mission.** A title, objective, instructions, completion criteria and a list of tasks, which can depend on each other.
3. **Agents.** Launching an agent queues a run, and the worker picks it up. The agent works only inside the sandbox, through Mission Control's own tools: a shell (a simulated bash with no network), file reads and writes, progress updates, task status, questions, approvals, plans, checks and a final report.
4. **Inbox.** Questions, plan proposals and approval requests wait here, and the agent pauses until you answer.
5. **Review.** The agent's report moves the mission to Review. You look at the changed files, then **Accept**, which writes the changes to your project directory, or **Request changes**, which sends the agent back with your feedback.

### Agents and roles

Each workspace starts with three agents. You can edit them, or add your own, in the Agents app.

| Agent | Role | What it does |
| --- | --- | --- |
| Planner | planner | Reads the project and proposes a task plan. Approving the plan adds its tasks to the mission. |
| Implementer | implementer | Works through the tasks, edits files in the sandbox and runs checks. |
| Reviewer | reviewer | Reviews the changes against the completion criteria. Its findings are shown alongside the completion report rather than replacing it. |

With **Hand off automatically** on for a mission, each agent's report starts the next one: Planner, then Implementer, then Reviewer. You still approve the plan and accept the result.

Every run gets the mission, its tasks and their dependencies, and the reports from earlier runs on the same mission. It also gets your project's `CLAUDE.md` and `AGENTS.md`, if it has them.

### Checks

In **Settings → Checks** you can name commands such as `test` → `pnpm test`. Agents can run these, and only these, by name, using the `run_check` tool.

A check runs on the worker's machine in a scratch copy of the project, at `~/.mission-control/checks/<workspace>`, with the sandbox changes applied and installed dependencies linked in. Your project directory isn't changed. The code the agent wrote does execute, though, so by default each run asks for your approval in the Inbox first. You can turn that off per check.

### Recurring missions

Choose **Repeat…** from a mission's menu to run it on a schedule: every few hours, every day, every weekday, every week, or a custom cron expression. Times are in your browser's time zone, including its daylight saving changes.

Each time the schedule runs, Mission Control creates a copy of the mission with its tasks reset, and launches the agent you picked on the copy. With **Hand off automatically** on, the other agents follow as usual. Every occurrence keeps its own report, review and history, and the original mission lists recent occurrences. If the previous occurrence is still open, for example waiting for your review, that run is skipped and you get a notification. **Run now** starts an occurrence straight away.

Schedules are registered at runtime with the [Convex crons component](https://www.convex.dev/components/crons). Archiving the original mission stops its schedule.

### Watchdog

A cron job runs every two minutes and looks for work that is stuck:

- **A worker goes quiet.** Workers send a heartbeat every 10 seconds. If a worker hasn't sent one for 5 minutes, for example because it crashed or the machine went to sleep, its running agents are marked **Interrupted** and you get a notification. Any questions they were waiting on in the Inbox are cancelled. Resume the run once the worker is back. If the worker was only asleep and still has the agent going when it reconnects, it pauses that agent, so you can resume it cleanly.
- **A run hasn't started.** If a run has been queued for 15 minutes, you get one reminder that says why: no worker is connected, the worker is offline, or it's online but hasn't picked the run up.
- **The Inbox is waiting on you.** If a question, plan or approval has been waiting for 30 minutes, you get one reminder. The watchdog never answers or approves anything itself.

The thresholds are at the top of `convex/watchdog.ts`.

## Apps

The dock holds Mission Control, Agents, Files, Terminal, Inbox and Activity. **All Apps** opens the Applications folder, which also has Settings and the App Store, a catalog of apps planned for later. Press <kbd>⌘K</kbd> for the launcher.

The **?** button in the taskbar restarts the guided tour, and the sun/moon button switches between light and dark mode.

## Getting started

You need Node.js, pnpm, a Convex account and Claude Code signed in on the machine that runs the worker.

```bash
pnpm install
```

Start the Convex backend. The first run creates a deployment and writes `CONVEX_URL` to `.env.local`:

```bash
npx convex dev
```

In another terminal, start the app at http://localhost:3000:

```bash
pnpm dev
```

Then start a worker for the project you want agents to work on:

```bash
pnpm worker --dir /path/to/your/project
```

Create a workspace in the app, choose the worker as its project directory, and you're ready to create a mission. The worker uses your local Claude Code sign-in; set `ANTHROPIC_API_KEY` to use an API key instead.

## Hosting a demo on Vercel

The app has no sign-in. Anyone who can reach a deployment can see and change everything in it, and could use any worker connected to it. A public deployment should therefore run in **demo mode**, which turns off everything that needs a worker. In demo mode:

- The server refuses to register or connect workers, run, resume or instruct agents, import projects, write changes to disk, run checks, or schedule recurring missions.
- The first visit to an empty demo deployment creates a sample `billing-app` workspace. It has a mission in review with a full Planner → Implementer → Reviewer history, answered Inbox items and two changed files to look at. This sample workspace can't be deleted.
- Every night at 08:00 UTC a cron job resets the demo. It removes every workspace, including any that visitors created, and puts back a fresh sample workspace in the same transaction, so nobody sees an empty desktop. To reset it by hand, run `npx convex run demo:reset` against the demo deployment.
- The UI shows a **Demo** button in place of the worker status, explains that agents run locally, and disables the controls that need a worker.

To set up a demo:

1. Create a Vercel project from this repository. The Convex integration from the Vercel Marketplace works, including on a different Convex account, and gives the demo its own empty backend.
2. Set the build command to:
   ```
   npx convex deploy --cmd 'pnpm build'
   ```
   This deploys the Convex functions on every build and points the site at that deployment.
3. Make sure `CONVEX_DEPLOY_KEY` is set for Production in Vercel. The Marketplace integration normally adds it; otherwise, generate one in the Convex dashboard.
4. In the Convex dashboard for the demo deployment, set the environment variable `DEMO_MODE` to `1`.
5. Deploy and open the site. The sample workspace appears on the first visit.

Never run a worker against a deployment without demo mode unless only you can reach it.

To try the sample workspace on a development deployment, run `npx convex run demo:seed '{"force":true}'`, and set `DEMO_MODE` to `1` to see the demo UI.

## Project layout

| Path | What's there |
| --- | --- |
| `app/app.vue` | The desktop shell: taskbar, windows, dock and launcher. |
| `app/components/app-*.vue` | The apps that open in windows. |
| `app/components/workspace-*.vue` | Desktop chrome: taskbar, dock, window frame, launcher and onboarding. |
| `app/composables/` | Window manager and layout persistence, the current workspace, the guided tour and demo mode. |
| `app/utils/apps.ts` | The app registry: titles, icons, window sizes and dock placement. |
| `convex/` | Backend: schema, missions, agents, Inbox, events, sandbox files, terminal (`exec.ts`), the watchdog (`watchdog.ts`), and the demo seed and its nightly reset (`demo.ts`). Both run from `crons.ts`. |
| `worker/index.ts` | The local worker: imports projects, runs agents with the Claude Agent SDK, writes changes and runs checks. |

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the app in development. |
| `pnpm build` | Build the app for production. |
| `pnpm worker --dir <path>` | Start a local worker for a project directory. Add `--name` to label it. |
| `pnpm lint` | Lint with ESLint. |
| `pnpm typecheck` | Type-check the app. |
| `pnpm typecheck:worker` | Type-check the worker. |
| `npx convex dev` | Run the Convex backend in development. |

Built with [Nuxt](https://nuxt.com), [Nuxt UI](https://ui.nuxt.com), [Convex](https://convex.dev), the [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk), [just-bash](https://www.npmjs.com/package/just-bash) and [wterm](https://www.npmjs.com/package/@wterm/vue).

## License

MIT. See [LICENSE](LICENSE).
