// Perhitungan dan PDF slip gaji & THR, dipakai halaman karyawan dan admin
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { sb } from '../supabase'
import { get, set } from 'idb-keyval'

export const ALFA_PENALTY_RP = 50000

export const FIELD_SESSION_PENALTY_RP = 25000

export const PARTIAL_PENALTY_RP = 10000

export function parseNipNumber(nip) {
  const clean = String(nip ?? '').trim()
  if (!/^\d+$/.test(clean)) return null
  return Number(clean)
}

export function getNipPolicy(nip) {
  const n = parseNipNumber(nip)
  if (n === 0) {
    return {
      group: 'sim',
      showSimUi: true,
      exemptAttendance: false,
      exemptPenalty: false,
      allowPdfExport: true,
      includeInSumAvg: false,
      standbyAutoPresent: false,
      includeInDivisor: false,
    }
  }
  if (n !== null && n >= 1 && n <= 6) {
    return {
      group: 'board',
      showSimUi: false,
      exemptAttendance: true,
      exemptPenalty: true,
      allowPdfExport: false,
      includeInSumAvg: false,
      standbyAutoPresent: false,
      includeInDivisor: false,
    }
  }
  if (n !== null && n >= 7 && n <= 10) {
    return {
      group: 'standby',
      showSimUi: false,
      exemptAttendance: true,
      exemptPenalty: true,
      allowPdfExport: true,
      includeInSumAvg: true,
      standbyAutoPresent: true,
      includeInDivisor: true,
    }
  }
  return {
    group: 'regular',
    showSimUi: false,
    exemptAttendance: false,
    exemptPenalty: false,
    allowPdfExport: true,
    includeInSumAvg: true,
    standbyAutoPresent: false,
    includeInDivisor: true,
  }
}

export function isNipExemptFromPenalty(nip) {
  const n = parseNipNumber(nip)
  if (n !== null && n >= 1 && n <= 10) return true
  return Boolean(getNipPolicy(nip).exemptPenalty)
}

export function computeAttendancePenalty({
  nip,
  isHolidayOrWeekend = false,
  isFullAbsence = false,
  isLeaveApproved = false,
  fieldIn = { active: false, approved: false },
  fieldOut = { active: false, approved: false },
  late = { active: false, approved: false },
  earlyOut = { active: false, approved: false },
  missingIn = { active: false, approved: false },
  missingOut = { active: false, approved: false },
}) {
  const zero = {
    fullAbsence: 0,
    fieldIn: 0,
    fieldOut: 0,
    late: 0,
    earlyOut: 0,
    missingIn: 0,
    missingOut: 0,
    total: 0,
  }

  if (isNipExemptFromPenalty(nip) || isHolidayOrWeekend) return zero

  if (isFullAbsence) {
    const val = isLeaveApproved ? 0 : ALFA_PENALTY_RP
    return { ...zero, fullAbsence: val, total: val }
  }

  const potLapanganPagi =
    fieldIn.active && !fieldIn.approved ? FIELD_SESSION_PENALTY_RP : 0
  const potLapanganSore =
    fieldOut.active && !fieldOut.approved ? FIELD_SESSION_PENALTY_RP : 0

  const potTerlambat = late.active && !late.approved ? PARTIAL_PENALTY_RP : 0
  const potPulangCepat =
    earlyOut.active && !earlyOut.approved ? PARTIAL_PENALTY_RP : 0
  const potTidakAbsenPagi =
    missingIn.active && !missingIn.approved ? PARTIAL_PENALTY_RP : 0
  const potTidakAbsenSore =
    missingOut.active && !missingOut.approved ? PARTIAL_PENALTY_RP : 0

  const total =
    potLapanganPagi +
    potLapanganSore +
    potTerlambat +
    potPulangCepat +
    potTidakAbsenPagi +
    potTidakAbsenSore

  return {
    fullAbsence: 0,
    fieldIn: potLapanganPagi,
    fieldOut: potLapanganSore,
    late: potTerlambat,
    earlyOut: potPulangCepat,
    missingIn: potTidakAbsenPagi,
    missingOut: potTidakAbsenSore,
    total,
  }
}

export function savePdfMobileSafe(doc, filename) {
  try {
    const blob = doc.output('blob')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    setTimeout(() => {
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    }, 4000)
  } catch (_) {
    doc.save(filename)
  }
}

export function toIsoDateOnly(val) {
  if (!val) return ''
  const s = String(val).trim()
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/)
  if (m) return m[1]
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export function toWibIsoDate(dateObj = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dateObj)
}

export const ACTIVATION_STORAGE_KEYS = [
  'employee_attendance_activation_v1',
  'attendance_activation_map',
  'yuka_attendance_activation',
]

export function readActivationMap() {
  if (typeof window === 'undefined') return {}
  for (const key of ACTIVATION_STORAGE_KEYS) {
    try {
      const raw = window.localStorage?.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') return parsed
    } catch (_) {
      // abaikan storage tidak valid
    }
  }
  return {}
}

export function resolveStartAttendanceH1(emp, activationMap = {}) {
  if (!emp || !activationMap || typeof activationMap !== 'object') return ''
  const candidates = [emp.id, emp.auth_user_id, emp.nip, emp.email].filter(Boolean)
  for (const k of candidates) {
    const entry = activationMap[k]
    if (!entry) continue
    if (typeof entry === 'string') {
      const iso = toIsoDateOnly(entry)
      if (iso) return iso
    } else if (typeof entry === 'object') {
      const iso = toIsoDateOnly(
        entry.start_date || entry.startDate || entry.h1_date || entry.tanggal_mulai || entry.date || ''
      )
      if (iso) return iso
    }
  }
  return ''
}

export function normalizeHolidayRow(row) {
  if (!row || typeof row !== 'object') return null
  const startIso = toIsoDateOnly(
    row.start_date || row.tanggal_mulai || row.tanggal || row.date || ''
  )
  const endIso =
    toIsoDateOnly(row.end_date || row.tanggal_selesai || row.tanggal || row.date || '') || startIso
  const rawKind = String(row.kind || row.jenis || row.type || row.kategori || '')
    .trim()
    .toLowerCase()
  let kind = 'holiday'
  if (
    rawKind.includes('weekend_override') ||
    rawKind.includes('masuk') ||
    rawKind.includes('pengganti')
  ) {
    kind = 'weekend_override'
  } else if (rawKind.includes('joint') || rawKind.includes('cuti bersama') || rawKind.includes('bersama')) {
    kind = 'joint_leave'
  } else if (rawKind.includes('thr') || rawKind.includes('lebaran') || rawKind.includes('idul fitri') || rawKind.includes('natal')) {
    kind = 'thr'
  }
  const label = String(row.nama || row.name || row.judul || row.title || row.keterangan || row.label || row.nama_libur || row.deskripsi || row.description || '').trim()
  return {
    ...row,
    startIso,
    endIso,
    kind,
    label,
  }
}

export function shiftIsoDateDays(isoDate, deltaDays) {
  const clean = toIsoDateOnly(isoDate)
  if (!clean) return ''
  const ms = new Date(`${clean}T00:00:00Z`).getTime() + deltaDays * 86400000
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString().slice(0, 10)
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
  for (const rawRow of holidays) {
    const row = normalizeHolidayRow(rawRow)
    if (!row) continue
    if (row?.branch_id && branchId && String(row.branch_id) !== String(branchId)) {
      continue
    }
    const startIso = row.startIso
    const endIso = row.endIso
    if (!startIso || !endIso) continue

    for (const dt of enumerateDatesInclusive(startIso, endIso)) {
      const label = row.label || 'Libur Nasional'
      const prev = map.get(dt)
      const kind = row.kind || 'holiday'
      map.set(dt, { label: prev ? `${prev.label}; ${label}` : label, kind })
    }
  }
  return map
}

export function getPdfDayCategory(isoDate, holidayMap, workingDays = [1, 2, 3, 4, 5]) {
  // Sabtu/Minggu selalu libur, termasuk bila ada weekend_override
  const isWeekendDay = [0, 6].includes(new Date(`${isoDate}T00:00:00Z`).getUTCDay())
  const rawDay = holidayMap.get(isoDate)
  const holiday = isWeekendDay && rawDay?.kind === 'weekend_override' ? undefined : rawDay
  if (holiday?.kind === 'weekend_override') {
    return { type: 'workday', label: holiday.label, kind: '' }
  }
  if (holiday) {
    return { type: 'holiday', label: holiday.label, kind: holiday.kind }
  }
  const dayOfWeek = new Date(`${isoDate}T00:00:00Z`).getUTCDay()
  if (dayOfWeek === 6) return { type: 'weekend', label: 'Libur Sabtu', kind: 'saturday' }
  if (dayOfWeek === 0) return { type: 'weekend', label: 'Libur Minggu', kind: 'sunday' }
  if (!workingDays.includes(dayOfWeek)) {
    return { type: 'weekend', label: 'Libur', kind: 'holiday' }
  }
  return { type: 'workday', label: '', kind: '' }
}

export function isEmployeeActiveOnDate(emp, isoDate, activationMap = null) {
  if (!emp || !isoDate) return true
  if (emp.active === false || emp.is_active === false || emp.aktif === false) return false
  const joinIso = toIsoDateOnly(emp.tanggal_masuk || emp.join_date || emp.created_at || '')
  if (joinIso && isoDate < joinIso) return false
  if (activationMap && !emp.tanggal_masuk) {
    const startH1 = resolveStartAttendanceH1(emp, activationMap)
    if (startH1 && isoDate < startH1) return false
  }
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
  const nipPolicy = getNipPolicy(emp?.nip)
  if (nipPolicy.exemptAttendance || isNipExemptFromPenalty(emp?.nip)) return []

  const clampedEnd = endDate >= todayWibIso ? shiftIsoDateDays(todayWibIso, -1) : endDate
  if (!startDate || !clampedEnd || startDate > clampedEnd) return []

  const activationMap = readActivationMap()
  const result = []
  for (const isoDate of enumerateDatesInclusive(startDate, clampedEnd)) {
    const cat = getPdfDayCategory(isoDate, holidayMap, workingDays)
    if (cat.type !== 'workday') continue
    // NIP 0 (simulasi) tidak dibatasi aktivasi H+1
    if (!isEmployeeActiveOnDate(emp, isoDate, nipPolicy.group === 'sim' ? null : activationMap)) continue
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
  const raw = String(leaveRow?.approval_status || leaveRow?.status || '').trim().toLowerCase()
  if (raw === 'disetujui' || raw === 'acc') return 'ACC'
  if (raw === 'ditolak' || raw === 'tolak') return 'TOLAK'
  return 'PENDING'
}

export const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

export function formatNamaBulan(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [tahun, bulan] = ym.split('-')
  return `${NAMA_BULAN[Number(bulan) - 1] || bulan} ${tahun}`
}

export function getPreviousMonthYm(ym) {
  if (!ym || !ym.includes('-')) return ''
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ''
  const prevDate = new Date(Date.UTC(y, m - 2, 1))
  return `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`
}

export function terbilangRupiah(num) {
  const n = Math.floor(Math.abs(Number(num) || 0))
  if (n === 0) return 'Nol Rupiah'
  const satuan = [
    '', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam',
    'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas',
  ]
  function spell(x) {
    if (x < 12) return satuan[x]
    if (x < 20) return `${spell(x - 10)} Belas`
    if (x < 100) return `${satuan[Math.floor(x / 10)]} Puluh ${spell(x % 10)}`.trim()
    if (x < 200) return `Seratus ${spell(x - 100)}`.trim()
    if (x < 1000) return `${satuan[Math.floor(x / 100)]} Ratus ${spell(x % 100)}`.trim()
    if (x < 2000) return `Seribu ${spell(x - 1000)}`.trim()
    if (x < 1000000) return `${spell(Math.floor(x / 1000))} Ribu ${spell(x % 1000)}`.trim()
    if (x < 1000000000) return `${spell(Math.floor(x / 1000000))} Juta ${spell(x % 1000000)}`.trim()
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
    const x = inset, y = inset, rw = w - inset * 2, rh = h - inset * 2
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
  while (ctx.measureText(terbilangText).width > maxTextW && terbilangPx > Math.round(h * 0.085)) {
    terbilangPx -= 1
    ctx.font = `italic ${terbilangPx}px Helvetica, Arial, sans-serif`
  }
  ctx.fillStyle = 'rgba(240, 249, 255, 0.92)'
  ctx.fillText(terbilangText, w / 2, h * 0.81)

  return canvas.toDataURL('image/png')
}

export function extractAttendanceDaySignals({ row, leaveEntry, outFromSec, outSchedules = [] }) {
  const tgl = toIsoDateOnly(row?.tanggal)
  const jenisIzin = String(leaveEntry?._kategori || '').trim().toLowerCase()
  const isSakit = jenisIzin === 'sakit'
  const isPerjadin = jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
  const isCuti = jenisIzin === 'cuti'
  const isTidakMasukIzin = jenisIzin === 'tidak masuk'
  const adaIzin = isSakit || isPerjadin || isCuti
  const adaIjinSemua = adaIzin || isTidakMasukIzin
  const leaveAccState = leaveEntry?._accState || getLeaveApprovalState(leaveEntry)
  const isApprovedLeave = adaIjinSemua && leaveAccState === 'ACC'
  const isRejectedLeave = adaIjinSemua && leaveAccState === 'TOLAK'

  const rawStatus = String(row?.status || '').trim()
  const statusLower = rawStatus.toLowerCase()
  const approvalLower = String(row?.approval_status || '').trim().toLowerCase()

  const isFieldIn =
    !adaIzin &&
    !isTidakMasukIzin &&
    (statusLower === 'lapangan' ||
      statusLower === 'lapangan acc' ||
      Boolean(row?.is_field_in) ||
      Boolean(row?.field_in))
  const isApprovedFieldIn =
    isFieldIn &&
    (String(row?.field_in_approval || approvalLower || '').trim().toLowerCase() === 'disetujui' ||
      statusLower === 'lapangan acc')

  const earlyStatusLower = String(row?.early_out_status || '').trim().toLowerCase()
  const earlyApprovalLower = String(row?.early_out_approval || '').trim().toLowerCase()
  const isFieldOut =
    !adaIzin &&
    !isTidakMasukIzin &&
    (earlyStatusLower === 'lapangan' ||
      earlyStatusLower === 'lapangan acc' ||
      Boolean(row?.is_field_out) ||
      Boolean(row?.field_out))
  const isApprovedFieldOut =
    isFieldOut &&
    (String(row?.field_out_approval || earlyApprovalLower || '').trim().toLowerCase() === 'disetujui' ||
      earlyStatusLower === 'lapangan acc')

  const isLateRecord =
    !isFieldIn &&
    ((row?.late_minutes || 0) > 0 ||
      statusLower === 'terlambat' ||
      statusLower === 'terlambat acc')
  const isApprovedLate =
    isLateRecord && (approvalLower === 'disetujui' || statusLower === 'terlambat acc')
  const isUnapprovedLate = isLateRecord && !isApprovedLate

  const isLupaAbsenPagi =
    !adaIzin &&
    !isTidakMasukIzin &&
    !row?.masuk_at &&
    (Boolean(row?.pulang_at) || statusLower === 'lupa absen')
  const tidakAbsenPagi = !row?.masuk_at && !adaIzin && !isTidakMasukIzin
  const tidakAbsenSore = Boolean(row?.masuk_at) && !row?.pulang_at && !adaIzin && !isTidakMasukIzin && tgl < toWibIsoDate()
  const tidakMasuk = (!row?.masuk_at && !row?.pulang_at && !adaIzin) || isTidakMasukIzin

  const noInStatusLower = String(row?.no_in_status || '').trim().toLowerCase()
  const noInApprovalLower = String(row?.no_in_approval || '').trim().toLowerCase()
  const isNoInRecord =
    tidakAbsenPagi ||
    noInStatusLower === 'tidak absen pagi' ||
    noInStatusLower === 'tidak absen pagi acc'
  const isUnapprovedNoIn =
    tidakAbsenPagi &&
    !(isNoInRecord && (noInApprovalLower === 'disetujui' || noInStatusLower === 'tidak absen pagi acc'))

  const noOutStatusLower = String(row?.no_out_status || '').trim().toLowerCase()
  const noOutApprovalLower = String(row?.no_out_approval || '').trim().toLowerCase()
  const isNoOutRecord =
    tidakAbsenSore ||
    noOutStatusLower === 'tidak absen sore' ||
    noOutStatusLower === 'tidak absen sore acc'
  const isUnapprovedNoOut =
    tidakAbsenSore &&
    !(isNoOutRecord && (noOutApprovalLower === 'disetujui' || noOutStatusLower === 'tidak absen sore acc'))

  let jamPulangDetik = null
  if (row?.pulang_at) {
    const partsWib = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(new Date(row.pulang_at))
      .split(':')
    jamPulangDetik =
      Number(partsWib[0]) * 3600 + Number(partsWib[1]) * 60 + Number(partsWib[2] || 0)
  }
  const rowOutFromSec = resolveOutFromSecForDate(tgl, outFromSec, outSchedules)
  const isEarlyOutRecord =
    !adaIzin &&
    !isTidakMasukIzin &&
    !isFieldOut &&
    ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
      earlyStatusLower === 'pulang cepat' ||
      earlyStatusLower === 'pulang cepat acc')
  const isApprovedEarlyOut =
    isEarlyOutRecord &&
    (earlyApprovalLower === 'disetujui' || earlyStatusLower === 'pulang cepat acc')
  const isUnapprovedEarlyOut = isEarlyOutRecord && !isApprovedEarlyOut

  let statusMasuk = ''
  if (row?.masuk_at) {
    if (isFieldIn) statusMasuk = isApprovedFieldIn ? 'Lapangan ACC' : 'Lapangan'
    else if (isApprovedLate) statusMasuk = 'Terlambat ACC'
    else if (isUnapprovedLate) statusMasuk = 'Terlambat'
    else if (statusLower === 'warning') statusMasuk = 'Warning'
  } else if (isLupaAbsenPagi) {
    statusMasuk = 'Lupa Absen'
  }

  const statusPulang = tidakAbsenSore
    ? 'Tidak absen'
    : isFieldOut
      ? isApprovedFieldOut
        ? 'Lapangan ACC'
        : 'Lapangan'
      : isEarlyOutRecord
        ? isApprovedEarlyOut
          ? 'Pulang Cepat ACC'
          : 'Pulang cepat'
        : ''

  return {
    tgl,
    isSakit,
    isPerjadin,
    isCuti,
    isTidakMasukIzin,
    adaIzin,
    adaIjinSemua,
    isApprovedLeave,
    isRejectedLeave,
    isFieldIn,
    isApprovedFieldIn,
    isFieldOut,
    isApprovedFieldOut,
    isUnapprovedLate,
    isUnapprovedEarlyOut,
    isUnapprovedNoIn,
    isUnapprovedNoOut,
    tidakMasuk,
    statusMasuk,
    statusPulang,
  }
}

export async function buatSlipGajiPdf({ emp, selectedSlipMonth, holidays = [], selectedBranch, notifyError, notifyStatus, hanyaHitung = false }) {
    const prevMonthYm = getPreviousMonthYm(selectedSlipMonth)
    if (!prevMonthYm) return notifyError('Periode bulan slip gaji tidak valid.')

      const idCandidates = Array.from(new Set([emp.id, emp.auth_user_id].filter(Boolean)))
      const [pYear, pMonth] = prevMonthYm.split('-')
      const pLastDay = new Date(Number(pYear), Number(pMonth), 0).getDate()
      const prevStartDate = `${prevMonthYm}-01`
      const prevEndDate = `${prevMonthYm}-${String(pLastDay).padStart(2, '0')}`

      const [
        { data: salaryData, error: salaryErr },
        { data: loanData, error: loanErr },
        { data: bpjsKes, error: bpjsKesErr },
        { data: bpjsTk, error: bpjsTkErr },
      ] = await Promise.all([
        sb
          .from('employee_salaries')
          .select('gaji_pokok, tunjangan_jabatan, tunjangan_hadir, makan_transport, insentif_kinerja, pph_21')
          .eq('employee_id', emp.id)
          .maybeSingle(),
        sb
          .from('employee_loans')
          .select('saldo_pinjaman, angsuran, status, updated_at')
          .eq('employee_id', emp.id)
          .eq('status', 'aktif')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        sb.from('employee_bpjs_kesehatan').select('no_bpjs_kesehatan, premi').eq('employee_id', emp.id).maybeSingle(),
        sb
          .from('employee_bpjs_tk')
          .select('no_bpjs_tk, bpjs_jkk, bpjs_kematian, subsidi_bpjs_tk, potongan_bpjs_tk, subsidi_bpjs_pensiun, potongan_bpjs_pensiun')
          .eq('employee_id', emp.id)
          .maybeSingle(),
      ])

      if (salaryErr || loanErr || bpjsKesErr || bpjsTkErr) {
        return notifyError(
          salaryErr?.message ||
            loanErr?.message ||
            bpjsKesErr?.message ||
            bpjsTkErr?.message ||
            'Gagal membaca data gaji / pinjaman / BPJS.'
        )
      }

      let potonganAbsensi = 0
      if (!isNipExemptFromPenalty(emp?.nip)) {
        const [
          { data: attData, error: attErr },
          { data: lvData, error: lvErr },
          { data: lvReqData },
          { data: setData },
          { data: outScheduleData },
          { data: holidayData },
        ] = await Promise.all([
          sb.from('attendance').select('*').in('employee_id', idCandidates).gte('tanggal', prevStartDate).lte('tanggal', prevEndDate).order('tanggal', { ascending: true }),
          sb.from('leaves').select('*').in('employee_id', idCandidates),
          sb.from('leave_requests').select('*').in('employee_id', idCandidates),
          sb.from('settings').select('out_from').maybeSingle(),
          sb.from('out_schedules').select('start_date, end_date, out_from').order('start_date', { ascending: true }),
          sb.from('holidays').select('*').order('start_date', { ascending: true }),
        ])

        if (attErr || lvErr) {
          return notifyError(attErr?.message || lvErr?.message || 'Gagal mengambil data potongan absensi.')
        }

        const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
        const holidayMapSlip = buildHolidayMapForPdf(holidayData || holidays, selectedBranch?.id || '')
        const leaves = [...(lvData || []), ...(lvReqData || [])]
        const leaveByDate = new Map()
        for (const l of leaves) {
          const cat = getLeaveEntryCategory(l)
          const accState = getLeaveApprovalState(l)
          for (const dt of getLeaveEntryDates(l)) {
            if (!leaveByDate.has(dt)) leaveByDate.set(dt, { ...l, _date: dt, _kategori: cat, _accState: accState })
          }
        }

        const existingSlipDates = new Set((attData || []).map((r) => toIsoDateOnly(r.tanggal)))
        const slipRows = [...(attData || [])]
        for (const [dt, lvEntry] of leaveByDate.entries()) {
          if (dt >= prevStartDate && dt <= prevEndDate && !existingSlipDates.has(dt)) {
            existingSlipDates.add(dt)
            slipRows.push({
              id: `leave-slip-${dt}`, tanggal: dt, masuk_at: null, pulang_at: null, late_minutes: 0,
              status: '', approval_status: '', early_out_status: '', early_out_approval: '',
              no_in_status: '', no_in_approval: '', no_out_status: '', no_out_approval: '',
              field_in_approval: '', field_out_approval: '', _leaveEntry: lvEntry,
            })
          }
        }

        for (const r of slipRows) {
          const sig = extractAttendanceDaySignals({
            row: r,
            leaveEntry: r._leaveEntry || leaveByDate.get(toIsoDateOnly(r.tanggal)),
            outFromSec,
            outSchedules: outScheduleData || [],
          })
          const dayCat = getPdfDayCategory(sig.tgl, holidayMapSlip)
          const dayPen = computeAttendancePenalty({
            nip: emp?.nip,
            isHolidayOrWeekend: dayCat.type !== 'workday',
            isFullAbsence: sig.adaIjinSemua || sig.tidakMasuk,
            isLeaveApproved: sig.isApprovedLeave,
            fieldIn: { active: sig.isFieldIn, approved: sig.isApprovedFieldIn },
            fieldOut: { active: sig.isFieldOut, approved: sig.isApprovedFieldOut },
            late: { active: sig.isUnapprovedLate, approved: false },
            earlyOut: { active: sig.isUnapprovedEarlyOut, approved: false },
            missingIn: { active: sig.isUnapprovedNoIn, approved: false },
            missingOut: { active: sig.isUnapprovedNoOut, approved: false },
          })
          potonganAbsensi += dayPen.total
        }

        const alfaDatesSlip = collectAutoAlfaDates({
          emp, startDate: prevStartDate, endDate: prevEndDate,
          todayWibIso: toWibIsoDate(), holidayMap: holidayMapSlip, coveredDatesSet: existingSlipDates,
        })
        potonganAbsensi += alfaDatesSlip.length * ALFA_PENALTY_RP
      }

      const premiBpjsKes = Number(bpjsKes?.premi ?? 0)
      const gajiPokok = Number(salaryData?.gaji_pokok ?? 0)
      const tunjanganJabatan = Number(salaryData?.tunjangan_jabatan ?? 0)
      const tunjanganHadir = Number(salaryData?.tunjangan_hadir ?? 0)
      const makanTransport = Number(salaryData?.makan_transport ?? 0)
      const insentifKinerja = Number(salaryData?.insentif_kinerja ?? 0)

      const grossItems = [
        ['Gaji Pokok', gajiPokok],
        ['Tunjangan Jabatan', tunjanganJabatan],
        ['Tunjangan Hadir', tunjanganHadir],
        ['Makan & Transport', makanTransport],
      ]
      if (insentifKinerja > 0) grossItems.push(['Insentif Kinerja', insentifKinerja])
      const totalGross = gajiPokok + tunjanganJabatan + tunjanganHadir + makanTransport + (insentifKinerja > 0 ? insentifKinerja : 0)

      const subBpjsPensiun = Number(bpjsTk?.subsidi_bpjs_pensiun ?? 0)
      const subBpjsKesehatan = Math.round(premiBpjsKes * 0.8)
      const subBpjsTk = Number(bpjsTk?.subsidi_bpjs_tk ?? 0)
      const subBpjsKematian = Number(bpjsTk?.bpjs_kematian ?? 0)
      const subBpjsJkk = Number(bpjsTk?.bpjs_jkk ?? 0)
      const totalSubsidi = subBpjsPensiun + subBpjsKesehatan + subBpjsTk + subBpjsKematian + subBpjsJkk

      const potBpjsPensiun = Number(bpjsTk?.potongan_bpjs_pensiun ?? 0)
      const potBpjsKesehatan = Math.round(premiBpjsKes * 0.2)
      const potBpjsTk = Number(bpjsTk?.potongan_bpjs_tk ?? 0)
      const saldoPinjamanKaryawan = Number(loanData?.saldo_pinjaman ?? 0)
      const pinjamanKaryawan = Number(loanData?.angsuran ?? 0)
      const pph21 = Number(salaryData?.pph_21 ?? 0)
      const totalPotonganNetto = potBpjsPensiun + potBpjsKesehatan + potBpjsTk + potonganAbsensi + pinjamanKaryawan + pph21

      const takeHomePay = totalGross - totalPotonganNetto
      if (hanyaHitung) {
        return {
          takeHomePay,
          gajiPokok,
          tunjanganJabatan,
          tunjanganHadir,
          makanTransport,
          insentifKinerja: insentifKinerja > 0 ? insentifKinerja : 0,
          potonganAbsensi,
          pinjaman: pinjamanKaryawan,
          pph21,
          potKesehatan: potBpjsKesehatan,
          potTenagaKerja: potBpjsPensiun + potBpjsTk,
          subKesehatan: subBpjsKesehatan,
          subTenagaKerja: subBpjsPensiun + subBpjsTk + subBpjsKematian + subBpjsJkk,
        }
      }
      const fmtNum = (v) => Number(v || 0).toLocaleString('id-ID')
      const fmtRp = (v) => `Rp ${fmtNum(v)}`

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()
      const margin = 14

      doc.setFillColor(14, 165, 233)
      doc.circle(margin + 9, 22, 9, 'F')
      doc.setFillColor(255, 255, 255)
      doc.rect(margin + 5.5, 18.5, 7, 7, 'F')

      doc.setTextColor(15, 23, 42)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(12.5)
      doc.text('PT BPR BALUNG', margin + 23, 19.5)
      doc.text('ARTHA GUNA', margin + 23, 25.5)

      doc.setFontSize(15)
      doc.text('SLIP GAJI', pageW - margin, 19.5, { align: 'right' })
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.5)
      doc.setTextColor(100, 116, 139)
      doc.text(`Periode : ${formatNamaBulan(selectedSlipMonth)}`, pageW - margin, 25.5, { align: 'right' })

      doc.setDrawColor(14, 165, 233)
      doc.setLineWidth(1)
      doc.line(margin, 35, pageW - margin, 35)

      const infoTop = 40.5
      const infoH = 27
      doc.setFillColor(241, 245, 249)
      doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
      doc.setTextColor(30, 41, 59)
      doc.setFontSize(8.8)

      const cabangSlip = selectedBranch?.nama || emp.employee_branches?.[0]?.branches?.nama || '-'
      const rekeningSlip = emp.no_rekening
        ? String(emp.no_rekening).toUpperCase().startsWith('BCA') ? String(emp.no_rekening) : `BCA - ${emp.no_rekening}`
        : 'BCA -'

      const leftRows = [['Nama', emp.nama || '-'], ['NIP', emp.nip || '-'], ['Jabatan', emp.jabatan || '-'], ['Cabang', cabangSlip]]
      const rightRows = [
        ['No. Rekening', rekeningSlip],
        ['No. BPJS Kesehatan', bpjsKes?.no_bpjs_kesehatan || '-'],
        ['No. BPJS Tenaga Kerja', bpjsTk?.no_bpjs_tk || '-'],
        ['Saldo Pinjaman Karyawan', fmtRp(saldoPinjamanKaryawan)],
      ]

      leftRows.forEach(([label, val], idx) => {
        const y = infoTop + 6.2 + idx * 5.6
        doc.text(label, margin + 5, y); doc.text(':', margin + 24, y); doc.text(String(val), margin + 27, y)
      })
      rightRows.forEach(([label, val], idx) => {
        const y = infoTop + 6.2 + idx * 5.6
        doc.text(label, pageW / 2 + 2, y); doc.text(':', pageW / 2 + 44, y); doc.text(String(val), pageW / 2 + 47, y)
      })

      const gap = 4.5
      const colW = (pageW - margin * 2 - gap * 2) / 3
      const cardTop = 72.5
      const cardH = 59

      const drawCard = (x, title, items, totalVal, _lipRgb, headerBgRgb, totalBgRgb) => {
        const headerH = 10.5, r = 3, padX = 3.8, amountGap = 3.2, minLabelRoom = 19.5
        doc.setFillColor(248, 250, 252); doc.roundedRect(x, cardTop, colW, cardH, r, r, 'F')
        doc.setFillColor(headerBgRgb[0], headerBgRgb[1], headerBgRgb[2]); doc.roundedRect(x, cardTop, colW, headerH, r, r, 'F'); doc.rect(x, cardTop + headerH - r, colW, r, 'F')
        doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.35); doc.roundedRect(x, cardTop, colW, cardH, r, r, 'S')
        doc.setLineWidth(0.3); doc.line(x, cardTop + headerH, x + colW, cardTop + headerH)

        doc.setTextColor(15, 23, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5)
        doc.text(title, x + colW / 2, cardTop + 6.9, { align: 'center' })

        let numFontSize = 7.0
        doc.setFont('helvetica', 'normal'); doc.setFontSize(numFontSize)
        let maxNumW = Math.max(...items.map(([, v]) => doc.getTextWidth(fmtNum(v))), doc.getTextWidth(fmtNum(totalVal)))
        const rpW = doc.getTextWidth('Rp')
        const maxAllowedNumW = Math.max(10, colW - padX * 2 - minLabelRoom - amountGap - rpW)
        while (maxNumW > maxAllowedNumW && numFontSize > 6.1) {
          numFontSize -= 0.2; doc.setFontSize(numFontSize)
          maxNumW = Math.max(...items.map(([, v]) => doc.getTextWidth(fmtNum(v))), doc.getTextWidth(fmtNum(totalVal)))
        }
        const rpColX = Math.max(x + padX + minLabelRoom, x + colW - padX - Math.min(maxNumW, maxAllowedNumW) - amountGap - rpW)

        let y = cardTop + 15.2
        for (const [label, numVal] of items) {
          doc.setFont('helvetica', 'normal')
          const maxLabelW = rpColX - (x + padX) - 1.5
          let labelSize = 7.0; doc.setFontSize(labelSize)
          while (doc.getTextWidth(label) > maxLabelW && labelSize > 5.8) { labelSize -= 0.2; doc.setFontSize(labelSize) }
          doc.setTextColor(51, 65, 85); doc.text(label, x + padX, y)
          doc.setFontSize(numFontSize); doc.setTextColor(15, 23, 42)
          doc.text('Rp', rpColX, y); doc.text(fmtNum(numVal), x + colW - padX, y, { align: 'right' })
          y += 4.55
        }

        const totalBarY = cardTop + cardH - 10.5
        doc.setFillColor(totalBgRgb[0], totalBgRgb[1], totalBgRgb[2]); doc.roundedRect(x + 2, totalBarY, colW - 4, 8.5, 2, 2, 'F')
        doc.setFont('helvetica', 'bold'); doc.setFontSize(Math.min(7.8, numFontSize + 0.6)); doc.setTextColor(15, 23, 42)
        doc.text('Total', x + padX, totalBarY + 5.7); doc.text('Rp', rpColX, totalBarY + 5.7)
        doc.text(fmtNum(totalVal), x + colW - padX, totalBarY + 5.7, { align: 'right' })
      }

      drawCard(margin, 'PENGHASILAN GROSS', grossItems, totalGross, [2, 132, 199], [186, 230, 253], [224, 242, 254])
      drawCard(margin + colW + gap, 'SUBSIDI PERUSAHAAN', [
        ['BPJS Pensiun', subBpjsPensiun], ['BPJS Kesehatan', subBpjsKesehatan],
        ['BPJS Tenaga Kerja', subBpjsTk], ['BPJS Kematian', subBpjsKematian], ['BPJS JKK', subBpjsJkk],
      ], totalSubsidi, [30, 64, 175], [191, 219, 254], [219, 234, 254])
      drawCard(margin + (colW + gap) * 2, 'POTONGAN NETTO', [
        ['BPJS Pensiun', potBpjsPensiun], ['BPJS Kesehatan', potBpjsKesehatan], ['BPJS Tenaga Kerja', potBpjsTk],
        ['Potongan Absensi', potonganAbsensi], ['Pinjaman Karyawan', pinjamanKaryawan], ['PPh 21', pph21],
      ], totalPotonganNetto, [15, 23, 42], [203, 213, 225], [226, 232, 240])

      const bannerY = cardTop + cardH + 5.5, bannerW = pageW - margin * 2, bannerH = 20
      const bannerPng = buildTakeHomePayBannerPng(bannerW, bannerH, fmtRp(takeHomePay), terbilangRupiah(takeHomePay))
      if (bannerPng) {
        doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)
      } else {
        doc.setFillColor(2, 132, 199); doc.roundedRect(margin, bannerY, bannerW, bannerH, 4, 4, 'F')
        doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5)
        doc.text('TAKE HOME PAY', pageW / 2, bannerY + 6.5, { align: 'center' })
        doc.setFontSize(13.5); doc.text(fmtRp(takeHomePay), pageW / 2, bannerY + 14.5, { align: 'center' })
        doc.setFont('helvetica', 'italic'); doc.setFontSize(7.5)
        doc.text(terbilangRupiah(takeHomePay), pageW / 2, bannerY + 21, { align: 'center' })
      }

      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(100, 116, 139)
      doc.text('Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.', pageW / 2, bannerY + bannerH + 7.5, { align: 'center', maxWidth: pageW - margin * 2 })

      const safeName = String(emp.nama || 'pegawai').trim().replace(/[^a-zA-Z0-9_-]+/g, '_')
      const filename = `Slip_Gaji_${safeName}_${selectedSlipMonth}.pdf`
      savePdfMobileSafe(doc, filename)
      notifyStatus(`PDF Slip Gaji diunduh: ${filename}`)
}

export async function buatSlipThrPdf({ emp, tahunThr, selectedBranch, notifyError, notifyStatus }) {
      const { data: salaryData, error: salaryErr } = await sb.from('employee_salaries').select('thr, pph_21_thr').eq('employee_id', emp.id).maybeSingle()
      if (salaryErr) return notifyError('Gagal membaca data THR. Pastikan kolom thr sudah tersedia di database.')

      const nominalThr = Number(salaryData?.thr ?? 0)
      const pph21Thr = Number(salaryData?.pph_21_thr ?? 0)
      const totalDiterima = Math.max(0, nominalThr - pph21Thr)
      const fmtNum = (v) => Number(v || 0).toLocaleString('id-ID')
      const fmtRp = (v) => `Rp ${fmtNum(v)}`

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()
      const margin = 14

      doc.setFillColor(217, 119, 6); doc.circle(margin + 9, 22, 9, 'F')
      doc.setFillColor(255, 255, 255); doc.rect(margin + 5.5, 18.5, 7, 7, 'F')
      doc.setTextColor(15, 23, 42); doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5)
      doc.text('PT BPR BALUNG', margin + 23, 19.5); doc.text('ARTHA GUNA', margin + 23, 25.5)
      doc.setFontSize(15); doc.text('SLIP THR', pageW - margin, 19.5, { align: 'right' })
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(100, 116, 139)
      doc.text(`Tahun : ${tahunThr}`, pageW - margin, 25.5, { align: 'right' })
      doc.setDrawColor(217, 119, 6); doc.setLineWidth(1); doc.line(margin, 35, pageW - margin, 35)

      const infoTop = 40.5, infoH = 27
      doc.setFillColor(255, 251, 235); doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
      doc.setTextColor(30, 41, 59); doc.setFontSize(8.8)

      const cabangSlip = selectedBranch?.nama || emp.employee_branches?.[0]?.branches?.nama || '-'
      const rekeningSlip = emp.no_rekening
        ? String(emp.no_rekening).toUpperCase().startsWith('BCA') ? String(emp.no_rekening) : `BCA - ${emp.no_rekening}`
        : 'BCA -'

      const leftRows = [['Nama', emp.nama || '-'], ['NIP', emp.nip || '-'], ['Jabatan', emp.jabatan || '-'], ['Cabang', cabangSlip]]
      const rightRows = [['No. Rekening', rekeningSlip], ['Jenis Pembayaran', 'Tunjangan Hari Raya'], ['Periode', `Tahun ${tahunThr}`]]
      leftRows.forEach(([l, v], i) => { const y = infoTop + 6.2 + i * 5.6; doc.text(l, margin + 5, y); doc.text(':', margin + 24, y); doc.text(String(v), margin + 27, y) })
      rightRows.forEach(([l, v], i) => { const y = infoTop + 6.2 + i * 5.6; doc.text(l, pageW / 2 + 2, y); doc.text(':', pageW / 2 + 34, y); doc.text(String(v), pageW / 2 + 37, y) })

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 74, theme: 'grid',
        styles: { fontSize: 9, cellPadding: 3, lineColor: [229, 231, 235], textColor: [30, 41, 59] },
        headStyles: { fillColor: [254, 243, 199], textColor: [146, 64, 14], fontStyle: 'bold' },
        head: [['Komponen', { content: 'Nominal', colSpan: 2, styles: { halign: 'right' } }]],
        body: [
          ['Tunjangan Hari Raya (THR)', 'Rp', fmtNum(nominalThr)],
          ...(pph21Thr > 0 ? [['Potongan PPh 21 THR', 'Rp', `(${fmtNum(pph21Thr)})`]] : []),
        ],
        columnStyles: { 1: { halign: 'left', cellWidth: 10 }, 2: { halign: 'right' } },
      })

      const bannerY = (doc.lastAutoTable?.finalY || 100) + 8, bannerW = pageW - margin * 2, bannerH = 20
      const bannerPng = buildTakeHomePayBannerPng(bannerW, bannerH, fmtRp(totalDiterima), terbilangRupiah(totalDiterima), 'TOTAL THR DITERIMA', ['#b45309', '#d97706', '#f59e0b'])
      if (bannerPng) doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)

      doc.setFont('helvetica', 'normal'); doc.setFontSize(7.8); doc.setTextColor(100, 116, 139)
      doc.text('Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.', pageW / 2, bannerY + bannerH + 7.5, { align: 'center', maxWidth: pageW - margin * 2 })

      const safeName = String(emp.nama || 'pegawai').trim().replace(/[^a-zA-Z0-9_-]+/g, '_')
      const filename = `Slip_THR_${safeName}_${tahunThr}.pdf`
      savePdfMobileSafe(doc, filename)
      notifyStatus(`PDF Slip THR diunduh: ${filename}`)
}
