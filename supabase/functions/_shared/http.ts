import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

export function required(name: string) {
  const value = Deno.env.get(name)
  if (!value) throw new Error('Required server configuration missing')
  return value
}

const opts = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } }
export function adminClient() {
  return createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), opts)
}
export function dataClient(token?: string) {
  return createClient(required('SUPABASE_URL'), Deno.env.get('AFTERGLOW_PUBLISHABLE_KEY') ?? required('SUPABASE_ANON_KEY'), {
    ...opts, ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  })
}
export async function currentUser(req: Request) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) return
  const { data, error } = await dataClient().auth.getUser(token)
  if (error || !data.user) return
  return { id: data.user.id, token }
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

export function handler(action: (req: Request) => Promise<unknown>) {
  return async (req: Request) => {
    const origin = req.headers.get('origin')
    const allowed = (Deno.env.get('AFTERGLOW_ALLOWED_ORIGINS') ?? 'https://justlisty.github.io')
      .split(',').map((entry) => entry.trim())
    const headers: Record<string, string> = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin',
    }
    if (origin && !allowed.includes(origin)) {
      return new Response(JSON.stringify({ error: 'origin_denied' }), { status: 403, headers })
    }
    if (origin) {
      headers['Access-Control-Allow-Origin'] = origin
      headers['Access-Control-Allow-Headers'] = 'authorization, x-client-info, apikey, content-type'
      headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      return new Response(JSON.stringify(await action(req)), { headers })
    } catch (error) {
      const known = error instanceof HttpError
      const status = known ? error.status : 503
      return new Response(JSON.stringify({ error: known ? error.code : 'temporarily_unavailable' }), { status, headers })
    }
  }
}

export async function boundedBody(req: Request, limit: number) {
  if (Number(req.headers.get('content-length')) > limit || !req.body) throw new HttpError(413, 'invalid_length')
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = req.body.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) {
        await reader.cancel().catch(() => undefined)
        throw new HttpError(413, 'invalid_length')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

export async function json(req: Request, limit = 16000) {
  const bytes = await boundedBody(req, limit)
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
  catch { throw new HttpError(400, 'invalid_body') }
}
