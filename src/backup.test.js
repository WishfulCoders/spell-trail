import { describe, expect, it } from 'vitest'
import { deleteBackup, isValidCode, loadBackup, normalizeCode, packStore, saveBackup, unpackStore } from './backup.js'
import worker, { MAX_PAYLOAD_BYTES, makeCode, payloadBytes } from '../worker/index.js'
import { MAX_PROFILES, addProfile, emptyStore, freshProgress } from './profiles.js'
import { MAX_ATTEMPTS, recordAnswer } from './tutor.js'
import { analyzeAttempt } from './analysis.js'
import { PATTERN_WORDS } from './curriculum/index.js'
import { WORD_TIERS } from './words.js'
import { clampRoundLength, ROUND_LENGTH, ROUND_LENGTH_OPTIONS } from './game.js'

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

describe('backup codes', () => {
  it('builds a readable four-part code', () => {
    const code = makeCode(new Uint32Array([1, 2, 3, 4567]))
    expect(isValidCode(code)).toBe(true)
    expect(code.split('-')).toHaveLength(4)
  })

  it('pads the digits so the shape is always the same', () => {
    expect(makeCode(new Uint32Array([0, 1, 2, 7])).endsWith('-0007')).toBe(true)
  })

  it('accepts a code the parent retyped with spaces or capitals', () => {
    expect(normalizeCode('  Otter Summit Ridge 4821 ')).toBe('otter-summit-ridge-4821')
    expect(isValidCode(normalizeCode('OTTER-SUMMIT-RIDGE-4821'))).toBe(true)
  })

  it('rejects codes of the wrong shape', () => {
    for (const bad of ['', 'otter', 'otter-summit-4821', 'otter-summit-ridge-482', 'a-b-c-12345']) {
      expect(isValidCode(normalizeCode(bad)), `${bad} should be invalid`).toBe(false)
    }
  })
})

describe('backup payload', () => {
  it('round-trips every player', () => {
    const store = addProfile(addProfile(emptyStore(), 'Ada'), 'Ben')
    const restored = unpackStore(packStore(store))
    expect(restored.profiles).toHaveLength(3)
    expect(restored.profiles.map((p) => p.name)).toContain('Ada')
    expect(restored.activeId).toBe(store.activeId)
  })

  it('normalizes older profile shapes before they enter the app', () => {
    const restored = unpackStore(JSON.stringify({ activeId: 'missing', profiles: [{ id: 'ada', name: 'Ada' }] }))
    expect(restored.activeId).toBe('ada')
    expect(restored.profiles[0].progress.mastered).toEqual({})
    expect(restored.profiles[0].packs).toEqual([])
  })

  it('refuses a payload with no players rather than wiping the device', () => {
    expect(() => unpackStore(JSON.stringify({ profiles: [] }))).toThrow(/did not contain/)
    expect(() => unpackStore('{}')).toThrow(/did not contain/)
  })

  it('does not send the device-only settings', () => {
    const store = { ...emptyStore(), settings: { voiceUri: 'some-local-voice' }, backupCode: 'x' }
    expect(packStore(store)).not.toContain('some-local-voice')
  })
})

describe('backup transport', () => {
  it('mints a code on first save', async () => {
    const calls = []
    const fetcher = async (url, init) => { calls.push({ url, init }); return jsonResponse({ code: 'a-b-c-0001', savedAt: 5 }) }
    const result = await saveBackup(emptyStore(), null, fetcher)
    expect(result.code).toBe('a-b-c-0001')
    expect(JSON.parse(calls[0].init.body).code).toBeUndefined()
  })

  it('reuses the existing code on later saves', async () => {
    const calls = []
    const fetcher = async (url, init) => { calls.push(init); return jsonResponse({ code: 'a-b-c-0001' }) }
    await saveBackup(emptyStore(), 'a-b-c-0001', fetcher)
    expect(JSON.parse(calls[0].body).code).toBe('a-b-c-0001')
  })

  it('explains a missing code in words a parent can act on', async () => {
    const fetcher = async () => jsonResponse({ error: 'not-found' }, 404)
    await expect(loadBackup('otter-summit-ridge-4821', fetcher)).rejects.toThrow(/Check for typos/)
  })

  it('rejects a malformed code before making a request', async () => {
    let called = false
    const fetcher = async () => { called = true; return jsonResponse({}) }
    await expect(loadBackup('nonsense', fetcher)).rejects.toThrow(/backup code/)
    expect(called).toBe(false)
  })

  it('reports a network failure without losing local data', async () => {
    const fetcher = async () => jsonResponse({}, 500)
    await expect(saveBackup(emptyStore(), null, fetcher)).rejects.toThrow(/Could not reach/)
  })
})

describe('deleting a backup', () => {
  it('sends a DELETE for the normalized code', async () => {
    const calls = []
    const fetcher = async (url, init) => { calls.push({ url, method: init?.method }); return jsonResponse({ deleted: true }) }
    await deleteBackup('OTTER SUMMIT RIDGE 4821', fetcher)
    expect(calls[0]).toEqual({ url: '/api/backup/otter-summit-ridge-4821', method: 'DELETE' })
  })

  it('treats an already-missing backup as deleted', async () => {
    const fetcher = async () => jsonResponse({ error: 'not-found' }, 404)
    await expect(deleteBackup('otter-summit-ridge-4821', fetcher)).resolves.toMatchObject({ deleted: true })
  })

  it('refuses a malformed code without calling the service', async () => {
    let called = false
    const fetcher = async () => { called = true; return jsonResponse({}) }
    await expect(deleteBackup('nope', fetcher)).rejects.toThrow(/backup code/)
    expect(called).toBe(false)
  })

  it('surfaces a server failure rather than claiming success', async () => {
    const fetcher = async () => jsonResponse({}, 500)
    await expect(deleteBackup('otter-summit-ridge-4821', fetcher)).rejects.toThrow(/Could not reach/)
  })
})

describe('session length', () => {
  it('keeps every offered length intact', () => {
    for (const option of ROUND_LENGTH_OPTIONS) expect(clampRoundLength(option)).toBe(option)
  })

  it('snaps an unexpected value to the nearest offered length', () => {
    expect(clampRoundLength(9)).toBe(8)
    expect(clampRoundLength(100)).toBe(16)
    expect(clampRoundLength(1)).toBe(3)
  })

  it('falls back to the default for junk', () => {
    for (const junk of [null, undefined, 'eight', NaN]) expect(clampRoundLength(junk)).toBe(ROUND_LENGTH)
  })
})

describe('backup size', () => {
  // Six players who have each met every built-in word and filled the attempt
  // log: the heaviest store the app makes without typed-in lists.
  function heavyStore() {
    const words = [...PATTERN_WORDS, ...WORD_TIERS.flatMap((tier) => tier.words)]
    let store = emptyStore()
    for (let index = 1; index < MAX_PROFILES; index += 1) store = addProfile(store, `Player ${index}`)
    let progress = freshProgress()
    let now = Date.UTC(2026, 0, 1)
    for (const entry of words) {
      now += 60_000
      progress = recordAnswer(progress, { ...entry, mode: 'type' }, false, { now, choice: `${entry.word}x`, analysis: analyzeAttempt(entry, `${entry.word}x`) }).progress
    }
    return { ...store, profiles: store.profiles.map((profile) => ({ ...profile, progress })) }
  }

  it('fits six full players under the cap, with room for their lists', () => {
    const store = heavyStore()
    expect(store.profiles[0].progress.attempts).toHaveLength(MAX_ATTEMPTS)
    const bytes = payloadBytes(packStore(store))
    expect(bytes).toBeGreaterThan(256 * 1024)
    expect(bytes).toBeLessThan(MAX_PAYLOAD_BYTES * 0.5)
  })

  it('refuses an oversized backup on the device without calling the service', async () => {
    let called = false
    const fetcher = async () => { called = true; return jsonResponse({ code: 'a-b-c-0001' }) }
    const store = { ...emptyStore(), profiles: emptyStore().profiles.map((profile) => ({ ...profile, name: 'x'.repeat(MAX_PAYLOAD_BYTES) })) }
    await expect(saveBackup(store, null, fetcher)).rejects.toThrow(/too big/)
    expect(called).toBe(false)
  })

  it('has the server refuse an oversized payload, counting bytes not characters', async () => {
    const puts = []
    const env = { BACKUPS: { get: async () => null, put: async (key) => { puts.push(key) } } }
    const post = (payload) => worker.fetch(new Request('https://spelltrail.test/api/backup', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payload }),
    }), env)
    // Under the cap in characters, over it in bytes.
    const emoji = '🦊'.repeat(MAX_PAYLOAD_BYTES / 2 - 8)
    expect(emoji.length).toBeLessThan(MAX_PAYLOAD_BYTES)
    expect((await post(emoji)).status).toBe(413)
    expect((await post('{"profiles":[]}')).status).toBe(200)
    expect(puts).toHaveLength(1)
  })

  it('turns away an upload that declares itself oversized without reading it', async () => {
    let read = false
    const request = {
      method: 'POST',
      url: 'https://spelltrail.test/api/backup',
      headers: new Headers({ 'content-length': String(MAX_PAYLOAD_BYTES * 2 + 1) }),
      json: async () => { read = true; return { payload: 'x' } },
    }
    const response = await worker.fetch(request, { BACKUPS: { get: async () => null, put: async () => {} } })
    expect(response.status).toBe(413)
    expect(read).toBe(false)
  })

  it('says the service could not save, rather than blaming the connection, when the store rejects a write', async () => {
    const env = { BACKUPS: { get: async () => null, put: async () => { throw new Error('KV quota exceeded') } } }
    const fetcher = (path, init) => worker.fetch(new Request(`https://spelltrail.test${path}`, init), env)
    await expect(saveBackup(emptyStore(), null, fetcher)).rejects.toThrow(/could not save this right now/)
  })
})
