import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const target = process.env.AFTERGLOW_URL ?? 'http://127.0.0.1:4173/afterglow/'
const browser = await chromium.launch({
  executablePath: process.env.AFTERGLOW_CHROME,
})
const failures = []

function watch(page) {
  page.on('pageerror', (error) => failures.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text())
  })
  page.on('requestfailed', (request) => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') failures.push(request.url())
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && response.url().startsWith(target)) failures.push(response.url())
  })
}
async function noOverflow(page) {
  const size = await page.evaluate(() => ({
    actual: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }))
  if (size.actual > size.viewport) {
    const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')]
      .filter((node) => node.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .slice(0, 12).map((node) => `${node.tagName}.${node.getAttribute('class') ?? ''}`))
    assert.fail(`${page.url()} ${JSON.stringify({ ...size, overflow })}`)
  }
}

try {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1050 }, reducedMotion: 'reduce' })
  const page = await desktop.newPage()
  watch(page)
  await page.goto(target)
  await page.getByRole('heading', { name: 'Мой профиль' }).waitFor()
  await page.getByRole('heading', { name: 'After Dark' }).waitFor()
  assert.equal(await page.evaluate(() => window.Telegram), undefined)
  await noOverflow(page)
  if (process.env.AFTERGLOW_SCREENSHOT) {
    await page.screenshot({ path: process.env.AFTERGLOW_SCREENSHOT, fullPage: true })
  }

  await page.getByRole('link', { name: 'Музыка', exact: true }).click()
  await page.getByRole('button', { name: 'Добавить трек', exact: true }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByLabel('Название трека').fill('Тестовый трек')
  await dialog.getByLabel('Исполнитель').fill('Тестовый исполнитель')
  await dialog.getByLabel('Ссылка на музыкальный сервис').fill('https://music.apple.com/')
  await dialog.getByRole('checkbox', { name: 'Выбрать как трек дня' }).check()
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await page.getByRole('heading', { name: 'Тестовый трек' }).waitFor()

  await page.getByRole('button', { name: 'Редактировать: Тестовый трек' }).click()
  await dialog.getByLabel('Название трека').fill('Другая версия')
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await page.getByRole('heading', { name: 'Другая версия' }).waitFor()
  await page.getByRole('link', { name: 'Мой профиль', exact: true }).click()
  await page.getByRole('heading', { name: 'Другая версия' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Слушать' }).getAttribute('href'), 'https://music.apple.com/')

  await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  await page.getByLabel('Имя', { exact: true }).fill('Мира')
  await page.getByLabel('Никнейм').fill('mira')
  await page.getByLabel('Описание', { exact: false }).fill('Тестовый профиль')
  const colors = new Set()
  for (const theme of ['Void', 'Nostalgia', 'Phantom', 'Midnight']) {
    await page.getByText(theme, { exact: true }).click()
    await page.getByRole('button', { name: 'Предпросмотр' }).click()
    const color = await dialog.locator('.preview-profile').evaluate((node) => getComputedStyle(node).backgroundColor)
    colors.add(color)
    await dialog.getByRole('heading', { name: 'Мира' }).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
  assert.equal(colors.size, 4)

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = '#887db3'
    context.fillRect(0, 0, 128, 128)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.getByLabel('Аватар', { exact: true }).setInputFiles({
    name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  })
  await page.getByRole('button', { name: 'Убрать изображение: Аватар' }).waitFor()
  await page.getByRole('button', { name: 'Сохранить профиль' }).click()
  await page.getByRole('heading', { name: 'Мира' }).waitFor()
  await page.reload()
  await page.getByRole('heading', { name: 'Мира' }).waitFor()
  await page.locator('.avatar img').waitFor()

  await page.getByRole('button', { name: 'Поделиться', exact: true }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Создать ссылку' }).click()
  const snapshot = await dialog.getByLabel('Публичная ссылка').inputValue()
  const visitor = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true })
  watch(visitor)
  await visitor.goto(snapshot)
  await visitor.getByRole('heading', { name: 'Мира' }).waitFor()
  await visitor.getByText('Снимок профиля.', { exact: false }).waitFor()
  assert.equal(await visitor.getByRole('button', { name: 'Редактировать' }).count(), 0)
  assert.equal(await visitor.locator('.avatar img').count(), 0)
  await noOverflow(visitor)
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Музыка', exact: true }).click()
  await page.getByRole('button', { name: 'Удалить: Другая версия' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click()
  await page.getByRole('heading', { name: 'Другая версия' }).waitFor({ state: 'hidden' })
  await page.getByRole('link', { name: 'Мой профиль', exact: true }).click()
  await page.getByText('Трек дня пока не выбран').waitFor()

  const mobile = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true })
  watch(mobile)
  await mobile.goto(target)
  if (process.env.AFTERGLOW_MOBILE_SCREENSHOT) {
    await mobile.screenshot({ path: process.env.AFTERGLOW_MOBILE_SCREENSHOT, fullPage: true })
  }
  for (const name of ['Мой профиль', 'Музыка', 'Редактор']) {
    await mobile.getByRole('link', { name, exact: true }).click()
    await noOverflow(mobile)
  }
  await mobile.getByRole('heading', { name: 'Редактор профиля' }).waitFor()
  await mobile.getByRole('button', { name: 'Начать с пустого профиля' }).click()
  await mobile.getByRole('button', { name: 'Открыть черновик' }).click()
  await mobile.getByLabel('Имя', { exact: true }).fill('Саша')
  await mobile.getByLabel('Никнейм').fill('sasha')
  await mobile.getByRole('button', { name: 'Сохранить профиль' }).click()
  await mobile.getByRole('heading', { name: 'Саша' }).waitFor()
  await mobile.getByRole('link', { name: 'Редактор', exact: true }).click()
  await mobile.getByRole('button', { name: 'Сбросить к демоданным' }).click()
  await mobile.getByRole('button', { name: 'Сбросить данные' }).click()
  await mobile.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await mobile.getByLabel('Имя', { exact: true }).inputValue(), 'Void')

  const telegram = await browser.newPage({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })
  watch(telegram)
  await telegram.addInitScript(() => {
    const calls = { ready: 0, expand: 0, selection: 0, visible: false, header: '' }
    window.telegramCalls = calls
    window.Telegram = { WebApp: {
      platform: 'ios', initDataUnsafe: { user: { first_name: 'Тест', username: 'telegram_example' } },
      ready: () => { calls.ready += 1 },
      expand: () => { calls.expand += 1 },
      isVersionAtLeast: () => true,
      setHeaderColor: (color) => { calls.header = color },
      safeAreaInset: { top: 10, left: 0, right: 0, bottom: 8 },
      contentSafeAreaInset: { top: 13, left: 0, right: 0, bottom: 0 },
      BackButton: {
        show: () => { calls.visible = true },
        hide: () => { calls.visible = false },
        onClick: (listener) => { window.telegramBack = listener },
        offClick: () => { delete window.telegramBack },
      },
      HapticFeedback: { selectionChanged: () => { calls.selection += 1 } },
    } }
  })
  await telegram.goto(target)
  await telegram.waitForFunction(() => window.telegramCalls.ready && window.telegramCalls.header)
  assert.deepEqual(await telegram.evaluate(() => window.telegramCalls), {
    ready: 1, expand: 1, selection: 0, visible: false, header: '#0D0D12',
  })
  assert.equal(await telegram.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--tg-inset-top').trim()), '23px')
  await telegram.getByRole('link', { name: 'Редактор', exact: true }).click()
  await telegram.getByRole('button', { name: 'Заполнить из Telegram' }).click()
  assert.equal(await telegram.getByLabel('Имя', { exact: true }).inputValue(), 'Тест')
  assert.equal(await telegram.getByLabel('Никнейм').inputValue(), 'telegram_example')
  await telegram.getByRole('button', { name: 'Предпросмотр' }).click()
  await telegram.waitForFunction(() => window.telegramCalls.visible)
  await telegram.evaluate(() => window.telegramBack())
  await telegram.getByRole('dialog').waitFor({ state: 'hidden' })
  await telegram.evaluate(() => window.telegramBack())
  await telegram.getByRole('heading', { name: 'Мой профиль' }).waitFor()
  assert.ok(await telegram.evaluate(() => window.telegramCalls.selection > 0))

  assert.deepEqual(failures, [])
  console.log('Chromium: профиль, музыка, 4 темы, IndexedDB, публичный снимок, 320 px, работа без Telegram API, эмуляция Telegram, отсутствие ошибок загрузки.')
} finally {
  await browser.close()
}
