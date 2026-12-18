import assert from 'node:assert/strict'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createClient } from '@supabase/supabase-js'

const address = new URL(process.env.AFTERGLOW_URL ?? 'http://127.0.0.1:4174/afterglow/')
const config = JSON.parse(await readFile(process.env.AFTERGLOW_LOCAL_STACK, 'utf8'))
const backend = new URL(config.API_URL)
for (const url of [address, backend]) assert.equal(url.hostname, '127.0.0.1', 'Только локальный тестовый стенд')
const folder = process.env.AFTERGLOW_SCREENSHOT_DIR
if (folder) await mkdir(folder, { recursive: true })
const uid = randomInt(100000, 999999) + 791000000000
const handle = `glass-${randomUUID().slice(0, 8)}`
const token = 'fixture-bot-key'
function launch(tag) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: `${handle}-${tag}`,
    user: JSON.stringify({ id: uid, first_name: 'Луна' }) }
  const check = Object.keys(fields).sort().map((key) => `${key}=${fields[key]}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString()
}
const api = config.PUBLISHABLE_KEY
async function call(name, body, auth) {
  const response = await fetch(new URL(`/functions/v1/${name}`, backend), {
    method: 'POST', headers: { apikey: api, 'Content-Type': 'application/json',
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body),
  })
  assert.equal(response.status, 200, await response.clone().text())
  return response.json()
}
const session = await call('telegram-session', { initData: launch('seed') })
const cloud = createClient(backend.href, api, { auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${session.access_token}` } } })
const profile = { name: 'Луна', handle, bio: 'Музыка для ночных поездов и долгих разговоров.', mood: 'Ночной вайб',
  theme: { name: 'Midnight' }, visibility: { track: true, album: true, artist: true },
  music: [
    { id: 'moon', kind: 'track', title: 'Moon River', artist: 'Frank Ocean', url: 'https://example.org/moon' },
    { id: 'far', kind: 'track', title: 'Space Song', artist: 'Beach House', url: 'https://example.org/space' },
    { id: 'record', kind: 'album', title: 'Bloom', artist: 'Beach House' },
    { id: 'artist', kind: 'artist', title: 'Beach House' },
  ], trackOfDay: 'moon', socials: [] }
const seed = await cloud.rpc('afterglow_save_profile', { payload: profile, expected_revision: 0, make_public: true })
assert.equal(seed.error, null)
await call('post-media', { action: 'create', id: randomUUID(), content: 'Ночной поезд. Музыка звучит, и город за окном словно перестаёт спешить.',
  visibility: 'public', photo: 'none', manual: { title: 'Moon River', artist: 'Frank Ocean', url: 'https://example.org/moon' },
}, session.access_token)

const browser = await chromium.launch({ executablePath: process.env.AFTERGLOW_CHROME })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((initData) => {
    window.Telegram = { WebApp: {
      initData, initDataUnsafe: { user: { first_name: 'Луна' } }, platform: 'ios',
      ready() {}, expand() {}, isVersionAtLeast: () => true,
      safeAreaInset: { top: 12, bottom: 18, left: 0, right: 0 },
      BackButton: { show() {}, hide() {}, onClick(fn) { window.testTelegramBack = fn }, offClick() {} },
    } }
  }, launch('browser'))
  await page.goto(address.href)
  const nav = page.getByRole('navigation', { name: 'Основная навигация' })
  await page.getByRole('heading', { name: 'Луна' }).waitFor()
  async function capture(name) {
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => window.scrollTo(0, 0))
    const overflow = await page.evaluate(() => {
      const width = document.documentElement.clientWidth
      const scrollWidth = document.documentElement.scrollWidth
      if (scrollWidth <= width) return []
      const elements = [...document.querySelectorAll('body *')]
        .filter((element) => element.getBoundingClientRect().right > width + 1
          && getComputedStyle(element).position !== 'absolute')
        .slice(0, 8).map((element) => ({ tag: element.tagName, class: String(element.className), right: Math.round(element.getBoundingClientRect().right) }))
      return [{ width, scrollWidth }, ...elements]
    })
    if (overflow.length) console.log(name, 'horizontal overflow', JSON.stringify(overflow))
    if (process.env.AFTERGLOW_BASELINE !== '1') assert.deepEqual(overflow, [], name)
    if (folder) await page.screenshot({ path: join(folder, `${name}.png`), fullPage: true, animations: 'disabled' })
  }
  await capture('profile-mobile')
  if (process.env.AFTERGLOW_BASELINE !== '1') {
    const navGeometry = await nav.evaluate((node) => {
      const rect = node.getBoundingClientRect()
      return { left: rect.left, right: document.documentElement.clientWidth - rect.right,
        bottom: window.innerHeight - rect.bottom, position: getComputedStyle(node).position,
        blur: getComputedStyle(node).backdropFilter }
    })
    assert.equal(navGeometry.position, 'fixed')
    assert.ok(navGeometry.left >= 8 && navGeometry.right >= 8 && navGeometry.bottom >= 18, JSON.stringify(navGeometry))
    assert.ok(navGeometry.blur.includes('blur'))
    assert.equal(await nav.locator('.glass-indicator').count(), 1)
    const timing = await page.evaluate(async () => {
      const deltas = []
      let previous = performance.now()
      for (let frame = 0; frame < 32; frame++) {
        const now = await new Promise(requestAnimationFrame)
        if (frame > 1) deltas.push(now - previous)
        previous = now
        window.scrollBy(0, 6)
      }
      window.scrollTo(0, 0)
      deltas.sort((a, b) => a - b)
      return { medianMs: Math.round(deltas[Math.floor(deltas.length / 2)] * 10) / 10,
        p95Ms: Math.round(deltas[Math.floor(deltas.length * .95)] * 10) / 10 }
    })
    console.log('Chromium, 32 frames of scrolling:', timing)
  }
  await page.getByRole('link', { name: 'Стена', exact: true }).click()
  await page.getByText('Ночной поезд.', { exact: false }).waitFor()
  await capture('wall-mobile')
  await page.getByRole('button', { name: 'Новый момент' }).click()
  await capture('moment-editor')
  await page.getByRole('button', { name: 'Выбрать трек' }).click()
  const picker = page.getByRole('dialog', { name: 'Выбрать музыку' })
  await page.route('**/functions/v1/music-search', (route) => route.fulfill({ json: { items: [
    { provider: 'itunes', externalId: '123', kind: 'track', title: 'Space Song', artist: 'Beach House',
      album: 'Depression Cherry', url: 'https://example.org/space', durationMs: 320000 },
    { provider: 'itunes', externalId: '456', kind: 'track', title: 'Myth', artist: 'Beach House',
      album: 'Bloom', url: 'https://example.org/myth', durationMs: 250000 },
  ] } }))
  await picker.getByRole('searchbox').fill('Beach House')
  await picker.getByRole('button', { name: 'Выбрать Space Song' }).waitFor()
  await capture('music-picker')
  await picker.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await picker.waitFor({ state: 'detached' })
  const editor = page.getByRole('dialog', { name: 'Новый момент' })
  await editor.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await editor.waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Новый момент' }).waitFor()
  await nav.getByRole('link', { name: 'Музыка', exact: true }).click()
  await page.getByRole('heading', { name: 'Space Song' }).waitFor()
  await capture('collection')
  await nav.getByRole('link', { name: 'Редактор', exact: true }).click()
  await page.getByRole('heading', { name: 'Редактор профиля' }).waitFor()
  await capture('profile-editor')
  await nav.getByRole('link', { name: 'Настройки', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Публичный профиль' }).waitFor()
  await capture('account')
  await nav.getByRole('link', { name: 'Поиск', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Имя или никнейм' }).fill(handle)
  await page.getByRole('link', { name: /Луна/ }).waitFor()
  await capture('discover')
  if (process.env.AFTERGLOW_BASELINE !== '1') {
    const search = page.getByRole('searchbox', { name: 'Имя или никнейм' })
    await search.focus()
    await page.setViewportSize({ width: 390, height: 560 })
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-afterglow-keyboard'))
    assert.equal(await page.locator('nav.navigation').evaluate((node) => getComputedStyle(node).display), 'none')
    assert.equal(await page.locator('nav.navigation').isVisible(), false)
    await page.setViewportSize({ width: 390, height: 844 })
    await search.blur()
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-afterglow-keyboard'))
    assert.equal(await page.locator('nav.navigation').evaluate((node) => getComputedStyle(node).visibility), 'visible')
  }
  await nav.getByRole('link', { name: 'Профиль', exact: true }).click()
  for (const width of [320, 768, 1100]) {
    await page.setViewportSize({ width, height: 840 })
    await capture(`profile-${width}`)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  let revision = seed.data.revision
  for (const theme of [{ name: 'Void' }, { name: 'Nostalgia' }, { name: 'Phantom' },
    { name: 'Midnight', accent: '#17171f', background: '#f4e8d9' }]) {
    const changed = await cloud.rpc('afterglow_save_profile', {
      payload: { ...profile, theme }, expected_revision: revision, make_public: true,
    })
    assert.equal(changed.error, null)
    revision = changed.data.revision
    await page.reload()
    await page.getByRole('heading', { name: 'Луна' }).waitFor()
    assert.equal(await page.locator('.app').evaluate((node) => node.style.getPropertyValue('--background')), theme.background ?? ({
      Void: '#0D0D0D', Nostalgia: '#17120F', Phantom: '#120C11',
    }[theme.name]))
    await capture(theme.background ? 'theme-custom' : `theme-${theme.name.toLowerCase()}`)
  }
  if (process.env.AFTERGLOW_BASELINE !== '1') {
    const image = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 320; canvas.height = 200
      const ctx = canvas.getContext('2d')
      const gradient = ctx.createLinearGradient(0, 0, 320, 200)
      gradient.addColorStop(0, '#ffffff')
      gradient.addColorStop(.48, '#f1c89e')
      gradient.addColorStop(1, '#254071')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 320, 200)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    const uploaded = await call('profile-media', { action: 'upload', kind: 'background', image }, session.access_token)
    const changed = await cloud.rpc('afterglow_save_profile', {
      payload: { ...profile, theme: { name: 'Midnight', accent: '#17171f', background: '#f4e8d9' }, backgroundId: uploaded.path },
      expected_revision: revision, make_public: true,
    })
    assert.equal(changed.error, null)
    await page.reload()
    await page.locator('.profile-info-background').waitFor()
    await page.waitForFunction(() => document.querySelector('.profile-info-background')?.naturalWidth > 0)
    await capture('theme-custom-photo')
    await page.emulateMedia({ contrast: 'more', reducedMotion: 'reduce' })
    await page.waitForFunction(() => matchMedia('(prefers-contrast: more)').matches)
    await page.waitForFunction(() => getComputedStyle(document.querySelector('nav.navigation')).backdropFilter === 'none')
    await capture('contrast-more')
  }
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await guest.goto(new URL(`#/profile/${handle}`, address).href)
  await guest.getByRole('heading', { name: 'Луна' }).waitFor()
  if (folder) await guest.screenshot({ path: join(folder, 'public-profile.png'), fullPage: true, animations: 'disabled' })
  assert.deepEqual(errors, [])
  console.log('Liquid Glass: профиль, стена, редакторы, каталог, коллекция, настройки, поиск, публичный профиль и ширина 320/390/768/1100.')
} finally {
  await browser.close()
}
