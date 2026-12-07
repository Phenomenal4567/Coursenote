import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { resolveStudentDevice } from '../../../lib/academics-server'
import { agendaForDevice, fileMimes } from '../../../lib/agenda-publication'
import { enforceStudentFeature } from '../../../lib/platform-settings'
import { supabaseAdmin } from '../../../lib/supabase'

export default campusRoute(['GET'], async (req, res) => {
  if (!(await enforceStudentFeature(res, 'agenda'))) return
  const item = String(req.query.item || '')
  expectValue(item, 'Choose an agenda attachment.')
  const device = await resolveStudentDevice(req, res)
  const { updates } = await agendaForDevice(device, 1, 1, '', item)
  const index = Number(req.query.index)
  expectValue(Number.isSafeInteger(index) && index >= 0, 'Invalid attachment.')
  const file = updates[0]?.attachments?.[index]
  expectValue(
    file?.path && /^agenda\/[0-9a-f-]{36}\.(pdf|png|jpe?g|webp|docx?|xlsx?)$/i.test(file.path),
    'Attachment unavailable.',
    404
  )
  const ext = file.path.split('.').pop()!.toLowerCase()
  const data = database(await supabaseAdmin().storage.from('course-pdfs').download(file.path))
  expectValue(data, 'File unavailable.', 404)
  res.setHeader('Content-Type', fileMimes[ext] || 'application/octet-stream')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
  const inline = req.query.preview === '1' && ['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext)
  // ASCII fallback keeps untrusted filenames out of header syntax.
  res.setHeader(
    'Content-Disposition',
    (inline ? 'inline' : 'attachment') + '; filename="' + file.name.replace(/[^\w. -]/g, '_') + '"'
  )
  return res.end(Buffer.from(await data.arrayBuffer()))
})
