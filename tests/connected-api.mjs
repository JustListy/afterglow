import assert from 'node:assert/strict'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const config = JSON.parse(await readFile(process.env.AFTERGLOW_LOCAL_STACK, 'utf8'))
const url = new URL(config.API_URL)
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Tests modify only a disposable local Supabase')
const key = config.PUBLISHABLE_KEY ?? config.ANON_KEY
const telegramToken = process.env.AFTERGLOW_TEST_TELEGRAM_TOKEN ?? 'fixture-bot-key'
const fingerprint = randomUUID().slice(0, 8)
const one = randomInt(100000, 999999) + 780000000000
const two = one + 1
const now = Math.floor(Date.now() / 1000)

function launch(id, version, date = now) {
  const fields = { auth_date: String(date), query_id: `fixture-${version}`, user: JSON.stringify({ id, first_name: 'Луна' }) }
  const message = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(telegramToken).digest()
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(message).digest('hex') }).toString()
}
async function call(name, body, session) {
  return fetch(new URL(`/functions/v1/${name}`, url), {
    method: 'POST', headers: {
      apikey: key, 'Content-Type': 'application/json',
      ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify(body),
  })
}
function supabase(session) {
  return createClient(url.href, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(session ? { global: { headers: { Authorization: `Bearer ${session.access_token}` } } } : {}),
  })
}
async function session(initData) {
  const response = await call('telegram-session', { initData })
  if (!response.ok) throw new Error(`Telegram fixture rejected: ${response.status} ${await response.text()}`)
  return response.json()
}
async function ok(result) {
  const { data, error } = await result
  assert.equal(error, null)
  return data
}
function payload(handle, avatarId) {
  return {
    name: `Fixture ${handle}`, handle, bio: 'Connected fixture', mood: 'Спокойствие', avatarId,
    theme: { name: 'Phantom' }, visibility: { track: false, album: true, artist: true }, socials: [],
    music: [{ id: 'fixture-track', kind: 'track', title: 'Hidden', artist: 'Demo', url: 'https://example.com/music' }],
    trackOfDay: 'fixture-track',
  }
}

assert.equal((await call('telegram-session', { initData: launch(one, 'old', now - 301) })).status, 401)
assert.equal((await call('telegram-session', { initData: launch(one, 'tampered').replace('fixture-tampered', 'fixture-fake') })).status, 401)
const proof = launch(one, 'first')
const owner = await session(proof)
assert.equal((await call('telegram-session', { initData: proof })).status, 429)
const same = await session(launch(one, 'second'))
const visitor = await session(launch(two, 'other'))
const mine = supabase(owner)
const other = supabase(visitor)
const guest = supabase()
const uid = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub
assert.equal(uid(owner.access_token), uid(same.access_token))
assert.notEqual(uid(owner.access_token), uid(visitor.access_token))
assert.equal(await ok(mine.rpc('afterglow_my_profile')), null)

const handle = `test-${fingerprint}`
const upload = await call('profile-media', { action: 'upload', kind: 'avatar',
  image: 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNY3XkHjhiI4wAAV1EhAUqT1IQAAAAASUVORK5CYII=' }, owner)
assert.equal(upload.status, 200, await upload.clone().text())
const { path } = await upload.json()
assert.ok(!path.includes(uid(owner.access_token)))
const profile = payload(handle, path)
const save = (client, body, revision, privacy, imported = false) => client.rpc('afterglow_save_profile', {
  payload: body, expected_revision: revision, make_public: privacy, import_local: imported,
})
const created = await ok(save(mine, profile, 0, true, true))
assert.equal(created.revision, 1)
assert.equal(created.profile.theme.name, 'Phantom')
assert.equal((await save(mine, profile, 1, true, true)).error.message, 'already_imported')
assert.equal((await save(other, payload(handle), 0, true)).error.message, 'username_taken')
assert.equal((await save(other, payload(`other-${fingerprint}`, path), 0, true)).error.message, 'image_unavailable')
assert.ok((await other.from('profiles').update({ bio: 'outside' }).eq('username', handle)).error)
assert.equal(await ok(other.rpc('afterglow_username_available', { handle: handle.toUpperCase() })), false)
const publicProfile = await ok(guest.rpc('afterglow_public_profile', { handle }))
assert.equal(publicProfile.status, 'ok')
assert.deepEqual(publicProfile.profile.music, [])
assert.equal(publicProfile.profile.trackOfDay, undefined)
const media = await call('profile-media', { action: 'public', handle })
const signed = (await media.json()).images?.[0]?.[1]
assert.ok(signed)
assert.equal(await ok(supabase(same).rpc('afterglow_my_profile')).then((entry) => entry.profile.handle), handle)

await ok(save(mine, profile, 1, false))
assert.deepEqual(await ok(guest.rpc('afterglow_public_profile', { handle })), { status: 'private' })
assert.deepEqual(await ok(guest.rpc('afterglow_discover', { query: handle, after_handle: '' })), [])
assert.deepEqual(await (await call('profile-media', { action: 'public', handle })).json(), { images: [] })
assert.ok((await guest.storage.from('afterglow-images').download(path)).error)
assert.ok((await other.storage.from('afterglow-images').download(path)).error)
assert.equal((await call('delete-account', { confirmation: 'ОТМЕНА' }, owner)).status, 400)
assert.equal((await call('delete-account', { confirmation: 'УДАЛИТЬ' }, owner)).status, 200)
assert.equal((await call('delete-account', { confirmation: 'УДАЛИТЬ' }, visitor)).status, 200)
assert.equal((await ok(guest.rpc('afterglow_public_profile', { handle }))).status, 'missing')
console.log('Connected: Telegram Auth, повторный вход, защита от replay, уникальность, изоляция, Storage, приватность, импорт и удаление.')
