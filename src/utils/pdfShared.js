export const PDF_MARKER_THEME = {
  saturday: { fill: [241, 245, 249], text: [51, 65, 85] },
  sunday: { fill: [238, 242, 255], text: [55, 48, 163] },
  joint_leave: { fill: [255, 251, 235], text: [146, 64, 14] },
  holiday: { fill: [254, 242, 242], text: [153, 27, 27] },
}

export const PDF_STATUS_THEME = {
  warning: { fill: [254, 249, 195], text: [133, 77, 14] },
  late: { fill: [254, 226, 226], text: [153, 27, 27] },
  alfa: { fill: [252, 231, 243], text: [131, 24, 67] },
  forgot: { fill: [237, 233, 254], text: [91, 33, 182] },
  early: { fill: [224, 242, 254], text: [7, 89, 133] },
  missing: { fill: [255, 237, 213], text: [154, 52, 18] },
  field: { fill: [204, 251, 241], text: [15, 118, 110] },
  acc: { fill: [220, 252, 231], text: [22, 101, 52] },
}

export const ALFA_PENALTY_RP = 50000

const NAMA_BULAN = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

export function toIsoDateOnly(val) {
  if (!val) return ''
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return ''
    return val.toISOString().slice(0, 10)
  }
  return String(val).split('T')[0].trim()
}

export function toWibIsoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function formatTanggalSlash(dateStr) {
  const cleanDate = toIsoDateOnly(dateStr)
  if (!cleanDate) return '-'
  const parts = cleanDate.split('-')
  if (parts.length !== 3) return dateStr
  const [tahun, bulan, tanggal] = parts
  return `${tanggal}/${bulan}/${tahun}`
}

export function formatJamWib(isoStr) {
  if (!isoStr) return '-'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoStr))
}

export function parseTimeToSec(timeStr, fallbackSec = 17 * 3600) {
  if (!timeStr) return fallbackSec
  const parts = String(timeStr).split(':')
  const hh = Number(parts[0])
  const mm = Number(parts[1] ?? 0)
  const ss = Number(parts[2] ?? 0)
  if (Number.isNaN(hh) || Number.isNaN(mm) || Number.isNaN(ss)) return fallbackSec
  return hh * 3600 + mm * 60 + ss
}

export function resolveOutFromSecForDate(isoDate, defaultOutFromSec, outSchedules = []) {
  if (!isoDate || !Array.isArray(outSchedules) || outSchedules.length === 0) {
    return defaultOutFromSec
  }
  for (const sched of outSchedules) {
    const start = toIsoDateOnly(sched?.start_date)
    const end = toIsoDateOnly(sched?.end_date || sched?.start_date)
    if (start && end && isoDate >= start && isoDate <= end && sched?.out_from) {
      return parseTimeToSec(sched.out_from, defaultOutFromSec)
    }
  }
  return defaultOutFromSec
}

export function enumerateDatesInclusive(tglMulaiStr, tglSelesaiStr) {
  const startIso = toIsoDateOnly(tglMulaiStr)
  const endIso = toIsoDateOnly(tglSelesaiStr || tglMulaiStr)
  const baseStart = startIso || endIso
  const baseEnd = endIso || startIso
  if (!baseStart || !baseEnd) return []

  const startMs = new Date(`${baseStart}T00:00:00Z`).getTime()
  const endMs = new Date(`${baseEnd}T00:00:00Z`).getTime()
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return baseStart ? [baseStart] : []
  }

  const dates = []
  for (let cur = startMs; cur <= endMs; cur += 86400000) {
    dates.push(new Date(cur).toISOString().slice(0, 10))
  }
  return dates
}

export function buildHolidayMapForPdf(holidays = [], branchId = '') {
  const map = new Map()
  for (const row of holidays) {
    if (
      row?.branch_id &&
      branchId &&
      String(row.branch_id) !== String(branchId)
    ) {
      continue
    }
    const startIso = toIsoDateOnly(row?.start_date)
    const endIso = toIsoDateOnly(row?.end_date || row?.start_date)
    if (!startIso || !endIso) continue

    for (const dt of enumerateDatesInclusive(startIso, endIso)) {
      const label = row?.label || 'Libur Nasional'
      const lower = label.toLowerCase()
      const prev = map.get(dt)
      const kind =
        String(row?.kind || '').toLowerCase() === 'joint_leave' ||
        lower.includes('cuti bersama')
          ? 'joint_leave'
          : row?.kind || 'holiday'
      map.set(dt, {
        label: prev ? `${prev.label}; ${label}` : label,
        kind,
      })
    }
  }
  return map
}

export function getPdfDayCategory(isoDate, holidayMap, workingDays = [1, 2, 3, 4, 5]) {
  const holiday = holidayMap.get(isoDate)
  if (holiday?.kind === 'weekend_override') {
    return { type: 'workday', label: holiday.label, kind: '' }
  }
  if (holiday) {
    return { type: 'holiday', label: holiday.label, kind: holiday.kind }
  }
  const dayOfWeek = new Date(`${isoDate}T00:00:00Z`).getUTCDay()
  if (dayOfWeek === 6) {
    return { type: 'weekend', label: 'Libur Sabtu', kind: 'saturday' }
  }
  if (dayOfWeek === 0) {
    return { type: 'weekend', label: 'Libur Minggu', kind: 'sunday' }
  }
  if (!workingDays.includes(dayOfWeek)) {
    return { type: 'weekend', label: 'Libur', kind: 'holiday' }
  }
  return { type: 'workday', label: '', kind: '' }
}

export function isEmployeeActiveOnDate(emp, isoDate) {
  if (!emp || !isoDate) return true
  if (emp.is_active === false || emp.aktif === false) return false
  const joinIso = toIsoDateOnly(
    emp.tanggal_masuk || emp.join_date || emp.created_at || ''
  )
  if (joinIso && isoDate < joinIso) return false
  return true
}

export function collectAutoAlfaDates({
  emp,
  startDate,
  endDate,
  todayWibIso,
  holidayMap,
  coveredDatesSet,
  workingDays = [1, 2, 3, 4, 5],
}) {
  const clampedEnd = endDate > todayWibIso ? todayWibIso : endDate
  if (!startDate || !clampedEnd || startDate > clampedEnd) return []

  const result = []
  for (const isoDate of enumerateDatesInclusive(startDate, clampedEnd)) {
    const cat = getPdfDayCategory(isoDate, holidayMap, workingDays)
    if (cat.type !== 'workday') continue
    if (!isEmployeeActiveOnDate(emp, isoDate)) continue
    if (coveredDatesSet?.has(isoDate)) continue
    result.push(isoDate)
  }
  return result
}

export function getLeaveEntryDates(leaveRow) {
  if (leaveRow?.tanggal) {
    const iso = toIsoDateOnly(leaveRow.tanggal)
    return iso ? [iso] : []
  }
  return enumerateDatesInclusive(leaveRow?.tanggal_mulai, leaveRow?.tanggal_selesai)
}

export function getLeaveEntryCategory(leaveRow) {
  return String(leaveRow?.kategori || leaveRow?.jenis || '').trim()
}

export function getLeaveApprovalState(leaveRow) {
  const raw = String(leaveRow?.approval_status || leaveRow?.status || '')
    .trim()
    .toLowerCase()
  if (raw === 'disetujui' || raw === 'acc') return 'ACC'
  if (raw === 'ditolak' || raw === 'tolak') return 'TOLAK'
  return 'PENDING'
}

export function formatNamaBulanOnly(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [, bulan] = ym.split('-')
  const idx = Number(bulan) - 1
  return NAMA_BULAN[idx] || bulan
}

export function formatNamaBulan(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [tahun, bulan] = ym.split('-')
  const idx = Number(bulan) - 1
  return `${NAMA_BULAN[idx] || bulan} ${tahun}`
}

export function getPreviousMonthYm(ym) {
  if (!ym || !ym.includes('-')) return ''
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ''
  const prevDate = new Date(Date.UTC(y, m - 2, 1))
  const py = prevDate.getUTCFullYear()
  const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0')
  return `${py}-${pm}`
}

export function terbilangRupiah(num) {
  const n = Math.floor(Math.abs(Number(num) || 0))
  if (n === 0) return 'Nol Rupiah'
  const satuan = [
    '',
    'Satu',
    'Dua',
    'Tiga',
    'Empat',
    'Lima',
    'Enam',
    'Tujuh',
    'Delapan',
    'Sembilan',
    'Sepuluh',
    'Sebelas',
  ]
  function spell(x) {
    if (x < 12) return satuan[x]
    if (x < 20) return `${spell(x - 10)} Belas`
    if (x < 100) return `${satuan[Math.floor(x / 10)]} Puluh ${spell(x % 10)}`.trim()
    if (x < 200) return `Seratus ${spell(x - 100)}`.trim()
    if (x < 1000) return `${satuan[Math.floor(x / 100)]} Ratus ${spell(x % 100)}`.trim()
    if (x < 2000) return `Seribu ${spell(x - 1000)}`.trim()
    if (x < 1000000) return `${spell(Math.floor(x / 1000))} Ribu ${spell(x % 1000)}`.trim()
    if (x < 1000000000)
      return `${spell(Math.floor(x / 1000000))} Juta ${spell(x % 1000000)}`.trim()
    return `${spell(Math.floor(x / 1000000000))} Miliar ${spell(x % 1000000000)}`.trim()
  }
  return `${spell(n)} Rupiah`
}

export function buildTakeHomePayBannerPng(
  widthMm,
  heightMm,
  amountText,
  terbilangText,
  titleText = 'TAKE HOME PAY',
  gradientStops = ['#0369a1', '#0284c7', '#0ea5e9']
) {
  if (typeof document === 'undefined') return null
  const scale = 2.5
  const pxPerMm = 3.78
  const w = Math.max(1, Math.round(widthMm * pxPerMm * scale))
  const h = Math.max(1, Math.round(heightMm * pxPerMm * scale))
  const radius = Math.min(w, h) * 0.11

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const traceRoundRect = (inset = 0, r = radius) => {
    const x = inset
    const y = inset
    const rw = w - inset * 2
    const rh = h - inset * 2
    const rr = Math.max(0, Math.min(r, rw / 2, rh / 2))
    ctx.beginPath()
    ctx.moveTo(x + rr, y)
    ctx.lineTo(x + rw - rr, y)
    ctx.quadraticCurveTo(x + rw, y, x + rw, y + rr)
    ctx.lineTo(x + rw, y + rh - rr)
    ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rr, y + rh)
    ctx.lineTo(x + rr, y + rh)
    ctx.quadraticCurveTo(x, y + rh, x, y + rh - rr)
    ctx.lineTo(x, y + rr)
    ctx.quadraticCurveTo(x, y, x + rr, y)
    ctx.closePath()
  }

  ctx.save()
  traceRoundRect(0, radius)
  ctx.clip()

  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, gradientStops[0] || '#0369a1')
  grad.addColorStop(0.55, gradientStops[1] || '#0284c7')
  grad.addColorStop(1, gradientStops[2] || '#0ea5e9')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  const topHighlight = ctx.createLinearGradient(0, 0, 0, h * 0.3)
  topHighlight.addColorStop(0, 'rgba(255, 255, 255, 0.2)')
  topHighlight.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topHighlight
  ctx.fillRect(0, 0, w, h * 0.3)
  ctx.restore()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const maxTextW = w * 0.9

  ctx.fillStyle = 'rgba(240, 249, 255, 0.94)'
  ctx.font = `700 ${Math.round(h * 0.135)}px Helvetica, Arial, sans-serif`
  ctx.fillText(titleText, w / 2, h * 0.23)

  let amountPx = Math.round(h * 0.235)
  ctx.font = `700 ${amountPx}px Helvetica, Arial, sans-serif`
  while (ctx.measureText(amountText).width > maxTextW && amountPx > Math.round(h * 0.14)) {
    amountPx -= 2
    ctx.font = `700 ${amountPx}px Helvetica, Arial, sans-serif`
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillText(amountText, w / 2, h * 0.54)

  let terbilangPx = Math.round(h * 0.125)
  ctx.font = `italic ${terbilangPx}px Helvetica, Arial, sans-serif`
  while (
    ctx.measureText(terbilangText).width > maxTextW &&
    terbilangPx > Math.round(h * 0.085)
  ) {
    terbilangPx -= 1
    ctx.font = `italic ${terbilangPx}px Helvetica, Arial, sans-serif`
  }
  ctx.fillStyle = 'rgba(240, 249, 255, 0.92)'
  ctx.fillText(terbilangText, w / 2, h * 0.81)

  return canvas.toDataURL('image/png')
}

export function sanitizeFilePart(value, fallback = 'pegawai') {
  return String(value || fallback)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
}

export function getEmployeeIdCandidates(emp) {
  return Array.from(new Set([emp?.id, emp?.auth_user_id].filter(Boolean)))
}