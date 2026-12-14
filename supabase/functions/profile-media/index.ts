import { adminClient, currentUser, dataClient, handler, HttpError, json } from '../_shared/http.ts'
import { imageFormat } from '../_shared/images.ts'

const bucket = 'afterglow-images'
const byteLimits = { avatar: 2097152, cover: 5242880, background: 5242880, artwork: 2097152 }
const validPath = (path: unknown): path is string => typeof path === 'string'
  && /^[a-f0-9-]{36}\/[a-f0-9-]{36}[.](webp|jpeg|png)$/.test(path)
function profilePaths(profile: { avatarId?: string; coverId?: string; backgroundId?: string; music?: { imageId?: string }[] } | null) {
  return [profile?.avatarId, profile?.coverId, profile?.backgroundId, ...(profile?.music ?? []).map((item) => item.imageId)]
    .filter(validPath)
}
Deno.serve(handler(async (req) => {
  const body = await json(req, 7100000)
  const admin = adminClient()
  const storage = admin.storage.from(bucket)

  if (body?.action === 'public' || body?.action === 'discover' || body?.action === 'mine') {
    let paths: string[]
    if (body.action === 'public' && typeof body.handle === 'string' && /^[a-z0-9_-]{3,24}$/i.test(body.handle)) {
      const { data, error } = await dataClient().rpc('afterglow_public_profile', { handle: body.handle })
      if (error) throw error
      paths = data?.status === 'ok' ? profilePaths(data.profile) : []
    } else if (body.action === 'discover' && typeof body.query === 'string' && body.query.length >= 2 && body.query.length <= 40
      && typeof body.after === 'string' && /^[a-z0-9_-]{0,24}$/.test(body.after)) {
      const { data, error } = await dataClient().rpc('afterglow_discover', { query: body.query, after_handle: body.after })
      if (error) throw error
      paths = (data ?? []).map((entry: { avatarId?: string }) => entry.avatarId).filter(validPath)
    } else if (body.action === 'mine') {
      const user = await currentUser(req)
      if (!user) throw new HttpError(401, 'identity_required')
      const { data, error } = await dataClient(user.token).rpc('afterglow_my_profile')
      if (error) throw error
      paths = profilePaths(data?.profile)
    } else throw new HttpError(400, 'invalid_request')
    if (!paths.length) return { images: [] }
    const result = await storage.createSignedUrls([...new Set(paths)], 120)
    if (result.error) throw result.error
    return { images: result.data.filter((entry) => entry.path && entry.signedUrl && !entry.error)
      .map((entry) => [entry.path, entry.signedUrl]) }
  }

  const user = await currentUser(req)
  if (!user) throw new HttpError(401, 'identity_required')
  const directory = await admin.rpc('afterglow_media_directory', { owner: user.id })
  if (directory.error) throw directory.error
  if (!directory.data) throw new HttpError(403, 'account_unavailable')

  if (body?.action === 'upload') {
    const kind = body.kind as keyof typeof byteLimits
    const limit = Object.hasOwn(byteLimits, kind) ? byteLimits[kind] : 0
    if (!limit || typeof body.image !== 'string' || body.image.length > Math.ceil(limit / 3) * 4
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.image)) throw new HttpError(400, 'invalid_image')
    let bytes: Uint8Array<ArrayBuffer>
    try { bytes = Uint8Array.from(atob(body.image), (char) => char.charCodeAt(0)) }
    catch { throw new HttpError(400, 'invalid_image') }
    const format = imageFormat(bytes)
    if (bytes.length > limit || !format) throw new HttpError(400, 'invalid_image')
    const existing = await storage.list(directory.data, { limit: 150 })
    if (existing.error) throw existing.error
    if (existing.data.length >= 150) throw new HttpError(429, 'image_quota')
    const path = `${directory.data}/${crypto.randomUUID()}.${format}`
    const result = await storage.upload(path, bytes, { contentType: `image/${format}`, upsert: false, cacheControl: '60' })
    if (result.error) throw result.error
    const previousState = await admin.rpc('afterglow_account_state', { owner: user.id })
    if (previousState.error || previousState.data !== 'active') {
      await storage.remove([path])
      throw new HttpError(409, 'account_unavailable')
    }
    return { path }
  }

  if (body?.action === 'cleanup' && Array.isArray(body.paths) && body.paths.length <= 125 && body.paths.every(validPath)) {
    const unused = await admin.rpc('afterglow_unused_images', { owner: user.id, candidates: body.paths })
    if (unused.error) throw unused.error
    if (unused.data?.length) {
      const removed = await storage.remove(unused.data)
      if (removed.error) throw removed.error
    }
    return { ok: true }
  }
  throw new HttpError(400, 'invalid_request')
}))
