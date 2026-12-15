import assert from 'node:assert/strict'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const url = new URL(process.env.AFTERGLOW_URL ?? 'http://127.0.0.1:4174/afterglow/')
const config = JSON.parse(await readFile(process.env.AFTERGLOW_LOCAL_STACK, 'utf8'))
for (const address of [url, new URL(config.API_URL)]) {
  assert.ok(['127.0.0.1', 'localhost'].includes(address.hostname), 'Только отдельное локальное окружение')
}
const handle = `mom-${randomUUID().slice(0, 8)}`
const fields = {
  auth_date: String(Math.floor(Date.now() / 1000)), query_id: handle,
  user: JSON.stringify({ id: randomInt(100000, 999999) + 790000000000, first_name: 'Луна' }),
}
const check = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('\n')
const secret = createHmac('sha256', 'WebAppData').update('fixture-bot-key').digest()
const initData = new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString()
const browser = await chromium.launch({ executablePath: process.env.AFTERGLOW_CHROME })
const photo = { name: 'fixture.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNY3XkHjhiI4wAAV1EhAUqT1IQAAAAASUVORK5CYII=', 'base64') }
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((data) => {
    window.Telegram = { WebApp: {
      initData: data, initDataUnsafe: { user: { first_name: 'Луна' } }, platform: 'ios',
      ready() {}, expand() {}, isVersionAtLeast: () => true,
    } }
  }, initData)
  await page.goto(url.href)
  await page.getByRole('button', { name: 'Заполнить из Telegram' }).click()
  await page.getByLabel('Никнейм', { exact: false }).fill(handle)
  await page.getByLabel('Название трека').fill('Moon River')
  await page.getByLabel('Исполнитель', { exact: true }).fill('Fixture')
  await page.getByLabel('HTTPS-ссылка', { exact: true }).fill('https://example.org/river')
  await page.getByRole('button', { name: 'Создать профиль' }).click()
  await page.getByRole('link', { name: 'Стена', exact: true }).click()
  await page.getByRole('button', { name: 'Новый момент' }).click()
  assert.equal(await page.getByRole('button', { name: 'Опубликовать' }).isEnabled(), false)
  await page.getByPlaceholder('Что звучит в твоей жизни сейчас?').fill('Музыка ночного поезда')
  await page.getByRole('button', { name: 'Закрыть' }).click()
  await page.getByRole('button', { name: 'Новый момент' }).click()
  assert.equal(await page.getByPlaceholder('Что звучит в твоей жизни сейчас?').inputValue(), 'Музыка ночного поезда')
  await page.getByLabel('Фотография', { exact: true }).setInputFiles(photo)
  await page.getByRole('button', { name: 'Убрать изображение: Фотография' }).waitFor()
  await page.getByRole('button', { name: 'Выбрать трек' }).click()
  const picker = page.getByRole('dialog', { name: 'Выбрать музыку' })
  let failures = 0
  await page.route('**/functions/v1/music-search', (route) => {
    failures += 1
    return route.fulfill({ status: failures === 1 ? 502 : 429, json: { error: failures === 1 ? 'music_unavailable' : 'music_rate' } })
  })
  await picker.getByRole('searchbox').fill('After Dark')
  await picker.getByText('Музыкальный каталог временно недоступен.').waitFor()
  await picker.getByRole('button', { name: 'Повторить поиск' }).click()
  await picker.getByText('Слишком много запросов к каталогу. Попробуйте позже.').waitFor()
  await picker.getByRole('button', { name: 'Моя музыка' }).click()
  await picker.getByRole('button', { name: 'Выбрать Moon River' }).click()
  await page.getByRole('button', { name: 'Предпросмотр' }).click()
  await page.getByRole('button', { name: 'Опубликовать' }).click()
  const post = page.locator('article.moment-card').filter({ hasText: 'Музыка ночного поезда' })
  await post.waitFor()
  await post.getByRole('img', { name: 'Фотография момента' }).waitFor()
  if (process.env.AFTERGLOW_SCREENSHOT) await page.screenshot({ path: process.env.AFTERGLOW_SCREENSHOT, fullPage: true })
  const direct = await post.locator('a:has(time)').getAttribute('href')
  const guest = await browser.newPage()
  await guest.goto(new URL(direct, url).href)
  await guest.getByText('Момент недоступен').waitFor()
  await page.getByRole('link', { name: 'Настройки', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Публичный профиль' }).click()
  await page.getByRole('link', { name: 'Профиль', exact: true }).click()
  await page.getByRole('link', { name: 'Стена', exact: true }).click()
  await post.getByLabel('Действия с публикацией').click()
  await post.getByRole('button', { name: 'Редактировать' }).click()
  await page.getByLabel('Кому виден момент').selectOption('public')
  await page.getByRole('button', { name: 'Сохранить изменения' }).click()
  await post.getByText('Изменено').waitFor()
  await guest.reload()
  await guest.getByText('Музыка ночного поезда').waitFor()
  await guest.getByRole('img', { name: 'Фотография момента' }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  await post.getByLabel('Действия с публикацией').click()
  await post.getByRole('button', { name: 'Удалить' }).click()
  await page.getByRole('dialog', { name: 'Удалить момент?' }).getByRole('button', { name: 'Удалить', exact: true }).click()
  await post.waitFor({ state: 'detached' })
  await guest.reload()
  await guest.getByText('Момент недоступен').waitFor()
  assert.deepEqual(errors, [])
  console.log('Moments browser: мобильная стена, черновик, фото, ошибки каталога, коллекция, предпросмотр, приватность и удаление.')
} finally {
  await browser.close()
}
