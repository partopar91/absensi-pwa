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
  const canvas = document.createElement('canvas')
  canvas.width = videoEl.videoWidth
  canvas.height = videoEl.videoHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height)

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Gagal mengambil foto dari kamera'))
        else resolve(blob)
      },
      'image/jpeg',
      0.85
    )
  })
}

export async function kirimAbsen({ kind, branchId, videoEl, note = '' }) {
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
  const { data: { user } } = await sb.auth.getUser()
  if (!user) throw new Error('Sesi login tidak ditemukan')

  const path = `${user.id}/${Date.now()}.jpg`
  const up = await sb.storage.from('selfies').upload(path, blob, {
    contentType: 'image/jpeg',
    upsert: false,
  })
  if (up.error) throw up.error

  // 3) Kirim ke Edge Function 'absen'
  const body = {
    kind,
    branch_id: branchId,
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    selfie_path: path,
    device_id: getDeviceId(),
    mock: false,
    note,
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