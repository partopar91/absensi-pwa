import { sb } from '../supabase'

export function getDeviceId() {
  let id = localStorage.getItem('dev')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('dev', id)
  }
  return id
}

function getWibYearMonth(simDateTime) {
  const baseDate = simDateTime ? new Date(simDateTime) : new Date()
  const safeDate = Number.isNaN(baseDate.getTime()) ? new Date() : baseDate
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(safeDate)

  const yyyy = parts.find((p) => p.type === 'year')?.value || '0000'
  const mm = parts.find((p) => p.type === 'month')?.value || '00'
  return { yyyy, mm }
}

export async function ambilSelfieDariKamera(videoEl) {
  if (!videoEl || !videoEl.videoWidth) {
    throw new Error('Kamera belum siap')
  }
  const w = 480
  const h = Math.round((w * videoEl.videoHeight) / videoEl.videoWidth)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(videoEl, 0, 0, w, h)

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Gagal mengambil foto dari kamera'))
        else resolve(blob)
      },
      'image/jpeg',
      0.6
    )
  })
}

function isValidCoord(val) {
  return typeof val === 'number' && Number.isFinite(val)
}

export async function kirimAbsen({
  kind,
  branchId,
  videoEl,
  note = '',
  simDateTime,
  mode = 'branch',
  isField = false,
  coords = null,
  address = '',
}) {
  // 1) GPS dengan fallback ke coords cache dari watchPosition
  let lat = isValidCoord(coords?.lat) ? coords.lat : null
  let lng = isValidCoord(coords?.lng) ? coords.lng : null
  let accuracy = isValidCoord(coords?.accuracy) ? coords.accuracy : null

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      const pos = await new Promise((ok, err) =>
        navigator.geolocation.getCurrentPosition(ok, err, {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 30000,
        })
      )
      if (isValidCoord(pos?.coords?.latitude) && isValidCoord(pos?.coords?.longitude)) {
        lat = pos.coords.latitude
        lng = pos.coords.longitude
        accuracy = isValidCoord(pos?.coords?.accuracy) ? pos.coords.accuracy : accuracy
      }
    } catch (_) {
      if (lat === null || lng === null) {
        throw new Error('GPS mati / izin lokasi ditolak')
      }
    }
  } else if (lat === null || lng === null) {
    throw new Error('GPS mati / izin lokasi ditolak')
  }

  // 2) Selfie langsung dari kamera (bukan input file)
  const blob = await ambilSelfieDariKamera(videoEl)
  const {
    data: { user },
  } = await sb.auth.getUser()
  if (!user) throw new Error('Sesi login tidak ditemukan')

  const fieldMode = Boolean(isField || mode === 'field')
  const prefix = fieldMode ? `field_${kind}` : kind
  const { yyyy, mm } = getWibYearMonth(simDateTime)
  const path = `${user.id}/${yyyy}/${mm}/${Date.now()}_${prefix}.jpg`

  const up = await sb.storage.from('selfies').upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: false,
  })
  if (up.error) throw new Error('Gagal unggah selfie: ' + up.error.message)

  // 3) Kirim ke Edge Function 'absen'
  const body = {
    kind,
    branch_id: branchId,
    lat,
    lng,
    accuracy,
    selfie_path: path,
    device_id: getDeviceId(),
    mock: false,
    note,
    sim_datetime: simDateTime, // hanya berlaku bila ALLOW_SIM=true di server
    mode: fieldMode ? 'field' : 'branch',
    is_field: fieldMode,
    field_address: fieldMode ? address || null : null,
  }

  const { data, error } = await sb.functions.invoke('absen', { body })
  if (error) {
    let serverMsg = 'Gagal terhubung ke server absen'
    try {
      const json = await error.context?.json?.()
      if (json?.error) serverMsg = json.error
    } catch (_) {}
    throw new Error(serverMsg)
  }

  return data
}