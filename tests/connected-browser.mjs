import assert from 'node:assert/strict'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = new URL(process.env.AFTERGLOW_TEST_URL ?? 'http://127.0.0.1:4174/afterglow/')
assert.equal(url.hostname, '127.0.0.1', 'Requires an isolated local app')
const config = JSON.parse(await readFile(process.env.AFTERGLOW_LOCAL_STACK, 'utf8'))
assert.equal(new URL(config.API_URL).hostname, '127.0.0.1', 'Requires an isolated local backend')
const handle = `luna-${randomUUID().slice(0, 8)}`
const token = process.env.AFTERGLOW_TEST_TELEGRAM_TOKEN ?? 'fixture-bot-key'
const fields = {
  auth_date: String(Math.floor(Date.now() / 1000)),
  query_id: handle,
  user: JSON.stringify({ id: randomInt(100000, 999999) + 790000000000, first_name: 'Луна', username: 'fixture_user' }),
}
const check = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('\n')
const secret = createHmac('sha256','WebAppData').update(token).digest()
const initData = new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString()
const browser = await chromium.launch({ executablePath: process.env.AFTERGLOW_CHROME })
try {
  const owner = await browser.newPage({ viewport: { width: 320, height: 780 }, isMobile: true, hasTouch: true, acceptDownloads: true })
  const errors = []
  owner.on('pageerror', (error) => errors.push(error.message))
  await owner.addInitScript((data) => {
    window.Telegram = { WebApp: {
      initData: data, initDataUnsafe: { user: { first_name: 'Луна', username: 'fixture_user' } },
      platform: 'ios', ready() {}, expand() {}, isVersionAtLeast: () => true,
    } }
  }, initData)
  await owner.goto(url.href)
  await owner.getByRole('heading', { name: 'Создай своё пространство' }).waitFor()
  await owner.getByRole('button', { name: 'Заполнить из Telegram' }).click()
  assert.equal(await owner.getByLabel('Имя', { exact: true }).inputValue(), 'Луна')
  await owner.getByLabel('Никнейм', { exact: false }).fill(handle)
  await owner.getByText('Phantom', { exact: true }).click()
  await owner.getByLabel('Аватар', { exact: true }).setInputFiles({
    name: 'fixture.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNY3XkHjhiI4wAAV1EhAUqT1IQAAAAASUVORK5CYII=', 'base64'),
  })
  await owner.getByRole('button', { name: 'Убрать изображение: Аватар' }).waitFor()
  await owner.getByLabel('Название трека').fill('Moon River')
  await owner.getByLabel('Исполнитель', { exact: true }).fill('Fixture')
  await owner.getByLabel('HTTPS-ссылка', {exact: true}).fill('https://example.org/river')
  await owner.getByRole('button', { name: 'Создать профиль' }).click()
  await owner.getByRole('heading', { name: 'Мой профиль' }).waitFor()
  await owner.locator('.avatar img').waitFor()
  assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await owner.reload()
  await owner.getByRole('heading', { name: 'Луна', exact: true }).waitFor()
  await owner.locator('.avatar img').waitFor()

  await owner.getByRole('link', {name:'Редактор',exact:true}).click()
  await owner.getByLabel('Имя',{exact:true}).fill('Временное имя')
  owner.once('dialog', (dialog) => dialog.dismiss())
  await owner.getByRole('navigation', { name: 'Основная навигация' }).getByRole('link', { name: 'Музыка', exact: true }).click()
  await owner.getByRole('heading', {name:'Редактор профиля'}).waitFor()
  owner.once('dialog', (dialog) => dialog.accept())
  await owner.getByRole('navigation', { name: 'Основная навигация' }).getByRole('link', { name: 'Музыка', exact: true }).click()
  await owner.getByRole('heading', { name: 'Музыка', exact: true }).waitFor()
  await owner.getByRole('button', { name: 'Добавить трек' }).click()
  let dialog = owner.getByRole('dialog')
  await dialog.getByRole('button', {name:'Ввести вручную'}).click()
  await dialog.getByLabel('Название трека').fill('Starlight')
  await dialog.getByLabel('Исполнитель', {exact:true}).fill('Fixture')
  await dialog.getByLabel('HTTPS-ссылка на трек').fill('https://example.org/starlight')
  await dialog.getByRole('button', {name:'Выбрать трек',exact:true}).click()
  await owner.getByRole('heading', {name:'Starlight'}).waitFor()
  await owner.getByRole('button', {name:'Поднять: Starlight'}).click()
  await owner.waitForFunction(() => document.querySelector('.collection-title h2')?.textContent === 'Starlight')

  await owner.getByRole('link', {name:'Настройки',exact:true}).click()
  await owner.getByRole('checkbox', {name:'Публичный профиль'}).click()
  await owner.getByRole('button', {name:'Получить ссылку'}).click()
  dialog = owner.getByRole('dialog')
  const publicLink = await dialog.getByLabel('Веб-ссылка').inputValue()
  assert.match(await dialog.getByLabel('Ссылка для Telegram').inputValue(), /startapp=profile_luna-/)
  const guest = await browser.newPage()
  guest.on('pageerror', (error) => errors.push(error.message))
  await guest.goto(publicLink)
  await guest.getByRole('heading', {name:'Луна',exact:true}).waitFor()
  await guest.getByRole('link', {name:'Starlight'}).waitFor()
  await guest.getByRole('link', {name:'Поиск',exact:true}).click()
  await guest.getByRole('searchbox',{name:'Имя или никнейм'}).fill(handle)
  await guest.getByRole('link',{name:/Луна/}).waitFor()
  await owner.keyboard.press('Escape')
  const download = owner.waitForEvent('download')
  await owner.getByRole('button',{name:'Экспорт JSON'}).click()
  const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  assert.equal(exported.profile.handle, handle)
  assert.equal(exported.profile.music[0].title, 'Starlight')
  await owner.getByRole('checkbox',{name:'Публичный профиль'}).click()
  await owner.getByText('Профиль виден только вам.').waitFor()
  await guest.goto(publicLink)
  await guest.getByRole('heading',{name:'Профиль закрыт'}).waitFor()

  await owner.getByRole('button',{name:'Удалить аккаунт'}).click()
  dialog = owner.getByRole('dialog')
  await dialog.getByLabel('Подтверждение').fill('УДАЛИТЬ')
  await dialog.getByRole('button',{name:'Удалить аккаунт'}).click()
  await owner.getByRole('heading',{name:'Вы вышли из аккаунта'}).waitFor()
  await guest.reload()
  await guest.getByRole('heading',{name:'Профиль не найден'}).waitFor()
  assert.deepEqual(errors, [])
  console.log('Connected Chromium: onboarding, загрузка аватара, перезагрузка, редактор, музыка, публичный профиль, поиск, экспорт и удаление.')
} finally { await browser.close() }
