import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

// Demo deployments only: put the sample workspace back every night, undoing
// whatever visitors changed. Returns straight away when DEMO_MODE isn't set.
crons.cron('reset demo', '0 8 * * *', internal.demo.reset, {})

// Interrupt runs whose worker went away, and remind about runs and Inbox items that have waited too long.
crons.interval('watchdog', { minutes: 2 }, internal.watchdog.check, {})

export default crons
