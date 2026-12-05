import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { pushChannel, vapidDetails } from '../../../lib/push-notifications'
import { validPushReceipt } from '../../../lib/push-receipts'
import { supabaseAdmin } from '../../../lib/supabase'
import { rateLimit } from '../../../lib/rateLimit'
import { downloadIp } from '../../../lib/download-access'

export default campusRoute(['POST'], async (req, res) => {
  const { id, subscription, signature, signal } = req.body || {}
  expectValue(rateLimit('push-receipt:' + downloadIp(req), 300, 60000).allowed, 'Please try again later.', 429)
  const vapid = vapidDetails()
  expectValue(vapid && validPushReceipt(id, subscription, signature, vapid.privateKey), 'Invalid receipt.', 403)
  expectValue(signal === 'shown' || signal === 'clicked', 'Invalid receipt.', 400)
  database(await supabaseAdmin().rpc('campus_signed_push_signal', {
    p_channel: pushChannel(), p_notice: id, p_subscription: subscription, p_click: signal === 'clicked',
  }))
  return res.json({ ok: true })
})
