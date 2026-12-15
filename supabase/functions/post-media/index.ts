import { adminClient, currentUser, handler, HttpError, json } from '../_shared/http.ts'
import { imageFormat } from '../_shared/images.ts'

const bucket = 'afterglow-moments'
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const sizeLimit = 5 * 1024 * 1024
const isId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value)

Deno.serve(handler(async (req) => {
  const body = await json(req, Math.ceil(sizeLimit / 3) * 4 + 12000)
  const admin = adminClient()
  const user = await currentUser(req)
  if (body?.action === 'sign') {
    if (!Array.isArray(body.ids) || body.ids.length > 12 || !body.ids.every(isId)) throw new HttpError(400, 'invalid_moment')
    const { data, error } = await admin.rpc('afterglow_moment_images', { viewer: user?.id ?? null, post_ids: body.ids })
    if (error) throw error
    type Paths = { id: string; photo: string | null; avatar: string | null }
    const paths: Paths[] = data
    async function sign(field: 'photo' | 'avatar', storage: string) {
      const names = [...new Set(paths.map((entry) => entry[field]).filter((path): path is string => Boolean(path)))]
      if (!names.length) return new Map()
      const { data, error } = await admin.storage.from(storage).createSignedUrls(names, 120)
      if (error) return new Map()
      return new Map(data.map((entry) => [entry.path, entry.signedUrl]))
    }
    const [photos, avatars] = await Promise.all([sign('photo', bucket), sign('avatar', 'afterglow-images')])
    return { images: paths.map(({ id, photo, avatar }) => ({ id, photo: photos.get(photo), avatar: avatars.get(avatar) })) }
  }

  if (!user) throw new HttpError(401, 'identity_required')
  const { action, id, content, visibility, trackId, expectedAt, manual, photo, image } = body ?? {}
  if (!isId(id) || !['create', 'update', 'delete'].includes(action)) throw new HttpError(400, 'invalid_moment')
  if (action !== 'create' && (typeof expectedAt !== 'string' || !Number.isFinite(Date.parse(expectedAt)))) {
    throw new HttpError(400, 'invalid_moment')
  }
  const storage = admin.storage.from(bucket)
  let path: string | null = null
  let staged: string | null = null
  async function cleanup() {
    const queued = await admin.rpc('afterglow_moment_cleanup', { owner: user!.id, candidate: staged })
    if (queued.error || !queued.data?.length) return
    const removed = await storage.remove(queued.data)
    if (!removed.error) await admin.rpc('afterglow_moment_cleaned', { paths: queued.data })
  }
  if (action !== 'delete') {
    if (typeof content !== 'string' || Array.from(content.trim()).length > 2000 || !['public', 'private'].includes(visibility)
        || (photo !== 'keep' && photo !== 'none' && photo !== 'replace')
        || (!content.trim() && photo === 'none') || (!isId(trackId) && !manual) || (trackId && manual)) {
      throw new HttpError(400, 'invalid_moment')
    }
    if (manual) {
      if (typeof manual.title !== 'string' || typeof manual.artist !== 'string' || typeof manual.url !== 'string'
          || !manual.title.trim() || !manual.artist.trim() || manual.title.length > 120 || manual.artist.length > 100
          || manual.url.length > 2048 || /[\s\\]/u.test(manual.url)) throw new HttpError(400, 'invalid_track')
      let url: URL
      try { url = new URL(manual.url) } catch { throw new HttpError(400, 'invalid_track') }
      if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) throw new HttpError(400, 'invalid_track')
      manual.url = url.href
    }
    if (photo === 'keep' && action === 'update') {
      const { data, error } = await admin.from('posts').select('image_path').eq('id', id).eq('user_id', user.id).maybeSingle()
      if (error) throw error
      path = data?.image_path ?? null
    }
    if (photo === 'replace') {
      if (typeof image !== 'string' || image.length > Math.ceil(sizeLimit / 3) * 4) throw new HttpError(400, 'invalid_image')
      let bytes: Uint8Array
      try { bytes = Uint8Array.from(atob(image), (char) => char.charCodeAt(0)) }
      catch { throw new HttpError(400, 'invalid_image') }
      const format = bytes.length <= sizeLimit ? imageFormat(bytes) : undefined
      if (!format) throw new HttpError(400, 'invalid_image')
      staged = path = `${user.id}/${id}/${crypto.randomUUID()}.${format}`
      const { error } = await storage.upload(path, bytes, { contentType: `image/${format}`, cacheControl: '0' })
      if (error) {
        await cleanup().catch(() => undefined)
        throw new HttpError(503, 'image_unavailable')
      }
    }
  }
  try {
    const { error } = await admin.rpc('afterglow_moment_write', {
      owner: user.id, post_id: id, operation: action, body: content ?? null, visibility_value: visibility ?? null,
      catalog: trackId ?? null, manual: manual ?? null, photo: path, expected_at: expectedAt ?? null,
    })
    if (error) {
      if (error.code === '40001' || error.code === '23505') throw new HttpError(409, 'moment_conflict')
      if (error.message === 'moment_rate') throw new HttpError(429, 'moment_rate')
      if (error.code === '42501') throw new HttpError(403, 'account_unavailable')
      if (error.code?.startsWith('22') || error.code?.startsWith('23')) throw new HttpError(400, 'invalid_moment')
      throw error
    }
    staged = null
    return { ok: true }
  } finally { await cleanup().catch(() => undefined) }
}))
