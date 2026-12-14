import { adminClient, dataClient, handler, HttpError, json, required } from '../_shared/http.ts'
import { internalEmail, verifiedTelegram } from '../_shared/telegram.ts'

Deno.serve(handler(async (req) => {
  const body = await json(req)
  const telegram = await verifiedTelegram(body?.initData, required('TELEGRAM_BOT_TOKEN'))
  if (!telegram) throw new HttpError(401, 'invalid_telegram_launch')
  const aliasKey = required('TELEGRAM_IDENTITY_SECRET')
  if (aliasKey.length < 32) throw new Error('Invalid identity secret')
  const admin = adminClient()
  const redeemed = await admin.rpc('afterglow_redeem_telegram', {
    identity: telegram.id, proof: telegram.proof, expires: telegram.expires,
  })
  if (redeemed.error) throw redeemed.error
  if (redeemed.data !== 'ok') throw new HttpError(429, redeemed.data === 'replay' ? 'launch_already_used' : 'rate_limited')

  // This server-only alias is stable and has no deliverable mailbox.
  const email = await internalEmail(telegram.id, aliasKey)
  const created = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (created.error && created.error.code !== 'email_exists') throw created.error
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error) throw link.error
  const owner = link.data.user.id
  const linked = await admin.rpc('afterglow_link_telegram', { identity: telegram.id, owner })
  if (linked.error) throw linked.error
  if (!linked.data) throw new HttpError(403, 'account_unavailable')

  const verified = await dataClient().auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'email' })
  if (verified.error || !verified.data.session || verified.data.user?.id !== owner) {
    throw new HttpError(503, 'session_unavailable')
  }
  const { access_token, refresh_token } = verified.data.session
  return { access_token, refresh_token }
}))
