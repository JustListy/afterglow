import { adminClient, currentUser, handler, HttpError, json } from '../_shared/http.ts'

Deno.serve(handler(async (req) => {
  const owner = await currentUser(req)
  if (!owner) throw new HttpError(401, 'identity_required')
  if ((await json(req))?.confirmation !== 'УДАЛИТЬ') throw new HttpError(400, 'confirmation_required')
  const admin = adminClient()
  const marked = await admin.rpc('afterglow_begin_delete', { owner: owner.id })
  if (marked.error) throw marked.error
  if (!marked.data) throw new HttpError(403, 'account_unavailable')
  const moments = admin.storage.from('afterglow-moments')
  // Moment photos are grouped by post UUID under the account UUID.
  for (let batch = 0; batch < 5; batch += 1) {
    const folders = await moments.list(owner.id, { limit: 20 })
    if (folders.error && !/not found/i.test(folders.error.message)) throw folders.error
    if (!folders.data?.length) break
    for (const folder of folders.data) {
      const directory = `${owner.id}/${folder.name}`
      const files = await moments.list(directory, { limit: 100 })
      if (files.error) throw files.error
      if (files.data.length) {
        const paths = files.data.map((entry) => `${directory}/${entry.name}`)
        const removed = await moments.remove(paths)
        if (removed.error) throw removed.error
        await admin.rpc('afterglow_moment_cleaned', { paths })
      }
    }
    if (batch === 4) throw new HttpError(503, 'delete_retry')
  }
  const storage = admin.storage.from('afterglow-images')
  // Retrying the same deletion resumes from whatever items remain.
  for (let batch = 0; batch < 5; batch += 1) {
    const result = await storage.list(marked.data, { limit: 100 })
    if (result.error) throw result.error
    if (!result.data.length) {
      const deleted = await admin.auth.admin.deleteUser(owner.id)
      if (deleted.error) throw deleted.error
      return { ok: true }
    }
    const removed = await storage.remove(result.data.map((entry) => `${marked.data}/${entry.name}`))
    if (removed.error) throw removed.error
  }
  throw new HttpError(503, 'delete_retry')
}))
