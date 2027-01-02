import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { sb } from '../supabase'
import { kirimAbsen } from '../utils/absenClient'
import { get, set } from 'idb-keyval'
import GantiPasswordCard from '../components/GantiPasswordCard'

const ALFA_PENALTY_RP = 50000
const FIELD_SESSION_PENALTY_RP = 25000
const PARTIAL_PENALTY_RP = 10000

const PDF_MARKER_THEME = {
  saturday: { fill: [241, 245, 249], text: [51, 65, 85] },
  sunday: { fill: [238, 242, 255], text: [67, 56, 202] },
  holiday: { fill: [254, 242, 242], text: [185, 28, 28] },
  joint_leave: { fill: [224, 242, 254], text: [7, 89, 133] },
}

const PDF_STATUS_THEME = {
  warning: { fill: [254, 249, 195], text: [133, 77, 14] },
  late: { fill: [254, 226, 226], text: [153, 27, 27] },
  alfa: { fill: [252, 231, 243], text: [157, 23, 77] },
  forgot: { fill: [237, 233, 254], text: [91, 33, 182] },
  early: { fill: [224, 242, 254], text: [3, 105, 161] },
  missing: { fill: [255, 237, 213], text: [154, 52, 18] },
  field: { fill: [204, 251, 241], text: [15, 118, 110] },
  acc: { fill: [220, 252, 231], text: [22, 101, 52] },
}

const fieldStyle = { width: '100%', padding: 8, boxSizing: 'border-box' }

function parseNipNumber(nip) {
  const clean = String(nip ?? '').trim()
  if (!/^\d+$/.test(clean)) return null
  return Number(clean)
}

function getNipPolicy(nip) {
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

function isNipExemptFromPenalty(nip) {
  const n = parseNipNumber(nip)
  if (n !== null && n >= 1 && n <= 10) return true
  return Boolean(getNipPolicy(nip).exemptPenalty)
}

function computeAttendancePenalty({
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

function cardSurfaceStyle({ isDark, lightBorder, lightBg, darkBorder, darkBg }) {
  return {
    marginTop: 18,
    padding: 14,
    borderRadius: 12,
    border: isDark ? `1px solid ${darkBorder}` : `1px solid ${lightBorder}`,
    background: isDark ? darkBg : lightBg,
    boxShadow: isDark
      ? '0 10px 24px -12px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
      : '0 10px 24px -14px rgba(15, 23, 42, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.85)',
  }
}

function sectionHeadingStyle(isDark) {
  return {
    margin: '0 0 10px',
    fontSize: 15,
    fontWeight: 700,
    letterSpacing: 0.2,
    color: isDark ? '#f1f5f9' : '#0f172a',
  }
}

function bevelButtonStyle({
  isDark,
  disabled,
  lightTop,
  lightBottom,
  lightBorder,
  lightLip,
  lightGlow,
  darkTop,
  darkBottom,
  darkBorder,
  darkLip,
  minHeight,
  padding,
  fontSize,
  whiteSpace = 'nowrap',
}) {
  const restShadow = disabled
    ? 'none'
    : isDark
      ? `0 4px 0 ${darkLip}, 0 8px 16px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.22)`
      : `0 4px 0 ${lightLip}, 0 8px 16px ${lightGlow}, inset 0 1px 0 rgba(255, 255, 255, 0.85)`

  return {
    restShadow,
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight,
      padding,
      fontSize,
      fontWeight: 700,
      lineHeight: 1.2,
      whiteSpace,
      borderRadius: 10,
      border: disabled
        ? isDark
          ? '1px solid #334155'
          : '1px solid #cbd5e1'
        : isDark
          ? `1px solid ${darkBorder}`
          : `1px solid ${lightBorder}`,
      background: disabled
        ? isDark
          ? '#1e293b'
          : '#e2e8f0'
        : isDark
          ? `linear-gradient(180deg, ${darkTop} 0%, ${darkBottom} 100%)`
          : `linear-gradient(180deg, ${lightTop} 0%, ${lightBottom} 100%)`,
      color: disabled ? (isDark ? '#64748b' : '#94a3b8') : isDark ? '#f8fafc' : '#0f172a',
      boxShadow: restShadow,
      transform: 'translateY(0)',
      transition: 'transform 110ms ease, box-shadow 110ms ease, filter 140ms ease',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.72 : 1,
    },
  }
}

function bindBevelHandlers(disabled, restShadow, activeShadow) {
  if (disabled) return {}
  return {
    onMouseDown: (e) => {
      e.currentTarget.style.transform = 'translateY(3px)'
      e.currentTarget.style.boxShadow = activeShadow
    },
    onMouseUp: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
    onMouseLeave: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
    onTouchStart: (e) => {
      e.currentTarget.style.transform = 'translateY(3px)'
      e.currentTarget.style.boxShadow = activeShadow
    },
    onTouchEnd: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
    onTouchCancel: (e) => {
      e.currentTarget.style.transform = 'translateY(0)'
      e.currentTarget.style.boxShadow = restShadow
    },
  }
}

function savePdfMobileSafe(doc, filename) {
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

function toIsoDateOnly(val) {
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

function toWibIsoDate(dateObj = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dateObj)
}

const ACTIVATION_STORAGE_KEYS = [
  'employee_attendance_activation_v1',
  'attendance_activation_map',
  'yuka_attendance_activation',
]

function readActivationMap() {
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

function resolveStartAttendanceH1(emp, activationMap = {}) {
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

function resolveEffectiveDateParts(simEnabled, simDateTime) {
  if (simEnabled && simDateTime) {
    const match = String(simDateTime).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/)
    if (match) {
      const [, year, month, day] = match
      const isoDate = `${year}-${month}-${day}`
      const utcDate = new Date(`${isoDate}T00:00:00Z`)
      return {
        isoDate,
        year,
        month,
        dayOfMonth: Number(day),
        dayOfWeek: utcDate.getUTCDay(),
      }
    }
  }

  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(now)
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  const isoDate = `${map.year}-${map.month}-${map.day}`
  const utcDate = new Date(`${isoDate}T00:00:00Z`)
  return {
    isoDate,
    year: map.year,
    month: map.month,
    dayOfMonth: Number(map.day),
    dayOfWeek: utcDate.getUTCDay(),
  }
}

function normalizeHolidayRow(row) {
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

function shiftIsoDateDays(isoDate, deltaDays) {
  const clean = toIsoDateOnly(isoDate)
  if (!clean) return ''
  const ms = new Date(`${clean}T00:00:00Z`).getTime() + deltaDays * 86400000
  if (Number.isNaN(ms)) return ''
  return new Date(ms).toISOString().slice(0, 10)
}

function resolveThrWindow(holidays = [], effectiveIsoDate, fallbackYm = '') {
  const currentIso = toIsoDateOnly(effectiveIsoDate) || toWibIsoDate()
  // Cocok untuk "Idul Fitri", "Iedul Fitri", "Idulfitri", "Lebaran", "THR", "Natal"
  const polaThr = /[il]e?dul\s*-?\s*fitri|lebaran|\bthr\b|\bnatal\b/i
  const kandidat = (Array.isArray(holidays) ? holidays : [])
    .map(normalizeHolidayRow)
    .filter((r) => r?.startIso && r.kind !== 'weekend_override' && (r.kind === 'thr' || polaThr.test(r.label)))

  // H-20 dihitung dari Hari Raya; cuti bersama di sekitarnya (14 hari) diabaikan
  const isCutiBersama = (r) => r.kind === 'joint_leave' || /cuti/i.test(r.label)
  const hariRaya = kandidat.filter((r) => !isCutiBersama(r))
  const jarakHari = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
  const thrRows = kandidat
    .filter((r) => !isCutiBersama(r) || !hariRaya.some((h) => jarakHari(h.startIso, r.startIso) <= 14))
    .sort((a, b) => a.startIso.localeCompare(b.startIso))

  let activeOrUpcoming = null
  for (const row of thrRows) {
    const openDate = shiftIsoDateDays(row.startIso, -20)
    const closeDate = row.endIso || row.startIso
    if (!openDate || !closeDate) continue
    if (currentIso >= openDate && currentIso <= closeDate) {
      activeOrUpcoming = { ...row, openDate, closeDate, isOpen: true }
      break
    }
    if (!activeOrUpcoming && currentIso < openDate) {
      activeOrUpcoming = { ...row, openDate, closeDate, isOpen: false }
    }
  }

  if (!activeOrUpcoming) {
    const year = (fallbackYm || currentIso).slice(0, 4) || String(new Date().getFullYear())
    return {
      isOpen: false,
      reason: `Terkunci (jadwal THR ${year} belum tersedia)`,
      year,
      holiday: null,
    }
  }

  const yearMatch = activeOrUpcoming.label.match(/\b(20\d{2})\b/)
  const year = yearMatch ? yearMatch[1] : activeOrUpcoming.startIso.slice(0, 4)

  return {
    isOpen: activeOrUpcoming.isOpen,
    reason: activeOrUpcoming.isOpen
      ? `Aktif (H-20 s/d ${formatTanggalSlash(activeOrUpcoming.closeDate)}: ${activeOrUpcoming.label})`
      : `Terkunci (buka H-20: ${formatTanggalSlash(activeOrUpcoming.openDate)} s/d ${formatTanggalSlash(activeOrUpcoming.closeDate)})`,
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

function getPdfDayCategory(isoDate, holidayMap, workingDays = [1, 2, 3, 4, 5]) {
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

function isEmployeeActiveOnDate(emp, isoDate, activationMap = null) {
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

function collectAutoAlfaDates({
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
  const raw = String(leaveRow?.approval_status || leaveRow?.status || '').trim().toLowerCase()
  if (raw === 'disetujui' || raw === 'acc') return 'ACC'
  if (raw === 'ditolak' || raw === 'tolak') return 'TOLAK'
  return 'PENDING'
}

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

function formatNamaBulanOnly(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [, bulan] = ym.split('-')
  return NAMA_BULAN[Number(bulan) - 1] || bulan
}

function formatNamaBulan(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [tahun, bulan] = ym.split('-')
  return `${NAMA_BULAN[Number(bulan) - 1] || bulan} ${tahun}`
}

function getPreviousMonthYm(ym) {
  if (!ym || !ym.includes('-')) return ''
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ''
  const prevDate = new Date(Date.UTC(y, m - 2, 1))
  return `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`
}

function terbilangRupiah(num) {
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

function cleanAddressPart(val) {
  if (!val) return ''
  const trimmed = String(val).trim()
  if (!trimmed || /^\d+$/.test(trimmed)) return ''
  if (/^(rute|route|trayek|jl\.?|jalan)\s*\d+$/i.test(trimmed)) return ''
  return trimmed
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((v) => typeof v !== 'number' || Number.isNaN(v))) {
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
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error('Gagal membaca alamat')
  const data = await res.json()
  const addr = data?.address || {}

  const jalan = cleanAddressPart(addr.road || addr.pedestrian || addr.residential || addr.footway || '')
  const desa = cleanAddressPart(addr.village || addr.hamlet || addr.suburb || addr.town || '')
  const kecamatan = cleanAddressPart(
    addr.city_district || addr.district || addr.municipality || addr.subcounty || addr.state_district || ''
  )
  const kabupaten = cleanAddressPart(addr.county || addr.regency || addr.city || addr.region || '')

  const norm = (s) =>
    String(s || '').toLowerCase().replace(/^(ds\.|desa|kec\.|kab\.|kota)\s+/i, '').trim()

  const parts = [
    jalan,
    desa ? `Ds. ${desa}` : '',
    kecamatan && norm(kecamatan) !== norm(desa) && norm(kecamatan) !== norm(kabupaten)
      ? `Kec. ${kecamatan}`
      : '',
    kabupaten ? `Kab. ${kabupaten}` : '',
  ].filter(Boolean)

  return parts.length > 0 ? parts.join(', ') : `${lat.toFixed(5)}, ${lng.toFixed(5)}`
}

function extractAttendanceDaySignals({ row, leaveEntry, outFromSec, outSchedules = [] }) {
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
      if (hanyaHitung) return { takeHomePay }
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

export default function Absen() {
  const navigate = useNavigate()
  const topAlertRef = useRef(null)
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

  const currentMonthDefault = useMemo(
    () =>
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date()),
    []
  )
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

  const nipPolicy = useMemo(() => getNipPolicy(emp?.nip), [emp?.nip])
  const canDownloadRekap = Boolean(emp) && (nipPolicy.includeInSumAvg || nipPolicy.allowPdfExport)
  const isSimulationNip = nipPolicy.showSimUi
  const activeSimEnabled = isSimulationNip && simEnabled

  useEffect(() => {
    if (emp && !isSimulationNip) {
      setSimEnabled(false)
      setSimDateTime('')
    }
  }, [emp, isSimulationNip])

  function notifyError(msg) {
    setStatusMsg('')
    setErrorMsg(msg)
    topAlertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  function notifyStatus(msg) {
    setErrorMsg('')
    setStatusMsg(msg)
    topAlertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setIsDark(e.matches)
    setIsDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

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
    return { meters, radius, insideRadius: meters <= radius, branchName: selectedBranch.nama }
  }, [gpsCoords, selectedBranch])

  const effectiveDate = useMemo(
    () => resolveEffectiveDateParts(activeSimEnabled, simDateTime),
    [activeSimEnabled, simDateTime]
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
        holidayStatusToday.kind === 'joint_leave' ? 'Cuti Bersama' : 'Libur Nasional'
      return { locked: true, reason: `${jenisLabel}: ${holidayStatusToday.label}` }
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

  async function refreshMonthOptions(employeeObj) {
    if (!employeeObj?.id) return
    const idCandidates = Array.from(
      new Set([employeeObj.id, employeeObj.auth_user_id].filter(Boolean))
    )
    const [{ data: attDates }, { data: lvDates }, { data: lvReqDates }] = await Promise.all([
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
    setSelectedSlipMonth((prev) => (sortedMonths.includes(prev) ? prev : sortedMonths[0]))
  }

  useEffect(() => {
    let mounted = true
    async function loadInitial() {
      const { data: { user } } = await sb.auth.getUser()
      if (!user) return

      const [{ data: empData, error: empErr }, { data: holidayRows }] = await Promise.all([
        sb
          .from('employees')
          .select(
            'id, auth_user_id, nama, nip, role, sisa_cuti, jabatan, no_rekening, npwp, tanggal_masuk, employee_branches(branch_id, branches(id, nama, lat, lng, radius_m))'
          )
          .eq('auth_user_id', user.id)
          .single(),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
      ])

      if (mounted && Array.isArray(holidayRows)) setHolidays(holidayRows)
      if (empErr) {
        if (mounted) notifyError(empErr.message)
        return
      }
      if (mounted && empData) {
        const enrichedEmp = { ...empData, email: empData.email || user.email || '' }
        setEmp(enrichedEmp)
        const list = (empData.employee_branches || []).map((x) => x.branches).filter((b) => b && b.id)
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
        await refreshMonthOptions(enrichedEmp)
      }
    }

    async function startCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        })
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream
      } catch (_) {
        if (mounted) notifyError('Kamera gagal dibuka. Izinkan akses kamera di browser.')
      }
    }

    loadInitial()
    startCamera()
    return () => {
      mounted = false
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop())
    }
  }, [currentMonthDefault])

  async function handleBranchChange(val) {
    setErrorMsg('')
    setBranchId(val)
    if (val) await set('selected_branch_id', val)
  }

  async function handleAbsen(kind, isField = false) {
    setErrorMsg('')
    setStatusMsg('')

    if (attendanceLockInfo.locked) {
      notifyError(`Absensi dikunci: ${attendanceLockInfo.reason}.`)
      return
    }
    const activeBranchId = branchId || branches[0]?.id || ''
    if (!activeBranchId) {
      notifyError('Pilih cabang terlebih dahulu.')
      return
    }
    if (isField && branchDistanceInfo?.insideRadius) {
      notifyError(
        `Anda berada di dalam radius cabang ${branchDistanceInfo.branchName} (${branchDistanceInfo.meters} m <= ${branchDistanceInfo.radius} m). Gunakan Absen Masuk/Pulang cabang.`
      )
      return
    }

    const actionKey = isField ? `field_${kind}` : kind
    setSubmitting(true)
    setActiveKind(actionKey)
    try {
      const resolvedAddress =
        gpsAddress || (gpsCoords ? `${gpsCoords.lat.toFixed(5)}, ${gpsCoords.lng.toFixed(5)}` : '')

      const res = await kirimAbsen({
        kind,
        branchId: activeBranchId,
        videoEl: videoRef.current,
        note: isField ? note || resolvedAddress || 'Lapangan' : note,
        mode: isField ? 'field' : 'branch',
        isField,
        coords: isField && gpsCoords ? gpsCoords : undefined,
        address: isField ? resolvedAddress : undefined,
        simDateTime: activeSimEnabled && simDateTime ? simDateTime : undefined,
      })

      const payload = res?.data && typeof res.data === 'object' ? res.data : res || {}
      const att =
        payload?.attendance && typeof payload.attendance === 'object'
          ? payload.attendance
          : payload

      if (isField) {
        notifyStatus(
          kind === 'in' ? 'Absen masuk Lapangan berhasil.' : 'Absen pulang Lapangan berhasil.'
        )
      } else if (kind === 'in') {
        const statusRaw = String(att?.status ?? payload?.status ?? '').trim().toLowerCase()
        const lateMinutes = Number(
          att?.late_minutes ?? payload?.late_minutes ?? payload?.late ?? 0
        )
        const isLate =
          Boolean(att?.is_late ?? payload?.is_late) ||
          lateMinutes > 0 ||
          statusRaw.includes('terlambat') ||
          statusRaw === 'late'

        let baseMsg = 'Absen masuk berhasil. Tepat waktu.'
        if (statusRaw === 'warning') {
          baseMsg = 'Absen masuk berhasil. Warning.'
        } else if (isLate) {
          baseMsg =
            lateMinutes > 0
              ? `Absen masuk berhasil. Terlambat ${lateMinutes} menit.`
              : 'Absen masuk berhasil. Terlambat.'
        }

        const forgotPrevOut = Boolean(att?.forgot_prev_out ?? payload?.forgot_prev_out)
        notifyStatus(forgotPrevOut ? `${baseMsg}\nLupa absen kemarin.` : baseMsg)
      } else {
        const earlyStatusRaw = String(
          att?.early_out_status ?? payload?.early_out_status ?? ''
        )
          .trim()
          .toLowerCase()
        const statusRaw = String(att?.status ?? payload?.status ?? '').trim().toLowerCase()
        const isEarly = Boolean(
          att?.early_out ??
            payload?.early_out ??
            att?.is_early_out ??
            payload?.is_early_out ??
            earlyStatusRaw.includes('pulang cepat')
        )
        const isForgotIn =
          statusRaw === 'lupa absen' ||
          Boolean(
            att?.forgot_in ??
              payload?.forgot_in ??
              att?.forgot_prev_in ??
              payload?.forgot_prev_in
          )
        const baseOutMsg = isEarly ? 'Absen pulang cepat berhasil' : 'Absen pulang berhasil.'
        notifyStatus(isForgotIn ? `${baseOutMsg}\nLupa absen pagi` : baseOutMsg)
      }

      setNote('')
      if (emp) await refreshMonthOptions(emp)
    } catch (err) {
      notifyError(err?.message || 'Gagal memproses absen')
    } finally {
      setSubmitting(false)
      setActiveKind('')
    }
  }

  async function handleIzinSubmit(e) {
    e.preventDefault()
    setErrorMsg('')
    setStatusMsg('')
    if (!emp?.id) {
      notifyError('Data pegawai belum termuat.')
      return
    }
    const dates = enumerateDatesInclusive(izinForm.tanggal_mulai, izinForm.tanggal_selesai)
    if (dates.length === 0) {
      notifyError('Tanggal mulai dan selesai tidak valid.')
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
      notifyError(error.message)
    } else {
      notifyStatus('Pengajuan ijin berhasil tersimpan.')
      setIzinForm({ jenis: 'Sakit', tanggal_mulai: '', tanggal_selesai: '' })
      await refreshMonthOptions(emp)
    }
  }

  async function handleDownloadSlipGajiPdf() {
    setErrorMsg('')
    if (!emp?.id) return notifyError('Data pegawai belum termuat.')
    if (!isSlipGajiWindowOpen) return notifyError('Slip Gaji hanya dibuka mulai tanggal 20–31.')
    if (!selectedSlipMonth) return notifyError('Pilih bulan slip gaji terlebih dahulu.')

    setDownloadingSlipPdf(true)
    try {
      await buatSlipGajiPdf({ emp, selectedSlipMonth, holidays, selectedBranch, notifyError, notifyStatus })
    } catch (err) {
      notifyError(err?.message || 'Gagal membuat PDF slip gaji.')
    } finally {
      setDownloadingSlipPdf(false)
    }
  }

  async function handleDownloadSlipThrPdf() {
    setErrorMsg('')
    if (!emp?.id) return notifyError('Data pegawai belum termuat.')
    if (!thrWindowInfo.isOpen) return notifyError(`Slip THR dikunci: ${thrWindowInfo.reason}.`)

    setDownloadingThrPdf(true)
    try {
      await buatSlipThrPdf({ emp, tahunThr: thrWindowInfo.year, selectedBranch, notifyError, notifyStatus })
    } catch (err) {
      notifyError(err?.message || 'Gagal membuat PDF slip THR.')
    } finally {
      setDownloadingThrPdf(false)
    }
  }

  async function handleDownloadRekapBulananYtdPdf() {
    setErrorMsg('')
    if (!emp?.id) return notifyError('Data pegawai belum termuat.')
    if (!selectedMonth) return notifyError('Pilih bulan terlebih dahulu.')

    const policy = getNipPolicy(emp?.nip)
    if (!policy.includeInSumAvg && !policy.allowPdfExport) {
      return notifyError(
        `NIP ${emp.nip} dikecualikan dari rekap absensi, SUM, dan AVERAGE.`
      )
    }

    setDownloadingYtdPdf(true)
    try {
      const idCandidates = Array.from(new Set([emp.id, emp.auth_user_id].filter(Boolean)))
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
        sb.from('attendance').select('*').in('employee_id', idCandidates).gte('tanggal', startDateYtd).lte('tanggal', endDateYtd).order('tanggal', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
        sb.from('out_schedules').select('start_date, end_date, out_from').order('start_date', { ascending: true }),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
      ])

      if (attErr || lvErr) return notifyError(attErr?.message || lvErr?.message || 'Gagal mengambil data rekap bulanan.')

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const holidayMap = buildHolidayMapForPdf(holidayData || holidays, selectedBranch?.id || '')
      const leaves = [...(lvData || []), ...(lvReqData || [])]
      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        const accState = getLeaveApprovalState(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (dt >= startDateYtd && dt <= endDateYtd && !leaveByDate.has(dt)) {
            leaveByDate.set(dt, { ...l, _date: dt, _kategori: cat, _accState: accState })
          }
        }
      }

      const totals = { hadir: 0, warning: 0, terlambat: 0, pulangCepat: 0, alfa: 0, sakit: 0, ijinPerjadin: 0, cuti: 0, lupaPagi: 0, lupaSore: 0, lapanganPagi: 0, lapanganSore: 0 }
      const bodyRows = []

      for (let m = 1; m <= endMonthNum; m++) {
        const mStr = String(m).padStart(2, '0')
        const ym = `${yearStr}-${mStr}`
        const lastDay = new Date(Number(yearStr), m, 0).getDate()
        const mStart = `${ym}-01`
        const mEnd = `${ym}-${String(lastDay).padStart(2, '0')}`

        if (policy.standbyAutoPresent) {
          let hadirStandby = 0
          for (let d = 1; d <= lastDay; d++) {
            const iso = `${ym}-${String(d).padStart(2, '0')}`
            if (iso > todayWibIso || !isEmployeeActiveOnDate(emp, iso)) continue
            const type = getPdfDayCategory(iso, holidayMap).type
            if (type !== 'weekend' && type !== 'holiday') hadirStandby += 1
          }
          totals.hadir += hadirStandby
          bodyRows.push([
            formatNamaBulanOnly(ym), hadirStandby ? String(hadirStandby) : '', '', '', '', '', '', '', '', '', '', '', '',
          ])
          continue
        }

        const attInMonth = (attData || []).filter((r) => toIsoDateOnly(r.tanggal).startsWith(ym))
        const coveredDates = new Set(attInMonth.map((r) => toIsoDateOnly(r.tanggal)))
        const monthRows = [...attInMonth]
        for (const [dt, lvEntry] of leaveByDate.entries()) {
          if (dt.startsWith(ym) && !coveredDates.has(dt)) {
            coveredDates.add(dt)
            monthRows.push({ tanggal: dt, masuk_at: null, pulang_at: null, late_minutes: 0, status: '', early_out_status: '', _leaveEntry: lvEntry })
          }
        }

        const autoAlfaDates = collectAutoAlfaDates({ emp, startDate: mStart, endDate: mEnd, todayWibIso, holidayMap, coveredDatesSet: coveredDates })
        let warning = 0, terlambat = 0, pulangCepat = 0, alfa = autoAlfaDates.length, sakit = 0, ijinPerjadin = 0, cuti = 0, lupaPagi = 0, lupaSore = 0, lapanganPagi = 0, lapanganSore = 0

        for (const r of monthRows) {
          const sig = extractAttendanceDaySignals({
            row: r,
            leaveEntry: r._leaveEntry || leaveByDate.get(toIsoDateOnly(r.tanggal)),
            outFromSec,
            outSchedules: outScheduleData || [],
          })
          const statusLower = String(r.status || '').trim().toLowerCase()
          const isWarning = !sig.isFieldIn && statusLower === 'warning'
          const isAlfaRow = sig.tidakMasuk

          if (sig.isSakit) sakit += 1
          if (sig.isPerjadin) ijinPerjadin += 1
          if (sig.isCuti) cuti += 1
          if (isAlfaRow) alfa += 1
          if (isWarning) warning += 1
          if (sig.isUnapprovedLate) terlambat += 1
          if (sig.isUnapprovedEarlyOut) pulangCepat += 1
          if (sig.isUnapprovedNoIn) lupaPagi += 1
          if (sig.isUnapprovedNoOut) lupaSore += 1
          if (sig.isFieldIn) lapanganPagi += 1
          if (sig.isFieldOut) lapanganSore += 1
        }

        totals.warning += warning; totals.terlambat += terlambat; totals.pulangCepat += pulangCepat; totals.alfa += alfa
        totals.sakit += sakit; totals.ijinPerjadin += ijinPerjadin; totals.cuti += cuti; totals.lupaPagi += lupaPagi
        totals.lupaSore += lupaSore; totals.lapanganPagi += lapanganPagi; totals.lapanganSore += lapanganSore

        const fmtCell = (n) => (n > 0 ? String(n) : '')
        const hadir = monthRows.filter((r) => r.masuk_at || r.pulang_at).length
        totals.hadir += hadir
        bodyRows.push([
          formatNamaBulanOnly(ym), fmtCell(hadir), fmtCell(warning), fmtCell(terlambat), fmtCell(pulangCepat),
          fmtCell(alfa), fmtCell(sakit), fmtCell(ijinPerjadin), fmtCell(cuti),
          fmtCell(lupaPagi), fmtCell(lupaSore), fmtCell(lapanganPagi), fmtCell(lapanganSore),
        ])
      }

      bodyRows.push([
        'TOTAL YTD', String(totals.hadir), String(totals.warning), String(totals.terlambat), String(totals.pulangCepat),
        String(totals.alfa), String(totals.sakit), String(totals.ijinPerjadin), String(totals.cuti),
        String(totals.lupaPagi), String(totals.lupaSore), String(totals.lapanganPagi), String(totals.lapanganSore),
      ])

      const rangeText = endMonthNum === 1 ? `Januari ${yearStr}` : `Januari – ${formatNamaBulan(selectedMonth)} (YTD)`
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      doc.setFontSize(12.5); doc.setFont('helvetica', 'bold'); doc.text('REKAP BULANAN ABSENSI KARYAWAN (YTD)', 14, 12)
      doc.setFontSize(9.5); doc.setFont('helvetica', 'normal')
      doc.text('Nama', 14, 18); doc.text(':', 34, 18); doc.text(String(emp.nama || '-'), 37, 18)
      doc.text('NIP', 14, 22.5); doc.text(':', 34, 22.5); doc.text(String(emp.nip || '-'), 37, 22.5)
      doc.text('Cabang', 14, 27); doc.text(':', 34, 27); doc.text(String(selectedBranch?.nama || '-'), 37, 27)
      doc.text('Periode', 145, 18); doc.text(':', 165, 18); doc.text(rangeText, 168, 18)

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 34, theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.2, lineColor: [203, 213, 225], lineWidth: 0.15, textColor: [30, 41, 59], halign: 'center' },
        headStyles: { fillColor: [224, 242, 254], textColor: [12, 74, 110], fontStyle: 'bold', valign: 'middle' },
        head: [
          [
            { content: 'Bulan', rowSpan: 2 }, { content: 'Hadir', rowSpan: 2 }, { content: 'Warning*', rowSpan: 2 }, { content: 'Terlambat*', rowSpan: 2 },
            { content: 'Pulang Cepat', rowSpan: 2 }, { content: 'Alfa / Tdk Masuk', rowSpan: 2 }, { content: 'Sakit', rowSpan: 2 },
            { content: 'Ijin / Perjadin', rowSpan: 2 }, { content: 'Cuti', rowSpan: 2 },
            { content: 'Lupa Absen', colSpan: 2 }, { content: 'Lapangan', colSpan: 2 },
          ],
          ['Pagi', 'Sore', 'Pagi', 'Sore'],
        ],
        body: bodyRows,
        columnStyles: { 0: { halign: 'left', cellWidth: 34 } },
        didParseCell(data) {
          if (data.section === 'body' && data.row.index === bodyRows.length - 1) {
            data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = [241, 245, 249]
          }
        },
      })

      const finalY = (doc.lastAutoTable?.finalY || 100) + 6
      doc.setFontSize(7.5); doc.setTextColor(100, 116, 139)
      doc.text(
        policy.standbyAutoPresent
          ? '*Catatan: NIP 7–10 (pos standby/jaga kantor) otomatis hadir 07.00–17.00 pada hari kerja efektif dan bebas potongan.'
          : policy.group === 'sim'
            ? '*Catatan: NIP 0 (mode simulasi) mengikuti aturan potongan reguler.'
            : '*Catatan: Seluruh frekuensi kejadian digabung (ACC / Tolak / Pending). Warning dipisah dari Terlambat.',
        14,
        finalY
      )

      const safeName = String(emp.nama || 'pegawai').trim().replace(/[^a-zA-Z0-9_-]+/g, '_')
      const filename = `Rekap_YTD_${safeName}_${selectedMonth}.pdf`
      savePdfMobileSafe(doc, filename)
      notifyStatus(`PDF Rekap Bulanan diunduh: ${filename}`)
    } catch (err) {
      notifyError(err?.message || 'Gagal membuat PDF rekap bulanan (YTD).')
    } finally {
      setDownloadingYtdPdf(false)
    }
  }

  async function handleDownloadRekapPdf() {
    setErrorMsg('')
    if (!emp?.id) return notifyError('Data pegawai belum termuat.')
    if (!selectedMonth) return notifyError('Pilih bulan terlebih dahulu.')

    const policy = getNipPolicy(emp?.nip)
    if (!policy.includeInSumAvg && !policy.allowPdfExport) {
      return notifyError(
        `NIP ${emp.nip} bebas absen & potongan serta dikecualikan dari rekap absensi, SUM, dan AVERAGE.`
      )
    }

    setDownloadingPdf(true)
    try {
      const idCandidates = Array.from(new Set([emp.id, emp.auth_user_id].filter(Boolean)))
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
        sb.from('attendance').select('*, branches(nama)').in('employee_id', idCandidates).gte('tanggal', startDate).lte('tanggal', endDate).order('tanggal', { ascending: true }).order('masuk_at', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('leave_requests').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
        sb.from('out_schedules').select('start_date, end_date, out_from').order('start_date', { ascending: true }),
        sb.from('holidays').select('*').order('start_date', { ascending: true }),
      ])

      if (attErr || lvErr) return notifyError(attErr?.message || lvErr?.message || 'Gagal mengambil data rekap harian.')

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const holidayMap = buildHolidayMapForPdf(holidayData || holidays, selectedBranch?.id || '')
      const defaultBranchName = selectedBranch?.nama || '-'

      const leaves = [...(lvData || []), ...(lvReqData || [])]
      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        const accState = getLeaveApprovalState(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (!leaveByDate.has(dt)) leaveByDate.set(dt, { ...l, _date: dt, _kategori: cat, _accState: accState })
        }
      }

      const displayItems = []
      const markerRowMeta = new Map()

      if (policy.standbyAutoPresent) {
        for (let d = 1; d <= lastDay; d++) {
          const isoDate = `${yearStr}-${monthStr}-${String(d).padStart(2, '0')}`
          const cat = getPdfDayCategory(isoDate, holidayMap)
          if (cat.type === 'weekend' || cat.type === 'holiday') {
            displayItems.push({ type: 'marker', isoDate, kind: cat.kind, label: `${formatTanggalSlash(isoDate)} — ${cat.label}` })
          } else if (isoDate <= toWibIsoDate() && isEmployeeActiveOnDate(emp, isoDate)) {
            displayItems.push({
              type: 'row',
              row: {
                id: `standby-${isoDate}`,
                tanggal: isoDate,
                masuk_at: `${isoDate}T07:00:00+07:00`,
                pulang_at: `${isoDate}T17:00:00+07:00`,
                late_minutes: 0,
                status: 'Hadir',
                early_out_status: '',
                branches: { nama: defaultBranchName },
                _isStandbyAuto: true,
              },
            })
          }
        }
      } else {
        const existingDates = new Set((attData || []).map((r) => toIsoDateOnly(r.tanggal)))

        const syntheticLeaveRows = []
        for (const [dt] of leaveByDate.entries()) {
          if (dt.startsWith(selectedMonth) && !existingDates.has(dt)) {
            existingDates.add(dt)
            syntheticLeaveRows.push({
              id: `leave-${dt}`, tanggal: dt, masuk_at: null, pulang_at: null, late_minutes: 0,
              status: '', approval_status: '', early_out_status: '', early_out_approval: '',
              no_in_status: '', no_in_approval: '', no_out_status: '', no_out_approval: '',
              field_in_approval: '', field_out_approval: '', branches: { nama: defaultBranchName },
            })
          }
        }

        const alfaDatesPdf = collectAutoAlfaDates({ emp, startDate, endDate, todayWibIso: toWibIsoDate(), holidayMap, coveredDatesSet: existingDates })
        const syntheticAlfaRows = alfaDatesPdf.map((dt) => {
          existingDates.add(dt)
          return {
            id: `alfa-${dt}`, tanggal: dt, masuk_at: null, pulang_at: null, late_minutes: 0,
            status: 'Alfa', approval_status: '', early_out_status: '', early_out_approval: '',
            no_in_status: '', no_in_approval: '', no_out_status: '', no_out_approval: '',
            field_in_approval: '', field_out_approval: '', branches: { nama: defaultBranchName }, _isAlfaGap: true,
          }
        })

        const merged = [...(attData || []), ...syntheticLeaveRows, ...syntheticAlfaRows].sort((a, b) => {
          const tglA = toIsoDateOnly(a.tanggal), tglB = toIsoDateOnly(b.tanggal)
          return tglA !== tglB ? tglA.localeCompare(tglB) : String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
        })

        const datesWithRows = new Set(merged.map((r) => toIsoDateOnly(r.tanggal)))
        for (const r of merged) displayItems.push({ type: 'row', row: r })
        for (let d = 1; d <= lastDay; d++) {
          const isoDate = `${yearStr}-${monthStr}-${String(d).padStart(2, '0')}`
          if (datesWithRows.has(isoDate)) continue
          const cat = getPdfDayCategory(isoDate, holidayMap)
          if (cat.type === 'weekend' || cat.type === 'holiday') {
            displayItems.push({ type: 'marker', isoDate, kind: cat.kind, label: `${formatTanggalSlash(isoDate)} — ${cat.label}` })
          }
        }
        displayItems.sort((a, b) =>
          (a.type === 'marker' ? a.isoDate : toIsoDateOnly(a.row.tanggal)).localeCompare(
            b.type === 'marker' ? b.isoDate : toIsoDateOnly(b.row.tanggal)
          )
        )
      }

      if (displayItems.length === 0) return notifyError(`Tidak ada data absensi pada bulan ${formatNamaBulan(selectedMonth)}.`)

      let totalSakit = 0, totalPerjadin = 0, totalIjinTidakMasuk = 0, totalCuti = 0, totalCutiTerpakai = 0
      let totalPotTerlambat = 0, totalPotPulangCepat = 0, totalPotTidakMasuk = 0, totalPotTidakAbsenPagi = 0
      let totalPotTidakAbsenSore = 0, totalPotLapanganPagi = 0, totalPotLapanganSore = 0

      const bodyRows = displayItems.map((item, idx) => {
        if (item.type === 'marker') {
          markerRowMeta.set(idx, item.kind)
          return [{ content: item.label, colSpan: 17, styles: { halign: 'center', fontStyle: 'bold' } }]
        }
        const r = item.row, tgl = toIsoDateOnly(r.tanggal)
        if (r._isStandbyAuto) {
          return [
            formatTanggalSlash(r.tanggal),
            r.branches?.nama || defaultBranchName,
            '07:00',
            'Hadir',
            '17:00',
            '',
            '', '', '', '',
            '', '', '', '', '', '', '',
          ]
        }
        if (r._isAlfaGap) {
          const dayCat = getPdfDayCategory(tgl, holidayMap)
          const dayPen = computeAttendancePenalty({
            nip: emp?.nip,
            isHolidayOrWeekend: dayCat.type !== 'workday',
            isFullAbsence: true,
            isLeaveApproved: false,
          })
          totalIjinTidakMasuk += 1
          totalPotTidakMasuk += dayPen.fullAbsence
          return [
            formatTanggalSlash(r.tanggal),
            r.branches?.nama || defaultBranchName,
            '-',
            'Alfa',
            '-',
            '',
            '', '', '1', '',
            '', '',
            dayPen.fullAbsence ? dayPen.fullAbsence.toLocaleString('id-ID') : '',
            '', '', '', '',
          ]
        }

        const sig = extractAttendanceDaySignals({
          row: r,
          leaveEntry: leaveByDate.get(tgl),
          outFromSec,
          outSchedules: outScheduleData || [],
        })
        const dayCat = getPdfDayCategory(tgl, holidayMap)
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

        if (sig.isSakit) totalSakit += 1
        if (sig.isPerjadin) totalPerjadin += 1
        if (sig.isTidakMasukIzin) totalIjinTidakMasuk += 1
        if (sig.isCuti) {
          totalCuti += 1
          if (!sig.isRejectedLeave) totalCutiTerpakai += 1
        }

        totalPotTerlambat += dayPen.late
        totalPotPulangCepat += dayPen.earlyOut
        totalPotTidakMasuk += dayPen.fullAbsence
        totalPotTidakAbsenPagi += dayPen.missingIn
        totalPotTidakAbsenSore += dayPen.missingOut
        totalPotLapanganPagi += dayPen.fieldIn
        totalPotLapanganSore += dayPen.fieldOut

        return [
          formatTanggalSlash(r.tanggal), r.branches?.nama || defaultBranchName, formatJamWib(r.masuk_at), sig.statusMasuk,
          formatJamWib(r.pulang_at), sig.statusPulang, sig.isSakit ? '1' : '', sig.isPerjadin ? '1' : '', sig.isTidakMasukIzin ? '1' : '', sig.isCuti ? '1' : '',
          dayPen.late ? dayPen.late.toLocaleString('id-ID') : '', dayPen.earlyOut ? dayPen.earlyOut.toLocaleString('id-ID') : '',
          dayPen.fullAbsence ? dayPen.fullAbsence.toLocaleString('id-ID') : '', dayPen.missingIn ? dayPen.missingIn.toLocaleString('id-ID') : '',
          dayPen.missingOut ? dayPen.missingOut.toLocaleString('id-ID') : '', dayPen.fieldIn ? dayPen.fieldIn.toLocaleString('id-ID') : '',
          dayPen.fieldOut ? dayPen.fieldOut.toLocaleString('id-ID') : '',
        ]
      })

      const totalKeseluruhanPotongan = totalPotTerlambat + totalPotPulangCepat + totalPotTidakMasuk + totalPotTidakAbsenPagi + totalPotTidakAbsenSore + totalPotLapanganPagi + totalPotLapanganSore
      const baseSisaCuti = Number(emp.sisa_cuti)
      const sisaCutiPdf = Number.isNaN(baseSisaCuti) ? '-' : String(Math.max(0, baseSisaCuti - totalCutiTerpakai))
      const cabangHeader = selectedBranch?.nama || defaultBranchName

      bodyRows.push([
        'TOTAL', '', '', '', '', '', String(totalSakit), String(totalPerjadin), String(totalIjinTidakMasuk), String(totalCuti),
        totalPotTerlambat.toLocaleString('id-ID'), totalPotPulangCepat.toLocaleString('id-ID'), totalPotTidakMasuk.toLocaleString('id-ID'),
        totalPotTidakAbsenPagi.toLocaleString('id-ID'), totalPotTidakAbsenSore.toLocaleString('id-ID'), totalPotLapanganPagi.toLocaleString('id-ID'), totalPotLapanganSore.toLocaleString('id-ID'),
      ])

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      doc.setFontSize(12.5); doc.setFont('helvetica', 'bold'); doc.text('REKAP HARIAN ABSENSI KARYAWAN', 14, 12)
      doc.setFontSize(9.5); doc.setFont('helvetica', 'normal')
      ;[{ label: 'Nama', value: emp.nama || '-', y: 18 }, { label: 'NIP', value: emp.nip || '-', y: 22.5 }, { label: 'Cabang', value: cabangHeader, y: 27 }].forEach((i) => {
        doc.text(i.label, 14, i.y); doc.text(':', 34, i.y); doc.text(String(i.value), 37, i.y)
      })
      ;[{ label: 'Periode', value: formatNamaBulan(selectedMonth), y: 18 }, { label: 'Sisa Cuti', value: sisaCutiPdf, y: 22.5 }, { label: 'Total Potongan', value: `Rp ${totalKeseluruhanPotongan.toLocaleString('id-ID')}`, y: 27 }].forEach((i) => {
        doc.text(i.label, 145, i.y); doc.text(':', 175, i.y); doc.text(String(i.value), 178, i.y)
      })

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 36, theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 1.6, lineColor: [203, 213, 225], lineWidth: 0.12, textColor: [30, 41, 59] },
        headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', halign: 'center', valign: 'middle' },
        head: [
          [
            { content: 'Tanggal', rowSpan: 2 }, { content: 'Cabang', rowSpan: 2 }, { content: 'Masuk', colSpan: 2 },
            { content: 'Pulang', colSpan: 2 }, { content: 'Ijin', colSpan: 4 }, { content: 'Potongan (Rp)', colSpan: 7 },
          ],
          ['Jam', 'Status', 'Jam', 'Status', 'Sakit', 'Perjadin', 'Tidak Masuk', 'Cuti', 'Terlambat', 'Pulang Cepat', 'Tidak Masuk', 'Tdk Absen Pagi', 'Tdk Absen Sore', 'Lapangan Pagi', 'Lapangan Sore'],
        ],
        body: bodyRows,
        columnStyles: { 0: { halign: 'center', cellWidth: 20 }, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'center' }, 5: { halign: 'center' }, 6: { halign: 'center' }, 7: { halign: 'center' }, 8: { halign: 'center' }, 9: { halign: 'center' }, 10: { halign: 'right' }, 11: { halign: 'right' }, 12: { halign: 'right' }, 13: { halign: 'right' }, 14: { halign: 'right' }, 15: { halign: 'right' }, 16: { halign: 'right' } },
        didParseCell(data) {
          if (data.section !== 'body') return
          const rowIdx = data.row.index
          if (rowIdx === bodyRows.length - 1) { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = [241, 245, 249]; return }
          const markerKind = markerRowMeta.get(rowIdx)
          if (markerKind) {
            const theme = PDF_MARKER_THEME[markerKind] || PDF_MARKER_THEME.holiday
            data.cell.styles.fillColor = theme.fill; data.cell.styles.textColor = theme.text; data.cell.styles.fontStyle = 'bold'
            return
          }
          if (data.column.index === 3 || data.column.index === 5) {
            const val = String(data.cell.raw || '').trim().toLowerCase()
            const map = { warning: 'warning', terlambat: 'late', alfa: 'alfa', 'alfa (auto)': 'alfa', 'lupa absen': 'forgot', 'pulang cepat': 'early', 'tidak absen': 'missing', lapangan: 'field', 'terlambat acc': 'acc', 'pulang cepat acc': 'acc', 'lapangan acc': 'acc', hadir: 'acc' }
            const t = map[val] ? PDF_STATUS_THEME[map[val]] : null
            if (t) { data.cell.styles.fillColor = t.fill; data.cell.styles.textColor = t.text; data.cell.styles.fontStyle = 'bold' }
          }
        },
      })

      const safeName = String(emp.nama || 'pegawai').trim().replace(/[^a-zA-Z0-9_-]+/g, '_')
      const filename = `Rekap_Harian_${safeName}_${selectedMonth}.pdf`
      savePdfMobileSafe(doc, filename)
      notifyStatus(`PDF Rekap Absensi diunduh: ${filename}`)
    } catch (err) {
      notifyError(err?.message || 'Gagal membuat PDF rekap harian.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

  const statusLowerMsg = statusMsg.toLowerCase()
  const statusColor =
    statusLowerMsg.includes('warning') ||
    statusLowerMsg.includes('lupa absen pagi') ||
    statusLowerMsg.includes('pulang cepat') ||
    statusLowerMsg.includes('lupa absen kemarin')
      ? '#d97706'
      : statusLowerMsg.includes('lapangan')
        ? '#0f766e'
        : statusLowerMsg.includes('terlambat')
          ? 'crimson'
          : 'green'

  const attendanceLocked = attendanceLockInfo.locked
  const inDisabled = submitting || !emp || attendanceLocked
  const outDisabled = submitting || !emp || attendanceLocked
  const insideBranchRadius = Boolean(branchDistanceInfo?.insideRadius)
  const fieldDisabled = submitting || !emp || attendanceLocked || insideBranchRadius

  const mainCardStyle = {
    ...cardSurfaceStyle({ isDark, lightBorder: '#6ee7b7', lightBg: '#f4fdf9', darkBorder: '#047857', darkBg: 'rgba(6, 78, 59, 0.22)' }),
    marginTop: 14,
  }
  const fieldCardStyle = cardSurfaceStyle({ isDark, lightBorder: '#5eead4', lightBg: '#f2fcfb', darkBorder: '#0f766e', darkBg: 'rgba(17, 94, 89, 0.24)' })
  const izinCardStyle = cardSurfaceStyle({ isDark, lightBorder: '#c4b5fd', lightBg: '#f8f6ff', darkBorder: '#6d28d9', darkBg: 'rgba(76, 29, 149, 0.22)' })
  const rekapCardStyle = cardSurfaceStyle({ isDark, lightBorder: '#7dd3fc', lightBg: '#f0f7ff', darkBorder: '#0369a1', darkBg: 'rgba(12, 74, 110, 0.24)' })
  const passwordCardStyle = cardSurfaceStyle({ isDark, lightBorder: '#cbd5e1', lightBg: '#f8fafc', darkBorder: '#475569', darkBg: 'rgba(30, 41, 59, 0.45)' })

  const inBtn = bevelButtonStyle({ isDark, disabled: inDisabled, lightTop: '#ffffff', lightBottom: '#dcfce7', lightBorder: '#4ade80', lightLip: '#22c55e', lightGlow: 'rgba(21, 128, 61, 0.16)', darkTop: '#166534', darkBottom: '#052e16', darkBorder: '#22c55e', darkLip: '#042010', minHeight: 54, padding: '10px 12px', fontSize: 14, whiteSpace: 'normal' })
  const outBtn = bevelButtonStyle({ isDark, disabled: outDisabled, lightTop: '#eff6ff', lightBottom: '#bfdbfe', lightBorder: '#60a5fa', lightLip: '#3b82f6', lightGlow: 'rgba(37, 99, 235, 0.2)', darkTop: '#2563eb', darkBottom: '#1e3a8a', darkBorder: '#60a5fa', darkLip: '#172554', minHeight: 54, padding: '10px 12px', fontSize: 14, whiteSpace: 'normal' })
  const fieldInBtn = bevelButtonStyle({ isDark, disabled: fieldDisabled, lightTop: '#f0fdfa', lightBottom: '#ccfbf1', lightBorder: '#2dd4bf', lightLip: '#14b8a6', lightGlow: 'rgba(15, 118, 110, 0.18)', darkTop: '#115e59', darkBottom: '#042f2e', darkBorder: '#14b8a6', darkLip: '#022c22', minHeight: 54, padding: '8px 10px', fontSize: 13.5, whiteSpace: 'normal' })
  const fieldOutBtn = bevelButtonStyle({ isDark, disabled: fieldDisabled, lightTop: '#fffbeb', lightBottom: '#fef3c7', lightBorder: '#fbbf24', lightLip: '#d97706', lightGlow: 'rgba(180, 83, 9, 0.18)', darkTop: '#92400e', darkBottom: '#451a03', darkBorder: '#f59e0b', darkLip: '#270e02', minHeight: 54, padding: '8px 10px', fontSize: 13.5, whiteSpace: 'normal' })
  const logoutBtn = bevelButtonStyle({ isDark, disabled: submitting, lightTop: '#fff1f2', lightBottom: '#fecdd3', lightBorder: '#fb7185', lightLip: '#e11d48', lightGlow: 'rgba(225, 29, 72, 0.18)', darkTop: '#be123c', darkBottom: '#881337', darkBorder: '#fb7185', darkLip: '#4c0519', padding: '7px 13px', fontSize: 13 })
  const submitIzinBtn = bevelButtonStyle({ isDark, disabled: submitting || !emp, lightTop: '#f5f3ff', lightBottom: '#ddd6fe', lightBorder: '#a78bfa', lightLip: '#7c3aed', lightGlow: 'rgba(124, 58, 237, 0.2)', darkTop: '#6d28d9', darkBottom: '#4c1d95', darkBorder: '#a78bfa', darkLip: '#2e1065', padding: '9px 18px', fontSize: 13.5 })
  const rekapPdfDisabled = downloadingPdf || !canDownloadRekap
  const rekapYtdDisabled = downloadingYtdPdf || !canDownloadRekap
  const downloadPdfBtn = bevelButtonStyle({ isDark, disabled: rekapPdfDisabled, lightTop: '#e0f2fe', lightBottom: '#bae6fd', lightBorder: '#0284c7', lightLip: '#0369a1', lightGlow: 'rgba(2, 132, 199, 0.18)', darkTop: '#0369a1', darkBottom: '#0c4a6e', darkBorder: '#38bdf8', darkLip: '#082f49', padding: '9px 10px', fontSize: 13 })
  const downloadYtdBtn = bevelButtonStyle({ isDark, disabled: rekapYtdDisabled, lightTop: '#f0f9ff', lightBottom: '#dbeafe', lightBorder: '#38bdf8', lightLip: '#0ea5e9', lightGlow: 'rgba(14, 165, 233, 0.14)', darkTop: '#075985', darkBottom: '#082f49', darkBorder: '#7dd3fc', darkLip: '#0c4a6e', padding: '9px 10px', fontSize: 13 })

  const slipGajiDisabled = downloadingSlipPdf || !emp || !isSlipGajiWindowOpen
  const downloadSlipBtn = bevelButtonStyle({ isDark, disabled: slipGajiDisabled, lightTop: '#dbeafe', lightBottom: '#93c5fd', lightBorder: '#2563eb', lightLip: '#1d4ed8', lightGlow: 'rgba(37, 99, 235, 0.2)', darkTop: '#1d4ed8', darkBottom: '#1e3a8a', darkBorder: '#60a5fa', darkLip: '#172554', padding: '9px 10px', fontSize: 13 })

  const slipThrDisabled = downloadingThrPdf || !emp || !thrWindowInfo.isOpen
  const downloadThrBtn = bevelButtonStyle({ isDark, disabled: slipThrDisabled, lightTop: '#fffbeb', lightBottom: '#fde68a', lightBorder: '#d97706', lightLip: '#b45309', lightGlow: 'rgba(217, 119, 6, 0.18)', darkTop: '#b45309', darkBottom: '#78350f', darkBorder: '#fbbf24', darkLip: '#451a03', padding: '9px 10px', fontSize: 13 })

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', padding: 16, colorScheme: 'light dark' }}>
      <div ref={topAlertRef} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ textAlign: 'left' }}>
          <h2 style={{ margin: 0, textAlign: 'left' }}>Absensi Karyawan</h2>
          <small style={{ display: 'block', margin: 0, paddingLeft: 0, textAlign: 'left', width: '100%' }}>
            {emp ? emp.nama : 'Memuat profil...'}
          </small>
        </div>
        <button type="button" disabled={submitting} onClick={handleLogout} style={logoutBtn.style} {...bindBevelHandlers(submitting, logoutBtn.restShadow, 'inset 0 2px 5px rgba(136, 19, 55, 0.35)')}>
          Keluar
        </button>
      </div>

      {statusMsg && <p style={{ color: statusColor, fontWeight: 600, whiteSpace: 'pre-line' }}>{statusMsg}</p>}
      {errorMsg && <p style={{ color: 'crimson', fontWeight: 600 }}>{errorMsg}</p>}

      <div style={mainCardStyle}>
        <div style={{ marginBottom: 10 }}>
          <label style={{ ...sectionHeadingStyle(isDark), display: 'block', textAlign: 'center' }}>Cabang</label>
          <select value={branchId} onChange={(e) => handleBranchChange(e.target.value)} style={fieldStyle}>
            {branches.length === 0 && <option value="">-- Belum ada cabang --</option>}
            {branches.map((b) => <option key={b.id} value={b.id}>{b.nama}</option>)}
          </select>
        </div>

        {isSimulationNip && (
          <div style={{ marginBottom: 10, padding: 8, border: '1px dashed #999', borderRadius: 6 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={simEnabled} onChange={(e) => setSimEnabled(e.target.checked)} />
              <span>Mode Simulasi Tanggal &amp; Jam (Uji Coba)</span>
            </label>
            {simEnabled && (
              <div style={{ marginTop: 8 }}>
                <label>Tanggal &amp; Jam Simulasi</label>
                <input type="datetime-local" value={simDateTime} onChange={(e) => setSimDateTime(e.target.value)} style={fieldStyle} />
              </div>
            )}
          </div>
        )}

        <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 6, background: '#000' }} />

        {attendanceLocked && (
          <div style={{ marginTop: 10, padding: '7px 10px', borderRadius: 6, textAlign: 'center', fontSize: 12, fontWeight: 600, background: isDark ? 'rgba(127, 29, 29, 0.35)' : '#fef2f2', color: isDark ? '#fca5a5' : '#991b1b', border: isDark ? '1px solid #ef4444' : '1px solid #fecaca' }}>
            Absensi dikunci: {attendanceLockInfo.reason}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          <button type="button" disabled={inDisabled} title={attendanceLocked ? attendanceLockInfo.reason : 'Absen Masuk'} onClick={() => handleAbsen('in', false)} aria-label="Absen Masuk" style={inBtn.style} {...bindBevelHandlers(inDisabled, inBtn.restShadow, isDark ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)' : 'inset 0 2px 4px rgba(21, 128, 61, 0.25)')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={inDisabled ? '#9ca3af' : isDark ? '#86efac' : '#15803d'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" />
            </svg>
            <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{submitting && activeKind === 'in' ? 'Memproses...' : 'Absen Masuk'}</span>
          </button>

          <button type="button" disabled={outDisabled} title={attendanceLocked ? attendanceLockInfo.reason : 'Absen Pulang'} onClick={() => handleAbsen('out', false)} aria-label="Absen Pulang" style={outBtn.style} {...bindBevelHandlers(outDisabled, outBtn.restShadow, 'inset 0 2px 5px rgba(30, 58, 138, 0.35)')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={outDisabled ? '#9ca3af' : isDark ? '#93c5fd' : '#1d4ed8'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" />
            </svg>
            <span style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{submitting && activeKind === 'out' ? 'Memproses...' : 'Absen Pulang'}</span>
          </button>
        </div>

        <div style={{ textAlign: 'right', marginTop: 9, marginBottom: 0, fontSize: 9.5, lineHeight: 1, fontStyle: 'italic', color: isDark ? '#ffffff' : '#000000' }}>
          Copyright : Akhsan Khan
        </div>
      </div>

      <div style={fieldCardStyle}>
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>Absensi Lapangan</h3>
        <div style={{ marginBottom: 10, padding: '7px 10px', borderRadius: 6, textAlign: 'center', fontSize: 12.5, fontWeight: 500, lineHeight: 1.35, background: isDark ? '#1e293b' : '#f1f5f9', color: isDark ? '#e2e8f0' : '#334155', border: isDark ? '1px solid #334155' : '1px solid #cbd5e1' }}>
          <div>{gpsStatus}</div>
          {branchDistanceInfo && (
            <div style={{ fontSize: 11, marginTop: 3, opacity: 0.9 }}>
              Jarak ke {branchDistanceInfo.branchName}: {branchDistanceInfo.meters} m (radius {branchDistanceInfo.radius} m) —{' '}
              <strong style={{ color: insideBranchRadius ? '#d97706' : '#0f766e' }}>
                {insideBranchRadius ? 'Dalam radius' : 'Luar radius'}
              </strong>
            </div>
          )}
          {attendanceLocked && <div style={{ fontSize: 11, marginTop: 3, fontWeight: 600, color: '#dc2626' }}>{attendanceLockInfo.reason}</div>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" disabled={fieldDisabled} title={attendanceLocked ? attendanceLockInfo.reason : 'Absen Masuk Lapangan'} onClick={() => handleAbsen('in', true)} aria-label="Absen Masuk Lapangan" style={fieldInBtn.style} {...bindBevelHandlers(fieldDisabled, fieldInBtn.restShadow, isDark ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)' : 'inset 0 2px 4px rgba(15, 118, 110, 0.25)')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={fieldDisabled ? '#9ca3af' : isDark ? '#5eead4' : '#0f766e'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5" /><path d="M15 12H3" />
            </svg>
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.15 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>{submitting && activeKind === 'field_in' ? 'Memproses...' : 'Absen Masuk'}</span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>

          <button type="button" disabled={fieldDisabled} title={attendanceLocked ? attendanceLockInfo.reason : 'Absen Pulang Lapangan'} onClick={() => handleAbsen('out', true)} aria-label="Absen Pulang Lapangan" style={fieldOutBtn.style} {...bindBevelHandlers(fieldDisabled, fieldOutBtn.restShadow, isDark ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)' : 'inset 0 2px 4px rgba(180, 83, 9, 0.25)')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={fieldDisabled ? '#9ca3af' : isDark ? '#fcd34d' : '#b45309'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" />
            </svg>
            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.15 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>{submitting && activeKind === 'field_out' ? 'Memproses...' : 'Absen Pulang'}</span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>
        </div>
      </div>

      <div style={izinCardStyle}>
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>Pengajuan Ijin</h3>
        <form onSubmit={handleIzinSubmit}>
          <div style={{ marginBottom: 8 }}>
            <select value={izinForm.jenis} onChange={(e) => setIzinForm({ ...izinForm, jenis: e.target.value })} style={fieldStyle}>
              <option value="Sakit">Sakit</option>
              <option value="Perjalanan Dinas">Perjalanan Dinas</option>
              <option value="Cuti">Cuti</option>
              <option value="Tidak masuk">Tidak masuk</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <div style={{ flex: 1 }}>
              <label>Mulai</label>
              <input type="date" value={izinForm.tanggal_mulai} onChange={(e) => setIzinForm({ ...izinForm, tanggal_mulai: e.target.value })} required style={fieldStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label>Selesai</label>
              <input type="date" value={izinForm.tanggal_selesai} onChange={(e) => setIzinForm({ ...izinForm, tanggal_selesai: e.target.value })} required style={fieldStyle} />
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button type="submit" disabled={submitting || !emp} style={{ ...submitIzinBtn.style, minWidth: 190 }} {...bindBevelHandlers(submitting || !emp, submitIzinBtn.restShadow, 'inset 0 2px 5px rgba(76, 29, 149, 0.35)')}>
              Kirim Pengajuan
            </button>
          </div>
        </form>
      </div>

      <div style={rekapCardStyle}>
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>Download PDF</h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3, color: isDark ? '#bae6fd' : '#0369a1' }}>
              Laporan Absensi
            </div>
            <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}>
              {monthOptions.map((ym) => <option key={ym} value={ym}>{formatNamaBulan(ym)}</option>)}
            </select>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button type="button" disabled={rekapPdfDisabled} title={!canDownloadRekap ? `NIP ${emp?.nip} dikecualikan dari rekap absensi` : 'Unduh Rekap Absensi'} onClick={handleDownloadRekapPdf} style={{ ...downloadPdfBtn.style, width: '100%' }} {...bindBevelHandlers(rekapPdfDisabled, downloadPdfBtn.restShadow, 'inset 0 2px 5px rgba(12, 74, 110, 0.35)')}>
                {downloadingPdf ? 'Membuat...' : 'Rekap Absensi'}
              </button>
              <button type="button" disabled={rekapYtdDisabled} title={!canDownloadRekap ? `NIP ${emp?.nip} dikecualikan dari rekap bulanan` : 'Unduh Rekap Bulanan'} onClick={handleDownloadRekapBulananYtdPdf} style={{ ...downloadYtdBtn.style, width: '100%' }} {...bindBevelHandlers(rekapYtdDisabled, downloadYtdBtn.restShadow, 'inset 0 2px 5px rgba(12, 74, 110, 0.3)')}>
                {downloadingYtdPdf ? 'Membuat...' : 'Rekap Bulanan'}
              </button>
            </div>
          </div>

          <div style={{ height: 1, background: isDark ? 'rgba(125, 211, 252, 0.25)' : '#bae6fd' }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3, color: isDark ? '#93c5fd' : '#1d4ed8' }}>
              Dokumen Remunerasi
            </div>
            <select value={selectedSlipMonth} onChange={(e) => setSelectedSlipMonth(e.target.value)} style={{ width: '100%', padding: 8, boxSizing: 'border-box' }}>
              {monthOptions.map((ym) => <option key={ym} value={ym}>{formatNamaBulan(ym)}</option>)}
            </select>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button type="button" disabled={slipGajiDisabled} title={isSlipGajiWindowOpen ? 'Unduh Slip Gaji' : 'Slip Gaji dibuka tanggal 20–31'} onClick={handleDownloadSlipGajiPdf} style={{ ...downloadSlipBtn.style, width: '100%' }} {...bindBevelHandlers(slipGajiDisabled, downloadSlipBtn.restShadow, 'inset 0 2px 5px rgba(30, 58, 138, 0.35)')}>
                {downloadingSlipPdf ? 'Membuat...' : 'Slip Gaji'}
              </button>
              <button type="button" disabled={slipThrDisabled} title={thrWindowInfo.reason} onClick={handleDownloadSlipThrPdf} style={{ ...downloadThrBtn.style, width: '100%' }} {...bindBevelHandlers(slipThrDisabled, downloadThrBtn.restShadow, 'inset 0 2px 5px rgba(146, 64, 14, 0.3)')}>
                {downloadingThrPdf ? 'Membuat...' : 'Slip THR'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {emp && (
        <div style={passwordCardStyle}>
          <GantiPasswordCard
            onSuccess={() => {
              notifyStatus('Password akun berhasil diperbarui.')
            }}
          />
        </div>
      )}
    </div>
  )
}