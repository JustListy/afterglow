import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { internalEmail, verifiedTelegram } from '../supabase/functions/_shared/telegram'
import { imageFormat } from '../supabase/functions/_shared/images'
import { profileFromLaunch, webProfileLink } from '../src/services/cloud'
import { validCloudHandle } from '../src/utils/validation'

const testToken = 'fixture-bot-key'
const now = 1700000000
function telegramFixture(date = now) {
  const values = { auth_date: String(date), user: '{"id":1234,"first_name":"Луна"}', start_param: 'profile_luna' }
  const message = Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n')
  const signingKey = createHmac('sha256', 'WebAppData').update(testToken).digest()
  const hash = createHmac('sha256', signingKey).update(message).digest('hex')
  return new URLSearchParams({ ...values, hash }).toString()
}

describe('Telegram Connected', () => {
  it('accepts authentic data and derives an opaque stable identity alias', async () => {
    expect(await verifiedTelegram(telegramFixture(), testToken, now)).toMatchObject({ id: '1234' })
    const alias = await internalEmail('1234', 'test-only-key')
    expect(alias).toMatch(/^[a-f0-9]{48}@afterglow[.]invalid$/)
    expect(await internalEmail('1234', 'test-only-key')).toBe(alias)
    expect(await internalEmail('1235', 'test-only-key')).not.toBe(alias)
  })
  it('rejects tampering, wrong token, expiry, future dates and duplicate parameters', async () => {
    const authentic = telegramFixture()
    for (const value of [
      authentic.replace('1234', '1235'), telegramFixture(now - 301), telegramFixture(now + 31),
      authentic + '&auth_date=' + now, authentic + '&broken=%QZ', null,
    ]) expect(await verifiedTelegram(value, testToken, now)).toBeUndefined()
    expect(await verifiedTelegram(authentic, 'unrelated-key', now)).toBeUndefined()
  })
  it('validates handles and Telegram routes without treating them as identities', () => {
    expect(validCloudHandle('Dark-Night_01')).toBe(true)
    expect(validCloudHandle('ADMIN')).toBe(false)
    expect(profileFromLaunch('profile_Night-01')).toBe('#/profile/night-01')
    expect(profileFromLaunch('profile_../settings')).toBeUndefined()
    expect(profileFromLaunch('profile_admin')).toBeUndefined()
    expect(webProfileLink('Night-01','https://example.org/afterglow/?old=value#/editor')).toBe('https://example.org/afterglow/#/profile/night-01')
  })
  it('accepts a real PNG and rejects unsupported, truncated and mislabeled inputs', () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNY3XkHjhiI4wAAV1EhAUqT1IQAAAAASUVORK5CYII=', 'base64')
    expect(imageFormat(png)).toBe('png')
    expect(imageFormat(png.subarray(0, 44))).toBeUndefined()
    const corrupted = Buffer.from(png)
    corrupted[45] ^= 1
    expect(imageFormat(corrupted)).toBeUndefined()
    expect(imageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>'))).toBeUndefined()
  })
})
