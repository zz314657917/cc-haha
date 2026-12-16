import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '@/api/client'
import { LUOYE_CATALOG_FAMILIES, providersApi, type LuoyeCatalogModel } from '@/api/providers'
import { LUOYEAI_ENDPOINTS, LUOYEAI_PRESET_ID } from '@/lib/luoyeAiSetup'
import type { SavedProvider } from '@/types/provider'

export type LuoyeCatalog = {
  status: 'loading' | 'ready' | 'denied' | 'error' | 'legacy'
  models: LuoyeCatalogModel[]
}

type Entry = { provider: SavedProvider; catalog: LuoyeCatalog; controller: AbortController }
const pending: LuoyeCatalog = { status: 'loading', models: [] }

// Sync replaces provider objects even for unchanged configurations. Compare locally;
// only the provider ID is ever used as a map key or sent to the catalog endpoint.
function sameConfig(a: SavedProvider, b: SavedProvider) {
  return a.id === b.id && a.presetId === b.presetId && a.baseUrl === b.baseUrl &&
    a.apiKey === b.apiKey && a.authStrategy === b.authStrategy && a.apiFormat === b.apiFormat
}

async function loadCatalog(id: string, signal: AbortSignal, previous?: LuoyeCatalog): Promise<LuoyeCatalog> {
  try {
    const response = await providersApi.luoyeCatalog(id, signal)
    const unique = new Map<string, LuoyeCatalogModel>()
    for (const model of response?.models ?? []) {
      if (model.id?.trim() && !unique.has(model.id)) unique.set(model.id, model)
    }
    const rows = [...unique.values()]
    return { status: 'ready', models: LUOYE_CATALOG_FAMILIES.flatMap(family => rows.filter(row => row.family === family)) }
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 404) return { status: 'legacy', models: [] }
      if (error.status === 401 || error.status === 403) return { status: 'denied', models: [] }
    }
    return { status: 'error', models: previous?.models ?? [] }
  }
}

export function useLuoyeCatalogs(providers: SavedProvider[], open: boolean, enabled: boolean, lockedId?: string | null) {
  const targets = useMemo(() => {
    const byId = new Map<string, SavedProvider>()
    if (!enabled) return byId
    for (const provider of providers) {
      const { id, presetId, baseUrl } = provider
      if (lockedId !== undefined && lockedId !== id) continue
      if (presetId !== LUOYEAI_PRESET_ID && !id.startsWith('luoye-account-')) continue
      if (baseUrl !== LUOYEAI_ENDPOINTS.hk && baseUrl !== LUOYEAI_ENDPOINTS.us) continue
      byId.set(id, provider)
    }
    return byId
  }, [enabled, lockedId, providers])
  const entries = useRef(new Map<string, Entry>())
  const [snapshot, setSnapshot] = useState(new Map<string, Entry>())

  useEffect(() => {
    const current = entries.current
    return () => {
      for (const entry of current.values()) entry.controller.abort()
      current.clear()
    }
  }, [])

  const sync = useCallback((force: boolean) => {
    const current = entries.current
    let changed = false
    for (const [id, entry] of current) {
      const provider = targets.get(id)
      if (provider && sameConfig(provider, entry.provider)) continue
      entry.controller.abort()
      current.delete(id)
      changed = true
    }
    if (open) {
      for (const [id, provider] of targets) {
        const last = current.get(id)
        if (last && !force) continue
        last?.controller.abort()
        const controller = new AbortController()
        current.set(id, { provider, controller, catalog: { ...pending, models: last?.catalog.models ?? [] } })
        changed = true
        void loadCatalog(id, controller.signal, last?.catalog).then(catalog => {
          if (controller.signal.aborted) return
          current.set(id, { provider, controller, catalog })
          setSnapshot(new Map(current))
        })
      }
    }
    if (changed) setSnapshot(new Map(current))
  }, [open, targets])
  useEffect(() => sync(false), [sync])

  // Hide the previous identity synchronously, before the effect aborts its request.
  const catalogs = useMemo(() => {
    const visible = new Map<string, LuoyeCatalog>()
    for (const [id, provider] of targets) {
      const entry = snapshot.get(id)
      visible.set(id, entry && sameConfig(entry.provider, provider) ? entry.catalog : pending)
    }
    return visible
  }, [snapshot, targets])
  return { catalogs, refresh: () => sync(true) }
}
