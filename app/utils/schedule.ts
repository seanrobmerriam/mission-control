/** Repeat options for recurring missions, and their cron specs (read in the browser's time zone). */

export type Frequency = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'custom'

export interface ScheduleForm {
  frequency: Frequency
  time: string // "HH:MM"
  weekday: number // 0 = Sunday
  everyHours: number
  cronspec: string
}

export const FREQUENCIES: { label: string, value: Frequency }[] = [
  { label: 'Every few hours', value: 'hourly' },
  { label: 'Every day', value: 'daily' },
  { label: 'Every weekday', value: 'weekdays' },
  { label: 'Every week', value: 'weekly' },
  { label: 'Custom (cron)', value: 'custom' }
]

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12]

export function defaultScheduleForm(): ScheduleForm {
  return { frequency: 'weekly', time: '09:00', weekday: 1, everyHours: 4, cronspec: '0 9 * * 1' }
}

export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

/** The cron spec and a description for the form. */
export function buildSchedule(f: ScheduleForm): { cronspec: string, label: string } {
  const [h = 9, m = 0] = f.time.split(':').map(Number)
  const at = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  switch (f.frequency) {
    case 'hourly':
      return f.everyHours === 1
        ? { cronspec: '0 * * * *', label: 'Every hour' }
        : { cronspec: `0 */${f.everyHours} * * *`, label: `Every ${f.everyHours} hours` }
    case 'daily':
      return { cronspec: `${m} ${h} * * *`, label: `Every day at ${at}` }
    case 'weekdays':
      return { cronspec: `${m} ${h} * * 1-5`, label: `Every weekday at ${at}` }
    case 'weekly':
      return { cronspec: `${m} ${h} * * ${f.weekday}`, label: `Every ${WEEKDAYS[f.weekday]} at ${at}` }
    case 'custom':
      return { cronspec: f.cronspec.trim(), label: `Cron: ${f.cronspec.trim()}` }
  }
}

/** Fill the form back in from a saved cron spec; anything it didn't make becomes custom. */
export function parseSchedule(cronspec: string): ScheduleForm {
  const form = { ...defaultScheduleForm(), cronspec }
  const time = (m: string, h: string) => `${h.padStart(2, '0')}:${m.padStart(2, '0')}`
  let match: RegExpMatchArray | null
  if (cronspec === '0 * * * *') return { ...form, frequency: 'hourly', everyHours: 1 }
  if ((match = cronspec.match(/^0 \*\/(\d+) \* \* \*$/))) return { ...form, frequency: 'hourly', everyHours: Number(match[1]) }
  if ((match = cronspec.match(/^(\d+) (\d+) \* \* \*$/))) return { ...form, frequency: 'daily', time: time(match[1]!, match[2]!) }
  if ((match = cronspec.match(/^(\d+) (\d+) \* \* 1-5$/))) return { ...form, frequency: 'weekdays', time: time(match[1]!, match[2]!) }
  if ((match = cronspec.match(/^(\d+) (\d+) \* \* ([0-6])$/))) return { ...form, frequency: 'weekly', time: time(match[1]!, match[2]!), weekday: Number(match[3]) }
  return { ...form, frequency: 'custom' }
}

export function formatWhen(at: number) {
  return new Date(at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
