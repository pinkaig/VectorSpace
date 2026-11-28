import { describe, expect, it } from 'vitest'
import { VISITOR_ID_KEY, visitorId } from './visitorId'

const memory = () => {
  const items = new Map<string, string>()
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) }, items }
}

describe('visitorId', () => {
  it('makes a random id once and keeps it, in the shape the API accepts', () => {
    const storage = memory()
    const first = visitorId(storage)
    expect(first).toMatch(/^[A-Za-z0-9-]{16,64}$/)
    expect(visitorId(storage)).toBe(first)
    expect(storage.items.get(VISITOR_ID_KEY)).toBe(first)
  })

  it('each browser (its own storage) is a different visitor', () => {
    expect(visitorId(memory())).not.toBe(visitorId(memory()))
  })

  it('replaces a kept value the API would ignore', () => {
    const storage = memory()
    storage.setItem(VISITOR_ID_KEY, 'tampered')
    expect(visitorId(storage)).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('gives null, never an error, when storage is missing, throws or drops writes', () => {
    expect(visitorId(undefined)).toBeNull()
    expect(visitorId({ getItem: () => { throw new Error('blocked') }, setItem: () => undefined })).toBeNull()
    expect(visitorId({ getItem: () => null, setItem: () => undefined })).toBeNull()
  })
})
