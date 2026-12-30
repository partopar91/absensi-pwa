// --- IMPORTS & KONFIGURASI AWAL ---
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, set } from 'idb-keyval'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { sb } from '../supabase'
import { kirimAbsen } from '../utils/absenClient'
import GantiPasswordCard from '../components/GantiPasswordCard'

// --- STYLE FORM & TEMA WARNA PDF ---
const fieldStyle = {
  width: '100%',
  padding: 8,
  marginTop: 4,
  boxSizing: 'border-box',
}

const PDF_MARKER_THEME = {
  saturday: { fill: [241, 245, 249], text: [51, 65, 85] },
  sunday: { fill: [238, 242, 255], text: [55, 48, 163] },
  joint_leave: { fill: [255, 251, 235], text: [146, 64, 14] },
  holiday: { fill: [254, 242, 242], text: [153, 27, 27] },
}

const PDF_STATUS_THEME = {
  warning: { fill: [254, 249, 195], text: [133, 77, 14] },
  late: { fill: [254, 226, 226], text: [153, 27, 27] },
  alfa: { fill: [252, 231, 243], text: [131, 24, 67] },
  forgot: { fill: [237, 233, 254], text: [91, 33, 182] },
  early: { fill: [224, 242, 254], text: [7, 89, 133] },
  missing: { fill: [255, 237, 213], text: [154, 52, 18] },
  field: { fill: [204, 251, 241], text: [15, 118, 110] },
  acc: { fill: [220, 252, 231], text: [22, 101, 52] },
}

const ALFA_PENALTY_RP = 50000

// --- HELPER STYLE KARTU & TOMBOL BEVEL ---
function cardSurfaceStyle({
  isDark,
  lightBorder,
  lightBg,
  darkBorder,
  darkBg,
}) {
  return {
    marginTop: 18,
    padding: 12,
    borderRadius: 10,
    border: `1px solid ${isDark ? darkBorder : lightBorder}`,
    background: isDark ? darkBg : lightBg,
  }
}

function sectionHeadingStyle(isDark) {
  return {
    marginTop: 0,
    marginBottom: 8,
    lineHeight: 1.2,
    fontWeight: 700,
    color: isDark ? '#f8fafc' : '#0f172a',
  }
}

function bevelButtonStyle({
  isDark,
  disabled = false,
  lightTop,
  lightBottom,
  lightBorder,
  lightLip,
  lightGlow,
  darkTop,
  darkBottom,
  darkBorder,
  darkLip,
  darkText = '#f8fafc',
  lightText = '#0f172a',
  minHeight,
  padding = '8px 14px',
  fontSize = 13.5,
  fontWeight = 700,
  borderRadius = 10,
  whiteSpace = 'nowrap',
}) {
  const restShadow = disabled
    ? 'inset 0 1px 2px rgba(0, 0, 0, 0.08)'
    : isDark
      ? `inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 3px 0 ${darkLip}, 0 6px 12px rgba(0, 0, 0, 0.35)`
      : `inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 3px 0 ${lightLip}, 0 6px 12px ${lightGlow}`

  return {
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      ...(minHeight ? { minHeight } : {}),
      padding,
      borderRadius,
      border: disabled
        ? '1px solid #cbd5e1'
        : `1px solid ${isDark ? darkBorder : lightBorder}`,
      background: disabled
        ? isDark
          ? '#1f2937'
          : '#f1f5f9'
        : isDark
          ? `linear-gradient(180deg, ${darkTop} 0%, ${darkBottom} 100%)`
          : `linear-gradient(180deg, ${lightTop} 0%, ${lightBottom} 100%)`,
      color: disabled ? '#9ca3af' : isDark ? darkText : lightText,
      fontSize,
      fontWeight,
      lineHeight: 1.2,
      whiteSpace,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.7 : 1,
      boxShadow: restShadow,
      transition: 'transform 90ms ease, box-shadow 90ms ease',
    },
    restShadow,
  }
}

function bindBevelHandlers(disabled, restShadow, activeShadow) {
  return {
    onPointerDown: (e) => {
      if (disabled) return
      e.currentTarget.style.transform = 'translateY(2px)'
      e.currentTarget.style.boxShadow = activeShadow
    },
    onPointerUp: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
    onPointerLeave: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
  }
}

// --- HELPER TANGGAL, WAKTU, AUTO-ALFA & TERBILANG ---
function toIsoDateOnly(val) {
  if (!val) return ''
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return ''
    return val.toISOString().slice(0, 10)
  }
  return String(val).split('T')[0].trim()
}

function toWibIsoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function addDaysToIsoDate(isoDate, deltaDays) {
  const clean = toIsoDateOnly(isoDate)
  if (!clean) return ''
  const [y, m, d] = clean.split('-').map(Number)
  if (!y || !m || !d) return ''
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function resolveEffectiveDateParts(simEnabled, simDateTime) {
  if (simEnabled && simDateTime) {
    const clean = String(simDateTime).trim()
    const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/)
    if (isoMatch) {
      const isoDate = isoMatch[1]
      const [y, m, d] = isoDate.split('-').map(Number)
      const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
      return { isoDate, dayOfMonth: d, dayOfWeek }
    }
  }
  const now = new Date()
  const isoDate = toWibIsoDate(now)
  const [y, m, d] = isoDate.split('-').map(Number)
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return { isoDate, dayOfMonth: d, dayOfWeek }
}

function normalizeHolidayRow(row) {
  const startIso = toIsoDateOnly(row?.start_date ?? row?.tanggal_mulai ?? row?.mulai)
  const endIso = toIsoDateOnly(
    row?.end_date ?? row?.tanggal_selesai ?? row?.selesai ?? startIso
  )
  const label = String(
    row?.label ?? row?.keterangan ?? row?.nama ?? 'Libur Nasional'
  ).trim()
  const rawType = String(row?.kind ?? row?.jenis ?? row?.type ?? '')
    .trim()
    .toLowerCase()
  const lowerLabel = label.toLowerCase()

  let kind = 'holiday'
  if (rawType === 'weekend_override') {
    kind = 'weekend_override'
  } else if (
    rawType === 'joint_leave' ||
    rawType === 'cuti bersama' ||
    lowerLabel.includes('cuti bersama')
  ) {
    kind = 'joint_leave'
  }

  return {
    ...row,
    startIso,
    endIso: endIso || startIso,
    label,
    kind,
  }
}

function isLebaranLabel(label) {
  const s = String(label || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return false
  if (s.includes('lebaran')) return true
  if (/\b(idul|iedul)\s*-?\s*fitri\b/.test(s)) return true
  if (s.includes('fitri') && (s.includes('idul') || s.includes('iedul'))) {
    return true
  }
  return false
}

function resolveThrWindow(holidays = [], effectiveIsoDate, fallbackMonthYm = '') {
  const normalized = (holidays || [])
    .map(normalizeHolidayRow)
    .filter((h) => h.kind === 'holiday' && h.startIso && isLebaranLabel(h.label))
    .sort((a, b) => a.startIso.localeCompare(b.startIso))

  const activeOrUpcoming = normalized.find(
    (h) => effectiveIsoDate <= (h.endIso || h.startIso)
  )

  if (!activeOrUpcoming) {
    return {
      isOpen: false,
      reason: 'Belum ada jadwal Libur Nasional Lebaran aktif/mendatang.',
      year: (fallbackMonthYm || effectiveIsoDate).slice(0, 4),
      holiday: null,
    }
  }

  const openDate = addDaysToIsoDate(activeOrUpcoming.startIso, -20)
  const closeDate = activeOrUpcoming.endIso || activeOrUpcoming.startIso
  const isOpen = effectiveIsoDate >= openDate && effectiveIsoDate <= closeDate

  const yearMatch = activeOrUpcoming.label.match(/\b(20\d{2})\b/)
  const year = yearMatch ? yearMatch[1] : activeOrUpcoming.startIso.slice(0, 4)

  return {
    isOpen,
    reason: isOpen
      ? `Aktif (H-20 s/d ${formatTanggalSlash(closeDate)}: ${activeOrUpcoming.label})`
      : `Terkunci (buka H-20: ${formatTanggalSlash(openDate)} s/d ${formatTanggalSlash(closeDate)})`,
    year,
    holiday: activeOrUpcoming,
  }
}

function formatTanggalSlash(dateStr) {
  const cleanDate = toIsoDateOnly(dateStr)
  if (!cleanDate) return '-'
  const parts = cleanDate.split('-')
  if (parts.length !== 3) return dateStr
  const [tahun, bulan, tanggal] = parts
  return `${tanggal}/${bulan}/${tahun}`
}

function formatJamWib(isoStr) {
  if (!isoStr) return '-'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoStr))
}

function parseTimeToSec(timeStr, fallbackSec = 17 * 3600) {
  if (!timeStr) return fallbackSec
  const parts = String(timeStr).split(':')
  const hh = Number(parts[0])
  const mm = Number(parts[1] ?? 0)
  const ss = Number(parts[2] ?? 0)
  if (Number.isNaN(hh) || Number.isNaN(mm) || Number.isNaN(ss)) return fallbackSec
  return hh * 3600 + mm * 60 + ss
}

function resolveOutFromSecForDate(isoDate, defaultOutFromSec, outSchedules = []) {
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

function enumerateDatesInclusive(tglMulaiStr, tglSelesaiStr) {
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

function buildHolidayMapForPdf(holidays = [], branchId = '') {
  const map = new Map()
  for (const rawRow of holidays) {
    const row = normalizeHolidayRow(rawRow)
    if (
      row?.branch_id &&
      branchId &&
      String(row.branch_id) !== String(branchId)
    ) {
      continue
    }
    const startIso = row.startIso
    const endIso = row.endIso
    if (!startIso || !endIso) continue

    for (const dt of enumerateDatesInclusive(startIso, endIso)) {
      const label = row.label || 'Libur Nasional'
      const prev = map.get(dt)
      const kind = row.kind || 'holiday'
      map.set(dt, {
        label: prev ? `${prev.label}; ${label}` : label,
        kind,
      })
    }
  }
  return map
}

function getPdfDayCategory(isoDate, holidayMap, workingDays = [1, 2, 3, 4, 5]) {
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

function isEmployeeActiveOnDate(emp, isoDate) {
  if (!emp || !isoDate) return true
  if (emp.is_active === false || emp.aktif === false) return false
  const joinIso = toIsoDateOnly(
    emp.tanggal_masuk || emp.join_date || emp.created_at || ''
  )
  if (joinIso && isoDate < joinIso) return false
  return true
}

function collectAutoAlfaDates({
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

function getLeaveEntryDates(leaveRow) {
  if (leaveRow?.tanggal) {
    const iso = toIsoDateOnly(leaveRow.tanggal)
    return iso ? [iso] : []
  }
  return enumerateDatesInclusive(leaveRow?.tanggal_mulai, leaveRow?.tanggal_selesai)
}

function getLeaveEntryCategory(leaveRow) {
  return String(leaveRow?.kategori || leaveRow?.jenis || '').trim()
}

function getLeaveApprovalState(leaveRow) {
  const raw = String(leaveRow?.approval_status || leaveRow?.status || '')
    .trim()
    .toLowerCase()
  if (raw === 'disetujui' || raw === 'acc') return 'ACC'
  if (raw === 'ditolak' || raw === 'tolak') return 'TOLAK'
  return 'PENDING'
}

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

function formatNamaBulanOnly(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [, bulan] = ym.split('-')
  const idx = Number(bulan) - 1
  return NAMA_BULAN[idx] || bulan
}

function formatNamaBulan(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [tahun, bulan] = ym.split('-')
  const idx = Number(bulan) - 1
  return `${NAMA_BULAN[idx] || bulan} ${tahun}`
}

function getPreviousMonthYm(ym) {
  if (!ym || !ym.includes('-')) return ''
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ''
  const prevDate = new Date(Date.UTC(y, m - 2, 1))
  const py = prevDate.getUTCFullYear()
  const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0')
  return `${py}-${pm}`
}

function terbilangRupiah(num) {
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

// --- BANNER CANVAS TAKE HOME PAY / THR ---
function buildTakeHomePayBannerPng(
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

// --- HELPER GPS & REVERSE GEOCODE ---
function cleanAddressPart(val) {
  if (!val) return ''
  const trimmed = String(val).trim()
  if (!trimmed) return ''
  if (/^\d+$/.test(trimmed)) return ''
  if (/^(rute|route|trayek|jl\.?|jalan)\s*\d+$/i.test(trimmed)) return ''
  return trimmed
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  if (
    [lat1, lon1, lat2, lon2].some((v) => typeof v !== 'number' || Number.isNaN(v))
  ) {
    return null
  }
  const toRad = (d) => (d * Math.PI) / 180
  const R = 6371000
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

async function reverseGeocode(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=id`
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('Gagal membaca alamat')
  const data = await res.json()
  const addr = data?.address || {}

  const jalan = cleanAddressPart(
    addr.road || addr.pedestrian || addr.residential || addr.footway || ''
  )
  const desa = cleanAddressPart(
    addr.village || addr.hamlet || addr.suburb || addr.town || ''
  )
  const kecamatan = cleanAddressPart(
    addr.city_district ||
      addr.district ||
      addr.municipality ||
      addr.subcounty ||
      addr.state_district ||
      ''
  )
  const kabupaten = cleanAddressPart(
    addr.county || addr.regency || addr.city || addr.region || ''
  )

  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/^(ds\.|desa|kec\.|kab\.|kota)\s+/i, '')
      .trim()

  const desaClean = desa ? `Ds. ${desa}` : ''
  const kecClean =
    kecamatan && norm(kecamatan) !== norm(desa) && norm(kecamatan) !== norm(kabupaten)
      ? `Kec. ${kecamatan}`
      : ''
  const kabClean = kabupaten ? `Kab. ${kabupaten}` : ''

  const parts = [jalan, desaClean, kecClean, kabClean].filter(Boolean)

  if (parts.length > 0) {
    return parts.join(', ')
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}

export default function Absen() {
  // --- STATE & REF KOMPONEN ---
  const navigate = useNavigate()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const lastGeoRef = useRef({ lat: null, lng: null })

  const [emp, setEmp] = useState(null)
  const [branches, setBranches] = useState([])
  const [branchId, setBranchId] = useState('')
  const [holidays, setHolidays] = useState([])
  const [note, setNote] = useState('')

  const [gpsCoords, setGpsCoords] = useState(null)
  const [gpsAddress, setGpsAddress] = useState('')
  const [gpsStatus, setGpsStatus] = useState('Mencari lokasi GPS...')

  const [simEnabled, setSimEnabled] = useState(false)
  const [simDateTime, setSimDateTime] = useState('2026-12-14T08:15')

  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  )
  const [izinForm, setIzinForm] = useState({
    jenis: 'Sakit',
    tanggal_mulai: '',
    tanggal_selesai: '',
  })

  const currentMonthDefault = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date())
  }, [])
  const [selectedMonth, setSelectedMonth] = useState(currentMonthDefault)
  const [selectedSlipMonth, setSelectedSlipMonth] = useState(currentMonthDefault)
  const [monthOptions, setMonthOptions] = useState([currentMonthDefault])
  const [downloadingPdf, setDownloadingPdf] = useState(false)
  const [downloadingYtdPdf, setDownloadingYtdPdf] = useState(false)
  const [downloadingSlipPdf, setDownloadingSlipPdf] = useState(false)
  const [downloadingThrPdf, setDownloadingThrPdf] = useState(false)

  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [activeKind, setActiveKind] = useState('')

  // --- EFFECT TEMA DARK / LIGHT ---
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setIsDark(e.matches)
    setIsDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // --- EFFECT WATCH GPS & GEOCODE ---
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('GPS tidak didukung perangkat ini')
      return
    }

    let active = true
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        if (!active) return
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        const coordText = `${lat.toFixed(5)}, ${lng.toFixed(5)}`
        setGpsCoords({ lat, lng, accuracy: pos.coords.accuracy })

        const prev = lastGeoRef.current
        const moved =
          prev.lat === null ||
          Math.abs(lat - prev.lat) > 0.0004 ||
          Math.abs(lng - prev.lng) > 0.0004

        if (!moved) return
        lastGeoRef.current = { lat, lng }

        setGpsStatus(`Mendeteksi alamat (${coordText})...`)
        try {
          const alamat = await reverseGeocode(lat, lng)
          if (!active) return
          setGpsAddress(alamat)
          setGpsStatus(alamat)
        } catch {
          if (!active) return
          setGpsAddress(coordText)
          setGpsStatus(coordText)
        }
      },
      () => {
        if (!active) return
        setGpsAddress('')
        setGpsStatus('GPS belum aktif / izin lokasi ditolak')
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 }
    )

    return () => {
      active = false
      navigator.geolocation.clearWatch(watchId)
    }
  }, [])

  // --- MEMO CABANG & JARAK RADIUS ---
  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === branchId) || branches[0] || null,
    [branches, branchId]
  )

  const branchDistanceInfo = useMemo(() => {
    if (!gpsCoords || !selectedBranch) return null
    const bLat = Number(selectedBranch.lat)
    const bLng = Number(selectedBranch.lng)
    if (Number.isNaN(bLat) || Number.isNaN(bLng)) return null
    const meters = distanceMeters(gpsCoords.lat, gpsCoords.lng, bLat, bLng)
    if (meters === null) return null
    const radius = Number(selectedBranch.radius_m) || 50
    return {
      meters,
      radius,
      insideRadius: meters <= radius,
      branchName: selectedBranch.nama,
    }
  }, [gpsCoords, selectedBranch])

  // --- MEMO ATURAN LIBUR, ABSENSI, SLIP GAJI & SLIP THR ---
  const effectiveDate = useMemo(
    () => resolveEffectiveDateParts(simEnabled, simDateTime),
    [simEnabled, simDateTime]
  )

  const holidayMapActive = useMemo(
    () => buildHolidayMapForPdf(holidays, selectedBranch?.id || ''),
    [holidays, selectedBranch?.id]
  )

  const holidayStatusToday = useMemo(
    () => holidayMapActive.get(effectiveDate.isoDate) || null,
    [holidayMapActive, effectiveDate.isoDate]
  )

  const attendanceLockInfo = useMemo(() => {
    if (effectiveDate.dayOfWeek === 6) {
      return { locked: true, reason: 'Libur Sabtu — tidak ada absensi/lembur' }
    }
    if (effectiveDate.dayOfWeek === 0) {
      return { locked: true, reason: 'Libur Minggu — tidak ada absensi/lembur' }
    }
    if (holidayStatusToday && holidayStatusToday.kind !== 'weekend_override') {
      const jenisLabel =
        holidayStatusToday.kind === 'joint_leave'
          ? 'Cuti Bersama'
          : 'Libur Nasional'
      return {
        locked: true,
        reason: `${jenisLabel}: ${holidayStatusToday.label}`,
      }
    }
    return { locked: false, reason: '' }
  }, [effectiveDate.dayOfWeek, holidayStatusToday])

  const isSlipGajiWindowOpen =
    effectiveDate.dayOfMonth >= 20 && effectiveDate.dayOfMonth <= 31

  const thrWindowInfo = useMemo(
    () =>
      resolveThrWindow(
        holidays,
        effectiveDate.isoDate,
        selectedSlipMonth || currentMonthDefault
      ),
    [holidays, effectiveDate.isoDate, selectedSlipMonth, currentMonthDefault]
  )

  // --- REFRESH OPSI BULAN REKAP & SLIP ---
  async function refreshMonthOptions(employeeObj) {
    if (!employeeObj?.id) return
    const idCandidates = Array.from(
      new Set([employeeObj.id, employeeObj.auth_user_id].filter(Boolean))
    )

    const [{ data: attDates }, { data: lvDates }, { data: lvReqDates }] =
      await Promise.all([
        sb.from('attendance').select('tanggal').in('employee_id', idCandidates),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
      ])

    const monthsSet = new Set([currentMonthDefault])
    for (const row of attDates || []) {
      const ym = toIsoDateOnly(row.tanggal).slice(0, 7)
      if (ym) monthsSet.add(ym)
    }
    for (const lv of [...(lvDates || []), ...(lvReqDates || [])]) {
      for (const dt of getLeaveEntryDates(lv)) {
        const ym = dt.slice(0, 7)
        if (ym) monthsSet.add(ym)
      }
    }

    const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a))
    setMonthOptions(sortedMonths)
    setSelectedMonth((prev) => (sortedMonths.includes(prev) ? prev : sortedMonths[0]))
    setSelectedSlipMonth((prev) =>
      sortedMonths.includes(prev) ? prev : sortedMonths[0]
    )
  }

  // --- LOAD PROFIL PEGAWAI, HARI LIBUR & KAMERA ---
  useEffect(() => {
    let mounted = true

    async function loadInitial() {
      const {
        data: { user },
      } = await sb.auth.getUser()
      if (!user) return

      const [{ data: empData, error: empErr }, { data: holidayRows }] =
        await Promise.all([
          sb
            .from('employees')
            .select(
              'id, auth_user_id, nama, nip, role, sisa_cuti, jabatan, no_rekening, npwp, employee_branches(branch_id, branches(id, nama, lat, lng, radius_m))'
            )
            .eq('auth_user_id', user.id)
            .single(),
          sb.from('holidays').select('*').order('start_date', { ascending: true }),
        ])

      if (mounted && Array.isArray(holidayRows)) {
        setHolidays(holidayRows)
      }

      if (empErr) {
        if (mounted) setErrorMsg(empErr.message)
        return
      }

      if (mounted && empData) {
        setEmp(empData)
        const list = (empData.employee_branches || [])
          .map((x) => x.branches)
          .filter((b) => b && b.id)

        setBranches(list)

        const savedBranch = await get('selected_branch_id')
        if (savedBranch && list.some((b) => b.id === savedBranch)) {
          setBranchId(savedBranch)
        } else if (list[0]?.id) {
          setBranchId(list[0].id)
          await set('selected_branch_id', list[0].id)
        } else {
          setBranchId('')
        }

        await refreshMonthOptions(empData)
      }
    }

    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        })
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
        }
      } catch (_) {
        if (mounted) {
          setErrorMsg('Kamera gagal dibuka. Izinkan akses kamera di browser.')
        }
      }
    }

    loadInitial()
    startCamera()

    return () => {
      mounted = false
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
    }
  }, [currentMonthDefault])

  // --- HANDLER GANTI CABANG ---
  async function handleBranchChange(val) {
    setErrorMsg('')
    setBranchId(val)
    if (val) {
      await set('selected_branch_id', val)
    }
  }

  // --- HANDLER ABSEN MASUK / PULANG / LAPANGAN ---
  async function handleAbsen(kind, isField = false) {
    setErrorMsg('')
    setStatusMsg('')

    if (attendanceLockInfo.locked) {
      setErrorMsg(`Absensi dikunci: ${attendanceLockInfo.reason}.`)
      return
    }

    const activeBranchId = branchId || branches[0]?.id || ''
    if (!activeBranchId) {
      setErrorMsg('Pilih cabang terlebih dahulu.')
      return
    }

    if (isField && branchDistanceInfo?.insideRadius) {
      setErrorMsg(
        `Anda berada di dalam radius cabang ${branchDistanceInfo.branchName} (${branchDistanceInfo.meters} m <= ${branchDistanceInfo.radius} m). Gunakan Absen Masuk/Pulang cabang.`
      )
      return
    }

    const actionKey = isField ? `field_${kind}` : kind
    setSubmitting(true)
    setActiveKind(actionKey)
    try {
      const resolvedAddress =
        gpsAddress ||
        (gpsCoords
          ? `${gpsCoords.lat.toFixed(5)}, ${gpsCoords.lng.toFixed(5)}`
          : '')

      const res = await kirimAbsen({
        kind,
        branchId: activeBranchId,
        videoEl: videoRef.current,
        note: isField ? note || resolvedAddress || 'Lapangan' : note,
        mode: isField ? 'field' : 'branch',
        isField,
        coords: isField && gpsCoords ? gpsCoords : undefined,
        address: isField ? resolvedAddress : undefined,
        simDateTime: simEnabled && simDateTime ? simDateTime : undefined,
      })

      if (isField) {
        setStatusMsg(
          kind === 'in'
            ? 'Absen masuk Lapangan berhasil.'
            : 'Absen pulang Lapangan berhasil.'
        )
      } else if (kind === 'in') {
        let baseMsg = 'Absen masuk berhasil. Tepat waktu.'
        if (res?.status === 'Warning') {
          baseMsg = 'Absen masuk berhasil. Warning.'
        } else if ((res?.late || 0) > 0) {
          baseMsg = `Absen masuk berhasil. Terlambat ${res.late} menit.`
        }

        if (res?.forgot_prev_out) {
          setStatusMsg(`${baseMsg}\nLupa absen kemarin.`)
        } else {
          setStatusMsg(baseMsg)
        }
      } else {
        const isEarly = Boolean(res?.early_out)
        const isForgotIn = res?.status === 'Lupa Absen'
        const baseOutMsg = isEarly
          ? 'Absen pulang cepat berhasil'
          : 'Absen pulang berhasil.'

        if (isForgotIn) {
          setStatusMsg(`${baseOutMsg}\nLupa absen pagi`)
        } else {
          setStatusMsg(baseOutMsg)
        }
      }

      setNote('')
      if (emp) await refreshMonthOptions(emp)
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal memproses absen')
    } finally {
      setSubmitting(false)
      setActiveKind('')
    }
  }

  // --- HANDLER PENGAJUAN IJIN ---
  async function handleIzinSubmit(e) {
    e.preventDefault()
    setErrorMsg('')
    setStatusMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }

    const dates = enumerateDatesInclusive(
      izinForm.tanggal_mulai,
      izinForm.tanggal_selesai
    )
    if (dates.length === 0) {
      setErrorMsg('Tanggal mulai dan selesai tidak valid.')
      return
    }

    const rowsToInsert = dates.map((dt) => ({
      employee_id: emp.id,
      tanggal: dt,
      kategori: izinForm.jenis,
      status: null,
      catatan: izinForm.jenis,
    }))

    const { error } = await sb.from('leaves').insert(rowsToInsert)

    if (error) {
      setErrorMsg(error.message)
    } else {
      setStatusMsg('Pengajuan ijin berhasil tersimpan.')
      setIzinForm({
        jenis: 'Sakit',
        tanggal_mulai: '',
        tanggal_selesai: '',
      })
      await refreshMonthOptions(emp)
    }
  }

  // --- HANDLER DOWNLOAD PDF SLIP GAJI ---
  async function handleDownloadSlipGajiPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }
    if (!isSlipGajiWindowOpen) {
      setErrorMsg('Slip Gaji hanya dibuka mulai tanggal 20–31.')
      return
    }
    if (!selectedSlipMonth) {
      setErrorMsg('Pilih bulan slip gaji terlebih dahulu.')
      return
    }

    setDownloadingSlipPdf(true)
    try {
      const idCandidates = Array.from(
        new Set([emp.id, emp.auth_user_id].filter(Boolean))
      )

      const prevMonthYm = getPreviousMonthYm(selectedSlipMonth)
      const [pYear, pMonth] = prevMonthYm.split('-')
      const pLastDay = new Date(Number(pYear), Number(pMonth), 0).getDate()
      const prevStartDate = `${prevMonthYm}-01`
      const prevEndDate = `${prevMonthYm}-${String(pLastDay).padStart(2, '0')}`

      const [
        { data: attData, error: attErr },
        { data: lvData, error: lvErr },
        { data: lvReqData },
        { data: setData },
        { data: outScheduleData },
        { data: holidayData },
        { data: salaryData, error: salaryErr },
        { data: loanData, error: loanErr },
        { data: bpjsKes, error: bpjsKesErr },
        { data: bpjsTk, error: bpjsTkErr },
      ] = await Promise.all([
        sb
          .from('attendance')
          .select('*')
          .in('employee_id', idCandidates)
          .gte('tanggal', prevStartDate)
          .lte('tanggal', prevEndDate)
          .order('tanggal', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
        sb
          .from('out_schedules')
          .select('start_date, end_date, out_from')
          .order('start_date', { ascending: true }),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
        sb
          .from('employee_salaries')
          .select(
            'gaji_pokok, tunjangan_jabatan, tunjangan_hadir, makan_transport, insentif_kinerja, pph_21'
          )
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
        sb
          .from('employee_bpjs_kesehatan')
          .select('no_bpjs_kesehatan, premi')
          .eq('employee_id', emp.id)
          .maybeSingle(),
        sb
          .from('employee_bpjs_tk')
          .select(
            'no_bpjs_tk, bpjs_jkk, bpjs_kematian, subsidi_bpjs_tk, potongan_bpjs_tk, subsidi_bpjs_pensiun, potongan_bpjs_pensiun'
          )
          .eq('employee_id', emp.id)
          .maybeSingle(),
      ])

      if (attErr || lvErr) {
        setErrorMsg(
          attErr?.message || lvErr?.message || 'Gagal mengambil data potongan absensi.'
        )
        return
      }
      if (salaryErr || loanErr || bpjsKesErr || bpjsTkErr) {
        setErrorMsg(
          salaryErr?.message ||
            loanErr?.message ||
            bpjsKesErr?.message ||
            bpjsTkErr?.message ||
            'Gagal membaca data gaji / pinjaman / BPJS.'
        )
        return
      }

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const leaves = [...(lvData || []), ...(lvReqData || [])]

      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        const accState = getLeaveApprovalState(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (!leaveByDate.has(dt)) {
            leaveByDate.set(dt, {
              ...l,
              _date: dt,
              _kategori: cat,
              _accState: accState,
            })
          }
        }
      }

      const existingSlipDates = new Set(
        (attData || []).map((r) => toIsoDateOnly(r.tanggal))
      )
      const slipRows = [...(attData || [])]
      for (const [dt, lvEntry] of leaveByDate.entries()) {
        if (
          dt >= prevStartDate &&
          dt <= prevEndDate &&
          !existingSlipDates.has(dt)
        ) {
          existingSlipDates.add(dt)
          slipRows.push({
            id: `leave-slip-${dt}`,
            tanggal: dt,
            masuk_at: null,
            pulang_at: null,
            late_minutes: 0,
            status: '',
            approval_status: '',
            early_out_status: '',
            early_out_approval: '',
            no_in_status: '',
            no_in_approval: '',
            no_out_status: '',
            no_out_approval: '',
            field_in_approval: '',
            field_out_approval: '',
            _leaveEntry: lvEntry,
          })
        }
      }

      let potonganAbsensi = 0
      for (const r of slipRows) {
        const tgl = toIsoDateOnly(r.tanggal)
        const izinHariIni = r._leaveEntry || leaveByDate.get(tgl)
        const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
        const isSakit = jenisIzin === 'sakit'
        const isPerjadin =
          jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
        const isCuti = jenisIzin === 'cuti'
        const isTidakMasukIzin = jenisIzin === 'tidak masuk'
        const adaIzin = isSakit || isPerjadin || isCuti
        const adaIjinSemua = adaIzin || isTidakMasukIzin
        const isApprovedLeave =
          adaIjinSemua &&
          (izinHariIni?._accState || getLeaveApprovalState(izinHariIni)) === 'ACC'

        const rawStatus = String(r.status || '').trim()
        const statusLower = rawStatus.toLowerCase()
        const approvalLower = String(r.approval_status || '').trim().toLowerCase()

        const isFieldIn =
          !adaIzin &&
          !isTidakMasukIzin &&
          (statusLower === 'lapangan' ||
            statusLower === 'lapangan acc' ||
            Boolean(r.is_field_in) ||
            Boolean(r.field_in))
        const fieldInApprovalLower = String(
          r.field_in_approval || approvalLower || ''
        )
          .trim()
          .toLowerCase()
        const isApprovedFieldIn =
          isFieldIn &&
          (fieldInApprovalLower === 'disetujui' || statusLower === 'lapangan acc')

        const earlyStatusLower = String(r.early_out_status || '')
          .trim()
          .toLowerCase()
        const earlyApprovalLower = String(r.early_out_approval || '')
          .trim()
          .toLowerCase()

        const isFieldOut =
          !adaIzin &&
          !isTidakMasukIzin &&
          (earlyStatusLower === 'lapangan' ||
            earlyStatusLower === 'lapangan acc' ||
            Boolean(r.is_field_out) ||
            Boolean(r.field_out))
        const fieldOutApprovalLower = String(
          r.field_out_approval || earlyApprovalLower || ''
        )
          .trim()
          .toLowerCase()
        const isApprovedFieldOut =
          isFieldOut &&
          (fieldOutApprovalLower === 'disetujui' ||
            earlyStatusLower === 'lapangan acc')

        const isLateRecord =
          !isFieldIn &&
          ((r.late_minutes || 0) > 0 ||
            statusLower === 'terlambat' ||
            statusLower === 'terlambat acc')
        const isApprovedLate =
          isLateRecord &&
          (approvalLower === 'disetujui' || statusLower === 'terlambat acc')

        let jamPulangDetik = null
        if (r.pulang_at) {
          const partsWib = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          })
            .format(new Date(r.pulang_at))
            .split(':')
          jamPulangDetik =
            Number(partsWib[0]) * 3600 +
            Number(partsWib[1]) * 60 +
            Number(partsWib[2] || 0)
        }

        const rowOutFromSec = resolveOutFromSecForDate(
          tgl,
          outFromSec,
          outScheduleData || []
        )

        const isEarlyOutRecord =
          !adaIzin &&
          !isTidakMasukIzin &&
          !isFieldOut &&
          ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
            earlyStatusLower === 'pulang cepat' ||
            earlyStatusLower === 'pulang cepat acc')
        const isApprovedEarlyOut =
          isEarlyOutRecord &&
          (earlyApprovalLower === 'disetujui' ||
            earlyStatusLower === 'pulang cepat acc')

        const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
        const tidakAbsenSore =
          Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
        const tidakMasuk = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

        const noInApprovalLower = String(r.no_in_approval || '').trim().toLowerCase()
        const noOutApprovalLower = String(r.no_out_approval || '').trim().toLowerCase()

        if (isLateRecord && !isApprovedLate) potonganAbsensi += 10000
        if (isEarlyOutRecord && !isApprovedEarlyOut) potonganAbsensi += 10000
        if (adaIjinSemua) {
          if (!isApprovedLeave) potonganAbsensi += ALFA_PENALTY_RP
        } else if (tidakMasuk) {
          potonganAbsensi += ALFA_PENALTY_RP
        }
        if (tidakAbsenPagi && noInApprovalLower !== 'disetujui') potonganAbsensi += 5000
        if (tidakAbsenSore && noOutApprovalLower !== 'disetujui') potonganAbsensi += 5000
        if (isFieldIn && !isApprovedFieldIn) potonganAbsensi += 5000
        if (isFieldOut && !isApprovedFieldOut) potonganAbsensi += 5000
      }

      const holidayMapSlip = buildHolidayMapForPdf(
        holidayData || holidays,
        selectedBranch?.id || ''
      )
      const alfaDatesSlip = collectAutoAlfaDates({
        emp,
        startDate: prevStartDate,
        endDate: prevEndDate,
        todayWibIso: toWibIsoDate(),
        holidayMap: holidayMapSlip,
        coveredDatesSet: existingSlipDates,
      })
      potonganAbsensi += alfaDatesSlip.length * ALFA_PENALTY_RP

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
      if (insentifKinerja > 0) {
        grossItems.push(['Insentif Kinerja', insentifKinerja])
      }
      const totalGross =
        gajiPokok +
        tunjanganJabatan +
        tunjanganHadir +
        makanTransport +
        (insentifKinerja > 0 ? insentifKinerja : 0)

      const subBpjsPensiun = Number(bpjsTk?.subsidi_bpjs_pensiun ?? 0)
      const subBpjsKesehatan = Math.round(premiBpjsKes * 0.8)
      const subBpjsTk = Number(bpjsTk?.subsidi_bpjs_tk ?? 0)
      const subBpjsKematian = Number(bpjsTk?.bpjs_kematian ?? 0)
      const subBpjsJkk = Number(bpjsTk?.bpjs_jkk ?? 0)
      const totalSubsidi =
        subBpjsPensiun +
        subBpjsKesehatan +
        subBpjsTk +
        subBpjsKematian +
        subBpjsJkk

      const potBpjsPensiun = Number(bpjsTk?.potongan_bpjs_pensiun ?? 0)
      const potBpjsKesehatan = Math.round(premiBpjsKes * 0.2)
      const potBpjsTk = Number(bpjsTk?.potongan_bpjs_tk ?? 0)
      const saldoPinjamanKaryawan = Number(loanData?.saldo_pinjaman ?? 0)
      const pinjamanKaryawan = Number(loanData?.angsuran ?? 0)
      const pph21 = Number(salaryData?.pph_21 ?? 0)
      const totalPotonganNetto =
        potBpjsPensiun +
        potBpjsKesehatan +
        potBpjsTk +
        potonganAbsensi +
        pinjamanKaryawan +
        pph21

      const takeHomePay = totalGross - totalPotonganNetto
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
      doc.text(`Periode : ${formatNamaBulan(selectedSlipMonth)}`, pageW - margin, 25.5, {
        align: 'right',
      })

      doc.setDrawColor(14, 165, 233)
      doc.setLineWidth(1)
      doc.line(margin, 35, pageW - margin, 35)

      const infoTop = 40.5
      const infoH = 27
      doc.setFillColor(241, 245, 249)
      doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
      doc.setTextColor(30, 41, 59)
      doc.setFontSize(8.8)

      const leftLabelX = margin + 5
      const leftColonX = margin + 24
      const leftValX = margin + 27

      const rightLabelX = pageW / 2 + 2
      const rightColonX = pageW / 2 + 44
      const rightValX = pageW / 2 + 47

      const cabangSlip =
        selectedBranch?.nama ||
        emp.employee_branches?.[0]?.branches?.nama ||
        '-'
      const rekeningSlip = emp.no_rekening
        ? String(emp.no_rekening).toUpperCase().startsWith('BCA')
          ? String(emp.no_rekening)
          : `BCA - ${emp.no_rekening}`
        : 'BCA -'

      const noBpjsKes = bpjsKes?.no_bpjs_kesehatan || '-'
      const noBpjsTk = bpjsTk?.no_bpjs_tk || '-'

      const leftRows = [
        ['Nama', emp.nama || '-'],
        ['NIP', emp.nip || '-'],
        ['Jabatan', emp.jabatan || '-'],
        ['Cabang', cabangSlip],
      ]
      const rightRows = [
        ['No. Rekening', rekeningSlip],
        ['No. BPJS Kesehatan', noBpjsKes],
        ['No. BPJS Tenaga Kerja', noBpjsTk],
        ['Saldo Pinjaman Karyawan', fmtRp(saldoPinjamanKaryawan)],
      ]

      const infoRowStep = 5.6
      const firstRowY = infoTop + 6.2

      leftRows.forEach(([label, val], idx) => {
        const y = firstRowY + idx * infoRowStep
        doc.text(label, leftLabelX, y)
        doc.text(':', leftColonX, y)
        doc.text(String(val), leftValX, y)
      })

      rightRows.forEach(([label, val], idx) => {
        const y = firstRowY + idx * infoRowStep
        doc.text(label, rightLabelX, y)
        doc.text(':', rightColonX, y)
        doc.text(String(val), rightValX, y)
      })

      const gap = 4.5
      const colW = (pageW - margin * 2 - gap * 2) / 3
      const cardTop = 72.5
      const cardH = 59

      const drawCard = (x, title, items, totalVal, _lipRgb, headerBgRgb, totalBgRgb) => {
        const headerH = 10.5
        const r = 3
        const padX = 3.8
        const amountGap = 3.2
        const minLabelRoom = 19.5

        doc.setFillColor(248, 250, 252)
        doc.roundedRect(x, cardTop, colW, cardH, r, r, 'F')

        doc.setFillColor(headerBgRgb[0], headerBgRgb[1], headerBgRgb[2])
        doc.roundedRect(x, cardTop, colW, headerH, r, r, 'F')
        doc.rect(x, cardTop + headerH - r, colW, r, 'F')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.35)
        doc.roundedRect(x, cardTop, colW, cardH, r, r, 'S')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.3)
        doc.line(x, cardTop + headerH, x + colW, cardTop + headerH)

        doc.setTextColor(15, 23, 42)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.5)
        doc.text(title, x + colW / 2, cardTop + 6.9, { align: 'center' })

        let numFontSize = 7.0
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(numFontSize)
        let maxNumW = Math.max(
          ...items.map(([, numVal]) => doc.getTextWidth(fmtNum(numVal))),
          doc.getTextWidth(fmtNum(totalVal))
        )
        const rpW = doc.getTextWidth('Rp')
        const maxAllowedNumW = Math.max(
          10,
          colW - padX * 2 - minLabelRoom - amountGap - rpW
        )
        while (maxNumW > maxAllowedNumW && numFontSize > 6.1) {
          numFontSize -= 0.2
          doc.setFontSize(numFontSize)
          maxNumW = Math.max(
            ...items.map(([, numVal]) => doc.getTextWidth(fmtNum(numVal))),
            doc.getTextWidth(fmtNum(totalVal))
          )
        }
        const effectiveNumW = Math.min(maxNumW, maxAllowedNumW)
        const rpColX = Math.max(
          x + padX + minLabelRoom,
          x + colW - padX - effectiveNumW - amountGap - rpW
        )

        let y = cardTop + 15.2
        const rowStep = 4.55
        for (const [label, numVal] of items) {
          doc.setFont('helvetica', 'normal')
          const maxLabelW = rpColX - (x + padX) - 1.5
          let labelSize = 7.0
          doc.setFontSize(labelSize)
          while (doc.getTextWidth(label) > maxLabelW && labelSize > 5.8) {
            labelSize -= 0.2
            doc.setFontSize(labelSize)
          }

          doc.setTextColor(51, 65, 85)
          doc.text(label, x + padX, y)

          doc.setFont('helvetica', 'normal')
          doc.setFontSize(numFontSize)
          doc.setTextColor(15, 23, 42)
          doc.text('Rp', rpColX, y)
          doc.text(fmtNum(numVal), x + colW - padX, y, { align: 'right' })
          y += rowStep
        }

        const totalBarY = cardTop + cardH - 10.5
        doc.setFillColor(totalBgRgb[0], totalBgRgb[1], totalBgRgb[2])
        doc.roundedRect(x + 2, totalBarY, colW - 4, 8.5, 2, 2, 'F')

        const totalFontSize = Math.min(7.8, numFontSize + 0.6)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(totalFontSize)
        doc.setTextColor(15, 23, 42)
        doc.text('Total', x + padX, totalBarY + 5.7)
        doc.text('Rp', rpColX, totalBarY + 5.7)
        doc.text(fmtNum(totalVal), x + colW - padX, totalBarY + 5.7, { align: 'right' })
      }

      drawCard(
        margin,
        'PENGHASILAN GROSS',
        grossItems,
        totalGross,
        [2, 132, 199],
        [186, 230, 253],
        [224, 242, 254]
      )

      drawCard(
        margin + colW + gap,
        'SUBSIDI PERUSAHAAN',
        [
          ['BPJS Pensiun', subBpjsPensiun],
          ['BPJS Kesehatan', subBpjsKesehatan],
          ['BPJS Tenaga Kerja', subBpjsTk],
          ['BPJS Kematian', subBpjsKematian],
          ['BPJS JKK', subBpjsJkk],
        ],
        totalSubsidi,
        [30, 64, 175],
        [191, 219, 254],
        [219, 234, 254]
      )

      drawCard(
        margin + (colW + gap) * 2,
        'POTONGAN NETTO',
        [
          ['BPJS Pensiun', potBpjsPensiun],
          ['BPJS Kesehatan', potBpjsKesehatan],
          ['BPJS Tenaga Kerja', potBpjsTk],
          ['Potongan Absensi', potonganAbsensi],
          ['Pinjaman Karyawan', pinjamanKaryawan],
          ['PPh 21', pph21],
        ],
        totalPotonganNetto,
        [15, 23, 42],
        [203, 213, 225],
        [226, 232, 240]
      )

      const bannerY = cardTop + cardH + 5.5
      const bannerW = pageW - margin * 2
      const bannerH = 20
      const bannerPng = buildTakeHomePayBannerPng(
        bannerW,
        bannerH,
        fmtRp(takeHomePay),
        terbilangRupiah(takeHomePay)
      )

      if (bannerPng) {
        doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)
      } else {
        doc.setFillColor(2, 132, 199)
        doc.roundedRect(margin, bannerY, bannerW, bannerH, 4, 4, 'F')
        doc.setTextColor(255, 255, 255)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.5)
        doc.text('TAKE HOME PAY', pageW / 2, bannerY + 6.5, { align: 'center' })
        doc.setFontSize(13.5)
        doc.text(fmtRp(takeHomePay), pageW / 2, bannerY + 14.5, { align: 'center' })
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(7.5)
        doc.text(terbilangRupiah(takeHomePay), pageW / 2, bannerY + 21, {
          align: 'center',
        })
      }

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.8)
      doc.setTextColor(100, 116, 139)
      doc.text(
        'Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.',
        pageW / 2,
        bannerY + bannerH + 7.5,
        { align: 'center', maxWidth: pageW - margin * 2 }
      )

      const safeName = String(emp.nama || 'pegawai')
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      doc.save(`Slip_Gaji_${safeName}_${selectedSlipMonth}.pdf`)
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF slip gaji.')
    } finally {
      setDownloadingSlipPdf(false)
    }
  }

  // --- HANDLER DOWNLOAD PDF SLIP THR (TANPA POP-UP & TERKUNCI H-20 LEBARAN) ---
  async function handleDownloadSlipThrPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }
    if (!thrWindowInfo.isOpen) {
      setErrorMsg(`Slip THR dikunci: ${thrWindowInfo.reason}.`)
      return
    }

    const tahunThr = thrWindowInfo.year

    setDownloadingThrPdf(true)
    try {
      const { data: salaryData, error: salaryErr } = await sb
        .from('employee_salaries')
        .select('thr, pph_21_thr')
        .eq('employee_id', emp.id)
        .maybeSingle()

      if (salaryErr) {
        setErrorMsg(
          'Gagal membaca data THR. Pastikan kolom thr sudah tersedia di database.'
        )
        return
      }

      const nominalThr = Number(salaryData?.thr ?? 0)
      const pph21Thr = Number(salaryData?.pph_21_thr ?? 0)
      const totalDiterima = Math.max(0, nominalThr - pph21Thr)

      const fmtNum = (v) => Number(v || 0).toLocaleString('id-ID')
      const fmtRp = (v) => `Rp ${fmtNum(v)}`

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()
      const margin = 14

      doc.setFillColor(217, 119, 6)
      doc.circle(margin + 9, 22, 9, 'F')
      doc.setFillColor(255, 255, 255)
      doc.rect(margin + 5.5, 18.5, 7, 7, 'F')

      doc.setTextColor(15, 23, 42)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(12.5)
      doc.text('PT BPR BALUNG', margin + 23, 19.5)
      doc.text('ARTHA GUNA', margin + 23, 25.5)

      doc.setFontSize(15)
      doc.text('SLIP THR', pageW - margin, 19.5, { align: 'right' })
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(9.5)
      doc.setTextColor(100, 116, 139)
      doc.text(`Tahun : ${tahunThr}`, pageW - margin, 25.5, { align: 'right' })

      doc.setDrawColor(217, 119, 6)
      doc.setLineWidth(1)
      doc.line(margin, 35, pageW - margin, 35)

      const infoTop = 40.5
      const infoH = 27
      doc.setFillColor(255, 251, 235)
      doc.roundedRect(margin, infoTop, pageW - margin * 2, infoH, 3, 3, 'F')
      doc.setTextColor(30, 41, 59)
      doc.setFontSize(8.8)

      const cabangSlip =
        selectedBranch?.nama ||
        emp.employee_branches?.[0]?.branches?.nama ||
        '-'
      const rekeningSlip = emp.no_rekening
        ? String(emp.no_rekening).toUpperCase().startsWith('BCA')
          ? String(emp.no_rekening)
          : `BCA - ${emp.no_rekening}`
        : 'BCA -'

      const leftRows = [
        ['Nama', emp.nama || '-'],
        ['NIP', emp.nip || '-'],
        ['Jabatan', emp.jabatan || '-'],
        ['Cabang', cabangSlip],
      ]
      const rightRows = [
        ['No. Rekening', rekeningSlip],
        ['Jenis Pembayaran', 'Tunjangan Hari Raya'],
        ['Periode', `Tahun ${tahunThr}`],
      ]

      leftRows.forEach(([label, val], idx) => {
        const y = infoTop + 6.2 + idx * 5.6
        doc.text(label, margin + 5, y)
        doc.text(':', margin + 24, y)
        doc.text(String(val), margin + 27, y)
      })
      rightRows.forEach(([label, val], idx) => {
        const y = infoTop + 6.2 + idx * 5.6
        doc.text(label, pageW / 2 + 2, y)
        doc.text(':', pageW / 2 + 34, y)
        doc.text(String(val), pageW / 2 + 37, y)
      })

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 74,
        theme: 'grid',
        styles: {
          fontSize: 9,
          cellPadding: 3,
          lineColor: [229, 231, 235],
          textColor: [30, 41, 59],
        },
        headStyles: {
          fillColor: [254, 243, 199],
          textColor: [146, 64, 14],
          fontStyle: 'bold',
        },
        head: [['Komponen', { content: 'Nominal', colSpan: 2, styles: { halign: 'right' } }]],
        body: [
          ['Tunjangan Hari Raya (THR)', 'Rp', fmtNum(nominalThr)],
          ...(pph21Thr > 0
            ? [['Potongan PPh 21 THR', 'Rp', `(${fmtNum(pph21Thr)})`]]
            : []),
        ],
        columnStyles: {
          1: { halign: 'left', cellWidth: 10 },
          2: { halign: 'right' },
        },
      })

      const bannerY = (doc.lastAutoTable?.finalY || 100) + 8
      const bannerW = pageW - margin * 2
      const bannerH = 20
      const bannerPng = buildTakeHomePayBannerPng(
        bannerW,
        bannerH,
        fmtRp(totalDiterima),
        terbilangRupiah(totalDiterima),
        'TOTAL THR DITERIMA',
        ['#b45309', '#d97706', '#f59e0b']
      )

      if (bannerPng) {
        doc.addImage(bannerPng, 'PNG', margin, bannerY, bannerW, bannerH)
      }

      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7.8)
      doc.setTextColor(100, 116, 139)
      doc.text(
        'Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.',
        pageW / 2,
        bannerY + bannerH + 7.5,
        { align: 'center', maxWidth: pageW - margin * 2 }
      )

      const safeName = String(emp.nama || 'pegawai')
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      doc.save(`Slip_THR_${safeName}_${tahunThr}.pdf`)
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF slip THR.')
    } finally {
      setDownloadingThrPdf(false)
    }
  }

  // --- HANDLER DOWNLOAD PDF REKAP BULANAN (YTD JAN S/D BULAN TERPILIH, TANPA POTONGAN) ---
  async function handleDownloadRekapBulananYtdPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }
    if (!selectedMonth) {
      setErrorMsg('Pilih bulan terlebih dahulu.')
      return
    }

    setDownloadingYtdPdf(true)
    try {
      const idCandidates = Array.from(
        new Set([emp.id, emp.auth_user_id].filter(Boolean))
      )
      const [yearStr, endMonthStr] = selectedMonth.split('-')
      const endMonthNum = Number(endMonthStr)
      const lastDayEnd = new Date(Number(yearStr), endMonthNum, 0).getDate()
      const startDateYtd = `${yearStr}-01-01`
      const endDateYtd = `${yearStr}-${endMonthStr}-${String(lastDayEnd).padStart(2, '0')}`
      const todayWibIso = toWibIsoDate()

      const [
        { data: attData, error: attErr },
        { data: lvData, error: lvErr },
        { data: lvReqData },
        { data: setData },
        { data: outScheduleData },
        { data: holidayData },
      ] = await Promise.all([
        sb
          .from('attendance')
          .select('*')
          .in('employee_id', idCandidates)
          .gte('tanggal', startDateYtd)
          .lte('tanggal', endDateYtd)
          .order('tanggal', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
        sb
          .from('out_schedules')
          .select('start_date, end_date, out_from')
          .order('start_date', { ascending: true }),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
      ])

      if (attErr || lvErr) {
        setErrorMsg(
          attErr?.message || lvErr?.message || 'Gagal mengambil data rekap bulanan.'
        )
        return
      }

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const holidayMap = buildHolidayMapForPdf(
        holidayData || holidays,
        selectedBranch?.id || ''
      )
      const leaves = [...(lvData || []), ...(lvReqData || [])]

      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        const accState = getLeaveApprovalState(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (dt >= startDateYtd && dt <= endDateYtd && !leaveByDate.has(dt)) {
            leaveByDate.set(dt, {
              ...l,
              _date: dt,
              _kategori: cat,
              _accState: accState,
            })
          }
        }
      }

      const totals = {
        warning: 0,
        terlambat: 0,
        pulangCepat: 0,
        alfa: 0,
        sakit: 0,
        ijinPerjadin: 0,
        cuti: 0,
        lupaPagi: 0,
        lupaSore: 0,
        lapanganPagi: 0,
        lapanganSore: 0,
      }

      const bodyRows = []

      for (let m = 1; m <= endMonthNum; m++) {
        const mStr = String(m).padStart(2, '0')
        const ym = `${yearStr}-${mStr}`
        const lastDay = new Date(Number(yearStr), m, 0).getDate()
        const mStart = `${ym}-01`
        const mEnd = `${ym}-${String(lastDay).padStart(2, '0')}`

        const attInMonth = (attData || []).filter((r) =>
          toIsoDateOnly(r.tanggal).startsWith(ym)
        )
        const coveredDates = new Set(attInMonth.map((r) => toIsoDateOnly(r.tanggal)))

        const monthRows = [...attInMonth]
        for (const [dt, lvEntry] of leaveByDate.entries()) {
          if (dt.startsWith(ym) && !coveredDates.has(dt)) {
            coveredDates.add(dt)
            monthRows.push({
              tanggal: dt,
              masuk_at: null,
              pulang_at: null,
              late_minutes: 0,
              status: '',
              early_out_status: '',
              _leaveEntry: lvEntry,
            })
          }
        }

        const autoAlfaDates = collectAutoAlfaDates({
          emp,
          startDate: mStart,
          endDate: mEnd,
          todayWibIso,
          holidayMap,
          coveredDatesSet: coveredDates,
        })

        let warning = 0
        let terlambat = 0
        let pulangCepat = 0
        let alfa = autoAlfaDates.length
        let sakit = 0
        let ijinPerjadin = 0
        let cuti = 0
        let lupaPagi = 0
        let lupaSore = 0
        let lapanganPagi = 0
        let lapanganSore = 0

        for (const r of monthRows) {
          const tgl = toIsoDateOnly(r.tanggal)
          const izinHariIni = r._leaveEntry || leaveByDate.get(tgl)
          const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
          const isSakit = jenisIzin === 'sakit'
          const isPerjadin =
            jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
          const isCuti = jenisIzin === 'cuti'
          const isTidakMasukIzin = jenisIzin === 'tidak masuk'
          const adaIzin = isSakit || isPerjadin || isCuti

          const statusLower = String(r.status || '').trim().toLowerCase()
          const earlyStatusLower = String(r.early_out_status || '')
            .trim()
            .toLowerCase()

          const isFieldIn =
            !adaIzin &&
            !isTidakMasukIzin &&
            (statusLower === 'lapangan' ||
              statusLower === 'lapangan acc' ||
              Boolean(r.is_field_in) ||
              Boolean(r.field_in))
          const isFieldOut =
            !adaIzin &&
            !isTidakMasukIzin &&
            (earlyStatusLower === 'lapangan' ||
              earlyStatusLower === 'lapangan acc' ||
              Boolean(r.is_field_out) ||
              Boolean(r.field_out))

          const isWarning = !isFieldIn && statusLower === 'warning'
          const isTerlambat =
            !isFieldIn &&
            !isWarning &&
            ((r.late_minutes || 0) > 0 ||
              statusLower === 'terlambat' ||
              statusLower === 'terlambat acc')

          let jamPulangDetik = null
          if (r.pulang_at) {
            const partsWib = new Intl.DateTimeFormat('en-GB', {
              timeZone: 'Asia/Jakarta',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
            })
              .format(new Date(r.pulang_at))
              .split(':')
            jamPulangDetik =
              Number(partsWib[0]) * 3600 +
              Number(partsWib[1]) * 60 +
              Number(partsWib[2] || 0)
          }
          const rowOutFromSec = resolveOutFromSecForDate(
            tgl,
            outFromSec,
            outScheduleData || []
          )
          const isEarlyOut =
            !adaIzin &&
            !isTidakMasukIzin &&
            !isFieldOut &&
            ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
              earlyStatusLower === 'pulang cepat' ||
              earlyStatusLower === 'pulang cepat acc')

          const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
          const tidakAbsenSore =
            Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
          const isAlfaRow = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

          if (isSakit) sakit += 1
          if (isPerjadin) ijinPerjadin += 1
          if (isCuti) cuti += 1
          if (isAlfaRow) alfa += 1
          if (isWarning) warning += 1
          if (isTerlambat) terlambat += 1
          if (isEarlyOut) pulangCepat += 1
          if (tidakAbsenPagi) lupaPagi += 1
          if (tidakAbsenSore) lupaSore += 1
          if (isFieldIn) lapanganPagi += 1
          if (isFieldOut) lapanganSore += 1
        }

        totals.warning += warning
        totals.terlambat += terlambat
        totals.pulangCepat += pulangCepat
        totals.alfa += alfa
        totals.sakit += sakit
        totals.ijinPerjadin += ijinPerjadin
        totals.cuti += cuti
        totals.lupaPagi += lupaPagi
        totals.lupaSore += lupaSore
        totals.lapanganPagi += lapanganPagi
        totals.lapanganSore += lapanganSore

        const fmtCell = (n) => (n > 0 ? String(n) : '')
        bodyRows.push([
          formatNamaBulanOnly(ym),
          fmtCell(warning),
          fmtCell(terlambat),
          fmtCell(pulangCepat),
          fmtCell(alfa),
          fmtCell(sakit),
          fmtCell(ijinPerjadin),
          fmtCell(cuti),
          fmtCell(lupaPagi),
          fmtCell(lupaSore),
          fmtCell(lapanganPagi),
          fmtCell(lapanganSore),
        ])
      }

      bodyRows.push([
        'TOTAL YTD',
        String(totals.warning),
        String(totals.terlambat),
        String(totals.pulangCepat),
        String(totals.alfa),
        String(totals.sakit),
        String(totals.ijinPerjadin),
        String(totals.cuti),
        String(totals.lupaPagi),
        String(totals.lupaSore),
        String(totals.lapanganPagi),
        String(totals.lapanganSore),
      ])

      const rangeText =
        endMonthNum === 1
          ? `Januari ${yearStr}`
          : `Januari – ${formatNamaBulan(selectedMonth)} (YTD)`

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      doc.setFontSize(12.5)
      doc.setFont('helvetica', 'bold')
      doc.text('REKAP BULANAN ABSENSI KARYAWAN (YTD)', 14, 12)

      doc.setFontSize(9.5)
      doc.setFont('helvetica', 'normal')
      doc.text('Nama', 14, 18)
      doc.text(':', 34, 18)
      doc.text(String(emp.nama || '-'), 37, 18)

      doc.text('NIP', 14, 22.5)
      doc.text(':', 34, 22.5)
      doc.text(String(emp.nip || '-'), 37, 22.5)

      doc.text('Cabang', 14, 27)
      doc.text(':', 34, 27)
      doc.text(String(selectedBranch?.nama || '-'), 37, 27)

      doc.text('Periode', 145, 18)
      doc.text(':', 165, 18)
      doc.text(rangeText, 168, 18)

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 34,
        theme: 'grid',
        styles: {
          fontSize: 8.5,
          cellPadding: 2.2,
          lineColor: [203, 213, 225],
          lineWidth: 0.15,
          textColor: [30, 41, 59],
          halign: 'center',
        },
        headStyles: {
          fillColor: [224, 242, 254],
          textColor: [12, 74, 110],
          fontStyle: 'bold',
          valign: 'middle',
        },
        head: [
          [
            { content: 'Bulan', rowSpan: 2 },
            { content: 'Warning*', rowSpan: 2 },
            { content: 'Terlambat*', rowSpan: 2 },
            { content: 'Pulang Cepat', rowSpan: 2 },
            { content: 'Alfa / Tdk Masuk', rowSpan: 2 },
            { content: 'Sakit', rowSpan: 2 },
            { content: 'Ijin / Perjadin', rowSpan: 2 },
            { content: 'Cuti', rowSpan: 2 },
            { content: 'Lupa Absen', colSpan: 2 },
            { content: 'Lapangan', colSpan: 2 },
          ],
          ['Pagi', 'Sore', 'Pagi', 'Sore'],
        ],
        body: bodyRows,
        columnStyles: {
          0: { halign: 'left', cellWidth: 34 },
        },
        didParseCell(data) {
          if (data.section === 'body' && data.row.index === bodyRows.length - 1) {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.fillColor = [241, 245, 249]
          }
        },
      })

      const finalY = (doc.lastAutoTable?.finalY || 100) + 6
      doc.setFontSize(7.5)
      doc.setTextColor(100, 116, 139)
      doc.text(
        '*Catatan: Seluruh frekuensi kejadian digabung (ACC / Tolak / Pending). Warning dipisah dari Terlambat.',
        14,
        finalY
      )

      const safeName = String(emp.nama || 'pegawai')
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      doc.save(`Rekap_YTD_${safeName}_${selectedMonth}.pdf`)
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF rekap bulanan (YTD).')
    } finally {
      setDownloadingYtdPdf(false)
    }
  }

  // --- HANDLER DOWNLOAD PDF REKAP HARIAN ---
  async function handleDownloadRekapPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }
    if (!selectedMonth) {
      setErrorMsg('Pilih bulan terlebih dahulu.')
      return
    }

    setDownloadingPdf(true)
    try {
      const idCandidates = Array.from(
        new Set([emp.id, emp.auth_user_id].filter(Boolean))
      )
      const [yearStr, monthStr] = selectedMonth.split('-')
      const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate()
      const startDate = `${selectedMonth}-01`
      const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`

      const [
        { data: attData, error: attErr },
        { data: lvData, error: lvErr },
        { data: lvReqData },
        { data: setData },
        { data: outScheduleData },
        { data: holidayData },
      ] = await Promise.all([
        sb
          .from('attendance')
          .select('*, branches(nama)')
          .in('employee_id', idCandidates)
          .gte('tanggal', startDate)
          .lte('tanggal', endDate)
          .order('tanggal', { ascending: true })
          .order('masuk_at', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
        sb
          .from('out_schedules')
          .select('start_date, end_date, out_from')
          .order('start_date', { ascending: true }),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
      ])

      if (attErr || lvErr) {
        setErrorMsg(
          attErr?.message || lvErr?.message || 'Gagal mengambil data rekap harian.'
        )
        return
      }

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const leaves = [...(lvData || []), ...(lvReqData || [])]

      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        const accState = getLeaveApprovalState(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (!leaveByDate.has(dt)) {
            leaveByDate.set(dt, {
              ...l,
              _date: dt,
              _kategori: cat,
              _accState: accState,
            })
          }
        }
      }

      const existingDates = new Set(
        (attData || []).map((r) => toIsoDateOnly(r.tanggal))
      )
      const defaultBranchName = selectedBranch?.nama || '-'

      const syntheticLeaveRows = []
      for (const [dt] of leaveByDate.entries()) {
        if (dt.startsWith(selectedMonth) && !existingDates.has(dt)) {
          existingDates.add(dt)
          syntheticLeaveRows.push({
            id: `leave-${dt}`,
            tanggal: dt,
            masuk_at: null,
            pulang_at: null,
            late_minutes: 0,
            status: '',
            approval_status: '',
            early_out_status: '',
            early_out_approval: '',
            no_in_status: '',
            no_in_approval: '',
            no_out_status: '',
            no_out_approval: '',
            field_in_approval: '',
            field_out_approval: '',
            branches: { nama: defaultBranchName },
          })
        }
      }

      const holidayMap = buildHolidayMapForPdf(
        holidayData || holidays,
        selectedBranch?.id || ''
      )
      const alfaDatesPdf = collectAutoAlfaDates({
        emp,
        startDate,
        endDate,
        todayWibIso: toWibIsoDate(),
        holidayMap,
        coveredDatesSet: existingDates,
      })

      const syntheticAlfaRows = alfaDatesPdf.map((dt) => {
        existingDates.add(dt)
        return {
          id: `alfa-${dt}`,
          tanggal: dt,
          masuk_at: null,
          pulang_at: null,
          late_minutes: 0,
          status: 'Alfa',
          approval_status: '',
          early_out_status: '',
          early_out_approval: '',
          no_in_status: '',
          no_in_approval: '',
          no_out_status: '',
          no_out_approval: '',
          field_in_approval: '',
          field_out_approval: '',
          branches: { nama: defaultBranchName },
          _isAlfaGap: true,
        }
      })

      const merged = [
        ...(attData || []),
        ...syntheticLeaveRows,
        ...syntheticAlfaRows,
      ].sort((a, b) => {
        const tglA = toIsoDateOnly(a.tanggal)
        const tglB = toIsoDateOnly(b.tanggal)
        if (tglA !== tglB) return tglA.localeCompare(tglB)
        return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
      })

      const datesWithRows = new Set(merged.map((r) => toIsoDateOnly(r.tanggal)))

      const displayItems = merged.map((r) => ({ type: 'row', row: r }))
      for (let d = 1; d <= lastDay; d++) {
        const isoDate = `${yearStr}-${monthStr}-${String(d).padStart(2, '0')}`
        if (datesWithRows.has(isoDate)) continue
        const cat = getPdfDayCategory(isoDate, holidayMap)
        if (cat.type === 'weekend' || cat.type === 'holiday') {
          displayItems.push({
            type: 'marker',
            isoDate,
            kind: cat.kind,
            label: `${formatTanggalSlash(isoDate)} — ${cat.label}`,
          })
        }
      }
      displayItems.sort((a, b) => {
        const da = a.type === 'marker' ? a.isoDate : toIsoDateOnly(a.row.tanggal)
        const db = b.type === 'marker' ? b.isoDate : toIsoDateOnly(b.row.tanggal)
        return da.localeCompare(db)
      })

      if (displayItems.length === 0) {
        setErrorMsg(
          `Tidak ada data absensi pada bulan ${formatNamaBulan(selectedMonth)}.`
        )
        return
      }

      let totalSakit = 0
      let totalPerjadin = 0
      let totalIjinTidakMasuk = 0
      let totalCuti = 0
      let totalCutiTerpakai = 0
      let totalPotTerlambat = 0
      let totalPotPulangCepat = 0
      let totalPotTidakMasuk = 0
      let totalPotTidakAbsenPagi = 0
      let totalPotTidakAbsenSore = 0
      let totalPotLapanganPagi = 0
      let totalPotLapanganSore = 0

      const markerRowMeta = new Map()

      const bodyRows = displayItems.map((item, idx) => {
        if (item.type === 'marker') {
          markerRowMeta.set(idx, item.kind)
          return [
            {
              content: item.label,
              colSpan: 17,
              styles: { halign: 'center', fontStyle: 'bold' },
            },
          ]
        }

        const r = item.row
        const tgl = toIsoDateOnly(r.tanggal)

        if (r._isAlfaGap) {
          totalIjinTidakMasuk += 1
          totalPotTidakMasuk += ALFA_PENALTY_RP
          return [
            formatTanggalSlash(r.tanggal),
            r.branches?.nama || defaultBranchName,
            '-',
            'Alfa',
            '-',
            '',
            '',
            '',
            '1',
            '',
            '',
            '',
            ALFA_PENALTY_RP.toLocaleString('id-ID'),
            '',
            '',
            '',
            '',
          ]
        }

        const izinHariIni = leaveByDate.get(tgl)

        const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
        const isSakit = jenisIzin === 'sakit'
        const isPerjadin =
          jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
        const isCuti = jenisIzin === 'cuti'
        const isTidakMasukIzin = jenisIzin === 'tidak masuk'
        const adaIzin = isSakit || isPerjadin || isCuti
        const adaIjinSemua = adaIzin || isTidakMasukIzin
        const leaveAccState =
          izinHariIni?._accState || getLeaveApprovalState(izinHariIni)
        const isApprovedLeave = adaIjinSemua && leaveAccState === 'ACC'
        const isRejectedLeave = adaIjinSemua && leaveAccState === 'TOLAK'

        const rawStatus = String(r.status || '').trim()
        const statusLower = rawStatus.toLowerCase()
        const approvalLower = String(r.approval_status || '').trim().toLowerCase()

        const isFieldIn =
          !adaIzin &&
          !isTidakMasukIzin &&
          (statusLower === 'lapangan' ||
            statusLower === 'lapangan acc' ||
            Boolean(r.is_field_in) ||
            Boolean(r.field_in))
        const fieldInApprovalLower = String(
          r.field_in_approval || approvalLower || ''
        )
          .trim()
          .toLowerCase()
        const isApprovedFieldIn =
          isFieldIn &&
          (fieldInApprovalLower === 'disetujui' || statusLower === 'lapangan acc')

        const earlyStatusLower = String(r.early_out_status || '')
          .trim()
          .toLowerCase()
        const earlyApprovalLower = String(r.early_out_approval || '')
          .trim()
          .toLowerCase()

        const isFieldOut =
          !adaIzin &&
          !isTidakMasukIzin &&
          (earlyStatusLower === 'lapangan' ||
            earlyStatusLower === 'lapangan acc' ||
            Boolean(r.is_field_out) ||
            Boolean(r.field_out))
        const fieldOutApprovalLower = String(
          r.field_out_approval || earlyApprovalLower || ''
        )
          .trim()
          .toLowerCase()
        const isApprovedFieldOut =
          isFieldOut &&
          (fieldOutApprovalLower === 'disetujui' ||
            earlyStatusLower === 'lapangan acc')

        const isLateRecord =
          !isFieldIn &&
          ((r.late_minutes || 0) > 0 ||
            statusLower === 'terlambat' ||
            statusLower === 'terlambat acc')
        const isApprovedLate =
          isLateRecord &&
          (approvalLower === 'disetujui' || statusLower === 'terlambat acc')
        const isUnapprovedLate = isLateRecord && !isApprovedLate

        const isLupaAbsenPagi =
          !adaIzin &&
          !isTidakMasukIzin &&
          !r.masuk_at &&
          (Boolean(r.pulang_at) || statusLower === 'lupa absen')

        const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIzin
        const tidakAbsenSore =
          Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIzin
        const tidakMasuk = (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIzin

        const noInStatusLower = String(r.no_in_status || '').trim().toLowerCase()
        const noInApprovalLower = String(r.no_in_approval || '').trim().toLowerCase()
        const isNoInRecord =
          tidakAbsenPagi ||
          noInStatusLower === 'tidak absen pagi' ||
          noInStatusLower === 'tidak absen pagi acc'
        const isApprovedNoIn =
          isNoInRecord &&
          (noInApprovalLower === 'disetujui' ||
            noInStatusLower === 'tidak absen pagi acc')
        const isUnapprovedNoIn = tidakAbsenPagi && !isApprovedNoIn

        const noOutStatusLower = String(r.no_out_status || '').trim().toLowerCase()
        const noOutApprovalLower = String(r.no_out_approval || '').trim().toLowerCase()
        const isNoOutRecord =
          tidakAbsenSore ||
          noOutStatusLower === 'tidak absen sore' ||
          noOutStatusLower === 'tidak absen sore acc'
        const isApprovedNoOut =
          isNoOutRecord &&
          (noOutApprovalLower === 'disetujui' ||
            noOutStatusLower === 'tidak absen sore acc')
        const isUnapprovedNoOut = tidakAbsenSore && !isApprovedNoOut

        let statusMasuk = ''
        if (r.masuk_at) {
          if (isFieldIn) statusMasuk = isApprovedFieldIn ? 'Lapangan ACC' : 'Lapangan'
          else if (isApprovedLate) statusMasuk = 'Terlambat ACC'
          else if (isUnapprovedLate) statusMasuk = 'Terlambat'
          else if (statusLower === 'warning') statusMasuk = 'Warning'
        } else if (isLupaAbsenPagi) {
          statusMasuk = 'Lupa Absen'
        }

        let jamPulangDetik = null
        if (r.pulang_at) {
          const partsWib = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          })
            .format(new Date(r.pulang_at))
            .split(':')
          jamPulangDetik =
            Number(partsWib[0]) * 3600 +
            Number(partsWib[1]) * 60 +
            Number(partsWib[2] || 0)
        }

        const rowOutFromSec = resolveOutFromSecForDate(
          tgl,
          outFromSec,
          outScheduleData || []
        )

        const isEarlyOutRecord =
          !adaIzin &&
          !isTidakMasukIzin &&
          !isFieldOut &&
          ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
            earlyStatusLower === 'pulang cepat' ||
            earlyStatusLower === 'pulang cepat acc')
        const isApprovedEarlyOut =
          isEarlyOutRecord &&
          (earlyApprovalLower === 'disetujui' ||
            earlyStatusLower === 'pulang cepat acc')
        const isUnapprovedEarlyOut = isEarlyOutRecord && !isApprovedEarlyOut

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

        const potTerlambat = isUnapprovedLate ? 10000 : 0
        const potPulangCepat = isUnapprovedEarlyOut ? 10000 : 0
        const potTidakMasuk = adaIjinSemua
          ? isApprovedLeave
            ? 0
            : ALFA_PENALTY_RP
          : tidakMasuk
            ? ALFA_PENALTY_RP
            : 0
        const potTidakAbsenPagi = isUnapprovedNoIn ? 5000 : 0
        const potTidakAbsenSore = isUnapprovedNoOut ? 5000 : 0
        const potLapanganPagi = isFieldIn && !isApprovedFieldIn ? 5000 : 0
        const potLapanganSore = isFieldOut && !isApprovedFieldOut ? 5000 : 0

        if (isSakit) totalSakit += 1
        if (isPerjadin) totalPerjadin += 1
        if (isTidakMasukIzin) totalIjinTidakMasuk += 1
        if (isCuti) {
          totalCuti += 1
          if (!isRejectedLeave) totalCutiTerpakai += 1
        }
        totalPotTerlambat += potTerlambat
        totalPotPulangCepat += potPulangCepat
        totalPotTidakMasuk += potTidakMasuk
        totalPotTidakAbsenPagi += potTidakAbsenPagi
        totalPotTidakAbsenSore += potTidakAbsenSore
        totalPotLapanganPagi += potLapanganPagi
        totalPotLapanganSore += potLapanganSore

        return [
          formatTanggalSlash(r.tanggal),
          r.branches?.nama || defaultBranchName,
          formatJamWib(r.masuk_at),
          statusMasuk,
          formatJamWib(r.pulang_at),
          statusPulang,
          isSakit ? '1' : '',
          isPerjadin ? '1' : '',
          isTidakMasukIzin ? '1' : '',
          isCuti ? '1' : '',
          potTerlambat ? potTerlambat.toLocaleString('id-ID') : '',
          potPulangCepat ? potPulangCepat.toLocaleString('id-ID') : '',
          potTidakMasuk ? potTidakMasuk.toLocaleString('id-ID') : '',
          potTidakAbsenPagi ? potTidakAbsenPagi.toLocaleString('id-ID') : '',
          potTidakAbsenSore ? potTidakAbsenSore.toLocaleString('id-ID') : '',
          potLapanganPagi ? potLapanganPagi.toLocaleString('id-ID') : '',
          potLapanganSore ? potLapanganSore.toLocaleString('id-ID') : '',
        ]
      })

      const totalKeseluruhanPotongan =
        totalPotTerlambat +
        totalPotPulangCepat +
        totalPotTidakMasuk +
        totalPotTidakAbsenPagi +
        totalPotTidakAbsenSore +
        totalPotLapanganPagi +
        totalPotLapanganSore

      const baseSisaCuti = Number(emp.sisa_cuti)
      const sisaCutiPdf = Number.isNaN(baseSisaCuti)
        ? '-'
        : String(Math.max(0, baseSisaCuti - totalCutiTerpakai))

      const cabangHeader =
        selectedBranch?.nama ||
        merged.find((r) => r.branches?.nama)?.branches?.nama ||
        '-'

      bodyRows.push([
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        totalSakit ? String(totalSakit) : '0',
        totalPerjadin ? String(totalPerjadin) : '0',
        totalIjinTidakMasuk ? String(totalIjinTidakMasuk) : '0',
        totalCuti ? String(totalCuti) : '0',
        totalPotTerlambat ? totalPotTerlambat.toLocaleString('id-ID') : '0',
        totalPotPulangCepat ? totalPotPulangCepat.toLocaleString('id-ID') : '0',
        totalPotTidakMasuk ? totalPotTidakMasuk.toLocaleString('id-ID') : '0',
        totalPotTidakAbsenPagi ? totalPotTidakAbsenPagi.toLocaleString('id-ID') : '0',
        totalPotTidakAbsenSore ? totalPotTidakAbsenSore.toLocaleString('id-ID') : '0',
        totalPotLapanganPagi ? totalPotLapanganPagi.toLocaleString('id-ID') : '0',
        totalPotLapanganSore ? totalPotLapanganSore.toLocaleString('id-ID') : '0',
      ])

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      doc.setFontSize(12.5)
      doc.setFont('helvetica', 'bold')
      doc.text('REKAP HARIAN ABSENSI KARYAWAN', 14, 12)

      doc.setFontSize(9.5)
      doc.setFont('helvetica', 'normal')

      const leftItems = [
        { label: 'Nama', value: emp.nama || '-', y: 18 },
        { label: 'NIP', value: emp.nip || '-', y: 22.5 },
        { label: 'Cabang', value: cabangHeader, y: 27 },
      ]
      leftItems.forEach((item) => {
        doc.text(item.label, 14, item.y)
        doc.text(':', 34, item.y)
        doc.text(String(item.value), 37, item.y)
      })

      const rightItems = [
        { label: 'Periode', value: formatNamaBulan(selectedMonth), y: 18 },
        { label: 'Sisa Cuti', value: sisaCutiPdf, y: 22.5 },
        {
          label: 'Total Potongan',
          value: `Rp ${totalKeseluruhanPotongan.toLocaleString('id-ID')}`,
          y: 27,
        },
      ]
      rightItems.forEach((item) => {
        doc.text(item.label, 145, item.y)
        doc.text(':', 175, item.y)
        doc.text(String(item.value), 178, item.y)
      })

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 36,
        theme: 'grid',
        styles: {
          fontSize: 7.5,
          cellPadding: 1.6,
          lineColor: [203, 213, 225],
          lineWidth: 0.12,
          textColor: [30, 41, 59],
        },
        headStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          halign: 'center',
          valign: 'middle',
        },
        head: [
          [
            { content: 'Tanggal', rowSpan: 2 },
            { content: 'Cabang', rowSpan: 2 },
            { content: 'Masuk', colSpan: 2 },
            { content: 'Pulang', colSpan: 2 },
            { content: 'Ijin', colSpan: 4 },
            { content: 'Potongan (Rp)', colSpan: 7 },
          ],
          [
            'Jam',
            'Status',
            'Jam',
            'Status',
            'Sakit',
            'Perjadin',
            'Tidak Masuk',
            'Cuti',
            'Terlambat',
            'Pulang Cepat',
            'Tidak Masuk',
            'Tdk Absen Pagi',
            'Tdk Absen Sore',
            'Lapangan Pagi',
            'Lapangan Sore',
          ],
        ],
        body: bodyRows,
        columnStyles: {
          0: { halign: 'center', cellWidth: 20 },
          2: { halign: 'center' },
          3: { halign: 'center' },
          4: { halign: 'center' },
          5: { halign: 'center' },
          6: { halign: 'center' },
          7: { halign: 'center' },
          8: { halign: 'center' },
          9: { halign: 'center' },
          10: { halign: 'right' },
          11: { halign: 'right' },
          12: { halign: 'right' },
          13: { halign: 'right' },
          14: { halign: 'right' },
          15: { halign: 'right' },
          16: { halign: 'right' },
        },
        didParseCell(data) {
          if (data.section !== 'body') return
          const rowIdx = data.row.index
          const isTotalRow = rowIdx === bodyRows.length - 1
          if (isTotalRow) {
            data.cell.styles.fontStyle = 'bold'
            data.cell.styles.fillColor = [241, 245, 249]
            return
          }

          const markerKind = markerRowMeta.get(rowIdx)
          if (markerKind) {
            const theme = PDF_MARKER_THEME[markerKind] || PDF_MARKER_THEME.holiday
            data.cell.styles.fillColor = theme.fill
            data.cell.styles.textColor = theme.text
            data.cell.styles.fontStyle = 'bold'
            return
          }

          if (data.column.index === 3 || data.column.index === 5) {
            const val = String(data.cell.raw || '').trim().toLowerCase()
            let t = null
            if (val === 'warning') t = PDF_STATUS_THEME.warning
            else if (val === 'terlambat') t = PDF_STATUS_THEME.late
            else if (val === 'alfa' || val === 'alfa (auto)') t = PDF_STATUS_THEME.alfa
            else if (val === 'lupa absen') t = PDF_STATUS_THEME.forgot
            else if (val === 'pulang cepat') t = PDF_STATUS_THEME.early
            else if (val === 'tidak absen') t = PDF_STATUS_THEME.missing
            else if (val === 'lapangan') t = PDF_STATUS_THEME.field
            else if (
              val === 'terlambat acc' ||
              val === 'pulang cepat acc' ||
              val === 'lapangan acc'
            ) {
              t = PDF_STATUS_THEME.acc
            }
            if (t) {
              data.cell.styles.fillColor = t.fill
              data.cell.styles.textColor = t.text
              data.cell.styles.fontStyle = 'bold'
            }
          }
        },
      })

      const safeName = String(emp.nama || 'pegawai')
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
      doc.save(`Rekap_Harian_${safeName}_${selectedMonth}.pdf`)
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF rekap harian.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  // --- HANDLER LOGOUT ---
  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

  // --- KONFIGURASI STATUS & TOMBOL UI ---
  const statusColor =
    statusMsg.includes('Warning') ||
    statusMsg.includes('Lupa absen pagi') ||
    statusMsg.includes('Pulang cepat') ||
    statusMsg.includes('pulang cepat') ||
    statusMsg.includes('Lupa absen kemarin')
      ? '#d97706'
      : statusMsg.includes('Lapangan')
        ? '#0f766e'
        : statusMsg.includes('Terlambat')
          ? 'crimson'
          : 'green'

  const attendanceLocked = attendanceLockInfo.locked
  const inDisabled = submitting || !emp || attendanceLocked
  const outDisabled = submitting || !emp || attendanceLocked
  const insideBranchRadius = Boolean(branchDistanceInfo?.insideRadius)
  const fieldDisabled = submitting || !emp || attendanceLocked || insideBranchRadius

  const mainCardStyle = {
    ...cardSurfaceStyle({
      isDark,
      lightBorder: '#6ee7b7',
      lightBg: '#f4fdf9',
      darkBorder: '#047857',
      darkBg: 'rgba(6, 78, 59, 0.22)',
    }),
    marginTop: 14,
  }

  const fieldCardStyle = cardSurfaceStyle({
    isDark,
    lightBorder: '#5eead4',
    lightBg: '#f2fcfb',
    darkBorder: '#0f766e',
    darkBg: 'rgba(17, 94, 89, 0.24)',
  })

  const izinCardStyle = cardSurfaceStyle({
    isDark,
    lightBorder: '#c4b5fd',
    lightBg: '#f8f6ff',
    darkBorder: '#6d28d9',
    darkBg: 'rgba(76, 29, 149, 0.22)',
  })

  const rekapCardStyle = cardSurfaceStyle({
    isDark,
    lightBorder: '#7dd3fc',
    lightBg: '#f0f7ff',
    darkBorder: '#0369a1',
    darkBg: 'rgba(12, 74, 110, 0.24)',
  })

  const passwordCardStyle = cardSurfaceStyle({
    isDark,
    lightBorder: '#cbd5e1',
    lightBg: '#f8fafc',
    darkBorder: '#475569',
    darkBg: 'rgba(30, 41, 59, 0.45)',
  })

  const inBtn = bevelButtonStyle({
    isDark,
    disabled: inDisabled,
    lightTop: '#ffffff',
    lightBottom: '#dcfce7',
    lightBorder: '#4ade80',
    lightLip: '#22c55e',
    lightGlow: 'rgba(21, 128, 61, 0.16)',
    darkTop: '#166534',
    darkBottom: '#052e16',
    darkBorder: '#22c55e',
    darkLip: '#042010',
    minHeight: 54,
    padding: '10px 12px',
    fontSize: 14,
    whiteSpace: 'normal',
  })

  const outBtn = bevelButtonStyle({
    isDark,
    disabled: outDisabled,
    lightTop: '#eff6ff',
    lightBottom: '#bfdbfe',
    lightBorder: '#60a5fa',
    lightLip: '#3b82f6',
    lightGlow: 'rgba(37, 99, 235, 0.2)',
    darkTop: '#2563eb',
    darkBottom: '#1e3a8a',
    darkBorder: '#60a5fa',
    darkLip: '#172554',
    minHeight: 54,
    padding: '10px 12px',
    fontSize: 14,
    whiteSpace: 'normal',
  })

  const fieldInBtn = bevelButtonStyle({
    isDark,
    disabled: fieldDisabled,
    lightTop: '#f0fdfa',
    lightBottom: '#ccfbf1',
    lightBorder: '#2dd4bf',
    lightLip: '#14b8a6',
    lightGlow: 'rgba(15, 118, 110, 0.18)',
    darkTop: '#115e59',
    darkBottom: '#042f2e',
    darkBorder: '#14b8a6',
    darkLip: '#022c22',
    minHeight: 54,
    padding: '8px 10px',
    fontSize: 13.5,
    whiteSpace: 'normal',
  })

  const fieldOutBtn = bevelButtonStyle({
    isDark,
    disabled: fieldDisabled,
    lightTop: '#fffbeb',
    lightBottom: '#fef3c7',
    lightBorder: '#fbbf24',
    lightLip: '#d97706',
    lightGlow: 'rgba(180, 83, 9, 0.18)',
    darkTop: '#92400e',
    darkBottom: '#451a03',
    darkBorder: '#f59e0b',
    darkLip: '#270e02',
    minHeight: 54,
    padding: '8px 10px',
    fontSize: 13.5,
    whiteSpace: 'normal',
  })

  const logoutBtn = bevelButtonStyle({
    isDark,
    disabled: submitting,
    lightTop: '#fff1f2',
    lightBottom: '#fecdd3',
    lightBorder: '#fb7185',
    lightLip: '#e11d48',
    lightGlow: 'rgba(225, 29, 72, 0.18)',
    darkTop: '#be123c',
    darkBottom: '#881337',
    darkBorder: '#fb7185',
    darkLip: '#4c0519',
    padding: '7px 13px',
    fontSize: 13,
  })

  const submitIzinBtn = bevelButtonStyle({
    isDark,
    disabled: submitting || !emp,
    lightTop: '#f5f3ff',
    lightBottom: '#ddd6fe',
    lightBorder: '#a78bfa',
    lightLip: '#7c3aed',
    lightGlow: 'rgba(124, 58, 237, 0.2)',
    darkTop: '#6d28d9',
    darkBottom: '#4c1d95',
    darkBorder: '#a78bfa',
    darkLip: '#2e1065',
    padding: '9px 16px',
    fontSize: 13.5,
  })

  // --- TOMBOL DOWNLOAD PDF (SATU KELUARGA BIRU + PEMBEDAAN PERAN MINIM HUMAN ERROR) ---
  const downloadPdfBtn = bevelButtonStyle({
    isDark,
    disabled: downloadingPdf || !emp,
    lightTop: '#e0f2fe',
    lightBottom: '#bae6fd',
    lightBorder: '#0284c7',
    lightLip: '#0369a1',
    lightGlow: 'rgba(2, 132, 199, 0.18)',
    darkTop: '#0369a1',
    darkBottom: '#0c4a6e',
    darkBorder: '#38bdf8',
    darkLip: '#082f49',
    padding: '9px 10px',
    fontSize: 13,
  })

  const downloadYtdBtn = bevelButtonStyle({
    isDark,
    disabled: downloadingYtdPdf || !emp,
    lightTop: '#f0f9ff',
    lightBottom: '#dbeafe',
    lightBorder: '#38bdf8',
    lightLip: '#0ea5e9',
    lightGlow: 'rgba(14, 165, 233, 0.14)',
    darkTop: '#075985',
    darkBottom: '#082f49',
    darkBorder: '#7dd3fc',
    darkLip: '#0c4a6e',
    padding: '9px 10px',
    fontSize: 13,
  })

  const slipGajiDisabled = downloadingSlipPdf || !emp || !isSlipGajiWindowOpen
  const downloadSlipBtn = bevelButtonStyle({
    isDark,
    disabled: slipGajiDisabled,
    lightTop: '#dbeafe',
    lightBottom: '#93c5fd',
    lightBorder: '#2563eb',
    lightLip: '#1d4ed8',
    lightGlow: 'rgba(37, 99, 235, 0.2)',
    darkTop: '#1d4ed8',
    darkBottom: '#1e3a8a',
    darkBorder: '#60a5fa',
    darkLip: '#172554',
    padding: '9px 10px',
    fontSize: 13,
  })

  const slipThrDisabled = downloadingThrPdf || !emp || !thrWindowInfo.isOpen
  const downloadThrBtn = bevelButtonStyle({
    isDark,
    disabled: slipThrDisabled,
    lightTop: '#fffbeb',
    lightBottom: '#fde68a',
    lightBorder: '#d97706',
    lightLip: '#b45309',
    lightGlow: 'rgba(217, 119, 6, 0.18)',
    darkTop: '#b45309',
    darkBottom: '#78350f',
    darkBorder: '#fbbf24',
    darkLip: '#451a03',
    padding: '9px 10px',
    fontSize: 13,
  })

  // --- RENDER UI ---
  return (
    <div style={{ maxWidth: 520, margin: '0 auto', padding: 16, colorScheme: 'light dark' }}>
      {/* HEADER HALAMAN & TOMBOL KELUAR */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ textAlign: 'left' }}>
          <h2 style={{ margin: 0, textAlign: 'left' }}>Absensi Karyawan</h2>
          <small
            style={{
              display: 'block',
              margin: 0,
              paddingLeft: 0,
              textAlign: 'left',
              width: '100%',
            }}
          >
            {emp ? emp.nama : 'Memuat profil...'}
          </small>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={handleLogout}
          style={logoutBtn.style}
          {...bindBevelHandlers(
            submitting,
            logoutBtn.restShadow,
            'inset 0 2px 5px rgba(136, 19, 55, 0.35)'
          )}
        >
          Keluar
        </button>
      </div>

      {/* PESAN STATUS / ERROR */}
      {statusMsg && (
        <p style={{ color: statusColor, fontWeight: 600, whiteSpace: 'pre-line' }}>
          {statusMsg}
        </p>
      )}
      {errorMsg && <p style={{ color: 'crimson', fontWeight: 600 }}>{errorMsg}</p>}

      {/* KARTU ABSENSI CABANG & KAMERA */}
      <div style={mainCardStyle}>
        <div style={{ marginBottom: 10 }}>
          <label
            style={{
              ...sectionHeadingStyle(isDark),
              display: 'block',
              textAlign: 'center',
            }}
          >
            Cabang
          </label>
          <select
            value={branchId}
            onChange={(e) => handleBranchChange(e.target.value)}
            style={fieldStyle}
          >
            {branches.length === 0 && <option value="">-- Belum ada cabang --</option>}
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nama}
              </option>
            ))}
          </select>
        </div>

        <div
          style={{
            marginBottom: 10,
            padding: 8,
            border: '1px dashed #999',
            borderRadius: 6,
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={simEnabled}
              onChange={(e) => setSimEnabled(e.target.checked)}
            />
            <span>Mode Simulasi Tanggal &amp; Jam (Uji Coba)</span>
          </label>
          {simEnabled && (
            <div style={{ marginTop: 8 }}>
              <label>Tanggal &amp; Jam Simulasi</label>
              <input
                type="datetime-local"
                value={simDateTime}
                onChange={(e) => setSimDateTime(e.target.value)}
                style={fieldStyle}
              />
            </div>
          )}
        </div>

        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={{
            width: '100%',
            maxHeight: 260,
            objectFit: 'cover',
            borderRadius: 6,
            background: '#000',
          }}
        />

        {attendanceLocked && (
          <div
            style={{
              marginTop: 10,
              padding: '7px 10px',
              borderRadius: 6,
              textAlign: 'center',
              fontSize: 12,
              fontWeight: 600,
              background: isDark ? 'rgba(127, 29, 29, 0.35)' : '#fef2f2',
              color: isDark ? '#fca5a5' : '#991b1b',
              border: isDark ? '1px solid #ef4444' : '1px solid #fecaca',
            }}
          >
            Absensi dikunci: {attendanceLockInfo.reason}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
            marginTop: 12,
          }}
        >
          <button
            type="button"
            disabled={inDisabled}
            title={
              attendanceLocked
                ? attendanceLockInfo.reason
                : 'Absen Masuk'
            }
            onClick={() => handleAbsen('in', false)}
            aria-label="Absen Masuk"
            style={inBtn.style}
            {...bindBevelHandlers(
              inDisabled,
              inBtn.restShadow,
              isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(21, 128, 61, 0.25)'
            )}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={inDisabled ? '#9ca3af' : isDark ? '#86efac' : '#15803d'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <path d="M10 17l5-5-5-5" />
              <path d="M15 12H3" />
            </svg>
            <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
              {submitting && activeKind === 'in' ? 'Memproses...' : 'Absen Masuk'}
            </span>
          </button>

          <button
            type="button"
            disabled={outDisabled}
            title={
              attendanceLocked
                ? attendanceLockInfo.reason
                : 'Absen Pulang'
            }
            onClick={() => handleAbsen('out', false)}
            aria-label="Absen Pulang"
            style={outBtn.style}
            {...bindBevelHandlers(
              outDisabled,
              outBtn.restShadow,
              'inset 0 2px 5px rgba(30, 58, 138, 0.35)'
            )}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={outDisabled ? '#9ca3af' : isDark ? '#93c5fd' : '#1d4ed8'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <path d="M16 17l5-5-5-5" />
              <path d="M21 12H9" />
            </svg>
            <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>
              {submitting && activeKind === 'out' ? 'Memproses...' : 'Absen Pulang'}
            </span>
          </button>
        </div>

        <div
          style={{
            textAlign: 'right',
            marginTop: 9,
            marginBottom: 0,
            fontSize: 9.5,
            lineHeight: 1,
            fontStyle: 'italic',
            color: isDark ? '#ffffff' : '#000000',
          }}
        >
          Copyright : Akhsan Khan
        </div>
      </div>

      {/* KARTU ABSENSI LAPANGAN & GPS */}
      <div style={fieldCardStyle}>
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>
          Absensi Lapangan
        </h3>

        <div
          style={{
            marginBottom: 10,
            padding: '7px 10px',
            borderRadius: 6,
            textAlign: 'center',
            fontSize: 12.5,
            fontWeight: 500,
            lineHeight: 1.35,
            background: isDark ? '#1e293b' : '#f1f5f9',
            color: isDark ? '#e2e8f0' : '#334155',
            border: isDark ? '1px solid #334155' : '1px solid #cbd5e1',
          }}
        >
          <div>{gpsStatus}</div>
          {branchDistanceInfo && (
            <div style={{ fontSize: 11, marginTop: 3, opacity: 0.9 }}>
              Jarak ke {branchDistanceInfo.branchName}: {branchDistanceInfo.meters} m
              (radius {branchDistanceInfo.radius} m) —{' '}
              <strong style={{ color: insideBranchRadius ? '#d97706' : '#0f766e' }}>
                {insideBranchRadius ? 'Dalam radius' : 'Luar radius'}
              </strong>
            </div>
          )}
          {attendanceLocked && (
            <div style={{ fontSize: 11, marginTop: 3, fontWeight: 600, color: '#dc2626' }}>
              {attendanceLockInfo.reason}
            </div>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
          }}
        >
          <button
            type="button"
            disabled={fieldDisabled}
            title={
              attendanceLocked
                ? attendanceLockInfo.reason
                : 'Absen Masuk Lapangan'
            }
            onClick={() => handleAbsen('in', true)}
            aria-label="Absen Masuk Lapangan"
            style={fieldInBtn.style}
            {...bindBevelHandlers(
              fieldDisabled,
              fieldInBtn.restShadow,
              isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(15, 118, 110, 0.25)'
            )}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={fieldDisabled ? '#9ca3af' : isDark ? '#5eead4' : '#0f766e'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              <path d="M10 17l5-5-5-5" />
              <path d="M15 12H3" />
            </svg>
            <span
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                lineHeight: 1.15,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                {submitting && activeKind === 'field_in' ? 'Memproses...' : 'Absen Masuk'}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>
                Lapangan
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={fieldDisabled}
            title={
              attendanceLocked
                ? attendanceLockInfo.reason
                : 'Absen Pulang Lapangan'
            }
            onClick={() => handleAbsen('out', true)}
            aria-label="Absen Pulang Lapangan"
            style={fieldOutBtn.style}
            {...bindBevelHandlers(
              fieldDisabled,
              fieldOutBtn.restShadow,
              isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(180, 83, 9, 0.25)'
            )}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={fieldDisabled ? '#9ca3af' : isDark ? '#fcd34d' : '#b45309'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <path d="M16 17l5-5-5-5" />
              <path d="M21 12H9" />
            </svg>
            <span
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                lineHeight: 1.15,
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                {submitting && activeKind === 'field_out'
                  ? 'Memproses...'
                  : 'Absen Pulang'}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>
                Lapangan
              </span>
            </span>
          </button>
        </div>
      </div>

      {/* KARTU PENGAJUAN IJIN */}
      <div style={izinCardStyle}>
        <h3 style={sectionHeadingStyle(isDark)}>Pengajuan Ijin</h3>
        <form onSubmit={handleIzinSubmit}>
          <div style={{ marginBottom: 8 }}>
            <select
              value={izinForm.jenis}
              onChange={(e) => setIzinForm({ ...izinForm, jenis: e.target.value })}
              style={fieldStyle}
            >
              <option value="Sakit">Sakit</option>
              <option value="Perjalanan Dinas">Perjalanan Dinas</option>
              <option value="Cuti">Cuti</option>
              <option value="Tidak masuk">Tidak masuk</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <label>Mulai</label>
              <input
                type="date"
                value={izinForm.tanggal_mulai}
                onChange={(e) =>
                  setIzinForm({ ...izinForm, tanggal_mulai: e.target.value })
                }
                required
                style={fieldStyle}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label>Selesai</label>
              <input
                type="date"
                value={izinForm.tanggal_selesai}
                onChange={(e) =>
                  setIzinForm({ ...izinForm, tanggal_selesai: e.target.value })
                }
                required
                style={fieldStyle}
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={submitting || !emp}
            style={submitIzinBtn.style}
            {...bindBevelHandlers(
              submitting || !emp,
              submitIzinBtn.restShadow,
              'inset 0 2px 5px rgba(76, 29, 149, 0.35)'
            )}
          >
            Kirim Pengajuan
          </button>
        </form>
      </div>

      {/* KARTU DOWNLOAD PDF (2 BLOK TERPISAH: ABSENSI & SLIP) */}
      <div style={rekapCardStyle}>
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>
          Download PDF
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* BLOK 1: LAPORAN ABSENSI */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                letterSpacing: 0.3,
                color: isDark ? '#bae6fd' : '#0369a1',
              }}
            >
              Laporan Absensi
            </div>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
            >
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {formatNamaBulan(ym)}
                </option>
              ))}
            </select>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
              }}
            >
              <button
                type="button"
                disabled={downloadingPdf || !emp}
                onClick={handleDownloadRekapPdf}
                style={{ ...downloadPdfBtn.style, width: '100%' }}
                {...bindBevelHandlers(
                  downloadingPdf || !emp,
                  downloadPdfBtn.restShadow,
                  'inset 0 2px 5px rgba(12, 74, 110, 0.35)'
                )}
              >
                {downloadingPdf ? 'Membuat...' : 'Rekap Absensi'}
              </button>
              <button
                type="button"
                disabled={downloadingYtdPdf || !emp}
                onClick={handleDownloadRekapBulananYtdPdf}
                style={{ ...downloadYtdBtn.style, width: '100%' }}
                {...bindBevelHandlers(
                  downloadingYtdPdf || !emp,
                  downloadYtdBtn.restShadow,
                  'inset 0 2px 5px rgba(12, 74, 110, 0.3)'
                )}
              >
                {downloadingYtdPdf ? 'Membuat...' : 'Rekap Bulanan'}
              </button>
            </div>
          </div>

          <div
            style={{
              height: 1,
              background: isDark ? 'rgba(125, 211, 252, 0.25)' : '#bae6fd',
            }}
          />

          {/* BLOK 2: DOKUMEN REMUNERASI (SLIP GAJI & SLIP THR) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                letterSpacing: 0.3,
                color: isDark ? '#93c5fd' : '#1d4ed8',
              }}
            >
              Dokumen Remunerasi
            </div>
            <select
              value={selectedSlipMonth}
              onChange={(e) => setSelectedSlipMonth(e.target.value)}
              style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}
            >
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {formatNamaBulan(ym)}
                </option>
              ))}
            </select>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
              }}
            >
              <button
                type="button"
                disabled={slipGajiDisabled}
                title={
                  isSlipGajiWindowOpen
                    ? 'Unduh Slip Gaji'
                    : 'Slip Gaji dibuka tanggal 20–31'
                }
                onClick={handleDownloadSlipGajiPdf}
                style={{ ...downloadSlipBtn.style, width: '100%' }}
                {...bindBevelHandlers(
                  slipGajiDisabled,
                  downloadSlipBtn.restShadow,
                  'inset 0 2px 5px rgba(30, 58, 138, 0.35)'
                )}
              >
                {downloadingSlipPdf ? 'Membuat...' : 'Slip Gaji'}
              </button>
              <button
                type="button"
                disabled={slipThrDisabled}
                title={thrWindowInfo.reason}
                onClick={handleDownloadSlipThrPdf}
                style={{ ...downloadThrBtn.style, width: '100%' }}
                {...bindBevelHandlers(
                  slipThrDisabled,
                  downloadThrBtn.restShadow,
                  'inset 0 2px 5px rgba(146, 64, 14, 0.3)'
                )}
              >
                {downloadingThrPdf ? 'Membuat...' : 'Slip THR'}
              </button>
            </div>
            <div
              style={{
                fontSize: 11,
                lineHeight: 1.35,
                color: isDark ? '#cbd5e1' : '#475569',
              }}
            >
              Slip Gaji: aktif tgl 20–31 · Slip THR: {thrWindowInfo.reason}
            </div>
          </div>
        </div>
      </div>

      {/* KARTU GANTI PASSWORD AKUN */}
      {emp && (
        <div style={passwordCardStyle}>
          <GantiPasswordCard
            onSuccess={() => {
              setErrorMsg('')
              setStatusMsg('Password akun berhasil diperbarui.')
            }}
          />
        </div>
      )}
    </div>
  )
}