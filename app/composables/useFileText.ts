/** Fetch text content from a (signed) storage URL, cached per URL. */
const cache = new Map<string, Promise<string>>()

export function fetchText(url: string | null | undefined): Promise<string> {
  if (!url) return Promise.resolve('')
  let p = cache.get(url)
  if (!p) {
    p = fetch(url).then(r => (r.ok ? r.text() : ''))
    cache.set(url, p)
  }
  return p
}

export function useFileText(url: MaybeRefOrGetter<string | null | undefined>) {
  const text = ref<string | null>(null)
  const loading = ref(false)
  watch(() => toValue(url), async (u) => {
    if (!u) {
      text.value = null
      return
    }
    loading.value = true
    try {
      text.value = await fetchText(u)
    } finally {
      loading.value = false
    }
  }, { immediate: true })
  return { text, loading }
}
