export class LuoyeCatalogError extends Error {
  constructor(readonly status = 502) {
    super('Model catalog unavailable')
  }
}

const nonChat = /(?:^|[-_./:])(?:images?|audio|tts|stt|transcri(?:be|ption)|speech|realtime|live|embed(?:ding)?s?|rerank(?:er)?|video|sora|veo|imagen|whisper|dall-?e|moderation|nano-banana|music|suno|bge|flux)\d*(?:[-_./:]|\[1m\]$|$)/i
const validId = /^[a-z0-9][a-z0-9._:/+-]{0,159}(?:\[1m\])?$/i

export function luoyeCatalogRows(ids: readonly string[]) {
  return ids.map(id => {
    const name = id.slice(id.lastIndexOf('/') + 1)
    const family = /^gpt-/i.test(name) ? 'GPT' : /^claude-/i.test(name) ? 'Claude'
      : /^gemini-/i.test(name) ? 'Gemini' : /^deepseek-/i.test(name) ? 'DeepSeek' : 'Other'
    // Protocol rules match the complete ID, not a suffix after a vendor namespace.
    return { id, family, supported: family !== 'Other' && name === id }
  })
}

// A successful empty list is authoritative. Never retry an authorization failure
// against the older, less specific models endpoint.
export async function fetchLuoyeCatalog(
  get: (endpoint: 'model-catalog' | 'models') => Promise<Response>,
  key: string,
): Promise<{ chat: string[]; images: string[] }> {
  let response = await get('model-catalog')
  const legacy = response.status === 404 || response.status === 405
  if (legacy) {
    await response.body?.cancel()
    response = await get('models')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new LuoyeCatalogError([401, 403].includes(response.status) ? response.status : 502)
  }
  const body = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!body || body.error != null) throw new LuoyeCatalogError()
  const items = legacy ? body.data : body.items
  const disabled = new Set<string>()
  const legacyIds: unknown[] = []
  if (Array.isArray(items)) {
    for (const item of items) {
      if (typeof item?.id !== 'string') continue
      if (item.enabled === false) disabled.add(item.id.trim())
      else if (legacy) legacyIds.push(item.id)
    }
  } else if (legacy) throw new LuoyeCatalogError()
  function ids(list: unknown): string[] {
    if (list === null) return []
    if (!Array.isArray(list)) throw new LuoyeCatalogError()
    const result = new Set<string>()
    for (const value of list) {
      const id = typeof value === 'string' ? value.trim() : ''
      if (validId.test(id) && !disabled.has(id) && !/^sk-/i.test(id) && !(key && id.includes(key))) result.add(id)
    }
    return [...result]
  }
  const chat = ids(legacy ? legacyIds : body.chat_models)
  const images = (legacy ? chat : ids(body.image_models ?? null)).filter(id => /^gpt-image-/i.test(id))
  return { chat: chat.filter(id => !nonChat.test(id)), images }
}
