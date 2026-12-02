// Backup service for Spell Trail.
//
// Deliberately account-free: there is no email, no password, and no user
// record. A backup is a random code handed to the grown-up, and the code is
// the only key to the blob. That keeps children's data out of an identifiable
// account, at the cost that anyone holding a code can read that backup — which
// the UI says plainly.

const WORDS = [
  'acorn', 'alder', 'amber', 'anchor', 'antler', 'arbor', 'aspen', 'badger',
  'basin', 'beacon', 'birch', 'bison', 'bluff', 'boulder', 'bramble', 'branch',
  'breeze', 'bridge', 'brook', 'canyon', 'cedar', 'cinder', 'clover', 'cobble',
  'compass', 'copper', 'coral', 'cove', 'crater', 'creek', 'crest', 'dawn',
  'delta', 'dune', 'ember', 'fable', 'fern', 'fjord', 'flint', 'forest',
  'fossil', 'garnet', 'geyser', 'glacier', 'granite', 'grotto', 'harbor', 'heather',
  'hollow', 'ivy', 'juniper', 'kettle', 'lagoon', 'lantern', 'ledge', 'lichen',
  'lupine', 'maple', 'marsh', 'meadow', 'mesa', 'mica', 'mist', 'moss',
  'nectar', 'oak', 'onyx', 'orchard', 'otter', 'pebble', 'pine', 'plateau',
  'pollen', 'quarry', 'quartz', 'rapids', 'ridge', 'river', 'sage', 'sandbar',
  'sequoia', 'shale', 'shore', 'slate', 'spruce', 'summit', 'thicket', 'thistle',
  'timber', 'topaz', 'trail', 'tundra', 'valley', 'willow', 'yarrow', 'zenith',
]

// Sized from the largest store the app can realistically produce, not from a
// round number. Each player can carry up to 400 attempt records (about 60 KB)
// on top of a stat for every word they have met (about 200 bytes a word, and
// there are some 900 built-in words) and their typed-in lists. Six players who
// have met every built-in word and typed in a school year of lists come to
// about 3.2 MB of JSON, so 4 MiB holds that with room to spare. KV allows 25 MiB.
export const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024
const TTL_SECONDS = 60 * 60 * 24 * 365 * 2

// Bytes, not string length: a name with an emoji in it is two UTF-16 units
// but four bytes, and the cap is about storage.
export function payloadBytes(payload) {
  return new TextEncoder().encode(payload).length
}

function pick(list, random) {
  return list[random % list.length]
}

export function makeCode(randomValues) {
  const parts = [
    pick(WORDS, randomValues[0]),
    pick(WORDS, randomValues[1]),
    pick(WORDS, randomValues[2]),
  ]
  const digits = String(randomValues[3] % 10000).padStart(4, '0')
  return `${parts.join('-')}-${digits}`
}

export function normalizeCode(raw) {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

export function isValidCode(code) {
  return /^[a-z]+-[a-z]+-[a-z]+-\d{4}$/.test(code)
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function handleSave(request, env) {
  let body
  // Turn away an oversized upload before reading it. The header can be absent
  // or wrong, so the real check on the payload below still stands; this only
  // spares the Worker from parsing megabytes it is going to refuse anyway.
  // The envelope adds JSON escaping on top of the payload, hence the headroom.
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_PAYLOAD_BYTES * 2) return json({ error: 'too-large' }, 413)
  try {
    body = await request.json()
  } catch {
    return json({ error: 'bad-json' }, 400)
  }

  const payload = body?.payload
  if (typeof payload !== 'string' || !payload) return json({ error: 'no-payload' }, 400)
  if (payloadBytes(payload) > MAX_PAYLOAD_BYTES) return json({ error: 'too-large' }, 413)

  // An existing code overwrites in place; otherwise mint a new one.
  let code = normalizeCode(body?.code)
  if (code) {
    if (!isValidCode(code)) return json({ error: 'bad-code' }, 400)
    const existing = await env.BACKUPS.get(code)
    if (!existing) return json({ error: 'not-found' }, 404)
  } else {
    const values = new Uint32Array(4)
    crypto.getRandomValues(values)
    code = makeCode(values)
  }

  // A write can fail for reasons the family cannot fix and should not be told
  // are their connection: the namespace is full, or KV is having a bad minute.
  try {
    await env.BACKUPS.put(code, payload, { expirationTtl: TTL_SECONDS })
  } catch {
    return json({ error: 'storage' }, 507)
  }
  return json({ code, savedAt: Date.now() })
}

async function handleDelete(code, env) {
  if (!isValidCode(code)) return json({ error: 'bad-code' }, 400)
  const existing = await env.BACKUPS.get(code)
  if (!existing) return json({ error: 'not-found' }, 404)
  await env.BACKUPS.delete(code)
  return json({ code, deleted: true })
}

async function handleLoad(code, env) {
  if (!isValidCode(code)) return json({ error: 'bad-code' }, 400)
  const payload = await env.BACKUPS.get(code)
  if (!payload) return json({ error: 'not-found' }, 404)
  return json({ code, payload })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)

    if (url.pathname === '/api/backup' && request.method === 'POST') {
      return handleSave(request, env)
    }
    if (url.pathname.startsWith('/api/backup/') && request.method === 'GET') {
      return handleLoad(normalizeCode(url.pathname.slice('/api/backup/'.length)), env)
    }
    if (url.pathname.startsWith('/api/backup/') && request.method === 'DELETE') {
      return handleDelete(normalizeCode(url.pathname.slice('/api/backup/'.length)), env)
    }
    return json({ error: 'not-found' }, 404)
  },
}
