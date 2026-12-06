/** A shared clock that ticks every few seconds, for "online" checks and relative times. */
export function useNow(intervalMs = 5000) {
  const now = useState('mc:now', () => Date.now())
  if (import.meta.client) {
    const id = setInterval(() => (now.value = Date.now()), intervalMs)
    onScopeDispose(() => clearInterval(id))
  }
  return now
}
