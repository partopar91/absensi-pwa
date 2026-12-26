import { useEffect, useMemo, useState } from 'react'
import XLSX from 'xlsx-js-style'
import AdminNav from '../components/AdminNav'
import { sb } from '../supabase'

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

function isUuidString(val) {
  return uuidRegex.test(String(val || '').trim())
}

function bevelButtonStyle({
  bg,
  border,
  color,
  lip,
  highlight = 'rgba(255, 255, 255, 0.45)',
  pressed = false,
  disabled = false,
  padding = '7px 14px',
  fontSize = 13,
  borderRadius = 7,
  whiteSpace = 'nowrap',
}) {
  if (disabled) {
    return {
      padding,
      borderRadius,
      border: `1px solid ${border}`,
      backgroundColor: bg,
      color,
      fontWeight: 700,
      fontSize,
      whiteSpace,
      cursor: 'not-allowed',
      opacity: 0.55,
      boxShadow: 'none',
      transform: 'translateY(1px)',
      transition: 'transform 70ms ease, box-shadow 70ms ease, opacity 120ms ease',
    }
  }

  return {
    padding,
    borderRadius,
    border: `1px solid ${border}`,
    backgroundColor: bg,
    color,
    fontWeight: 700,
    fontSize,
    whiteSpace,
    cursor: 'pointer',
    boxShadow: pressed
      ? `inset 0 2px 4px rgba(15, 23, 42, 0.24), 0 1px 0 ${lip}`
      : `inset 0 1px 0 ${highlight}, 0 3px 0 ${lip}`,
    transform: pressed ? 'translateY(2px)' : 'translateY(0)',
    transition: 'transform 70ms ease, box-shadow 70ms ease, background-color 120ms ease',
  }
}

const borderStyle = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

function applyBorders(ws) {
  if (!ws['!ref']) return
  const range = XLSX.utils.decode_range(ws['!ref'])
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      if (!ws[addr]) ws[addr] = { t: 's', v: '' }
      const isNum = typeof ws[addr].v === 'number'
      ws[addr].s = {
        ...(ws[addr].s || {}),
        border: borderStyle,
        alignment: {
          vertical: 'center',
          horizontal:
            r < 2
              ? 'center'
              : isNum
                ? 'right'
                : ws[addr].s?.alignment?.horizontal || 'left',
        },
        font: {
          bold: r < 2,
          color: { rgb: r < 2 ? '0F172A' : '1E293B' },
        },
        fill:
          r < 2
            ? { fgColor: { rgb: 'F1F5F9' } }
            : ws[addr].s?.fill || undefined,
      }
      if (isNum) {
        ws[addr].z = '#,##0'
      }
    }
  }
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

function toWibIsoDate(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function toIsoDateOnly(val) {
  if (!val) return ''
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return ''
    return val.toISOString().slice(0, 10)
  }
  return String(val).split('T')[0].trim()
}

function formatTanggalSlash(dateStr) {
  const cleanDate = toIsoDateOnly(dateStr)
  if (!cleanDate) return '-'
  const parts = cleanDate.split('-')
  if (parts.length !== 3) return dateStr
  const [tahun, bulan, tanggal] = parts
  return `${tanggal}/${bulan}/${tahun}`
}

function formatNamaBulan(ym) {
  if (!ym || ym === 'ALL') return 'Semua Bulan'
  if (!ym.includes('-')) return ym
  const [tahun, bulan] = ym.split('-')
  const idx = Number(bulan) - 1
  return `${NAMA_BULAN[idx] || bulan} ${tahun}`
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

function getLeaveRowDates(leaveRow) {
  if (leaveRow?.tanggal) {
    const iso = toIsoDateOnly(leaveRow.tanggal)
    return iso ? [iso] : []
  }
  return enumerateDatesInclusive(leaveRow?.tanggal_mulai, leaveRow?.tanggal_selesai)
}

function getLeaveRowCategory(leaveRow) {
  return String(leaveRow?.kategori || leaveRow?.jenis || '').trim()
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

function resolveOutFromSecForDate(tgl, schedules, defaultOutFromSec) {
  if (!tgl || !Array.isArray(schedules) || schedules.length === 0) {
    return defaultOutFromSec
  }
  const matched = schedules.find((sc) => {
    const start = toIsoDateOnly(sc.start_date)
    const end = toIsoDateOnly(sc.end_date)
    return start && end && tgl >= start && tgl <= end
  })
  return matched?.out_from
    ? parseTimeToSec(matched.out_from, defaultOutFromSec)
    : defaultOutFromSec
}

function buildHolidayMap(holidays = [], branchId = '') {
  const map = new Map()
  for (const row of holidays) {
    if (
      row?.branch_id &&
      branchId &&
      branchId !== 'ALL' &&
      String(row.branch_id) !== String(branchId)
    ) {
      continue
    }
    const startIso = toIsoDateOnly(row?.start_date)
    const endIso = toIsoDateOnly(row?.end_date || row?.start_date)
    if (!startIso || !endIso) continue

    for (const dt of enumerateDatesInclusive(startIso, endIso)) {
      const prev = map.get(dt)
      const label = row?.label || 'Libur Nasional / Cuti Bersama'
      map.set(dt, {
        label: prev ? `${prev.label}; ${label}` : label,
        kind: row?.kind || 'holiday',
      })
    }
  }
  return map
}

function getDayCategory(isoDate, holidayMap, workingDays = [1, 2, 3, 4, 5]) {
  const holiday = holidayMap.get(isoDate)
  if (holiday?.kind === 'weekend_override') {
    return { type: 'workday', label: holiday.label, markerKind: 'override' }
  }
  if (holiday) {
    const lowerLabel = String(holiday.label || '').toLowerCase()
    const isJointLeave =
      String(holiday.kind || '').toLowerCase() === 'joint_leave' ||
      lowerLabel.includes('cuti bersama')
    return {
      type: 'holiday',
      label: holiday.label,
      markerKind: isJointLeave ? 'joint_leave' : 'holiday',
    }
  }
  const dayOfWeek = new Date(`${isoDate}T00:00:00Z`).getUTCDay()
  if (!workingDays.includes(dayOfWeek)) {
    return {
      type: 'weekend',
      label: dayOfWeek === 0 ? 'Libur Minggu' : 'Libur Sabtu',
      markerKind: dayOfWeek === 0 ? 'sunday' : 'saturday',
    }
  }
  return { type: 'workday', label: '', markerKind: '' }
}

function findEmployeeByKey(keyVal, empList) {
  const raw = String(keyVal || '').trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  return (
    empList.find(
      (e) =>
        String(e.id || '').toLowerCase() === lower ||
        String(e.auth_user_id || '').toLowerCase() === lower ||
        String(e.nip || '').trim().toLowerCase() === lower ||
        String(e.nama || '').trim().toLowerCase() === lower
    ) || null
  )
}

function resolveBranchName(r, branchList) {
  const direct = String(r?.branches?.nama || '').trim()
  if (direct && !isUuidString(direct)) return direct

  const brId = String(r?.branch_id || r?.cabang || '').trim()
  if (brId) {
    const foundBranch = branchList.find(
      (b) =>
        String(b.id || '').trim().toLowerCase() === brId.toLowerCase() ||
        String(b.nama || '').trim().toLowerCase() === brId.toLowerCase()
    )
    if (foundBranch?.nama && !isUuidString(foundBranch.nama)) {
      return String(foundBranch.nama).trim()
    }
  }

  if (brId && !isUuidString(brId)) return brId
  return '-'
}

function blankIfZero(val) {
  return Number(val || 0) === 0 ? '' : val
}

function formatTwoDecimalsComma(val) {
  const num = typeof val === 'number' && !Number.isNaN(val) ? val : 0
  if (num === 0) return ''
  return num.toFixed(2).replace('.', ',')
}

function formatHariKerjaSummary(val) {
  const num = typeof val === 'number' && !Number.isNaN(val) ? val : 0
  const formatted = Number.isInteger(num)
    ? String(num)
    : num.toFixed(1).replace('.', ',')
  return `${formatted} hari`
}

function getMarkerCellStyle(markerKind, markerLabel = '') {
  const kind = String(markerKind || '').toLowerCase()
  const label = String(markerLabel || '').toLowerCase()

  if (kind === 'saturday' || label.includes('libur sabtu')) {
    return {
      textAlign: 'center',
      fontWeight: 600,
      color: '#334155',
      backgroundColor: '#F1F5F9',
      borderTop: '1px solid #CBD5E1',
      borderBottom: '1px solid #CBD5E1',
    }
  }

  if (kind === 'sunday' || label.includes('libur minggu')) {
    return {
      textAlign: 'center',
      fontWeight: 600,
      color: '#3730A3',
      backgroundColor: '#EEF2FF',
      borderTop: '1px solid #C7D2FE',
      borderBottom: '1px solid #C7D2FE',
    }
  }

  if (kind === 'joint_leave' || label.includes('cuti bersama')) {
    return {
      textAlign: 'center',
      fontWeight: 600,
      color: '#92400E',
      backgroundColor: '#FFFBEB',
      borderTop: '1px solid #FDE68A',
      borderBottom: '1px solid #FDE68A',
    }
  }

  return {
    textAlign: 'center',
    fontWeight: 600,
    color: '#991B1B',
    backgroundColor: '#FEF2F2',
    borderTop: '1px solid #FECACA',
    borderBottom: '1px solid #FECACA',
  }
}

function getStatusCellStyle(statusText) {
  const clean = String(statusText || '').trim().toLowerCase()

  if (clean === 'terlambat acc' || clean === 'pulang cepat acc') {
    return {
      fontWeight: 600,
      color: '#166534',
      backgroundColor: '#DCFCE7',
      border: '1px solid #86EFAC',
    }
  }
  if (clean === 'terlambat') {
    return {
      fontWeight: 600,
      color: '#991B1B',
      backgroundColor: '#FEE2E2',
      border: '1px solid #EF4444',
    }
  }
  if (clean === 'alfa' || clean === 'alfa (auto)') {
    return {
      fontWeight: 700,
      color: '#831843',
      backgroundColor: '#FCE7F3',
      border: '1px solid #DB2777',
    }
  }
  if (clean === 'warning') {
    return {
      fontWeight: 600,
      color: '#854D0E',
      backgroundColor: '#FEF9C3',
      border: '1px solid #EAB308',
    }
  }
  if (clean === 'lupa absen') {
    return {
      fontWeight: 600,
      color: '#5B21B6',
      backgroundColor: '#EDE9FE',
      border: '1px solid #8B5CF6',
    }
  }
  if (clean === 'pulang cepat') {
    return {
      fontWeight: 600,
      color: '#075985',
      backgroundColor: '#E0F2FE',
      border: '1px solid #0284C7',
    }
  }
  if (clean === 'tidak absen') {
    return {
      fontWeight: 600,
      color: '#9A3412',
      backgroundColor: '#FFEDD5',
      border: '1px solid #F97316',
    }
  }
  if (clean === 'lapangan' || clean === 'lapangan acc') {
    return {
      fontWeight: 600,
      color: clean === 'lapangan acc' ? '#166534' : '#0F766E',
      backgroundColor: clean === 'lapangan acc' ? '#DCFCE7' : '#CCFBF1',
      border: clean === 'lapangan acc' ? '1px solid #86EFAC' : '1px solid #2DD4BF',
    }
  }
  return {}
}

export default function AdminRekap() {
  const [currentUserEmp, setCurrentUserEmp] = useState(null)
  const [att, setAtt] = useState([])
  const [empList, setEmpList] = useState([])
  const [empBranchList, setEmpBranchList] = useState([])
  const [branchList, setBranchList] = useState([])
  const [lvAll, setLvAll] = useState([])
  const [holidays, setHolidays] = useState([])
  const [outSchedules, setOutSchedules] = useState([])
  const [outFromSec, setOutFromSec] = useState(17 * 3600)
  const [mode, setMode] = useState('harian')
  const [loading, setLoading] = useState(false)
  const [savingId, setSavingId] = useState(null)
  const [errMsg, setErrMsg] = useState('')
  const [pressedBtn, setPressedBtn] = useState('')

  const [selectedDay, setSelectedDay] = useState('ALL')
  const [selectedMonth, setSelectedMonth] = useState('ALL')
  const [selectedYear, setSelectedYear] = useState('ALL')
  const [selectedBranch, setSelectedBranch] = useState('ALL')
  const [selectedEmployee, setSelectedEmployee] = useState('ALL')

  const pressHandlers = (key) => ({
    onPointerDown: () => setPressedBtn(key),
    onPointerUp: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerLeave: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerCancel: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onBlur: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
  })

  const tabButtonStyle = (tabKey) => {
    const isActive = mode === tabKey
    return bevelButtonStyle({
      bg: isActive ? '#0284C7' : '#FFFFFF',
      border: isActive ? '#0369A1' : '#94A3B8',
      color: isActive ? '#FFFFFF' : '#0F172A',
      lip: isActive ? '#075985' : '#CBD5E1',
      pressed: pressedBtn === `tab-${tabKey}`,
      disabled: false,
      padding: '7px 14px',
      fontSize: 13,
      borderRadius: 8,
    })
  }

  const accBevelStyle = (key, disabled, isApprove = true) =>
    bevelButtonStyle({
      bg: isApprove ? '#DCFCE7' : '#FEE2E2',
      border: isApprove ? '#16A34A' : '#DC2626',
      color: isApprove ? '#166534' : '#991B1B',
      lip: isApprove ? '#15803D' : '#B91C1C',
      pressed: pressedBtn === key,
      disabled,
      padding: '2px 7px',
      fontSize: 11,
      borderRadius: 5,
    })

  async function loadData() {
    setLoading(true)
    setErrMsg('')

    const {
      data: { user },
    } = await sb.auth.getUser()

    if (user) {
      const { data: me } = await sb
        .from('employees')
        .select('id, nama, nip, role')
        .eq('auth_user_id', user.id)
        .maybeSingle()
      setCurrentUserEmp(me || null)
    }

    const [
      { data: attData, error: attErr },
      { data: leavesData, error: leavesErr },
      { data: lvReqData },
      { data: setData },
      { data: schedData },
      { data: holidayData },
      { data: empData },
      { data: empBrData },
      { data: brData },
    ] = await Promise.all([
      sb
        .from('attendance')
        .select('*, employees(id, auth_user_id, nama, nip, sisa_cuti), branches(nama)')
        .order('tanggal', { ascending: true })
        .order('masuk_at', { ascending: true }),
      sb.from('leaves').select('*'),
      sb.from('leave_requests').select('*'),
      sb.from('settings').select('out_from').maybeSingle(),
      sb
        .from('out_schedules')
        .select('start_date, end_date, out_from')
        .order('start_date', { ascending: false }),
      sb.from('holidays').select('*').order('start_date', { ascending: true }),
      sb.from('employees').select('*'),
      sb.from('employee_branches').select('*'),
      sb.from('branches').select('id, nama').order('nama', { ascending: true }),
    ])

    setLoading(false)

    if (attErr || leavesErr) {
      setErrMsg(attErr?.message || leavesErr?.message || 'Gagal memuat data rekap')
      return
    }

    setOutFromSec(parseTimeToSec(setData?.out_from, 17 * 3600))
    setOutSchedules(schedData || [])
    setHolidays(holidayData || [])

    const combinedLeaves = [...(leavesData || []), ...(lvReqData || [])]
    const sortedAtt = [...(attData || [])].sort((a, b) => {
      const tglA = toIsoDateOnly(a.tanggal)
      const tglB = toIsoDateOnly(b.tanggal)
      if (tglA !== tglB) return tglA.localeCompare(tglB)
      return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
    })

    setAtt(sortedAtt)
    setEmpList(empData || [])
    setEmpBranchList(empBrData || [])
    setBranchList(brData || [])
    setLvAll(combinedLeaves)
  }

  useEffect(() => {
    loadData()
  }, [])

  const isAdmin1 = useMemo(() => {
    if (!currentUserEmp) return true
    const role = String(currentUserEmp.role || '').toLowerCase()
    const nip = String(currentUserEmp.nip || '').trim()
    return (
      role === 'admin1' ||
      role === 'admin_1' ||
      role === 'admin' ||
      role === 'superadmin' ||
      nip === '1'
    )
  }, [currentUserEmp])

  async function handleLateApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Terlambat ACC' : 'Terlambat'

      const { error } = await sb
        .from('attendance')
        .update({
          approval_status: nextApproval,
          status: nextStatus,
          approved_by: user?.id || null,
          approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  async function handleEarlyOutApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Pulang Cepat ACC' : 'Pulang Cepat'

      const { error } = await sb
        .from('attendance')
        .update({
          early_out_approval: nextApproval,
          early_out_status: nextStatus,
          early_out_approved_by: user?.id || null,
          early_out_approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  async function handleNoInApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Tidak Absen Pagi ACC' : 'Tidak Absen Pagi'

      const { error } = await sb
        .from('attendance')
        .update({
          no_in_approval: nextApproval,
          no_in_status: nextStatus,
          no_in_approved_by: user?.id || null,
          no_in_approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  async function handleNoOutApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Tidak Absen Sore ACC' : 'Tidak Absen Sore'

      const { error } = await sb
        .from('attendance')
        .update({
          no_out_approval: nextApproval,
          no_out_status: nextStatus,
          no_out_approved_by: user?.id || null,
          no_out_approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  async function handleFieldInApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Lapangan ACC' : 'Lapangan'

      const { error } = await sb
        .from('attendance')
        .update({
          field_in_approval: nextApproval,
          approval_status: nextApproval,
          status: nextStatus,
          field_in_approved_by: user?.id || null,
          field_in_approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  async function handleFieldOutApproval(rowId, isApprove) {
    setErrMsg('')
    setSavingId(rowId)
    try {
      const {
        data: { user },
      } = await sb.auth.getUser()

      const nextApproval = isApprove ? 'Disetujui' : 'Ditolak'
      const nextStatus = isApprove ? 'Lapangan ACC' : 'Lapangan'

      const { error } = await sb
        .from('attendance')
        .update({
          field_out_approval: nextApproval,
          early_out_approval: nextApproval,
          early_out_status: nextStatus,
          field_out_approved_by: user?.id || null,
          field_out_approved_at: new Date().toISOString(),
        })
        .eq('id', rowId)

      if (error) {
        setErrMsg(error.message)
        return
      }
      await loadData()
    } finally {
      setSavingId(null)
    }
  }

  const harianRows = useMemo(() => {
    const resolveEmpId = (val) => {
      const found = findEmployeeByKey(val, empList)
      return found ? String(found.id) : String(val || '').trim()
    }

    const defaultBranchByEmp = new Map()

    for (const eb of empBranchList) {
      const empInfo = findEmployeeByKey(eb.employee_id, empList)
      const empId = empInfo ? String(empInfo.id) : String(eb.employee_id || '').trim()
      const brName = resolveBranchName(eb, branchList)
      if (empId && brName && brName !== '-' && !defaultBranchByEmp.has(empId)) {
        defaultBranchByEmp.set(empId, brName)
      }
    }

    for (const e of empList) {
      const empId = String(e.id || '').trim()
      const brName = resolveBranchName(e, branchList)
      if (empId && brName && brName !== '-' && !defaultBranchByEmp.has(empId)) {
        defaultBranchByEmp.set(empId, brName)
      }
    }

    for (const r of att) {
      const empId = resolveEmpId(r.employees?.id || r.employee_id)
      const brName = resolveBranchName(r, branchList)
      if (empId && brName && brName !== '-') {
        defaultBranchByEmp.set(empId, brName)
      }
    }

    const leaveByEmpDate = new Map()
    const cutiDatesByEmp = new Map()

    for (const l of lvAll) {
      const statusIzin = String(l.status || '').trim().toLowerCase()
      if (statusIzin === 'ditolak') continue
      const jenisVal = getLeaveRowCategory(l)
      const jenisLower = jenisVal.toLowerCase()
      const empInfo = findEmployeeByKey(l.employee_id, empList)
      const canonicalEmpId = empInfo
        ? String(empInfo.id)
        : String(l.employee_id || '').trim()

      for (const dt of getLeaveRowDates(l)) {
        const key = `${canonicalEmpId}__${dt}`
        if (!leaveByEmpDate.has(key)) {
          leaveByEmpDate.set(key, jenisVal)
        }
        if (jenisLower === 'cuti') {
          const curSet = cutiDatesByEmp.get(canonicalEmpId) || new Set()
          curSet.add(dt)
          cutiDatesByEmp.set(canonicalEmpId, curSet)
        }
      }
    }

    const existingKeys = new Set(
      att.map(
        (r) =>
          `${resolveEmpId(r.employees?.id || r.employee_id)}__${toIsoDateOnly(r.tanggal)}`
      )
    )

    const syntheticLeaveRecords = []
    for (const l of lvAll) {
      const statusIzin = String(l.status || '').trim().toLowerCase()
      if (statusIzin === 'ditolak') continue
      const dates = getLeaveRowDates(l)
      const empInfo = findEmployeeByKey(l.employee_id, empList)
      const canonicalEmpId = empInfo
        ? String(empInfo.id)
        : String(l.employee_id || '').trim()
      const fallbackBranch =
        String(l.branch_id || l.cabang || '').trim() ||
        defaultBranchByEmp.get(canonicalEmpId) ||
        ''

      for (const dt of dates) {
        const key = `${canonicalEmpId}__${dt}`
        if (!existingKeys.has(key)) {
          existingKeys.add(key)
          syntheticLeaveRecords.push({
            id: `leave-${l.id || canonicalEmpId}-${dt}`,
            employee_id: canonicalEmpId,
            branch_id: fallbackBranch,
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
            employees: empInfo
              ? {
                  id: empInfo.id,
                  auth_user_id: empInfo.auth_user_id,
                  nama: empInfo.nama,
                  nip: empInfo.nip,
                  sisa_cuti: empInfo.sisa_cuti,
                }
              : null,
            branches: fallbackBranch ? { nama: fallbackBranch } : null,
            _isSyntheticLeave: true,
          })
        }
      }
    }

    const mergedAtt = [...att, ...syntheticLeaveRecords].sort((a, b) => {
      const tglA = toIsoDateOnly(a.tanggal)
      const tglB = toIsoDateOnly(b.tanggal)
      if (tglA !== tglB) return tglA.localeCompare(tglB)
      return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
    })

    const mappedRows = mergedAtt.map((r) => {
      const tgl = toIsoDateOnly(r.tanggal)
      const bulanYm = tgl.slice(0, 7)
      const tahunStr = tgl.slice(0, 4)
      const bulanStr = tgl.slice(5, 7)
      const hariStr = tgl.slice(8, 10)
      const empInfo =
        r.employees || findEmployeeByKey(r.employee_id, empList) || null
      const rowEmpId = resolveEmpId(empInfo?.id || r.employee_id)

      const jenisIzin = String(leaveByEmpDate.get(`${rowEmpId}__${tgl}`) || '').trim()
      const isSakit = jenisIzin.toLowerCase() === 'sakit'
      const isPerjadin =
        jenisIzin.toLowerCase() === 'perjalanan dinas' ||
        jenisIzin.toLowerCase() === 'perjadin'
      const isTidakMasukIjin = jenisIzin.toLowerCase() === 'tidak masuk'
      const isCuti = jenisIzin.toLowerCase() === 'cuti'
      const adaIzin = isSakit || isPerjadin || isCuti

      const jamMasuk = formatJamWib(r.masuk_at)
      const jamPulang = formatJamWib(r.pulang_at)

      const rawStatus = String(r.status || '').trim()
      const statusLower = rawStatus.toLowerCase()
      const approvalLower = String(r.approval_status || '').trim().toLowerCase()

      const isFieldIn =
        !adaIzin &&
        !isTidakMasukIjin &&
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

      const earlyStatusLower = String(r.early_out_status || '').trim().toLowerCase()
      const earlyApprovalLower = String(r.early_out_approval || '').trim().toLowerCase()

      const isFieldOut =
        !adaIzin &&
        !isTidakMasukIjin &&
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

      const isWarningMasuk =
        Boolean(r.masuk_at) &&
        !isFieldIn &&
        !isLateRecord &&
        statusLower === 'warning'

      const isLupaAbsenPagi =
        !adaIzin &&
        !isTidakMasukIjin &&
        !r.masuk_at &&
        (Boolean(r.pulang_at) || statusLower === 'lupa absen')

      const tidakAbsenPagi = !r.masuk_at && !adaIzin && !isTidakMasukIjin
      const tidakAbsenSore =
        Boolean(r.masuk_at) && !r.pulang_at && !adaIzin && !isTidakMasukIjin
      const tidakMasuk =
        (!r.masuk_at && !r.pulang_at && !adaIzin) || isTidakMasukIjin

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
      const isUnapprovedNoOut = isNoOutRecord && !isApprovedNoOut

      let statusMasuk = ''
      if (r.masuk_at) {
        if (isFieldIn) {
          statusMasuk = isApprovedFieldIn ? 'Lapangan ACC' : 'Lapangan'
        } else if (isApprovedLate) {
          statusMasuk = 'Terlambat ACC'
        } else if (isUnapprovedLate) {
          statusMasuk = 'Terlambat'
        } else if (isWarningMasuk) {
          statusMasuk = 'Warning'
        }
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

      const rowOutFromSec = resolveOutFromSecForDate(tgl, outSchedules, outFromSec)

      const isEarlyOutRecord =
        !adaIzin &&
        !isTidakMasukIjin &&
        !isFieldOut &&
        ((jamPulangDetik !== null && jamPulangDetik < rowOutFromSec) ||
          earlyStatusLower === 'pulang cepat' ||
          earlyStatusLower === 'pulang cepat acc')

      const isApprovedEarlyOut =
        isEarlyOutRecord &&
        (earlyApprovalLower === 'disetujui' ||
          earlyStatusLower === 'pulang cepat acc')

      const statusPulang = tidakAbsenSore
        ? 'Tidak absen'
        : isFieldOut
          ? isApprovedFieldOut
            ? 'Lapangan ACC'
            : 'Lapangan'
          : isEarlyOutRecord
            ? 'Pulang cepat'
            : ''

      const potTidakAbsenPagiVal = isUnapprovedNoIn ? 5000 : ''
      const potPulangCepatVal = isEarlyOutRecord && !isApprovedEarlyOut ? 10000 : ''
      const potTidakAbsenSoreVal = isUnapprovedNoOut ? 5000 : ''
      const potTidakMasukVal = tidakMasuk ? 50000 : ''
      const potLapanganPagiVal = isFieldIn && !isApprovedFieldIn ? 5000 : ''
      const potLapanganSoreVal = isFieldOut && !isApprovedFieldOut ? 5000 : ''

      const rawPegawai = empInfo?.nama || r.employee_id || '-'
      const pegawaiLabel = isUuidString(rawPegawai) ? '-' : rawPegawai
      const resolvedBr = resolveBranchName(r, branchList)
      const cabangLabel =
        resolvedBr !== '-'
          ? resolvedBr
          : defaultBranchByEmp.get(rowEmpId) || '-'

      const baseSisaCuti = Number(empInfo?.sisa_cuti)
      const empCutiDates = cutiDatesByEmp.get(rowEmpId)
      let cutiTerpakaiSampaiTgl = 0
      if (empCutiDates && tgl) {
        for (const dt of empCutiDates) {
          if (dt <= tgl) cutiTerpakaiSampaiTgl += 1
        }
      }
      const sisaCutiEfektif = Number.isNaN(baseSisaCuti)
        ? ''
        : Math.max(0, baseSisaCuti - cutiTerpakaiSampaiTgl)

      return {
        id: r.id,
        empKey: rowEmpId,
        canApproveDb: !r._isSyntheticLeave,
        isSyntheticAlfa: false,
        isMarker: false,
        markerKind: '',
        excludeFromAggregation: false,
        bulanYm,
        tahunStr,
        bulanStr,
        hariStr,
        tanggal: formatTanggalSlash(r.tanggal),
        nip: empInfo?.nip ?? '-',
        pegawai: pegawaiLabel,
        cabang: cabangLabel,
        masukJam: jamMasuk,
        masukStatus: statusMasuk,
        isWarningMasuk,
        isLateRecord,
        isApprovedLate,
        isLupaAbsenPagi,
        isFieldIn,
        isApprovedFieldIn,
        isFieldOut,
        isApprovedFieldOut,
        isHariKerja: true,
        approvalStatus: r.approval_status || '',
        pulangJam: jamPulang,
        pulangStatus: statusPulang,
        isEarlyOutRecord,
        isApprovedEarlyOut,
        tidakAbsenSore,
        isNoInRecord,
        isApprovedNoIn,
        isNoOutRecord,
        isApprovedNoOut,
        ijinSakit: isSakit ? 1 : '',
        ijinPerjadin: isPerjadin ? 1 : '',
        ijinTidakMasuk: isTidakMasukIjin ? 1 : '',
        ijinCuti: isCuti ? 1 : '',
        sisaCuti: sisaCutiEfektif,
        potTerlambat: isUnapprovedLate ? 10000 : '',
        potPulangCepat: potPulangCepatVal,
        potTidakMasuk: potTidakMasukVal,
        potTidakAbsenPagi: potTidakAbsenPagiVal,
        potTidakAbsenSore: potTidakAbsenSoreVal,
        potLapanganPagi: potLapanganPagiVal,
        potLapanganSore: potLapanganSoreVal,
        sumber: r.sumber || '',
      }
    })

    if (selectedYear === 'ALL' || selectedMonth === 'ALL') {
      return mappedRows
    }

    const yearNum = Number(selectedYear)
    const monthNum = Number(selectedMonth)
    const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate()
    const todayWibIso = toWibIsoDate()

    const selectedBranchObj =
      selectedBranch !== 'ALL'
        ? branchList.find((b) => String(b.nama || '').trim() === selectedBranch)
        : null
    const holidayMap = buildHolidayMap(holidays, selectedBranchObj?.id || '')

    const activeEmployees = empList.filter((e) => {
      if (e.is_active === false || e.aktif === false) return false
      const empId = String(e.id || '').trim()
      const brName =
        resolveBranchName(e, branchList) !== '-'
          ? resolveBranchName(e, branchList)
          : defaultBranchByEmp.get(empId) || '-'
      if (selectedBranch !== 'ALL' && brName !== selectedBranch) return false
      if (
        selectedEmployee !== 'ALL' &&
        String(e.nama || '').trim() !== selectedEmployee
      ) {
        return false
      }
      return true
    })

    const existingEmpDate = new Set(
      mappedRows.map((r) => `${r.empKey}__${r.bulanYm}-${r.hariStr}`)
    )

    const daysToCheck =
      selectedDay !== 'ALL'
        ? [Number(selectedDay)]
        : Array.from({ length: lastDay }, (_, i) => i + 1)

    const filledRows = []

    for (const d of daysToCheck) {
      const dd = String(d).padStart(2, '0')
      const isoDate = `${selectedYear}-${selectedMonth}-${dd}`
      const cat = getDayCategory(isoDate, holidayMap)

      const dayExisting = mappedRows.filter(
        (r) =>
          r.tahunStr === selectedYear &&
          r.bulanStr === selectedMonth &&
          r.hariStr === dd
      )
      filledRows.push(...dayExisting)

      const dayMatchingFilter = dayExisting.filter((r) => {
        if (selectedBranch !== 'ALL' && String(r.cabang).trim() !== selectedBranch) {
          return false
        }
        if (
          selectedEmployee !== 'ALL' &&
          String(r.pegawai).trim() !== selectedEmployee
        ) {
          return false
        }
        return true
      })

      let addedAlfa = false
      if (cat.type === 'workday' && isoDate <= todayWibIso) {
        for (const emp of activeEmployees) {
          const empId = String(emp.id || '').trim()
          if (existingEmpDate.has(`${empId}__${isoDate}`)) continue

          const brName =
            resolveBranchName(emp, branchList) !== '-'
              ? resolveBranchName(emp, branchList)
              : defaultBranchByEmp.get(empId) || '-'

          const empCutiDates = cutiDatesByEmp.get(empId)
          let cutiTerpakaiSampaiTgl = 0
          if (empCutiDates) {
            for (const dt of empCutiDates) {
              if (dt <= isoDate) cutiTerpakaiSampaiTgl += 1
            }
          }
          const baseSisaCuti = Number(emp.sisa_cuti)
          const sisaCutiEfektif = Number.isNaN(baseSisaCuti)
            ? ''
            : Math.max(0, baseSisaCuti - cutiTerpakaiSampaiTgl)

          filledRows.push({
            id: `alfa-${empId}-${isoDate}`,
            empKey: empId,
            canApproveDb: false,
            isSyntheticAlfa: true,
            isMarker: false,
            markerKind: '',
            excludeFromAggregation: false,
            bulanYm: `${selectedYear}-${selectedMonth}`,
            tahunStr: selectedYear,
            bulanStr: selectedMonth,
            hariStr: dd,
            tanggal: formatTanggalSlash(isoDate),
            nip: emp.nip ?? '-',
            pegawai: emp.nama || '-',
            cabang: brName,
            masukJam: '-',
            masukStatus: 'Alfa (Auto)',
            isWarningMasuk: false,
            isLateRecord: false,
            isApprovedLate: false,
            isLupaAbsenPagi: false,
            isFieldIn: false,
            isApprovedFieldIn: false,
            isFieldOut: false,
            isApprovedFieldOut: false,
            isHariKerja: true,
            approvalStatus: '',
            pulangJam: '-',
            pulangStatus: '-',
            isEarlyOutRecord: false,
            isApprovedEarlyOut: false,
            tidakAbsenSore: false,
            isNoInRecord: false,
            isApprovedNoIn: false,
            isNoOutRecord: false,
            isApprovedNoOut: false,
            ijinSakit: '',
            ijinPerjadin: '',
            ijinTidakMasuk: 1,
            ijinCuti: '',
            sisaCuti: sisaCutiEfektif,
            potTerlambat: '',
            potPulangCepat: '',
            potTidakMasuk: 50000,
            potTidakAbsenPagi: '',
            potTidakAbsenSore: '',
            potLapanganPagi: '',
            potLapanganSore: '',
            sumber: 'auto_gap_fill',
          })
          addedAlfa = true
        }
      }

      if (
        dayMatchingFilter.length === 0 &&
        !addedAlfa &&
        (cat.type === 'weekend' || cat.type === 'holiday')
      ) {
        filledRows.push({
          id: `marker-${isoDate}`,
          isMarker: true,
          markerKind: cat.markerKind,
          excludeFromAggregation: true,
          bulanYm: `${selectedYear}-${selectedMonth}`,
          tahunStr: selectedYear,
          bulanStr: selectedMonth,
          hariStr: dd,
          tanggal: formatTanggalSlash(isoDate),
          pegawai: '',
          cabang: '',
          markerLabel: `${formatTanggalSlash(isoDate)} — ${cat.label}`,
        })
      }
    }

    return filledRows
  }, [
    att,
    branchList,
    empBranchList,
    empList,
    holidays,
    lvAll,
    outFromSec,
    outSchedules,
    selectedBranch,
    selectedDay,
    selectedEmployee,
    selectedMonth,
    selectedYear,
  ])

  const yearOptions = useMemo(() => {
    const setYr = new Set()
    for (const r of harianRows) {
      if (r.tahunStr) setYr.add(r.tahunStr)
    }
    return Array.from(setYr).sort((a, b) => b.localeCompare(a))
  }, [harianRows])

  const dayOptions = useMemo(() => {
    if (selectedMonth === 'ALL') return []
    const monthNum = Number(selectedMonth)
    if (!monthNum) return []
    const yearNum =
      selectedYear !== 'ALL'
        ? Number(selectedYear)
        : Number(yearOptions[0]) || new Date().getFullYear()
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate()
    return Array.from({ length: daysInMonth }, (_, i) =>
      String(i + 1).padStart(2, '0')
    )
  }, [selectedMonth, selectedYear, yearOptions])

  useEffect(() => {
    if (selectedMonth === 'ALL') {
      if (selectedDay !== 'ALL') setSelectedDay('ALL')
      return
    }
    if (selectedDay !== 'ALL' && !dayOptions.includes(selectedDay)) {
      setSelectedDay('ALL')
    }
  }, [selectedMonth, selectedDay, dayOptions])

  const branchOptions = useMemo(() => {
    const setBr = new Set()
    for (const b of branchList) {
      if (b?.nama && !isUuidString(b.nama)) setBr.add(String(b.nama).trim())
    }
    for (const r of harianRows) {
      if (r.isMarker) continue
      if (selectedYear !== 'ALL' && r.tahunStr !== selectedYear) continue
      if (selectedMonth !== 'ALL' && r.bulanStr !== selectedMonth) continue
      if (
        selectedMonth !== 'ALL' &&
        selectedDay !== 'ALL' &&
        r.hariStr !== selectedDay
      ) {
        continue
      }
      if (r.cabang && r.cabang !== '-' && !isUuidString(r.cabang)) {
        setBr.add(String(r.cabang).trim())
      }
    }
    return Array.from(setBr).sort((a, b) => a.localeCompare(b))
  }, [branchList, harianRows, selectedYear, selectedMonth, selectedDay])

  useEffect(() => {
    if (selectedBranch !== 'ALL' && !branchOptions.includes(selectedBranch)) {
      setSelectedBranch('ALL')
    }
  }, [selectedBranch, branchOptions])

  const employeeOptions = useMemo(() => {
    const setEmp = new Set()
    for (const r of harianRows) {
      if (r.isMarker) continue
      if (selectedYear !== 'ALL' && r.tahunStr !== selectedYear) continue
      if (selectedMonth !== 'ALL' && r.bulanStr !== selectedMonth) continue
      if (
        selectedMonth !== 'ALL' &&
        selectedDay !== 'ALL' &&
        r.hariStr !== selectedDay
      ) {
        continue
      }
      if (selectedBranch !== 'ALL' && String(r.cabang).trim() !== selectedBranch) {
        continue
      }
      const nama = String(r.pegawai || '').trim()
      if (nama && nama !== '-' && !isUuidString(nama)) {
        setEmp.add(nama)
      }
    }
    return Array.from(setEmp).sort((a, b) => a.localeCompare(b))
  }, [harianRows, selectedYear, selectedMonth, selectedDay, selectedBranch])

  useEffect(() => {
    if (selectedEmployee !== 'ALL' && !employeeOptions.includes(selectedEmployee)) {
      setSelectedEmployee('ALL')
    }
  }, [selectedEmployee, employeeOptions])

  const filteredHarianRows = useMemo(() => {
    return harianRows.filter((r) => {
      if (selectedYear !== 'ALL' && r.tahunStr !== selectedYear) return false
      if (selectedMonth !== 'ALL' && r.bulanStr !== selectedMonth) return false
      if (
        selectedMonth !== 'ALL' &&
        selectedDay !== 'ALL' &&
        r.hariStr !== selectedDay
      ) {
        return false
      }
      if (r.isMarker) return true
      if (selectedBranch !== 'ALL' && String(r.cabang).trim() !== selectedBranch) {
        return false
      }
      if (
        selectedEmployee !== 'ALL' &&
        String(r.pegawai).trim() !== selectedEmployee
      ) {
        return false
      }
      return true
    })
  }, [
    harianRows,
    selectedYear,
    selectedMonth,
    selectedDay,
    selectedBranch,
    selectedEmployee,
  ])

  const bulananSummary = useMemo(() => {
    const map = new Map()
    const uniqueEmployees = new Set()

    for (const r of filteredHarianRows) {
      if (r.isMarker || r.excludeFromAggregation) continue
      const bulan = r.bulanYm || '-'
      const empIdentity =
        r.pegawai && r.pegawai !== '-'
          ? String(r.pegawai).trim()
          : r.empKey && !isUuidString(r.empKey)
            ? String(r.empKey).trim()
            : r.empKey || ''
      if (empIdentity) uniqueEmployees.add(empIdentity)

      const cur = map.get(bulan) || {
        bulan,
        warning: 0,
        terlambat: 0,
        lupaAbsen: 0,
        lapanganPagi: 0,
        pulangCepat: 0,
        tidakAbsen: 0,
        lapanganSore: 0,
        sakit: 0,
        perjadin: 0,
        tidakMasuk: 0,
        cuti: 0,
        hariKerja: 0,
      }

      if (r.isWarningMasuk) cur.warning += 1
      if (r.isLateRecord) cur.terlambat += 1
      if (r.isLupaAbsenPagi) cur.lupaAbsen += 1
      if (r.isFieldIn) cur.lapanganPagi += 1
      if (r.isEarlyOutRecord) cur.pulangCepat += 1
      if (r.tidakAbsenSore) cur.tidakAbsen += 1
      if (r.isFieldOut) cur.lapanganSore += 1
      if (r.ijinSakit) cur.sakit += 1
      if (r.ijinPerjadin) cur.perjadin += 1
      if (r.ijinTidakMasuk) cur.tidakMasuk += 1
      if (r.ijinCuti) cur.cuti += 1
      if (r.isHariKerja) cur.hariKerja += 1

      map.set(bulan, cur)
    }

    const rows = Array.from(map.values())
      .sort((a, b) => b.bulan.localeCompare(a.bulan))
      .map((item) => ({
        bulan: item.bulan,
        bulanLabel: formatNamaBulan(item.bulan),
        warning: item.warning,
        terlambat: item.terlambat,
        lupaAbsen: item.lupaAbsen,
        lapanganPagi: item.lapanganPagi,
        pulangCepat: item.pulangCepat,
        tidakAbsen: item.tidakAbsen,
        lapanganSore: item.lapanganSore,
        sakit: item.sakit,
        perjadin: item.perjadin,
        tidakMasuk: item.tidakMasuk,
        cuti: item.cuti,
        hariKerja: item.hariKerja,
      }))

    const total = rows.reduce(
      (acc, r) => ({
        warning: acc.warning + r.warning,
        terlambat: acc.terlambat + r.terlambat,
        lupaAbsen: acc.lupaAbsen + r.lupaAbsen,
        lapanganPagi: acc.lapanganPagi + r.lapanganPagi,
        pulangCepat: acc.pulangCepat + r.pulangCepat,
        tidakAbsen: acc.tidakAbsen + r.tidakAbsen,
        lapanganSore: acc.lapanganSore + r.lapanganSore,
        sakit: acc.sakit + r.sakit,
        perjadin: acc.perjadin + r.perjadin,
        tidakMasuk: acc.tidakMasuk + r.tidakMasuk,
        cuti: acc.cuti + r.cuti,
        hariKerja: acc.hariKerja + r.hariKerja,
      }),
      {
        warning: 0,
        terlambat: 0,
        lupaAbsen: 0,
        lapanganPagi: 0,
        pulangCepat: 0,
        tidakAbsen: 0,
        lapanganSore: 0,
        sakit: 0,
        perjadin: 0,
        tidakMasuk: 0,
        cuti: 0,
        hariKerja: 0,
      }
    )

    const empCount =
      selectedEmployee !== 'ALL' ? 1 : Math.max(uniqueEmployees.size, 1)
    const avgHariKerjaVal = total.hariKerja / empCount

    const pembagiPerHari = Math.max(avgHariKerjaVal, 1)
    const avgPerHari = {
      warning: formatTwoDecimalsComma(total.warning / pembagiPerHari),
      terlambat: formatTwoDecimalsComma(total.terlambat / pembagiPerHari),
      lupaAbsen: formatTwoDecimalsComma(total.lupaAbsen / pembagiPerHari),
      lapanganPagi: formatTwoDecimalsComma(total.lapanganPagi / pembagiPerHari),
      pulangCepat: formatTwoDecimalsComma(total.pulangCepat / pembagiPerHari),
      tidakAbsen: formatTwoDecimalsComma(total.tidakAbsen / pembagiPerHari),
      lapanganSore: formatTwoDecimalsComma(total.lapanganSore / pembagiPerHari),
      sakit: formatTwoDecimalsComma(total.sakit / pembagiPerHari),
      perjadin: formatTwoDecimalsComma(total.perjadin / pembagiPerHari),
      tidakMasuk: formatTwoDecimalsComma(total.tidakMasuk / pembagiPerHari),
      cuti: formatTwoDecimalsComma(total.cuti / pembagiPerHari),
    }

    return {
      rows,
      total,
      avgHariKerjaLabel: formatHariKerjaSummary(avgHariKerjaVal),
      avgPerHari,
    }
  }, [filteredHarianRows, selectedEmployee])

  const karyawanAbsenRows = useMemo(() => {
    const map = new Map()

    for (const r of filteredHarianRows) {
      if (r.isMarker || r.excludeFromAggregation) continue
      const hasMasukStatus = Boolean(String(r.masukStatus || '').trim())
      const hasPulangStatus = Boolean(String(r.pulangStatus || '').trim())
      const hasIjin = Boolean(
        r.ijinSakit || r.ijinPerjadin || r.ijinTidakMasuk || r.ijinCuti
      )

      if (!hasMasukStatus && !hasPulangStatus && !hasIjin) continue

      const key = `${r.nip}__${r.pegawai}__${r.cabang}`
      const cur = map.get(key) || {
        nip: r.nip,
        nama: r.pegawai,
        cabang: r.cabang,
        warning: 0,
        terlambat: 0,
        lupaAbsen: 0,
        lapanganPagi: 0,
        pulangCepat: 0,
        tidakAbsenSore: 0,
        lapanganSore: 0,
        sakit: 0,
        perjadin: 0,
        tidakMasuk: 0,
        cuti: 0,
        totalCatatan: 0,
      }

      if (r.isWarningMasuk) cur.warning += 1
      if (r.isLateRecord) cur.terlambat += 1
      if (r.isLupaAbsenPagi) cur.lupaAbsen += 1
      if (r.isFieldIn) cur.lapanganPagi += 1
      if (r.isEarlyOutRecord) cur.pulangCepat += 1
      if (r.tidakAbsenSore) cur.tidakAbsenSore += 1
      if (r.isFieldOut) cur.lapanganSore += 1
      if (r.ijinSakit) cur.sakit += 1
      if (r.ijinPerjadin) cur.perjadin += 1
      if (r.ijinTidakMasuk) cur.tidakMasuk += 1
      if (r.ijinCuti) cur.cuti += 1
      cur.totalCatatan += 1

      map.set(key, cur)
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        b.totalCatatan - a.totalCatatan ||
        String(a.nama).localeCompare(String(b.nama))
    )
  }, [filteredHarianRows])

  function handleExportExcel() {
    if (mode === 'harian') {
      const header1 = [
        'Tanggal',
        'NIP',
        'Pegawai',
        'Cabang',
        'Masuk',
        '',
        'Pulang',
        '',
        'Ijin',
        '',
        '',
        '',
        'Sisa Cuti',
        'Potongan',
        '',
        '',
        '',
        '',
        '',
        '',
      ]
      const header2 = [
        '',
        '',
        '',
        '',
        'Jam',
        'Status',
        'Jam',
        'Status',
        'Sakit',
        'Perjalanan Dinas',
        'Tidak masuk',
        'Cuti',
        '',
        'Terlambat',
        'Pulang cepat',
        'Tidak masuk',
        'Tidak Absen Pagi',
        'Tidak Absen Sore',
        'Lapangan Pagi',
        'Lapangan Sore',
      ]
      const rows = filteredHarianRows
        .filter((r) => !r.isMarker && !r.excludeFromAggregation)
        .map((r) => [
          r.tanggal,
          r.nip,
          r.pegawai,
          r.cabang,
          r.masukJam,
          r.masukStatus,
          r.pulangJam,
          r.pulangStatus,
          r.ijinSakit,
          r.ijinPerjadin,
          r.ijinTidakMasuk,
          r.ijinCuti,
          r.sisaCuti,
          r.potTerlambat,
          r.potPulangCepat,
          r.potTidakMasuk,
          r.potTidakAbsenPagi,
          r.potTidakAbsenSore,
          r.potLapanganPagi,
          r.potLapanganSore,
        ])

      const ws = XLSX.utils.aoa_to_sheet([header1, header2, ...rows])
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
        { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
        { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
        { s: { r: 0, c: 4 }, e: { r: 0, c: 5 } },
        { s: { r: 0, c: 6 }, e: { r: 0, c: 7 } },
        { s: { r: 0, c: 8 }, e: { r: 0, c: 11 } },
        { s: { r: 0, c: 12 }, e: { r: 1, c: 12 } },
        { s: { r: 0, c: 13 }, e: { r: 0, c: 19 } },
      ]
      applyBorders(ws)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Rekap')
      XLSX.writeFile(wb, 'rekap-absensi-harian.xlsx')
      return
    }

    if (mode === 'bulanan') {
      const header1 = [
        'Bulan',
        'Masuk',
        '',
        '',
        '',
        'Pulang',
        '',
        '',
        'Ijin',
        '',
        '',
        '',
      ]
      const header2 = [
        '',
        'Warning',
        'Terlambat',
        'Lupa absen',
        'Lapangan Pagi',
        'Pulang cepat',
        'Tidak absen',
        'Lapangan Sore',
        'Sakit',
        'Perjalanan Dinas',
        'Tidak masuk',
        'Cuti',
      ]
      const rows = bulananSummary.rows.map((r) => [
        r.bulanLabel,
        blankIfZero(r.warning),
        blankIfZero(r.terlambat),
        blankIfZero(r.lupaAbsen),
        blankIfZero(r.lapanganPagi),
        blankIfZero(r.pulangCepat),
        blankIfZero(r.tidakAbsen),
        blankIfZero(r.lapanganSore),
        blankIfZero(r.sakit),
        blankIfZero(r.perjadin),
        blankIfZero(r.tidakMasuk),
        blankIfZero(r.cuti),
      ])

      const totalRow = [
        'Total',
        blankIfZero(bulananSummary.total.warning),
        blankIfZero(bulananSummary.total.terlambat),
        blankIfZero(bulananSummary.total.lupaAbsen),
        blankIfZero(bulananSummary.total.lapanganPagi),
        blankIfZero(bulananSummary.total.pulangCepat),
        blankIfZero(bulananSummary.total.tidakAbsen),
        blankIfZero(bulananSummary.total.lapanganSore),
        blankIfZero(bulananSummary.total.sakit),
        blankIfZero(bulananSummary.total.perjadin),
        blankIfZero(bulananSummary.total.tidakMasuk),
        blankIfZero(bulananSummary.total.cuti),
      ]

      const avgPerHariRow = [
        'Average /hari',
        bulananSummary.avgPerHari.warning,
        bulananSummary.avgPerHari.terlambat,
        bulananSummary.avgPerHari.lupaAbsen,
        bulananSummary.avgPerHari.lapanganPagi,
        bulananSummary.avgPerHari.pulangCepat,
        bulananSummary.avgPerHari.tidakAbsen,
        bulananSummary.avgPerHari.lapanganSore,
        bulananSummary.avgPerHari.sakit,
        bulananSummary.avgPerHari.perjadin,
        bulananSummary.avgPerHari.tidakMasuk,
        bulananSummary.avgPerHari.cuti,
      ]

      const ws = XLSX.utils.aoa_to_sheet([
        header1,
        header2,
        ...rows,
        totalRow,
        avgPerHariRow,
      ])
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 0, c: 4 } },
        { s: { r: 0, c: 5 }, e: { r: 0, c: 7 } },
        { s: { r: 0, c: 8 }, e: { r: 0, c: 11 } },
      ]
      applyBorders(ws)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Rekap Bulanan')
      XLSX.writeFile(wb, 'rekap-absensi-bulanan.xlsx')
      return
    }

    const header1 = [
      'NIP',
      'Nama Karyawan',
      'Cabang',
      'Status Masuk',
      '',
      '',
      '',
      'Status Pulang',
      '',
      '',
      'Ijin',
      '',
      '',
      '',
      'Total Catatan',
    ]
    const header2 = [
      '',
      '',
      '',
      'Warning',
      'Terlambat',
      'Lupa Absen',
      'Lapangan Pagi',
      'Pulang Cepat',
      'Tdk Absen Sore',
      'Lapangan Sore',
      'Sakit',
      'Perjadin',
      'Tdk Masuk',
      'Cuti',
      '',
    ]
    const rows = karyawanAbsenRows.map((r) => [
      r.nip,
      r.nama,
      r.cabang,
      blankIfZero(r.warning),
      blankIfZero(r.terlambat),
      blankIfZero(r.lupaAbsen),
      blankIfZero(r.lapanganPagi),
      blankIfZero(r.pulangCepat),
      blankIfZero(r.tidakAbsenSore),
      blankIfZero(r.lapanganSore),
      blankIfZero(r.sakit),
      blankIfZero(r.perjadin),
      blankIfZero(r.tidakMasuk),
      blankIfZero(r.cuti),
      r.totalCatatan,
    ])
    const ws = XLSX.utils.aoa_to_sheet([header1, header2, ...rows])
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      { s: { r: 0, c: 3 }, e: { r: 0, c: 6 } },
      { s: { r: 0, c: 7 }, e: { r: 0, c: 9 } },
      { s: { r: 0, c: 10 }, e: { r: 0, c: 13 } },
      { s: { r: 0, c: 14 }, e: { r: 1, c: 14 } },
    ]
    applyBorders(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Karyawan Absen')
    XLSX.writeFile(wb, 'karyawan-absen.xlsx')
  }

  const thHarianStyle = {
    padding: '5px 7px',
    backgroundColor: '#F8FAFC',
    color: '#0F172A',
    borderColor: '#CBD5E1',
  }
  const tdHarianStyle = {
    padding: '4px 7px',
    borderColor: '#E2E8F0',
    color: '#1E293B',
  }

  return (
    <div style={{ maxWidth: 1850, margin: '0 auto', padding: 16, color: '#0F172A' }}>
      <AdminNav />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <h2 style={{ margin: 0 }}>Dashboard Admin - Rekap Absensi</h2>
      </div>

      {loading && <p style={{ color: '#475569' }}>Memuat data...</p>}
      {errMsg && (
        <p style={{ color: '#991B1B', backgroundColor: '#FEF2F2', padding: '6px 10px', borderRadius: 6, fontWeight: 600 }}>
          {errMsg}
        </p>
      )}

      <div style={{ display: 'flex', gap: 8, margin: '14px 0', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setMode('harian')}
          {...pressHandlers('tab-harian')}
          style={tabButtonStyle('harian')}
        >
          Harian
        </button>
        <button
          type="button"
          onClick={() => setMode('bulanan')}
          {...pressHandlers('tab-bulanan')}
          style={tabButtonStyle('bulanan')}
        >
          Bulanan
        </button>
        <button
          type="button"
          onClick={() => setMode('karyawan_absen')}
          {...pressHandlers('tab-karyawan_absen')}
          style={tabButtonStyle('karyawan_absen')}
        >
          Karyawan Absen
        </button>
        <button
          type="button"
          onClick={handleExportExcel}
          {...pressHandlers('export')}
          style={bevelButtonStyle({
            bg: '#059669',
            border: '#047857',
            color: '#FFFFFF',
            lip: '#065F46',
            pressed: pressedBtn === 'export',
            padding: '7px 14px',
            fontSize: 13,
            borderRadius: 8,
          })}
        >
          Ekspor Excel (.xlsx)
        </button>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          {...pressHandlers('reload')}
          style={bevelButtonStyle({
            bg: '#FFFFFF',
            border: '#64748B',
            color: '#0F172A',
            lip: '#94A3B8',
            pressed: pressedBtn === 'reload',
            disabled: loading,
            padding: '7px 14px',
            fontSize: 13,
            borderRadius: 8,
          })}
        >
          {loading ? 'Memuat...' : 'Muat Ulang'}
        </button>
      </div>

      {(mode === 'harian' || mode === 'bulanan' || mode === 'karyawan_absen') && (
        <div
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: 12,
            padding: 10,
            backgroundColor: '#F8FAFC',
            border: '1px solid #CBD5E1',
            borderRadius: 6,
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Hari</span>
            <select
              value={selectedMonth === 'ALL' ? 'ALL' : selectedDay}
              disabled={selectedMonth === 'ALL'}
              onChange={(e) => setSelectedDay(e.target.value)}
              style={{ padding: '6px 10px' }}
            >
              <option value="ALL">
                {selectedMonth === 'ALL' ? 'Pilih Bulan dulu' : 'Semua Hari'}
              </option>
              {dayOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Bulan</span>
            <select
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value)
                setSelectedDay('ALL')
              }}
              style={{ padding: '6px 10px' }}
            >
              <option value="ALL">Semua Bulan</option>
              {NAMA_BULAN.map((nama, idx) => {
                const val = String(idx + 1).padStart(2, '0')
                return (
                  <option key={val} value={val}>
                    {nama}
                  </option>
                )
              })}
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Tahun</span>
            <select
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(e.target.value)
                setSelectedDay('ALL')
              }}
              style={{ padding: '6px 10px' }}
            >
              <option value="ALL">Semua Tahun</option>
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Cabang</span>
            <select
              value={selectedBranch}
              onChange={(e) => {
                setSelectedBranch(e.target.value)
                setSelectedEmployee('ALL')
              }}
              style={{ padding: '6px 10px' }}
            >
              <option value="ALL">Semua Cabang</option>
              {branchOptions.map((br) => (
                <option key={br} value={br}>
                  {br}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Nama Karyawan</span>
            <select
              value={selectedEmployee}
              onChange={(e) => setSelectedEmployee(e.target.value)}
              style={{ padding: '6px 10px' }}
            >
              <option value="ALL">Semua Karyawan</option>
              {employeeOptions.map((nm) => (
                <option key={nm} value={nm}>
                  {nm}
                </option>
              ))}
            </select>
          </label>

          {mode === 'bulanan' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginLeft: 8,
              }}
            >
              <span style={{ fontWeight: 600 }}>Average Hari Kerja</span>
              <span
                style={{
                  padding: '6px 12px',
                  backgroundColor: '#F1F5F9',
                  border: '1px solid #CBD5E1',
                  borderRadius: 4,
                  fontWeight: 700,
                }}
              >
                {bulananSummary.avgHariKerjaLabel}
              </span>
            </div>
          )}
        </div>
      )}

      {mode === 'harian' && (
        <div style={{ overflowX: 'auto' }}>
          <table
            border="1"
            style={{
              borderCollapse: 'collapse',
              borderColor: '#CBD5E1',
              width: '100%',
              whiteSpace: 'nowrap',
              fontSize: 12.5,
              backgroundColor: '#FFFFFF',
            }}
          >
            <thead>
              <tr>
                <th rowSpan="2" style={thHarianStyle}>Tanggal</th>
                <th rowSpan="2" style={thHarianStyle}>NIP</th>
                <th rowSpan="2" style={thHarianStyle}>Pegawai</th>
                <th rowSpan="2" style={thHarianStyle}>Cabang</th>
                <th colSpan="2" style={thHarianStyle}>Masuk</th>
                <th colSpan="2" style={thHarianStyle}>Pulang</th>
                <th colSpan="4" style={thHarianStyle}>Ijin</th>
                <th rowSpan="2" style={thHarianStyle}>Sisa Cuti</th>
                <th colSpan="7" style={thHarianStyle}>Potongan</th>
                {isAdmin1 && <th colSpan="6" style={thHarianStyle}>ACC</th>}
              </tr>
              <tr>
                <th style={thHarianStyle}>Jam</th>
                <th style={thHarianStyle}>Status</th>
                <th style={thHarianStyle}>Jam</th>
                <th style={thHarianStyle}>Status</th>
                <th style={thHarianStyle}>Sakit</th>
                <th style={thHarianStyle}>Perjadin</th>
                <th style={thHarianStyle}>Tdk Masuk</th>
                <th style={thHarianStyle}>Cuti</th>
                <th style={thHarianStyle}>Terlambat</th>
                <th style={thHarianStyle}>Plg Cepat</th>
                <th style={thHarianStyle}>Tdk Masuk</th>
                <th style={thHarianStyle}>Tdk Absen Pagi</th>
                <th style={thHarianStyle}>Tdk Absen Sore</th>
                <th style={thHarianStyle}>Lapangan Pagi</th>
                <th style={thHarianStyle}>Lapangan Sore</th>
                {isAdmin1 && <th style={thHarianStyle}>Terlambat</th>}
                {isAdmin1 && <th style={thHarianStyle}>Plg Cepat</th>}
                {isAdmin1 && <th style={thHarianStyle}>Tdk Absen Pagi</th>}
                {isAdmin1 && <th style={thHarianStyle}>Tdk Absen Sore</th>}
                {isAdmin1 && <th style={thHarianStyle}>Lapangan Pagi</th>}
                {isAdmin1 && <th style={thHarianStyle}>Lapangan Sore</th>}
              </tr>
            </thead>
            <tbody>
              {filteredHarianRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={isAdmin1 ? 26 : 20}
                    style={{ ...tdHarianStyle, textAlign: 'center' }}
                  >
                    Tidak ada data absensi sesuai filter yang dipilih.
                  </td>
                </tr>
              ) : (
                filteredHarianRows.map((r) => {
                  if (r.isMarker) {
                    return (
                      <tr key={r.id}>
                        <td
                          colSpan={isAdmin1 ? 26 : 20}
                          style={{
                            ...tdHarianStyle,
                            ...getMarkerCellStyle(r.markerKind, r.markerLabel),
                          }}
                        >
                          {r.markerLabel}
                        </td>
                      </tr>
                    )
                  }

                  return (
                    <tr
                      key={r.id}
                      style={
                        r.isSyntheticAlfa
                          ? { backgroundColor: '#FDF2F8' }
                          : { backgroundColor: '#FFFFFF' }
                      }
                    >
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.tanggal}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.nip}
                      </td>
                      <td style={tdHarianStyle}>{r.pegawai}</td>
                      <td style={tdHarianStyle}>{r.cabang}</td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.masukJam}
                      </td>
                      <td
                        style={{
                          ...tdHarianStyle,
                          textAlign: 'center',
                          ...getStatusCellStyle(r.masukStatus),
                        }}
                      >
                        {r.masukStatus}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.pulangJam}
                      </td>
                      <td
                        style={{
                          ...tdHarianStyle,
                          textAlign: 'center',
                          ...getStatusCellStyle(r.pulangStatus),
                        }}
                      >
                        {r.pulangStatus}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.ijinSakit}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.ijinPerjadin}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.ijinTidakMasuk}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.ijinCuti}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                        {r.sisaCuti}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potTerlambat
                          ? Number(r.potTerlambat).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potPulangCepat
                          ? Number(r.potPulangCepat).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potTidakMasuk
                          ? Number(r.potTidakMasuk).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potTidakAbsenPagi
                          ? Number(r.potTidakAbsenPagi).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potTidakAbsenSore
                          ? Number(r.potTidakAbsenSore).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potLapanganPagi
                          ? Number(r.potLapanganPagi).toLocaleString('id-ID')
                          : ''}
                      </td>
                      <td style={{ ...tdHarianStyle, textAlign: 'right' }}>
                        {r.potLapanganSore
                          ? Number(r.potLapanganSore).toLocaleString('id-ID')
                          : ''}
                      </td>
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isLateRecord && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={savingId === r.id || r.isApprovedLate}
                                onClick={() => handleLateApproval(r.id, true)}
                                {...pressHandlers(`late-acc-${r.id}`)}
                                style={accBevelStyle(`late-acc-${r.id}`, savingId === r.id || r.isApprovedLate, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={savingId === r.id || !r.isApprovedLate}
                                onClick={() => handleLateApproval(r.id, false)}
                                {...pressHandlers(`late-rej-${r.id}`)}
                                style={accBevelStyle(`late-rej-${r.id}`, savingId === r.id || !r.isApprovedLate, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isEarlyOutRecord && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || r.isApprovedEarlyOut
                                }
                                onClick={() =>
                                  handleEarlyOutApproval(r.id, true)
                                }
                                {...pressHandlers(`early-acc-${r.id}`)}
                                style={accBevelStyle(`early-acc-${r.id}`, savingId === r.id || r.isApprovedEarlyOut, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || !r.isApprovedEarlyOut
                                }
                                onClick={() =>
                                  handleEarlyOutApproval(r.id, false)
                                }
                                {...pressHandlers(`early-rej-${r.id}`)}
                                style={accBevelStyle(`early-rej-${r.id}`, savingId === r.id || !r.isApprovedEarlyOut, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isNoInRecord && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={savingId === r.id || r.isApprovedNoIn}
                                onClick={() => handleNoInApproval(r.id, true)}
                                {...pressHandlers(`noin-acc-${r.id}`)}
                                style={accBevelStyle(`noin-acc-${r.id}`, savingId === r.id || r.isApprovedNoIn, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={savingId === r.id || !r.isApprovedNoIn}
                                onClick={() => handleNoInApproval(r.id, false)}
                                {...pressHandlers(`noin-rej-${r.id}`)}
                                style={accBevelStyle(`noin-rej-${r.id}`, savingId === r.id || !r.isApprovedNoIn, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isNoOutRecord && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={savingId === r.id || r.isApprovedNoOut}
                                onClick={() => handleNoOutApproval(r.id, true)}
                                {...pressHandlers(`noout-acc-${r.id}`)}
                                style={accBevelStyle(`noout-acc-${r.id}`, savingId === r.id || r.isApprovedNoOut, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={savingId === r.id || !r.isApprovedNoOut}
                                onClick={() => handleNoOutApproval(r.id, false)}
                                {...pressHandlers(`noout-rej-${r.id}`)}
                                style={accBevelStyle(`noout-rej-${r.id}`, savingId === r.id || !r.isApprovedNoOut, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isFieldIn && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || r.isApprovedFieldIn
                                }
                                onClick={() => handleFieldInApproval(r.id, true)}
                                {...pressHandlers(`fin-acc-${r.id}`)}
                                style={accBevelStyle(`fin-acc-${r.id}`, savingId === r.id || r.isApprovedFieldIn, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || !r.isApprovedFieldIn
                                }
                                onClick={() =>
                                  handleFieldInApproval(r.id, false)
                                }
                                {...pressHandlers(`fin-rej-${r.id}`)}
                                style={accBevelStyle(`fin-rej-${r.id}`, savingId === r.id || !r.isApprovedFieldIn, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                      {isAdmin1 && (
                        <td style={{ ...tdHarianStyle, textAlign: 'center' }}>
                          {r.isFieldOut && r.canApproveDb ? (
                            <div
                              style={{
                                display: 'flex',
                                gap: 4,
                                justifyContent: 'center',
                              }}
                            >
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || r.isApprovedFieldOut
                                }
                                onClick={() =>
                                  handleFieldOutApproval(r.id, true)
                                }
                                {...pressHandlers(`fout-acc-${r.id}`)}
                                style={accBevelStyle(`fout-acc-${r.id}`, savingId === r.id || r.isApprovedFieldOut, true)}
                              >
                                ACC
                              </button>
                              <button
                                type="button"
                                disabled={
                                  savingId === r.id || !r.isApprovedFieldOut
                                }
                                onClick={() =>
                                  handleFieldOutApproval(r.id, false)
                                }
                                {...pressHandlers(`fout-rej-${r.id}`)}
                                style={accBevelStyle(`fout-rej-${r.id}`, savingId === r.id || !r.isApprovedFieldOut, false)}
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            '-'
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {mode === 'bulanan' && (
        <div style={{ overflowX: 'auto' }}>
          <table
            border="1"
            cellPadding="6"
            style={{
              borderCollapse: 'collapse',
              borderColor: '#CBD5E1',
              width: '100%',
              whiteSpace: 'nowrap',
              backgroundColor: '#FFFFFF',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th rowSpan="2">Bulan</th>
                <th colSpan="4">Masuk</th>
                <th colSpan="3">Pulang</th>
                <th colSpan="4">Ijin</th>
              </tr>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th>Warning</th>
                <th>Terlambat</th>
                <th>Lupa absen</th>
                <th>Lapangan Pagi</th>
                <th>Pulang cepat</th>
                <th>Tidak absen</th>
                <th>Lapangan Sore</th>
                <th>Sakit</th>
                <th>Perjalanan Dinas</th>
                <th>Tidak masuk</th>
                <th>Cuti</th>
              </tr>
            </thead>
            <tbody>
              {bulananSummary.rows.length === 0 ? (
                <tr>
                  <td colSpan="12" style={{ textAlign: 'center' }}>
                    Tidak ada data rekap bulanan sesuai filter yang dipilih.
                  </td>
                </tr>
              ) : (
                <>
                  {bulananSummary.rows.map((row) => (
                    <tr key={row.bulan}>
                      <td style={{ textAlign: 'center' }}>{row.bulanLabel}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.warning)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.terlambat)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.lupaAbsen)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.lapanganPagi)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.pulangCepat)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.tidakAbsen)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.lapanganSore)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.sakit)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.perjadin)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.tidakMasuk)}</td>
                      <td style={{ textAlign: 'center' }}>{blankIfZero(row.cuti)}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700, backgroundColor: '#F1F5F9' }}>
                    <td style={{ textAlign: 'center' }}>Total</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.warning)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.terlambat)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.lupaAbsen)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.lapanganPagi)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.pulangCepat)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.tidakAbsen)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.lapanganSore)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.sakit)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.perjadin)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.tidakMasuk)}</td>
                    <td style={{ textAlign: 'center' }}>{blankIfZero(bulananSummary.total.cuti)}</td>
                  </tr>
                  <tr style={{ fontWeight: 600, backgroundColor: '#F8FAFC' }}>
                    <td style={{ textAlign: 'center' }}>Average /hari</td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.warning}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.terlambat}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.lupaAbsen}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.lapanganPagi}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.pulangCepat}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.tidakAbsen}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.lapanganSore}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.sakit}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.perjadin}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.tidakMasuk}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {bulananSummary.avgPerHari.cuti}
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {mode === 'karyawan_absen' && (
        <div style={{ overflowX: 'auto' }}>
          <table
            border="1"
            cellPadding="6"
            style={{
              borderCollapse: 'collapse',
              borderColor: '#CBD5E1',
              width: '100%',
              whiteSpace: 'nowrap',
              backgroundColor: '#FFFFFF',
            }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th rowSpan="2">NIP</th>
                <th rowSpan="2">Nama Karyawan</th>
                <th rowSpan="2">Cabang</th>
                <th colSpan="4">Status Masuk</th>
                <th colSpan="3">Status Pulang</th>
                <th colSpan="4">Ijin</th>
                <th rowSpan="2">Total Catatan</th>
              </tr>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th>Warning</th>
                <th>Terlambat</th>
                <th>Lupa Absen</th>
                <th>Lapangan Pagi</th>
                <th>Pulang Cepat</th>
                <th>Tdk Absen Sore</th>
                <th>Lapangan Sore</th>
                <th>Sakit</th>
                <th>Perjadin</th>
                <th>Tdk Masuk</th>
                <th>Cuti</th>
              </tr>
            </thead>
            <tbody>
              {karyawanAbsenRows.length === 0 ? (
                <tr>
                  <td colSpan="15" style={{ textAlign: 'center' }}>
                    Tidak ada karyawan dengan status masuk, status pulang, atau ijin pada filter ini.
                  </td>
                </tr>
              ) : (
                karyawanAbsenRows.map((row) => (
                  <tr key={`${row.nip}-${row.nama}-${row.cabang}`}>
                    <td style={{ textAlign: 'right' }}>{row.nip}</td>
                    <td>{row.nama}</td>
                    <td>{row.cabang}</td>
                    <td style={{ textAlign: 'center' }}>{row.warning || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.terlambat || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.lupaAbsen || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.lapanganPagi || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.pulangCepat || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.tidakAbsenSore || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.lapanganSore || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.sakit || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.perjadin || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.tidakMasuk || ''}</td>
                    <td style={{ textAlign: 'center' }}>{row.cuti || ''}</td>
                    <td style={{ textAlign: 'center', fontWeight: 700 }}>
                      {row.totalCatatan}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}