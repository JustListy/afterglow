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


const owner = await session(launch(one, 'moments-owner'))
const visitor = await session(launch(two, 'moments-visitor'))
const mine = supabase(owner)
const other = supabase(visitor)
const guest = supabase()
const handle = `wall-${fingerprint}`
const fixture = payload(handle)
const save = (revision, makePublic, profile = fixture) => ok(mine.rpc('afterglow_save_profile', {
  payload: profile, expected_revision: revision, make_public: makePublic,
}))
const manual = { title: 'Moon', artist: 'Fixture', url: 'https://example.org/track' }
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNY3XkHjhiI4wAAV1EhAUqT1IQAAAAASUVORK5CYII='
const legacy = { id: 'old-unlinked-track', kind: 'track', title: 'Imported without a link' }
const write = (id, options, user = owner) => call('post-media', { id, action: 'create', visibility: 'public',
  content: 'Ночной поезд', photo: 'none', manual, ...options }, user)
const read = (id, client = guest) => ok(client.rpc('afterglow_moment', { post_id: id }))
const media = async (ids, user) => {
  const response = await call('post-media', { action: 'sign', ids }, user)
  assert.equal(response.status, 200, await response.clone().text())
  return (await response.json()).images
}
async function status(response, expected) { assert.equal(response.status, expected, await response.clone().text()) }

assert.equal((await mine.rpc('afterglow_save_profile', {
  payload: { ...fixture, music: [legacy], trackOfDay: undefined }, expected_revision: 0, make_public: true,
})).error?.message, 'invalid_track')
fixture.music.push(legacy)
const imported = await ok(mine.rpc('afterglow_save_profile', {
  payload: fixture, expected_revision: 0, make_public: true, import_local: true,
}))
assert.equal(imported.profile.music[1].title, legacy.title)
await ok(other.rpc('afterglow_save_profile', {
  payload: payload(`other-${fingerprint}`), expected_revision: 0, make_public: true,
}))
await status(await write(randomUUID(), { manual: null }), 400)
await status(await write(randomUUID(), { content: '   ' }), 400)
const catalogAttack = await other.from('music_catalog').insert({ provider: 'itunes', external_id: '1', type: 'track', title: 'Tampered' })
assert.equal(catalogAttack.error?.code, '42501')
assert.equal((await other.from('posts').insert({ id: randomUUID() })).error?.code, '42501')
assert.equal((await mine.rpc('afterglow_moment_write', {
  owner: randomUUID(), post_id: randomUUID(), operation: 'create', body: 'Hello',
  visibility_value: 'public', catalog: null, manual, photo: null, expected_at: null,
})).error?.code, '42501')
await status(await write(randomUUID(), { content: '', photo: 'replace', image: 'bm90IGEgcGhvdG8=' }), 400)
const textId = randomUUID()
const imageId = randomUUID()
const privateId = randomUUID()
await status(await write(textId, {}), 200)
await status(await write(imageId, { content: '', photo: 'replace', image: png }), 200)
await status(await write(privateId, { content: 'Приватно', visibility: 'private', photo: 'replace', image: png }), 200)
const text = await read(textId)
assert.equal(text.track.provider, 'manual')
assert.equal(text.owned, false)
assert.equal(await read(privateId), null)
assert.equal(await read(privateId, other), null)
assert.equal((await read(privateId, mine)).owned, true)
assert.deepEqual((await ok(guest.rpc('afterglow_wall', { profile_handle: handle }))).map((item) => item.id), [imageId, textId])
assert.deepEqual((await ok(guest.rpc('afterglow_wall', { profile_handle: handle,
  before_time: text.createdAt, before_id: textId }))).map((item) => item.id), [])
assert.deepEqual((await media([privateId], visitor)), [])
const signed = (await media([imageId]))[0].photo
assert.equal((await fetch(signed)).status, 200)
const ownImage = (await read(imageId, mine))
await status(await write(imageId, { action: 'update', content: 'Пересмотрено', expectedAt: ownImage.updatedAt,
  photo: 'keep', manual: null, trackId: ownImage.track.id }, visitor), 409)
await status(await write(imageId, { action: 'update', content: 'Пересмотрено', expectedAt: ownImage.updatedAt,
  photo: 'keep', manual: null, trackId: ownImage.track.id }), 200)
const edited = await read(imageId)
assert.equal(edited.content, 'Пересмотрено')
assert.notEqual(edited.updatedAt, edited.createdAt)
assert.ok((await media([imageId]))[0].photo)
await save(1, false, { ...fixture, music: [legacy], trackOfDay: undefined })
assert.equal(await read(textId), null)
assert.deepEqual(await media([imageId]), [])
assert.equal((await read(textId, mine)).track.title, 'Moon')
await save(2, true)
await status(await write(imageId, { action: 'delete', expectedAt: edited.updatedAt }), 200)
assert.equal(await read(imageId), null)
assert.deepEqual(await media([imageId]), [])
assert.ok(!(await fetch(signed)).ok)
if (process.env.AFTERGLOW_TEST_LIVE_CATALOG === '1') {
  const search = async (kind, query) => {
    const response = await call('music-search', { action: 'search', kind, query }, owner)
    await status(response, 200)
    const { items } = await response.json()
    assert.ok(items.length)
    assert.ok(items.every((item) => item.kind === kind && item.provider === 'itunes'))
    return items
  }
  const tracks = await search('track', 'Blinding Lights')
  assert.ok(tracks.some((item) => /blinding lights/i.test(item.title) && item.artwork))
  const byArtist = await search('track', 'The Weeknd')
  assert.ok(byArtist.some((item) => /weeknd/i.test(item.artist)))
  const [album] = await search('album', 'Arctic Monkeys AM')
  assert.ok(album.artwork)
  const artists = await search('artist', 'Michael Jackson')
  const artist = artists.find((item) => item.title === 'Michael Jackson')
  assert.ok(artist)
  const purchase = tracks.find((item) => /blinding lights/i.test(item.title))
  const pinned = await call('music-search', { action: 'pin', kind: 'track', externalId: purchase.externalId }, owner)
  await status(pinned, 200)
  const { item } = await pinned.json()
  const stored = { id: 'music-fixture', kind: 'track', title: 'Tentative', catalog: item }
  const collection = await save(3, true, { ...fixture, music: [...fixture.music, stored] })
  assert.equal(collection.profile.music.at(-1).catalog.id, item.id)
  assert.equal(collection.profile.music.at(-1).title, item.title)
  assert.equal(collection.profile.music.at(-1).catalog.artwork, undefined)
  const postId = randomUUID()
  await status(await write(postId, { manual: null, trackId: item.id }), 200)
  await save(4, true)
  assert.equal((await read(postId)).track.id, item.id)
  const image = await call('music-search', { action: 'portrait', externalId: artist.externalId }, owner)
  await status(image, 200)
  const { portrait } = await image.json()
  if (portrait) assert.ok(portrait.license && portrait.file)
  console.log('iTunes: поиск по треку и исполнителю, альбомы, обложки и сохранение каталога. Фото артиста:', portrait ? 'подтверждено' : 'использована заглушка')
}
await status(await call('delete-account', { confirmation: 'УДАЛИТЬ' }, owner), 200)
assert.equal(await read(textId), null)
await status(await call('delete-account', { confirmation: 'УДАЛИТЬ' }, visitor), 200)
console.log('Moments API: три вида постов, валидация, RLS, пагинация, приватность, подпись фото, редактирование и удаление.')
