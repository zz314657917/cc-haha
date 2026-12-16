import { expect, test } from 'bun:test'
import { fetchLuoyeCatalog, luoyeCatalogRows } from './luoyeCatalog'

test('chat catalog keeps more than five choices, separates image setup, and hides unsafe or disabled ids', async () => {
  const ids = ['gpt-a', 'claude-c[1m]', 'gemini-g', 'deepseek-d', 'gpt-b', 'gpt-c', 'next-family', 'google/gemini-3-pro-preview']
  const result = await fetchLuoyeCatalog(async endpoint => {
    expect(endpoint).toBe('model-catalog')
    return Response.json({ chat_models: [...ids, 'gpt-a', 'gpt-off', 'gpt-test/key?', 'gpt-image-a', 'embedding-model', 'sk-fake'],
      items: [{ id: 'gpt-off', enabled: false }], image_models: ['gpt-image-a'] })
  }, 'sk-fake')
  expect(result.chat).toEqual(ids)
  expect(result.images).toEqual(['gpt-image-a'])
  const rows = luoyeCatalogRows(result.chat)
  expect(rows.map(row => row.family)).toEqual(['GPT', 'Claude', 'Gemini', 'DeepSeek', 'GPT', 'GPT', 'Other', 'Gemini'])
  expect(rows.find(row => row.id === 'next-family')?.supported).toBe(false)
  expect(rows.at(-1)?.supported).toBe(false)
})

test('only falls back for an absent endpoint, never on denial, malformed JSON or empty catalog', async () => {
  for (const status of [404, 405]) {
    const result = await fetchLuoyeCatalog(async endpoint => endpoint === 'model-catalog'
      ? new Response(null, { status })
      : Response.json({ data: [{ id: 'gpt-a' }, { id: 'gpt-image-a' }, { id: 'veo-3' }] }), 'fixture')
    expect(result).toEqual({ chat: ['gpt-a'], images: ['gpt-image-a'] })
  }
  for (const status of [401, 403, 500, 200]) {
    const calls: string[] = []
    await expect(fetchLuoyeCatalog(async endpoint => {
      calls.push(endpoint)
      return new Response('fixture', { status })
    }, 'fixture')).rejects.toThrow()
    expect(calls).toEqual(['model-catalog'])
  }
  for (const body of ['fixture-secret', 'null', JSON.stringify({ error: 'fixture-secret', chat_models: ['gpt-a'] })]) {
    await expect(fetchLuoyeCatalog(async () => new Response(body), 'fixture-secret')).rejects.toThrow('Model catalog unavailable')
  }
  for (const chat_models of [null, []]) {
    expect((await fetchLuoyeCatalog(async endpoint => {
      expect(endpoint).toBe('model-catalog')
      return Response.json({ chat_models })
    }, 'fixture')).chat).toEqual([])
  }
})
