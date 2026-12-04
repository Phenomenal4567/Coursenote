import { readProfile } from '../../../lib/academics'
import {
  createDevicePairingCode,
  loadAcademicCatalogue,
  loadStudentProfile,
  normalizePairingCode,
  redeemDevicePairingCode,
  saveStudentProfile,
} from '../../../lib/academics-server'
import { campusRoute, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { applySyncedGrantToDevice, getActiveGrantForDevice } from '../../../lib/campaigns-server'
import type { SyncedGrant } from '../../../lib/campaigns'
import { downloadIp } from '../../../lib/download-access'
import { rateLimit } from '../../../lib/rateLimit'

// Short-lived in-memory grant cache paired to 15-minute pairing codes (non-critical enhancement; expires with code)
const pairedGrants = new Map<string, { grant: SyncedGrant; expiresAt: number }>()

export default campusRoute(['POST'], async (req, res) => {
  const action = req.body?.action
  const device = campusDevice(req, res)
  const ip = downloadIp(req)
  const { catalogue } = await loadAcademicCatalogue()

  if (action === 'create') {
    expectValue(
      rateLimit(`pair-create:${device}:${ip}`, 12, 60 * 60 * 1000).allowed,
      'Too many transfer codes requested. Try again later.',
      429
    )
    const { profile: stored } = await loadStudentProfile(req, res, catalogue)
    const candidate = stored || readProfile(req.body?.profile)
    expectValue(candidate, 'Save your academic preferences on this device before generating a transfer code.')
    const created = await createDevicePairingCode(device, candidate)

    // Snapshot any active advertisement access grant so paired devices stay synchronized
    const activeGrant = await getActiveGrantForDevice(req, device)
    const normalized = normalizePairingCode(created.code)
    if (activeGrant && normalized) {
      if (pairedGrants.size > 2000) {
        const now = Date.now()
        pairedGrants.forEach((v, k) => {
          if (v.expiresAt <= now) pairedGrants.delete(k)
        })
      }
      pairedGrants.set(normalized, {
        grant: activeGrant,
        expiresAt: Date.parse(created.expiresAt),
      })
    }

    return res.status(201).json({ ...created, includesAccessGrant: Boolean(activeGrant) })
  }

  if (action === 'redeem') {
    expectValue(
      rateLimit(`pair-redeem:${device}:${ip}`, 15, 15 * 60 * 1000).allowed,
      'Too many transfer attempts. Please wait 15 minutes and try again.',
      429
    )
    const redeemed = await redeemDevicePairingCode(req.body?.code, catalogue)
    const saved = await saveStudentProfile(req, res, redeemed, catalogue)

    const normalized = normalizePairingCode(req.body?.code)
    let accessGrantSynced = false
    if (normalized) {
      const entry = pairedGrants.get(normalized)
      if (entry && entry.expiresAt > Date.now()) {
        await applySyncedGrantToDevice(res, device, entry.grant)
        accessGrantSynced = true
      }
    }

    return res.json({ profile: saved, accessGrantSynced })
  }

  expectValue(false, 'Unknown transfer action.')
})
