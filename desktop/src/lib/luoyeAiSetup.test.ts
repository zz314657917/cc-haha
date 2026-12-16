import { describe, expect, it, vi } from 'vitest'
import {
  LUOYEAI_ENDPOINTS,
  LUOYEAI_PRESET,
  LuoyeAiSetupError,
  buildLuoyeAiProviderInputs,
  needsLuoyeAiSetup,
  probeLuoyeAi,
  selectLuoyeAiDefaultModels,
  selectLuoyeAiModels,
} from './luoyeAiSetup'
import type { ProviderModelsInput, ProviderModelsResult, SavedProvider } from '../types/provider'

const ok = (ids: string[]): ProviderModelsResult => ({
  ok: true,
  models: ids.map((id) => ({ id })),
  endpoint: 'fixture',
})

describe('luoyeAi preset', () => {
  it('ships both regional endpoints and routes Claude and Gemini to the Messages API', () => {
    expect(LUOYEAI_ENDPOINTS).toEqual({ hk: 'https://cn-api.3zapi.com/v1', us: 'https://ai.3zapi.com/v1' })
    expect(LUOYEAI_PRESET.apiFormat).toBe('openai_responses')
    expect(LUOYEAI_PRESET.modelApiFormats).toEqual([{ prefixes: ['claude-', 'gemini-'], apiFormat: 'anthropic' }])
  })
})

describe('selectLuoyeAiModels', () => {
  it('maps a mixed catalog onto Claude and GPT providers with the preferred image model', () => {
    const selection = selectLuoyeAiModels([
      'claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5',
      'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-luna',
      'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare',
    ])
    expect(selection.claude).toEqual({
      main: 'claude-opus-5-5', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5',
    })
    expect(selection.gpt).toEqual({
      main: 'gpt-6.1-sol', opus: 'gpt-6-astra', sonnet: 'gpt-6.1-sol', haiku: 'gpt-6-luna',
    })
    expect(selection.imageModel).toBe('gpt-image-2.6-sunburst')
  })

  it('leaves out a family the key cannot call instead of guessing a model', () => {
    const selection = selectLuoyeAiModels(['gpt-6-sol', 'gpt-image-2.6-flare'])
    expect(selection.claude).toBeNull()
    expect(selection.gpt?.main).toBe('gpt-6-sol')
    expect(selection.imageModel).toBe('gpt-image-2.6-flare')
  })

  it('does not treat image or audio models as chat models', () => {
    const selection = selectLuoyeAiModels(['claude-sonnet-5-5', 'gpt-image-2.6-flare', 'gpt-realtime'])
    expect(selection.gpt).toBeNull()
    expect(selection.claude?.haiku).toBe('claude-sonnet-5-5')
  })

  it('keeps image generation off when the catalog lists no image model', () => {
    expect(selectLuoyeAiModels(['claude-opus-5-5']).imageModel).toBeNull()
  })

  it.each([[], ['unknown-family'], ['gpt-image-2.6-flare']])('does not invent chat models in an unsupported or hidden catalog (%s)', (...ids) => {
    expect(selectLuoyeAiModels(ids)).toMatchObject({ claude: null, gpt: null })
  })
})

describe('selectLuoyeAiDefaultModels', () => {
  it('prefers Claude and matches preferred IDs independently of the 1m marker', () => {
    expect(selectLuoyeAiDefaultModels([
      'gpt-6.1-sol', 'claude-opus-4-7', 'claude-opus-5-5[1m]', 'claude-fable-5.2',
      'claude-sonnet-5-5', 'claude-haiku-5-5', 'gemini-3-pro', 'deepseek-chat',
    ])).toEqual({
      main: 'claude-opus-5-5[1m]', opus: 'claude-opus-5-5[1m]', fable: 'claude-fable-5.2',
      sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5',
    })
  })

  it.each([
    { ids: ['deepseek-chat', 'gemini-3-pro', 'gpt-5[1m]'], main: 'gpt-5[1m]' },
    { ids: ['deepseek-chat', 'gemini-3-pro[1m]', 'gpt-image-2'], main: 'gemini-3-pro[1m]' },
    { ids: ['gemini-3-pro-image-preview', 'deepseek-v4-pro'], main: 'deepseek-v4-pro' },
  ])('fills all five slots with the available chat model $main', ({ ids, main }) => {
    expect(selectLuoyeAiDefaultModels(ids)).toEqual({ main, opus: main, sonnet: main, haiku: main, fable: main })
  })

  it('does not promote media or embedding IDs to chat defaults', () => {
    expect(selectLuoyeAiDefaultModels(['gemini-3-image', 'gemini-embedding-001', 'gpt-image-2', 'gpt-audio', 'unknown'])).toBeNull()
  })
})

describe('probeLuoyeAi', () => {
  it('auto mode keeps whichever node answers first', async () => {
    const fetchModels = vi.fn(async (input: ProviderModelsInput) => {
      if (input.baseUrl === LUOYEAI_ENDPOINTS.hk) {
        await new Promise((resolve) => setTimeout(resolve, 30))
        return ok(['claude-opus-5-5'])
      }
      return ok(['gpt-6-sol'])
    })
    const probe = await probeLuoyeAi('fake-key', 'auto', fetchModels)
    expect(probe).toEqual({ region: 'us', baseUrl: LUOYEAI_ENDPOINTS.us, modelIds: ['gpt-6-sol'] })
    expect(fetchModels).toHaveBeenCalledTimes(2)
  })

  it('auto mode still succeeds when one node is down', async () => {
    const fetchModels = vi.fn(async (input: ProviderModelsInput): Promise<ProviderModelsResult> =>
      input.baseUrl === LUOYEAI_ENDPOINTS.us
        ? { ok: false, errorCode: 'network', message: 'down', endpointsTried: [] }
        : ok(['claude-opus-5-5']))
    await expect(probeLuoyeAi('fake-key', 'auto', fetchModels)).resolves.toMatchObject({ region: 'hk' })
  })

  it('reports a rejected key as invalid-key', async () => {
    const fetchModels = vi.fn(async (): Promise<ProviderModelsResult> =>
      ({ ok: false, errorCode: 'auth-failed', message: '401', httpStatus: 401, endpointsTried: [] }))
    const error = await probeLuoyeAi('bad-key', 'auto', fetchModels).catch((err) => err)
    expect(error).toBeInstanceOf(LuoyeAiSetupError)
    expect(error.code).toBe('invalid-key')
  })

  it('only asks the chosen node when one is picked', async () => {
    const fetchModels = vi.fn(async () => ok(['claude-opus-5-5']))
    await probeLuoyeAi('fake-key', 'hk', fetchModels)
    expect(fetchModels).toHaveBeenCalledExactlyOnceWith({ baseUrl: LUOYEAI_ENDPOINTS.hk, apiKey: 'fake-key' })
  })
})

describe('buildLuoyeAiProviderInputs', () => {
  it('creates one shared provider with one key, five default slots and the image model', () => {
    const inputs = buildLuoyeAiProviderInputs('fake-key', {
      region: 'us',
      baseUrl: LUOYEAI_ENDPOINTS.us,
      modelIds: ['claude-opus-5-5', 'gpt-6-sol', 'gpt-image-2.6-sunburst'],
    }, { claude: 'C', gpt: 'G' })
    const main = 'claude-opus-5-5'
    expect(inputs).toEqual([{
      name: '落叶AI',
      presetId: 'luoyeai',
      apiKey: 'fake-key',
      baseUrl: LUOYEAI_ENDPOINTS.us,
      apiFormat: 'openai_responses',
      authStrategy: 'auth_token',
      models: { main, fable: main, opus: main, haiku: main, sonnet: main },
      imageGeneration: { model: 'gpt-image-2.6-sunburst', protocol: 'openai_images' },
    }])
  })

  it('does not fall back to another family when a specific family was requested', () => {
    expect(() => buildLuoyeAiProviderInputs('fake-key', {
      region: 'hk', baseUrl: LUOYEAI_ENDPOINTS.hk, modelIds: ['gemini-3-pro', 'gpt-5'],
    }, { claude: 'C', gpt: 'G' }, 'claude')).toThrow(LuoyeAiSetupError)
  })

  it('omits image generation when the key has no image model', () => {
    const [input] = buildLuoyeAiProviderInputs('fake-key', {
      region: 'hk', baseUrl: LUOYEAI_ENDPOINTS.hk, modelIds: ['claude-opus-5-5'],
    }, { claude: 'C', gpt: 'G' })
    expect(input).not.toHaveProperty('imageGeneration')
  })
})

describe('needsLuoyeAiSetup', () => {
  it('prompts only a fresh install', () => {
    expect(needsLuoyeAiSetup([])).toBe(true)
    expect(needsLuoyeAiSetup([{ id: 'x' } as SavedProvider])).toBe(false)
  })
})
