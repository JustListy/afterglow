const encoder = new TextEncoder()
const maxAge = 300
const futureSkew = 30

async function hmac(key: Uint8Array<ArrayBuffer>, value: string) {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(value)))
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

export async function verifiedTelegram(data: unknown, token: string, now = Math.floor(Date.now() / 1000)) {
  if (typeof data !== 'string' || data.length > 12000 || !data.length || /%(?![\da-fA-F]{2})/.test(data)) return
  const params = new URLSearchParams(data)
  const values = new Map<string, string>()
  for (const [key, value] of params) {
    if (values.has(key) || !/^[a-z_]+$/.test(key) || /[\r\n\uFFFD]/.test(value)) return
    values.set(key, value)
  }
  const hash = values.get('hash')
  const date = values.get('auth_date')
  if (!hash || !/^[\da-f]{64}$/.test(hash) || !date || !/^\d{1,12}$/.test(date)) return
  const time = Number(date)
  if (time < now - maxAge || time > now + futureSkew) return
  values.delete('hash')
  const message = [...values.keys()].sort().map((key) => `${key}=${values.get(key)}`).join('\n')
  const secret = await hmac(encoder.encode('WebAppData'), token)
  const expected = await hmac(secret, message)
  let mismatch = 0
  for (const [offset, byte] of expected.entries()) mismatch |= byte ^ parseInt(hash.slice(offset * 2, offset * 2 + 2), 16)
  if (mismatch) return
  try {
    const user = JSON.parse(values.get('user') ?? '')
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return
    return { id: String(user.id), proof: hash, expires: new Date((time + maxAge + 1) * 1000).toISOString() }
  } catch { return }
}

export async function internalEmail(id: string, key: string) {
  const alias = hex(await hmac(encoder.encode(key), `afterglow-telegram:${id}`))
  return `${alias.slice(0, 48)}@afterglow.invalid`
}
