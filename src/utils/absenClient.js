import { sb } from '../supabase'

export function getDeviceId() {
  let id = localStorage.getItem('dev')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('dev', id)
  }
  return id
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
  // 1) GPS
  const pos = await new Promise((ok, err) =>
    navigator.geolocation.getCurrentPosition(ok, err, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    })
  ).catch(() => {
    throw new Error('GPS mati / izin lokasi ditolak')
  })

  // 2) Selfie langsung dari kamera (bukan input file)
  const blob = await ambilSelfieDariKamera(videoEl)
  const {
    data: { user },
  } = await sb.auth.getUser()
  if (!user) throw new Error('Sesi login tidak ditemukan')

  const fieldMode = Boolean(isField || mode === 'field')
  const prefix = fieldMode ? `field_${kind}` : kind
  const path = `${user.id}/${Date.now()}_${prefix}.jpg`

  const up = await sb.storage.from('selfies').upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: false,
  })
  if (up.error) throw new Error('Gagal unggah selfie: ' + up.error.message)

  const lat =
    typeof coords?.lat === 'number' && !Number.isNaN(coords.lat)
      ? coords.lat
      : pos.coords.latitude
  const lng =
    typeof coords?.lng === 'number' && !Number.isNaN(coords.lng)
      ? coords.lng
      : pos.coords.longitude

  // 3) Kirim ke Edge Function 'absen'
  const body = {
    kind,
    branch_id: branchId,
    lat,
    lng,
    accuracy: coords?.accuracy ?? pos.coords.accuracy ?? null,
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