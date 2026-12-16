import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import '@testing-library/jest-dom'
import { LuoyeAiKeyDialog, LuoyeAiSetupDialog } from './LuoyeAiSetupDialog'
import { providersApi } from '@/api/providers'
import { LUOYEAI_ENDPOINTS } from '@/lib/luoyeAiSetup'
import { useProviderStore } from '../../stores/providerStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useUIStore } from '../../stores/uiStore'
import type { SavedProvider } from '../../types/provider'

const initialProviderState = useProviderStore.getState()

function seedStore(overrides: Partial<ReturnType<typeof useProviderStore.getState>> = {}) {
  const createProvider = vi.fn(async (input) => ({ ...input, id: `id-${input.name}` }) as SavedProvider)
  const activateProvider = vi.fn(async () => {})
  const fetchModels = vi.fn(async () => ({
    ok: true as const,
    models: ['claude-opus-5-5', 'gpt-6-sol', 'gpt-image-2.6-sunburst'].map((id) => ({ id })),
    endpoint: 'fixture',
  }))
  useProviderStore.setState({
    providers: [],
    hasLoadedProviders: true,
    createProvider,
    activateProvider,
    fetchModels,
    fetchProviders: vi.fn(async () => {}),
    ...overrides,
  })
  return { createProvider, activateProvider, fetchModels }
}

describe('LuoyeAiSetupDialog', () => {
  beforeEach(() => {
    useSettingsStore.setState({ locale: 'en' })
    useUIStore.setState({ toasts: [] })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useProviderStore.setState(initialProviderState)
  })

  it('stays hidden once any provider is saved', () => {
    seedStore({ providers: [{ id: 'existing' } as SavedProvider] })
    render(<LuoyeAiSetupDialog />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('stays hidden until the provider list has loaded', () => {
    seedStore({ hasLoadedProviders: false })
    render(<LuoyeAiSetupDialog />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('creates and activates one shared provider from a mixed catalog', async () => {
    const { createProvider, activateProvider, fetchModels } = seedStore()
    render(<LuoyeAiSetupDialog />)

    const start = screen.getByRole('button', { name: 'Start' })
    expect(start).toBeDisabled()
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: '  fake-key  ' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Hong Kong' }))
    await act(async () => { fireEvent.click(start) })

    await waitFor(() => expect(activateProvider).toHaveBeenCalledExactlyOnceWith('id-落叶AI'))
    expect(fetchModels).toHaveBeenCalledExactlyOnceWith({ baseUrl: 'https://cn-api.3zapi.com/v1', apiKey: 'fake-key' })
    expect(createProvider).toHaveBeenCalledTimes(1)
    expect(createProvider.mock.calls[0]![0]).toMatchObject({
      name: '落叶AI', presetId: 'luoyeai', models: { main: 'claude-opus-5-5' },
      apiKey: 'fake-key',
      imageGeneration: { model: 'gpt-image-2.6-sunburst' },
    })
    expect(useUIStore.getState().toasts.at(-1)?.message).toContain('Hong Kong')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a rejected key inline and saves nothing', async () => {
    const { createProvider } = seedStore({
      fetchModels: vi.fn(async () => ({
        ok: false as const, errorCode: 'auth-failed' as const, message: '401', endpointsTried: [],
      })),
    })
    render(<LuoyeAiSetupDialog />)
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'bad-key' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start' })) })

    expect(await screen.findByRole('alert')).toHaveTextContent('This API key was rejected')
    expect(createProvider).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('survives the real store list refresh and retries only activation after a successful save', async () => {
    const records: SavedProvider[] = []
    const list = vi.spyOn(providersApi, 'list').mockImplementation(async () => ({ providers: [...records], activeId: null }))
    const create = vi.spyOn(providersApi, 'create').mockImplementation(async input => {
      const provider = { ...input, apiKey: 'masked', id: `created-${records.length}`, apiFormat: input.apiFormat! }
      records.push(provider)
      return { provider }
    })
    const { activateProvider, fetchModels } = seedStore({ createProvider: initialProviderState.createProvider, fetchProviders: initialProviderState.fetchProviders })
    activateProvider.mockRejectedValueOnce(new Error('fixture activation failure'))
    render(<LuoyeAiSetupDialog />)
    fireEvent.click(screen.getByRole('radio', { name: 'Hong Kong' }))
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-shared-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved: 落叶AI')
    expect(list).toHaveBeenCalled()
    expect(useProviderStore.getState().providers).toHaveLength(1)
    expect(screen.getByLabelText('API Key')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchModels).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(records).toHaveLength(1)
    expect(activateProvider.mock.calls).toEqual([['created-0'], ['created-0']])
  })

  it.each(['full', 'masked', 'ambiguous', 'preexisting', 'wrong-node', 'wrong-key', 'account'] as const)(
    'reconciles a lost create response without adopting unrelated records (%s)', async scenario => {
      const records: SavedProvider[] = []
      vi.spyOn(providersApi, 'list').mockImplementation(async () => ({ providers: [...records], activeId: null }))
      const create = vi.spyOn(providersApi, 'create').mockImplementation(async input => {
        const committed: SavedProvider = { ...input, id: 'committed', apiFormat: input.apiFormat! }
        records.push(scenario === 'wrong-node' ? { ...committed, baseUrl: LUOYEAI_ENDPOINTS.us }
          : scenario === 'account' ? { ...committed, id: 'luoye-account-42', apiKey: '***' }
          : scenario === 'masked' ? { ...committed, apiKey: '***' }
          : scenario === 'wrong-key' ? { ...committed, apiKey: 'different-fixture-key' } : committed)
        if (scenario === 'ambiguous') records.push({ ...committed, id: 'duplicate' })
        throw new Error('fixture reply lost')
      })
      const update = vi.spyOn(providersApi, 'update')
      const { activateProvider, fetchModels } = seedStore({ createProvider: initialProviderState.createProvider, fetchProviders: initialProviderState.fetchProviders })
      fetchModels.mockResolvedValue({ ok: true, endpoint: 'fixture', models: [{ id: 'gpt-5' }] })
      const close = vi.fn()
      if (scenario === 'preexisting') {
        useProviderStore.setState({ providers: [{ id: 'committed', presetId: 'custom', baseUrl: 'https://fixture.invalid' } as SavedProvider] })
        render(<LuoyeAiKeyDialog firstRun initialScope="shared" onClose={close} />)
      } else render(<LuoyeAiSetupDialog />)
      fireEvent.click(screen.getByRole('radio', { name: 'Hong Kong' }))
      fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-recovery-key' } })
      fireEvent.click(screen.getByRole('button', { name: 'Start' }))
      expect(await screen.findByRole('alert')).toBeVisible()
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start' })) })
      if (scenario === 'full' || scenario === 'masked') {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(activateProvider).toHaveBeenCalledExactlyOnceWith('committed')
      } else {
        expect(screen.getByRole('alert')).toHaveTextContent('Review the saved configurations')
        expect(close).not.toHaveBeenCalled()
        expect(activateProvider).not.toHaveBeenCalled()
      }
      expect(create).toHaveBeenCalledTimes(1)
      expect(update).not.toHaveBeenCalled()
    },
  )

  it.each([
    { ids: ['gpt-image-2.6-flare', 'unknown'], text: 'does not list the chat models' },
    { ids: [], text: 'Cannot verify the model list' },
  ])('distinguishes unsupported and hidden catalogs without saving ($text)', async ({ ids, text }) => {
    const { createProvider, activateProvider } = seedStore({ fetchModels: vi.fn(async () => ({ ok: true as const, models: ids.map(id => ({ id })), endpoint: 'fixture' })) })
    render(<LuoyeAiSetupDialog />)
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fixture' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(createProvider).not.toHaveBeenCalled()
    expect(activateProvider).not.toHaveBeenCalled()
  })

  it('updates only the explicitly selected record, never an independent or duplicate key', async () => {
    const record = (id: string, main: string): SavedProvider => ({ id, name: id, presetId: 'luoyeai', baseUrl: LUOYEAI_ENDPOINTS.hk,
      apiKey: 'masked', apiFormat: 'openai_responses', models: { main, sonnet: main, haiku: main, opus: main } })
    const target = record('my-gpt', 'gpt-6-sol')
    const updateProvider = vi.fn(async () => target)
    const { createProvider, activateProvider, fetchModels } = seedStore({ providers: [target, record('other-gpt', 'gpt-5'), record('independent-claude', 'claude-opus-5')], activeId: 'independent-claude', updateProvider })
    fetchModels.mockResolvedValueOnce({ ok: true, models: [{ id: 'gpt-5' }], endpoint: 'fixture' })
    const close = vi.fn()
    render(<LuoyeAiKeyDialog initialScope="gpt" target={target} onClose={close} />)
    expect(screen.getByLabelText('API Key')).toHaveValue('')
    expect(screen.queryByRole('radiogroup', { name: 'Use this key for' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-incompatible-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('does not list the chat models')
    expect(createProvider).not.toHaveBeenCalled()
    expect(updateProvider).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-new-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(updateProvider).toHaveBeenCalledExactlyOnceWith(target.id, { apiKey: 'fake-new-key' })
    expect(createProvider).not.toHaveBeenCalled()
    expect(activateProvider).not.toHaveBeenCalled()
  })

  it('checks every shared slot across 1m markers without replacing the mapping or creating another record', async () => {
    const main = 'gemini-3-pro[1m]'
    const target: SavedProvider = {
      id: 'shared', name: '落叶AI', presetId: 'luoyeai', baseUrl: LUOYEAI_ENDPOINTS.us,
      apiKey: '***', apiFormat: 'openai_responses', models: { main, sonnet: main, haiku: main, opus: main, fable: 'deepseek-chat' },
    }
    const updateProvider = vi.fn(async () => target)
    const { createProvider, activateProvider, fetchModels } = seedStore({ providers: [target], updateProvider })
    const models = [{ id: 'claude-opus-5' }, { id: 'gemini-3-pro' }]
    fetchModels.mockResolvedValueOnce({ ok: true, models, endpoint: 'fixture' })
      .mockResolvedValueOnce({ ok: true, models: [...models, { id: 'deepseek-chat[1m]' }], endpoint: 'fixture' })
    const close = vi.fn()
    render(<LuoyeAiKeyDialog initialScope="shared" target={target} onClose={close} />)
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'missing-fable' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('does not list the chat models')
    expect(updateProvider).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'fake-new-key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(close).toHaveBeenCalled())
    expect(updateProvider).toHaveBeenCalledExactlyOnceWith(target.id, { apiKey: 'fake-new-key' })
    expect(createProvider).not.toHaveBeenCalled()
    expect(activateProvider).not.toHaveBeenCalled()
  })

  it('can be dismissed for this launch', () => {
    seedStore()
    render(<LuoyeAiSetupDialog />)
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
