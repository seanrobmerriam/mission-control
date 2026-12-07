import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

// Demo deployments only: put the sample workspace back every night, undoing
// whatever visitors changed. Returns straight away when DEMO_MODE isn't set.
crons.cron('reset demo', '0 8 * * *', internal.demo.reset, {})

export default crons
