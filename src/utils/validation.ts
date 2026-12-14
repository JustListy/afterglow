export const limits = { name: 40, handle: 24, bio: 240, title: 90, artist: 90, label: 32, url: 600, socials: 10, music: 120 }

export function httpsUrl(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > limits.url || !/^https:\/\//i.test(input.trim())) return
  try {
    const url = new URL(input.trim())
    if (url.protocol === 'https:' && url.hostname && !url.username && !url.password && url.href.length <= limits.url) return url.href
  } catch { /* Invalid links are handled by the caller. */ }
}

export const validHandle = (input: string) => /^[a-z\d_]{3,24}$/i.test(input)

const reservedHandles = new Set([
  'admin', 'settings', 'profile', 'api', 'login', 'logout', 'register', 'discover', 'afterglow',
  'home', 'editor', 'music', 'account', 'onboarding', 'search', 'support', 'help', 'auth', 'public', 'storage',
])
export const validCloudHandle = (name: string) => /^[a-z0-9_-]{3,24}$/i.test(name) && !reservedHandles.has(name.toLowerCase())
export const validHandleFormat = (name: string) => /^[a-z0-9_-]{3,24}$/i.test(name)
