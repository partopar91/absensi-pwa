import { useEffect, useMemo, useRef, useState } from 'react'
import AdminNav from '../components/AdminNav'
import { sb } from '../supabase'
import { buatSlipGajiPdf, buatSlipThrPdf } from '../utils/slipGaji'

// Tanggal hari ini menurut WIB (YYYY-MM-DD)
const hariIniWib = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())

const ACTIVATION_STORAGE_KEY = 'bpr_emp_activation_v1'
const WA_PHONE_STORAGE_KEY = 'bpr_emp_wa_phones_v1'

const DAFTAR_JABATAN = [
  'Komisaris Utama', 'Komisaris', 'Direktur Utama', 'Direktur Kepatuhan', 'PE Audit Intern',
  'PE Kepatuhan (Manajemen Risiko, APU-PPT, SAFT)', 'Head of Credit', 'Head of Operational',
  'Head of Remedial', 'Head of Funding', 'General Affairs & Legal Documentation', 'Branch Manager',
  'Branch Analysis Supervisor', 'Branch Operational Supervisor', 'Accounting', 'Admin Kredit',
  'Customer Service', 'IT', 'Teller', 'Account Officer Lending', 'Account Officer Funding',
  'Remedial', 'Bagian Umum', 'General Support', 'Security', 'Driver', 'Kepala Kantor Kas',
  'Teller Kantor Kas', 'Customer Service Kantor Kas', 'General Support Kantor Kas',
]

const EMPTY_IDENTITY = {
  tanggal_masuk: '',
  mulai_bekerja: '',
  id: null,
  auth_user_id: '',
  email: '',
  wa_phone: '',
  nip: '',
  nama: '',
  jabatan: '',
  no_rekening: '',
  branch_id: '',
  sisa_cuti: 12,
  role: 'user',
  active: true,
}

const EMPTY_AUTH_FORM = {
  nama: '',
  nip: '',
  email: '',
  password: '',
  autoConfirm: true,
}

const EMPTY_SALARY = {
  gaji_pokok: 0,
  tunjangan_jabatan: 0,
  tunjangan_hadir: 0,
  makan_transport: 0,
  insentif_kinerja: 0,
  thr: 0,
  pph_21: 0,
  pph_21_thr: 0,
}

const EMPTY_BPJS_KES = {
  no_bpjs_kesehatan: '',
  premi: 0,
}

const EMPTY_BPJS_TK = {
  no_bpjs_tk: '',
  potongan_bpjs_pensiun: 0,
  potongan_bpjs_tk: 0,
  subsidi_bpjs_pensiun: 0,
  subsidi_bpjs_tk: 0,
  bpjs_kematian: 0,
  bpjs_jkk: 0,
}

const EMPTY_LOAN = {
  id: null,
  saldo_pinjaman: 0,
  angsuran: 0,
  status: 'aktif',
  keterangan: '',
}

const baseCardStyle = {
  borderRadius: 10,
  padding: 12,
  boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
}

const filterCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#F8FAFC',
  border: '1px solid #CBD5E1',
}

const authCreateCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#ECFDF5',
  border: '1px solid #6EE7B7',
}

const identityCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#F4F8FB',
  border: '1px solid #BFDBFE',
}

const salaryCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#FDF8EE',
  border: '1px solid #E6D5B8',
}

const bpjsKesCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#F3FAF7',
  border: '1px solid #C8DFD5',
}

const bpjsTkCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#F5F7FC',
  border: '1px solid #CBD5E1',
}

const loanCardStyle = {
  ...baseCardStyle,
  backgroundColor: '#FDF6F6',
  border: '1px solid #E8D2D5',
}

const subBoxStyle = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #E2E8F0',
  borderRadius: 8,
  padding: '9px 10px',
}

const grid2Style = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 8,
}

const fieldLabelStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  fontSize: 12.5,
  minWidth: 0,
}

const inputStyle = {
  padding: '6px 9px',
  borderRadius: 7,
  border: '1px solid #CBD5E1',
  fontSize: 13,
  backgroundColor: '#FFFFFF',
  color: '#0F172A',
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
}

const disabledInputStyle = {
  ...inputStyle,
  backgroundColor: '#E2E8F0',
  color: '#334155',
  cursor: 'not-allowed',
}

function bevelButtonStyle({
  bg,
  border,
  color,
  lip,
  highlight = 'rgba(255, 255, 255, 0.45)',
  pressed = false,
  disabled = false,
  padding = '7px 13px',
  fontSize = 12.5,
  borderRadius = 7,
  whiteSpace = 'normal',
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

function RequiredStar() {
  return <span style={{ color: '#DC2626', fontWeight: 700 }}>*</span>
}

function parseNum(v, fallback = 0) {
  if (v === null || v === undefined || v === '') return fallback
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback
  const raw = String(v).trim().replace(/\s+/g, '').replace(/Rp/gi, '')
  if (!raw) return fallback

  let normalized = raw
  if (raw.includes(',') && raw.includes('.')) {
    normalized = raw.replace(/\./g, '').replace(',', '.')
  } else if (raw.includes(',')) {
    normalized = raw.replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) {
    normalized = raw.replace(/\./g, '')
  }

  const n = Number(normalized)
  return Number.isFinite(n) ? n : fallback
}

function parseCsvNumOrNull(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const n = parseNum(v, NaN)
  return Number.isFinite(n) ? n : null
}

function normalizeHeaderKey(h) {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function splitCsvLine(line, delimiter) {
  const out = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

function parseCsvRows(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '')
  const lines = clean.split(/\r?\n/).filter((l) => l.trim() !== '')
  if (lines.length < 2) return []

  const delimiter = lines[0].includes(';') ? ';' : ','
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeaderKey)

  return lines.slice(1).map((line, idx) => {
    const vals = splitCsvLine(line, delimiter)
    const row = { _row: idx + 2 }
    headers.forEach((h, i) => {
      if (h) row[h] = vals[i] ?? ''
    })
    return row
  })
}

function pickField(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && String(row[k]).trim() !== '') {
      return row[k]
    }
  }
  return ''
}

function formatIdr(v) {
  const n = parseNum(v, 0)
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(n)
}

function getWibIsoDate(offsetDays = 0) {
  const baseMs = Date.now() + offsetDays * 86400000
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(baseMs))
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  return `${map.year}-${map.month}-${map.day}`
}

function addDaysIso(isoDate, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ''))) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

function formatLocalPhone08(raw) {
  const digits = String(raw || '').replace(/\D+/g, '')
  if (!digits) return ''
  if (digits.startsWith('62')) return `0${digits.slice(2)}`
  if (digits.startsWith('8')) return `0${digits}`
  return digits
}

function normalizeWaPhone(raw) {
  const digits = String(raw || '').replace(/\D+/g, '')
  if (!digits) return ''
  if (digits.startsWith('0')) return `62${digits.slice(1)}`
  if (digits.startsWith('8')) return `62${digits}`
  return digits
}

function generateTempPassword(len = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}

function readJsonStorage(key, fallback = {}) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : fallback
  } catch {
    return fallback
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage quota errors
  }
}

function BoxFeedback({ status }) {
  if (!status?.message) return null
  return (
    <span
      style={{
        fontSize: 12,
        fontWeight: 600,
        color: status.type === 'error' ? '#991B1B' : '#166534',
      }}
    >
      {status.message}
    </span>
  )
}

function RupiahInput({ label, value, onChange }) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(formatIdr(value))

  useEffect(() => {
    if (!focused) {
      setDraft(formatIdr(value))
    }
  }, [value, focused])

  return (
    <label style={fieldLabelStyle}>
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        value={focused ? draft : formatIdr(value)}
        onFocus={() => {
          setFocused(true)
          const n = parseNum(value, 0)
          setDraft(n === 0 ? '' : String(n).replace('.', ','))
        }}
        onChange={(e) => {
          const next = e.target.value
          setDraft(next)
          onChange(parseNum(next, 0))
        }}
        onBlur={() => {
          setFocused(false)
          const parsed = parseNum(draft, 0)
          onChange(parsed)
          setDraft(formatIdr(parsed))
        }}
        style={inputStyle}
      />
    </label>
  )
}

export default function AdminKaryawan() {
  const [slipMonth, setSlipMonth] = useState(() => hariIniWib().slice(0, 7))
  const [slipYear, setSlipYear] = useState(() => hariIniWib().slice(0, 4))
  const [slipBusy, setSlipBusy] = useState('')
  const [slipInfo, setSlipInfo] = useState('')
  const [rows, setRows] = useState([])
  const [branches, setBranches] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [filterBranchId, setFilterBranchId] = useState('')
  const [filterJabatan, setFilterJabatan] = useState('')
  const [searchName, setSearchName] = useState('')
  const [isNewMode, setIsNewMode] = useState(false)
  const [pressedBtn, setPressedBtn] = useState('')

  const [activationMap, setActivationMap] = useState(() =>
    readJsonStorage(ACTIVATION_STORAGE_KEY, {})
  )
  const [waPhones, setWaPhones] = useState(() =>
    readJsonStorage(WA_PHONE_STORAGE_KEY, {})
  )
  const [tempInitialPassword, setTempInitialPassword] = useState('')
  const [resetPasswordInput, setResetPasswordInput] = useState('')
  const [resettingPassword, setResettingPassword] = useState(false)
  const [copiedWaText, setCopiedWaText] = useState(false)

  // Modal Delete Berlapis (checkbox)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [deleteAckChecked, setDeleteAckChecked] = useState(false)
  const [deletingEmp, setDeletingEmp] = useState(false)

  const salaryCsvRef = useRef(null)
  const bpjsKesCsvRef = useRef(null)
  const bpjsTkCsvRef = useRef(null)
  const loanCsvRef = useRef(null)

  const [importingBox, setImportingBox] = useState('')
  const [importReport, setImportReport] = useState(null)

  const [identity, setIdentity] = useState(EMPTY_IDENTITY)
  const [authForm, setAuthForm] = useState(EMPTY_AUTH_FORM)
  const [lockedAuthUserId, setLockedAuthUserId] = useState('')
  const [lockedEmail, setLockedEmail] = useState('')
  const [copiedUuid, setCopiedUuid] = useState(false)

  const [salary, setSalary] = useState(EMPTY_SALARY)
  const [bpjsKes, setBpjsKes] = useState(EMPTY_BPJS_KES)
  const [bpjsTk, setBpjsTk] = useState(EMPTY_BPJS_TK)
  const [loan, setLoan] = useState(EMPTY_LOAN)

  const [loading, setLoading] = useState(false)
  const [creatingAuth, setCreatingAuth] = useState(false)
  const [globalErr, setGlobalErr] = useState('')

  const [saving, setSaving] = useState({
    auth: false,
    identity: false,
    salary: false,
    bpjsKes: false,
    bpjsTk: false,
    loan: false,
  })

  const [feedback, setFeedback] = useState({
    auth: null,
    identity: null,
    salary: null,
    bpjsKes: null,
    bpjsTk: null,
    loan: null,
  })

  const setBoxSaving = (key, val) => setSaving((p) => ({ ...p, [key]: val }))
  const setBoxFeedback = (key, type, message) =>
    setFeedback((p) => ({ ...p, [key]: message ? { type, message } : null }))

  const clearAllFeedback = () =>
    setFeedback({
      auth: null,
      identity: null,
      salary: null,
      bpjsKes: null,
      bpjsTk: null,
      loan: null,
    })

  const pressHandlers = (key) => ({
    onPointerDown: () => setPressedBtn(key),
    onPointerUp: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerLeave: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerCancel: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onBlur: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
  })

  function getEmployeeActivationKey(empId, email) {
    if (empId) return `id:${empId}`
    const em = String(email || '').trim().toLowerCase()
    return em ? `email:${em}` : ''
  }

  function recordActivationLog(empId, email, extra = {}) {
    const key = getEmployeeActivationKey(empId, email)
    if (!key) return
    const activatedDate = getWibIsoDate(0)
    const startAttendanceDate = addDaysIso(activatedDate, 1)
    const nextEntry = {
      activated_at: new Date().toISOString(),
      activated_date_wib: activatedDate,
      start_attendance_h1: startAttendanceDate,
      ...extra,
    }
    setActivationMap((prev) => {
      const next = { ...prev, [key]: nextEntry }
      if (empId && email) {
        next[`email:${String(email).trim().toLowerCase()}`] = nextEntry
      }
      writeJsonStorage(ACTIVATION_STORAGE_KEY, next)
      return next
    })
  }

  function saveWaPhoneLocal(empId, email, phone) {
    const cleaned = formatLocalPhone08(phone)
    setWaPhones((prev) => {
      const next = { ...prev }
      if (empId) next[`id:${empId}`] = cleaned
      const em = String(email || '').trim().toLowerCase()
      if (em) next[`email:${em}`] = cleaned
      writeJsonStorage(WA_PHONE_STORAGE_KEY, next)
      return next
    })
  }

  function applyEmployeeToForms(item) {
    setIsNewMode(false)
    setSelectedId(item.id)
    setGlobalErr('')
    setCopiedUuid(false)
    setCopiedWaText(false)
    setTempInitialPassword('')
    setResetPasswordInput('')
    clearAllFeedback()

    const existingUid = String(item.auth_user_id || '').trim()
    const existingEmail = String(item.email || '').trim().toLowerCase()
    const storedPhones = readJsonStorage(WA_PHONE_STORAGE_KEY, {})
    const savedPhone =
      storedPhones[`id:${item.id}`] ||
      (existingEmail ? storedPhones[`email:${existingEmail}`] : '') ||
      ''
    const resolvedPhone = formatLocalPhone08(item.wa_phone || savedPhone)

    setLockedAuthUserId(existingUid)
    setLockedEmail(existingEmail)
    setAuthForm({ ...EMPTY_AUTH_FORM })

    setIdentity({
      id: item.id,
      auth_user_id: existingUid,
      email: existingEmail,
      wa_phone: resolvedPhone,
      nip: item.nip ?? '',
      nama: item.nama ?? '',
      tanggal_masuk: item.tanggal_masuk ?? '',
      mulai_bekerja: item.mulai_bekerja ?? '',
      jabatan: item.jabatan ?? '',
      no_rekening: item.no_rekening ?? '',
      branch_id: item.branch_id ?? '',
      sisa_cuti: item.sisa_cuti ?? 12,
      role: item.role ?? 'user',
      active: item.active !== false,
    })

    setSalary({
      gaji_pokok: parseNum(item.salary?.gaji_pokok, 0),
      tunjangan_jabatan: parseNum(item.salary?.tunjangan_jabatan, 0),
      tunjangan_hadir: parseNum(item.salary?.tunjangan_hadir, 0),
      makan_transport: parseNum(item.salary?.makan_transport, 0),
      insentif_kinerja: parseNum(item.salary?.insentif_kinerja, 0),
      thr: parseNum(item.salary?.thr, 0),
      pph_21: parseNum(item.salary?.pph_21, 0),
      pph_21_thr: parseNum(item.salary?.pph_21_thr, 0),
    })

    setBpjsKes({
      no_bpjs_kesehatan: item.bpjsKes?.no_bpjs_kesehatan ?? '',
      premi: parseNum(item.bpjsKes?.premi, 0),
    })

    setBpjsTk({
      no_bpjs_tk: item.bpjsTk?.no_bpjs_tk ?? '',
      potongan_bpjs_pensiun: parseNum(item.bpjsTk?.potongan_bpjs_pensiun, 0),
      potongan_bpjs_tk: parseNum(item.bpjsTk?.potongan_bpjs_tk, 0),
      subsidi_bpjs_pensiun: parseNum(item.bpjsTk?.subsidi_bpjs_pensiun, 0),
      subsidi_bpjs_tk: parseNum(item.bpjsTk?.subsidi_bpjs_tk, 0),
      bpjs_kematian: parseNum(item.bpjsTk?.bpjs_kematian, 0),
      bpjs_jkk: parseNum(item.bpjsTk?.bpjs_jkk, 0),
    })

    setLoan({
      id: item.loan?.id ?? null,
      saldo_pinjaman: parseNum(item.loan?.saldo_pinjaman, 0),
      angsuran: parseNum(item.loan?.angsuran, 0),
      status: item.loan?.status ?? 'aktif',
      keterangan: item.loan?.keterangan ?? '',
    })
  }

  async function loadAll(preferredId = '') {
    setLoading(true)
    setGlobalErr('')
    try {
      const [
        { data: emps, error: empErr },
        { data: brs },
        { data: empBrs },
        { data: salaries },
        { data: bpjsKesRows },
        { data: bpjsTkRows },
        { data: loans },
      ] = await Promise.all([
        sb
          .from('employees')
          .select('id, auth_user_id, email, wa_phone, nip, nama, jabatan, no_rekening, sisa_cuti, role, active, tanggal_masuk, mulai_bekerja')
          .order('nama'),
        sb.from('branches').select('id, nama').order('nama'),
        sb.from('employee_branches').select('employee_id, branch_id'),
        sb.from('employee_salaries').select('*'),
        sb.from('employee_bpjs_kesehatan').select('*'),
        sb.from('employee_bpjs_tk').select('*'),
        sb.from('employee_loans').select('*').order('updated_at', { ascending: false }),
      ])
      if (empErr) throw empErr

      const branchList = brs || []
      const branchMap = new Map(branchList.map((b) => [b.id, b.nama]))
      const empBranchMap = new Map((empBrs || []).map((eb) => [eb.employee_id, eb.branch_id]))
      const salMap = new Map((salaries || []).map((x) => [x.employee_id, x]))
      const kesMap = new Map((bpjsKesRows || []).map((x) => [x.employee_id, x]))
      const tkMap = new Map((bpjsTkRows || []).map((x) => [x.employee_id, x]))

      const loanMap = new Map()
      for (const ln of loans || []) {
        if (!loanMap.has(ln.employee_id)) loanMap.set(ln.employee_id, ln)
      }

      const merged = (emps || []).map((e) => {
        const branchId = empBranchMap.get(e.id) || ''
        return {
          ...e,
          branch_id: branchId,
          branch_name: branchMap.get(branchId) || '-',
          salary: salMap.get(e.id) || null,
          bpjsKes: kesMap.get(e.id) || null,
          bpjsTk: tkMap.get(e.id) || null,
          loan: loanMap.get(e.id) || null,
        }
      })

      setBranches(branchList)
      setRows(merged)

      const targetId = preferredId || selectedId
      const activeEmp = merged.find((x) => x.id === targetId) || merged[0]
      if (activeEmp && (preferredId || !isNewMode)) {
        applyEmployeeToForms(activeEmp)
      } else if (!activeEmp && !isNewMode) {
        setSelectedId('')
        setLockedAuthUserId('')
        setLockedEmail('')
        setIdentity({ ...EMPTY_IDENTITY })
        setSalary({ ...EMPTY_SALARY })
        setBpjsKes({ ...EMPTY_BPJS_KES })
        setBpjsTk({ ...EMPTY_BPJS_TK })
        setLoan({ ...EMPTY_LOAN })
      }
    } catch (e) {
      setGlobalErr(e?.message || 'Gagal memuat data karyawan.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function startNewEmployee() {
    setDeleteModalOpen(false)
    setIsNewMode(true)
    setSelectedId('')
    setGlobalErr('')
    setCopiedUuid(false)
    setCopiedWaText(false)
    setTempInitialPassword('')
    setResetPasswordInput('')
    setLockedAuthUserId('')
    setLockedEmail('')
    clearAllFeedback()
    setAuthForm({ ...EMPTY_AUTH_FORM })
    setIdentity({ ...EMPTY_IDENTITY, branch_id: filterBranchId || '' })
    setSalary({ ...EMPTY_SALARY })
    setBpjsKes({ ...EMPTY_BPJS_KES })
    setBpjsTk({ ...EMPTY_BPJS_TK })
    setLoan({ ...EMPTY_LOAN })
    setBoxFeedback(
      'auth',
      'success',
      'Isi nama, NIP, email, dan password, lalu lengkapi datanya.'
    )
  }

  function cancelNewEmployee() {
    setIsNewMode(false)
    setGlobalErr('')
    setCopiedUuid(false)
    setCopiedWaText(false)
    setTempInitialPassword('')
    setResetPasswordInput('')
    setAuthForm({ ...EMPTY_AUTH_FORM })
    clearAllFeedback()

    const target = rows.find((r) => r.id === selectedId) || filteredRows[0] || rows[0]

    if (target) {
      applyEmployeeToForms(target)
    } else {
      setSelectedId('')
      setLockedAuthUserId('')
      setLockedEmail('')
      setIdentity({ ...EMPTY_IDENTITY })
      setSalary({ ...EMPTY_SALARY })
      setBpjsKes({ ...EMPTY_BPJS_KES })
      setBpjsTk({ ...EMPTY_BPJS_TK })
      setLoan({ ...EMPTY_LOAN })
    }
  }

  function openDeleteModal() {
    if (!identity.id || isNewMode) return
    setDeleteAckChecked(false)
    setDeleteModalOpen(true)
  }

  function closeDeleteModal() {
    if (deletingEmp) return
    setDeleteModalOpen(false)
    setDeleteAckChecked(false)
  }

  async function handleConfirmDeleteEmployee() {
    if (!identity.id || deletingEmp || !deleteAckChecked) return

    const targetId = identity.id
    const targetAuthUid = String(identity.auth_user_id || lockedAuthUserId || '').trim()
    const targetEmail = String(identity.email || lockedEmail || '').trim().toLowerCase()
    const targetName = String(identity.nama || 'Karyawan').trim()
    const idCandidates = Array.from(new Set([targetId, targetAuthUid].filter(Boolean)))

    setDeletingEmp(true)
    setGlobalErr('')
    try {
      const childDeletes = [
        sb.from('employee_loans').delete().eq('employee_id', targetId),
        sb.from('employee_bpjs_kesehatan').delete().eq('employee_id', targetId),
        sb.from('employee_bpjs_tk').delete().eq('employee_id', targetId),
        sb.from('employee_salaries').delete().eq('employee_id', targetId),
        sb.from('employee_branches').delete().eq('employee_id', targetId),
        sb.from('leave_requests').delete().in('employee_id', idCandidates),
        sb.from('leaves').delete().in('employee_id', idCandidates),
        sb.from('attendance').delete().in('employee_id', idCandidates),
      ]

      const childResults = await Promise.all(childDeletes)
      const childErr = childResults.find((res) => res?.error)?.error
      if (childErr) throw childErr

      const { error: empErr } = await sb.from('employees').delete().eq('id', targetId)
      if (empErr) throw empErr

      setActivationMap((prev) => {
        const next = { ...prev }
        delete next[`id:${targetId}`]
        if (targetEmail) delete next[`email:${targetEmail}`]
        writeJsonStorage(ACTIVATION_STORAGE_KEY, next)
        return next
      })
      setWaPhones((prev) => {
        const next = { ...prev }
        delete next[`id:${targetId}`]
        if (targetEmail) delete next[`email:${targetEmail}`]
        writeJsonStorage(WA_PHONE_STORAGE_KEY, next)
        return next
      })

      setDeleteModalOpen(false)
      setDeleteAckChecked(false)
      setSelectedId('')
      setIsNewMode(false)
      await loadAll('')
      setBoxFeedback(
        'identity',
        'success',
        `Karyawan "${targetName}" beserta turunan, attendance, dan leave berhasil dihapus.`
      )
    } catch (err) {
      setGlobalErr(err?.message || 'Gagal menghapus data karyawan.')
    } finally {
      setDeletingEmp(false)
    }
  }

  const isAuthIdLocked = Boolean(lockedAuthUserId)
  const isEmailLocked = !isNewMode && Boolean(identity.id) && Boolean(lockedEmail)

  const currentActivation = useMemo(() => {
    const byId = identity.id ? activationMap[`id:${identity.id}`] : null
    if (byId) return byId
    const em = String(identity.email || '').trim().toLowerCase()
    return em ? activationMap[`email:${em}`] || null : null
  }, [activationMap, identity.id, identity.email])

  const todayWib = getWibIsoDate(0)
  const h1Wib = addDaysIso(todayWib, 1)

  function buildCredentialWaMessage() {
    const nama = String(identity.nama || 'Karyawan').trim()
    const nip = String(identity.nip || '-').trim()
    const email = String(identity.email || '-').trim().toLowerCase()
    const pass = String(tempInitialPassword || authForm.password || '').trim()
    const h1Date = currentActivation?.start_attendance_h1 || h1Wib
    const appUrl = typeof window !== 'undefined' ? window.location.origin : ''

    const lines = [
      `Halo ${nama},`,
      `Akun absensi & kepegawaian Anda sudah aktif.`,
      `• NIP: ${nip}`,
      `• Email Login: ${email}`,
    ]
    if (pass) {
      lines.push(`• Password: ${pass}`)
    }
    lines.push(`• Mulai absen efektif: H+1 (${h1Date}, hari aktivasi H+0 tidak memicu Alfa)`)
    if (appUrl) {
      lines.push(`• Link: ${appUrl}`)
    }
    return lines.join('\n')
  }

  function handleSendWaCredentials() {
    const localPhone = formatLocalPhone08(identity.wa_phone || waPhones[`id:${identity.id}`] || '')
    const cleanPhone = normalizeWaPhone(localPhone)
    if (!cleanPhone) {
      setBoxFeedback('identity', 'error', 'Isi No. WA (contoh: 081234567890) dulu sebelum kirim WA.')
      return
    }
    saveWaPhoneLocal(identity.id, identity.email, localPhone)
    const text = buildCredentialWaMessage()
    const url = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
    window.open(url, '_blank', 'noopener,noreferrer')
    recordActivationLog(identity.id, identity.email, { wa_sent_at: new Date().toISOString() })
    setBoxFeedback(
      'identity',
      'success',
      `WA kredensial disiapkan untuk ${localPhone}.`
    )
  }

  async function handleCopyWaMessage() {
    const text = buildCredentialWaMessage()
    try {
      await navigator.clipboard.writeText(text)
      setCopiedWaText(true)
      setTimeout(() => setCopiedWaText(false), 1800)
    } catch {
      setBoxFeedback('identity', 'error', 'Gagal menyalin pesan WA ke clipboard.')
    }
  }

  async function handleResetEmployeePassword() {
    const uid = String(identity.auth_user_id || lockedAuthUserId || '').trim()
    const nextPass = String(resetPasswordInput || '').trim()

    if (!identity.id || !uid) {
      setBoxFeedback('identity', 'error', 'Auth User ID kosong; tidak bisa reset password.')
      return
    }
    if (nextPass.length < 6) {
      setBoxFeedback('identity', 'error', 'Password reset minimal 6 karakter.')
      return
    }

    setResettingPassword(true)
    setBoxFeedback('identity', null, null)
    try {
      const { data, error } = await sb.functions.invoke('reset-employee-password', {
        body: {
          auth_user_id: uid,
          new_password: nextPass,
        },
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)

      setTempInitialPassword(nextPass)
      setResetPasswordInput('')
      setBoxFeedback(
        'identity',
        'success',
        'Password Auth berhasil direset. Klik Salin Pesan WA atau Kirim WA Kredensial.'
      )
    } catch (err) {
      setBoxFeedback('identity', 'error', err?.message || 'Gagal reset password karyawan.')
    } finally {
      setResettingPassword(false)
    }
  }

  async function handleImportBoxCsv(boxKey, file) {
    setImportingBox(boxKey)
    setImportReport(null)
    setBoxFeedback(boxKey, null, null)

    const boxLabelMap = {
      salary: 'Gaji',
      bpjsKes: 'BPJS Kes',
      bpjsTk: 'BPJS TK',
      loan: 'Pinjaman',
    }
    const label = boxLabelMap[boxKey] || boxKey

    try {
      const text = await file.text()
      const csvRows = parseCsvRows(text)
      if (!csvRows.length) {
        throw new Error('File CSV kosong atau tidak memiliki baris data.')
      }

      const byNip = new Map()
      const byEmail = new Map()
      for (const r of rows) {
        if (r.nip) byNip.set(String(r.nip).trim().toLowerCase(), r)
        if (r.email) byEmail.set(String(r.email).trim().toLowerCase(), r)
      }

      let okCount = 0
      const errors = []

      for (const r of csvRows) {
        const nipKey = String(pickField(r, ['nip']) || '').trim().toLowerCase()
        const emailKey = String(pickField(r, ['email', 'email_login']) || '').trim().toLowerCase()
        const emp = (nipKey && byNip.get(nipKey)) || (emailKey && byEmail.get(emailKey))

        if (!emp) {
          errors.push(`Baris ${r._row}: NIP/Email tidak cocok (${nipKey || emailKey || '-'})`)
          continue
        }

        if (boxKey === 'salary') {
          const cur = emp.salary || EMPTY_SALARY
          const rawHadir = pickField(r, ['tunjangan_hadir', 'tujangan_hadir', 'tunjangan_kehadiran'])
          const rawMakan = pickField(r, ['makan_transport', 'makan_dan_transport', 'makan_transportasi'])

          const payload = {
            employee_id: emp.id,
            gaji_pokok: parseCsvNumOrNull(pickField(r, ['gaji_pokok'])) ?? parseNum(cur.gaji_pokok, 0),
            tunjangan_jabatan:
              parseCsvNumOrNull(pickField(r, ['tunjangan_jabatan'])) ?? parseNum(cur.tunjangan_jabatan, 0),
            tunjangan_hadir:
              parseCsvNumOrNull(rawHadir) ?? parseNum(cur.tunjangan_hadir, 0),
            makan_transport:
              parseCsvNumOrNull(rawMakan) ?? parseNum(cur.makan_transport, 0),
            insentif_kinerja:
              parseCsvNumOrNull(pickField(r, ['insentif_kinerja', 'insentif'])) ??
              parseNum(cur.insentif_kinerja, 0),
            thr: parseCsvNumOrNull(pickField(r, ['thr'])) ?? parseNum(cur.thr, 0),
            pph_21: parseCsvNumOrNull(pickField(r, ['pph_21', 'pph21'])) ?? parseNum(cur.pph_21, 0),
            pph_21_thr:
              parseCsvNumOrNull(pickField(r, ['pph_21_thr', 'pph21_thr'])) ??
              parseNum(cur.pph_21_thr, 0),
            updated_at: new Date().toISOString(),
          }

          const { error } = await sb
            .from('employee_salaries')
            .upsert(payload, { onConflict: 'employee_id' })
          if (error) errors.push(`Baris ${r._row} (${emp.nama}): ${error.message}`)
          else okCount++
        }

        if (boxKey === 'bpjsKes') {
          const cur = emp.bpjsKes || EMPTY_BPJS_KES
          const nextNo =
            String(pickField(r, ['no_bpjs_kesehatan', 'no_bpjs_kes']) || '').trim() ||
            cur.no_bpjs_kesehatan ||
            ''
          if (!nextNo) {
            errors.push(`Baris ${r._row} (${emp.nama}): No. BPJS Kesehatan kosong`)
            continue
          }
          const payload = {
            employee_id: emp.id,
            no_bpjs_kesehatan: nextNo,
            premi:
              parseCsvNumOrNull(
                pickField(r, ['premi_bpjs_kesehatan', 'premi_bpjs_kes', 'premi'])
              ) ?? parseNum(cur.premi, 0),
            updated_at: new Date().toISOString(),
          }
          const { error } = await sb
            .from('employee_bpjs_kesehatan')
            .upsert(payload, { onConflict: 'employee_id' })
          if (error) errors.push(`Baris ${r._row} (${emp.nama}): ${error.message}`)
          else okCount++
        }

        if (boxKey === 'bpjsTk') {
          const cur = emp.bpjsTk || EMPTY_BPJS_TK
          const nextNo =
            String(pickField(r, ['no_bpjs_tk', 'no_bpjs_tenaga_kerja']) || '').trim() ||
            cur.no_bpjs_tk ||
            ''
          if (!nextNo) {
            errors.push(`Baris ${r._row} (${emp.nama}): No. BPJS Tenaga Kerja kosong`)
            continue
          }
          const payload = {
            employee_id: emp.id,
            no_bpjs_tk: nextNo,
            potongan_bpjs_pensiun:
              parseCsvNumOrNull(pickField(r, ['potongan_bpjs_pensiun'])) ??
              parseNum(cur.potongan_bpjs_pensiun, 0),
            potongan_bpjs_tk:
              parseCsvNumOrNull(
                pickField(r, [
                  'potongan_bpjs_tk',
                  'potongan_bpjs_tenaga_kerja',
                  'potongan_bpks_tenaga_kerja',
                ])
              ) ?? parseNum(cur.potongan_bpjs_tk, 0),
            subsidi_bpjs_pensiun:
              parseCsvNumOrNull(pickField(r, ['subsidi_bpjs_pensiun'])) ??
              parseNum(cur.subsidi_bpjs_pensiun, 0),
            subsidi_bpjs_tk:
              parseCsvNumOrNull(
                pickField(r, ['subsidi_bpjs_tk', 'subsidi_bpjs_tenaga_kerja'])
              ) ?? parseNum(cur.subsidi_bpjs_tk, 0),
            bpjs_kematian:
              parseCsvNumOrNull(
                pickField(r, ['bpjs_kematian', 'subsidi_bpjs_kematian'])
              ) ?? parseNum(cur.bpjs_kematian, 0),
            bpjs_jkk:
              parseCsvNumOrNull(
                pickField(r, ['bpjs_jkk', 'subsidi_bpjs_jkk'])
              ) ?? parseNum(cur.bpjs_jkk, 0),
            updated_at: new Date().toISOString(),
          }
          const { error } = await sb
            .from('employee_bpjs_tk')
            .upsert(payload, { onConflict: 'employee_id' })
          if (error) errors.push(`Baris ${r._row} (${emp.nama}): ${error.message}`)
          else okCount++
        }

        if (boxKey === 'loan') {
          const cur = emp.loan || EMPTY_LOAN
          const payload = {
            employee_id: emp.id,
            saldo_pinjaman:
              parseCsvNumOrNull(pickField(r, ['saldo_pinjaman'])) ?? parseNum(cur.saldo_pinjaman, 0),
            angsuran: parseCsvNumOrNull(pickField(r, ['angsuran', 'angsuran_bulan'])) ?? parseNum(cur.angsuran, 0),
            status: String(pickField(r, ['status']) || '').trim() || cur.status || 'aktif',
            keterangan: String(pickField(r, ['keterangan']) || '').trim() || cur.keterangan || null,
            updated_at: new Date().toISOString(),
          }
          const { error } = cur.id
            ? await sb
                .from('employee_loans')
                .update(payload)
                .eq('id', cur.id)
                .eq('employee_id', emp.id)
            : await sb.from('employee_loans').insert(payload)
          if (error) errors.push(`Baris ${r._row} (${emp.nama}): ${error.message}`)
          else okCount++
        }
      }

      const summary = `Import ${label}: ${okCount} berhasil, ${errors.length} gagal.`
      setImportReport({ ok: errors.length === 0, summary, errors })
      setBoxFeedback(boxKey, errors.length === 0 ? 'success' : 'error', summary)
      await loadAll(identity.id || '')
    } catch (err) {
      const msg = err?.message || `Gagal mengimpor CSV ${label}.`
      setImportReport({ ok: false, summary: msg, errors: [] })
      setBoxFeedback(boxKey, 'error', msg)
    } finally {
      setImportingBox('')
    }
  }

  // Cari data karyawan yang sudah ada agar tidak pernah dibuat dua kali
  async function handleAdminSlip(jenis) {
    if (!identity.id) return
    setSlipBusy(jenis)
    setSlipInfo('')
    try {
      const { data: emp, error } = await sb
        .from('employees')
        .select('*, employee_branches(branch_id, branches(id, nama))')
        .eq('id', identity.id)
        .single()
      if (error) throw error
      delete emp.created_at // samakan perhitungan dengan slip di halaman karyawan
      const branchId = emp.branch_id || emp.employee_branches?.[0]?.branch_id || ''
      const nama =
        emp.employee_branches?.find((x) => x.branch_id === branchId)?.branches?.nama ||
        emp.employee_branches?.[0]?.branches?.nama
      const opsi = {
        emp,
        selectedBranch: { id: branchId, nama },
        notifyError: (m) => setSlipInfo(m),
        notifyStatus: (m) => setSlipInfo(m),
      }
      if (jenis === 'gaji') {
        const { data: holidays, error: holErr } = await sb.from('holidays').select('*').order('start_date')
        if (holErr) throw holErr
        await buatSlipGajiPdf({ ...opsi, holidays, selectedSlipMonth: slipMonth })
      } else {
        await buatSlipThrPdf({ ...opsi, tahunThr: slipYear })
      }
    } catch (err) {
      setSlipInfo(err?.message || 'Gagal membuat slip.')
    } finally {
      setSlipBusy('')
    }
  }

  async function findEmployeeId(uid, email) {
    for (const [column, value] of [['auth_user_id', uid], ['email', email]]) {
      if (!value) continue
      const { data, error } = await sb.from('employees').select('id').eq(column, value).limit(1)
      if (error) throw error
      if (data?.length) return data[0].id
    }
    return null
  }

  async function handleCreateAuthUser(e) {
    e.preventDefault()
    const cleanEmail = String(authForm.email || '').trim().toLowerCase()
    const cleanPassword = String(authForm.password || '')
    const cleanNama = String(authForm.nama || '').trim()
    const cleanNip = String(authForm.nip || '').trim()
    if (!cleanNama) {
      setBoxFeedback('auth', 'error', 'Nama lengkap wajib diisi.')
      return
    }
    if (!cleanEmail) {
      setBoxFeedback('auth', 'error', 'Email login wajib diisi.')
      return
    }
    if (cleanPassword.length < 6) {
      setBoxFeedback('auth', 'error', 'Password awal minimal 6 karakter.')
      return
    }

    setCreatingAuth(true)
    setBoxSaving('auth', true)
    setBoxFeedback('auth', null, null)
    try {
      // Periksa dulu, supaya tidak ada akun login yang terlanjur dibuat sia-sia
      if (await findEmployeeId('', cleanEmail)) {
        throw new Error('Email sudah dipakai karyawan lain. Pilih namanya di daftar untuk diedit.')
      }
      if (cleanNip) {
        const { data: sameNip, error: nipErr } = await sb
          .from('employees').select('id, nama').eq('nip', cleanNip).limit(1)
        if (nipErr) throw nipErr
        if (sameNip?.length) throw new Error(`NIP ${cleanNip} sudah dipakai ${sameNip[0].nama}.`)
      }

      const { data, error } = await sb.functions.invoke('create-employee-auth', {
        body: {
          email: cleanEmail,
          password: cleanPassword,
          email_confirm: Boolean(authForm.autoConfirm),
        },
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)

      const createdUid = String(data?.auth_user_id || data?.user?.id || '').trim()
      if (!createdUid) {
        throw new Error('Edge Function tidak mengembalikan auth_user_id.')
      }

      // Isi form identitas lebih dulu, sebagai cadangan bila penyimpanan di bawah gagal
      setTempInitialPassword(cleanPassword)
      setIdentity((prev) => ({
        ...prev,
        nama: cleanNama,
        nip: cleanNip,
        email: cleanEmail,
        auth_user_id: createdUid,
      }))
      setLockedAuthUserId(createdUid)
      setAuthForm((prev) => ({ ...prev, password: '' }))

      const base = { email: cleanEmail, auth_user_id: createdUid, nama: cleanNama, nip: cleanNip || null }
      let empId = await findEmployeeId(createdUid, cleanEmail)
      if (empId) {
        const { error: updErr } = await sb.from('employees').update(base).eq('id', empId)
        if (updErr) throw updErr
      } else {
        const { data: inserted, error: insErr } = await sb
          .from('employees')
          .insert({ ...base, role: 'user', active: true, sisa_cuti: 12 })
          .select('id')
          .single()
        if (insErr) throw insErr
        empId = inserted.id
      }
      recordActivationLog(empId, cleanEmail)

      // Langsung masuk mode edit karyawan tersebut
      setIsNewMode(false)
      await loadAll(empId)
      setTempInitialPassword(cleanPassword)
      setBoxFeedback(
        'identity',
        'success',
        'Akun sudah dibuat. Lengkapi data, terutama Mulai Absen, lalu klik Simpan Identitas.'
      )
    } catch (err) {
      setBoxFeedback('auth', 'error', err?.message || 'Gagal membuat akun Auth.')
    } finally {
      setCreatingAuth(false)
      setBoxSaving('auth', false)
    }
  }

  async function handleCopyAuthUserId() {
    const uid = String(identity.auth_user_id || lockedAuthUserId || '').trim()
    if (!uid) return
    try {
      await navigator.clipboard.writeText(uid)
      setCopiedUuid(true)
      setTimeout(() => setCopiedUuid(false), 1800)
    } catch {
      setBoxFeedback('identity', 'error', 'Gagal menyalin UUID ke clipboard.')
    }
  }

  const jabatanOptions = useMemo(() => {
    const base = filterBranchId ? rows.filter((r) => r.branch_id === filterBranchId) : rows
    const unique = new Set(base.map((r) => String(r.jabatan || '').trim()).filter(Boolean))
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'id'))
  }, [rows, filterBranchId])

  const filteredRows = useMemo(() => {
    const q = searchName.trim().toLowerCase()
    return rows.filter((r) => {
      const okBranch = !filterBranchId || r.branch_id === filterBranchId
      const okJabatan = !filterJabatan || String(r.jabatan || '').trim() === filterJabatan
      const okName = !q || String(r.nama || '').toLowerCase().includes(q)
      return okBranch && okJabatan && okName
    })
  }, [rows, filterBranchId, filterJabatan, searchName])

  function handleBranchFilterChange(nextBranchId) {
    setFilterBranchId(nextBranchId)
    setFilterJabatan('')
    const q = searchName.trim().toLowerCase()
    const nextList = rows.filter((r) => {
      const okBranch = !nextBranchId || r.branch_id === nextBranchId
      const okName = !q || String(r.nama || '').toLowerCase().includes(q)
      return okBranch && okName
    })
    if (nextList[0]) {
      applyEmployeeToForms(nextList[0])
    } else {
      setSelectedId('')
    }
  }

  function handleJabatanFilterChange(nextJabatan) {
    setFilterJabatan(nextJabatan)
    const q = searchName.trim().toLowerCase()
    const nextList = rows.filter((r) => {
      const okBranch = !filterBranchId || r.branch_id === filterBranchId
      const okJab = !nextJabatan || String(r.jabatan || '').trim() === nextJabatan
      const okName = !q || String(r.nama || '').toLowerCase().includes(q)
      return okBranch && okJab && okName
    })
    if (nextList[0]) {
      applyEmployeeToForms(nextList[0])
    } else {
      setSelectedId('')
    }
  }

  function handleSearchNameChange(nextQuery) {
    setSearchName(nextQuery)
    const q = nextQuery.trim().toLowerCase()
    const nextList = rows.filter((r) => {
      const okBranch = !filterBranchId || r.branch_id === filterBranchId
      const okJab = !filterJabatan || String(r.jabatan || '').trim() === filterJabatan
      const okName = !q || String(r.nama || '').toLowerCase().includes(q)
      return okBranch && okJab && okName
    })
    if (nextList.length > 0 && !nextList.some((r) => r.id === selectedId)) {
      applyEmployeeToForms(nextList[0])
    }
  }

  async function handleSaveIdentity(e) {
    e.preventDefault()
    if (!String(identity.nama || '').trim()) {
      setBoxFeedback('identity', 'error', 'Nama karyawan wajib diisi.')
      return
    }
    if (!identity.tanggal_masuk) {
      setBoxFeedback('identity', 'error', 'Mulai Absen wajib diisi.')
      return
    }
    setBoxSaving('identity', true)
    setBoxFeedback('identity', null, null)
    try {
      const resolvedEmail = isEmailLocked
        ? lockedEmail
        : String(identity.email || '').trim().toLowerCase() || null
      const formattedWaPhone = formatLocalPhone08(identity.wa_phone) || null

      const empPayload = {
        email: resolvedEmail,
        wa_phone: formattedWaPhone,
        nip: String(identity.nip || '').trim() || null,
        nama: String(identity.nama || '').trim(),
        jabatan: String(identity.jabatan || '').trim() || null,
        no_rekening: String(identity.no_rekening || '').trim() || null,
        sisa_cuti: parseNum(identity.sisa_cuti, 0),
        role: identity.role || 'user',
        active: Boolean(identity.active),
        tanggal_masuk: identity.tanggal_masuk || null,
        mulai_bekerja: identity.mulai_bekerja || null,
      }
      const trimmedUid = String(identity.auth_user_id || lockedAuthUserId || '').trim()
      if (trimmedUid) {
        empPayload.auth_user_id = trimmedUid
      }

      let empId = identity.id || (await findEmployeeId(trimmedUid, resolvedEmail))
      if (empId) {
        const { error: updErr } = await sb.from('employees').update(empPayload).eq('id', empId)
        if (updErr) throw updErr
      } else {
        const { data: inserted, error: insErr } = await sb
          .from('employees')
          .insert(empPayload)
          .select('id')
          .single()
        if (insErr) throw insErr
        empId = inserted.id
      }

      const { error: delBrErr } = await sb
        .from('employee_branches')
        .delete()
        .eq('employee_id', empId)
      if (delBrErr) throw delBrErr

      if (identity.branch_id) {
        const { error: brErr } = await sb
          .from('employee_branches')
          .insert({ employee_id: empId, branch_id: identity.branch_id })
        if (brErr) throw brErr
      }

      saveWaPhoneLocal(empId, resolvedEmail, formattedWaPhone || '')
      if (empPayload.active) {
        recordActivationLog(empId, resolvedEmail)
      }

      setIsNewMode(false)
      setSelectedId(empId)
      await loadAll(empId)
      setBoxFeedback('identity', 'success', 'Identitas & cabang tersimpan.')
    } catch (err) {
      setBoxFeedback('identity', 'error', err?.message || 'Gagal menyimpan identitas.')
    } finally {
      setBoxSaving('identity', false)
    }
  }

  async function handleSaveSalary(e) {
    e.preventDefault()
    if (!identity.id) {
      setBoxFeedback('salary', 'error', 'Simpan identitas karyawan terlebih dahulu.')
      return
    }
    setBoxSaving('salary', true)
    setBoxFeedback('salary', null, null)
    try {
      const { error } = await sb.from('employee_salaries').upsert(
        {
          employee_id: identity.id,
          gaji_pokok: parseNum(salary.gaji_pokok, 0),
          tunjangan_jabatan: parseNum(salary.tunjangan_jabatan, 0),
          tunjangan_hadir: parseNum(salary.tunjangan_hadir, 0),
          makan_transport: parseNum(salary.makan_transport, 0),
          insentif_kinerja: parseNum(salary.insentif_kinerja, 0),
          thr: parseNum(salary.thr, 0),
          pph_21: parseNum(salary.pph_21, 0),
          pph_21_thr: parseNum(salary.pph_21_thr, 0),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'employee_id' }
      )
      if (error) throw error
      await loadAll(identity.id)
      setBoxFeedback('salary', 'success', 'Gaji & PPh 21 tersimpan.')
    } catch (err) {
      setBoxFeedback('salary', 'error', err?.message || 'Gagal menyimpan gaji.')
    } finally {
      setBoxSaving('salary', false)
    }
  }

  async function handleSaveBpjsKes(e) {
    e.preventDefault()
    if (!identity.id) {
      setBoxFeedback('bpjsKes', 'error', 'Simpan identitas karyawan terlebih dahulu.')
      return
    }
    const noKes = String(bpjsKes.no_bpjs_kesehatan || '').trim()
    if (!noKes) {
      setBoxFeedback('bpjsKes', 'error', 'No. BPJS Kesehatan wajib diisi.')
      return
    }
    setBoxSaving('bpjsKes', true)
    setBoxFeedback('bpjsKes', null, null)
    try {
      const { error } = await sb.from('employee_bpjs_kesehatan').upsert(
        {
          employee_id: identity.id,
          no_bpjs_kesehatan: noKes,
          premi: parseNum(bpjsKes.premi, 0),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'employee_id' }
      )
      if (error) throw error
      await loadAll(identity.id)
      setBoxFeedback('bpjsKes', 'success', 'BPJS Kesehatan tersimpan.')
    } catch (err) {
      setBoxFeedback('bpjsKes', 'error', err?.message || 'Gagal menyimpan BPJS Kesehatan.')
    } finally {
      setBoxSaving('bpjsKes', false)
    }
  }

  async function handleSaveBpjsTk(e) {
    e.preventDefault()
    if (!identity.id) {
      setBoxFeedback('bpjsTk', 'error', 'Simpan identitas karyawan terlebih dahulu.')
      return
    }
    const noTk = String(bpjsTk.no_bpjs_tk || '').trim()
    if (!noTk) {
      setBoxFeedback('bpjsTk', 'error', 'No. BPJS Tenaga Kerja wajib diisi.')
      return
    }
    setBoxSaving('bpjsTk', true)
    setBoxFeedback('bpjsTk', null, null)
    try {
      const { error } = await sb.from('employee_bpjs_tk').upsert(
        {
          employee_id: identity.id,
          no_bpjs_tk: noTk,
          potongan_bpjs_pensiun: parseNum(bpjsTk.potongan_bpjs_pensiun, 0),
          potongan_bpjs_tk: parseNum(bpjsTk.potongan_bpjs_tk, 0),
          subsidi_bpjs_pensiun: parseNum(bpjsTk.subsidi_bpjs_pensiun, 0),
          subsidi_bpjs_tk: parseNum(bpjsTk.subsidi_bpjs_tk, 0),
          bpjs_kematian: parseNum(bpjsTk.bpjs_kematian, 0),
          bpjs_jkk: parseNum(bpjsTk.bpjs_jkk, 0),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'employee_id' }
      )
      if (error) throw error
      await loadAll(identity.id)
      setBoxFeedback('bpjsTk', 'success', 'BPJS Ketenagakerjaan tersimpan.')
    } catch (err) {
      setBoxFeedback('bpjsTk', 'error', err?.message || 'Gagal menyimpan BPJS Tenaga Kerja.')
    } finally {
      setBoxSaving('bpjsTk', false)
    }
  }

  async function handleSaveLoan(e) {
    e.preventDefault()
    if (!identity.id) {
      setBoxFeedback('loan', 'error', 'Simpan identitas karyawan terlebih dahulu.')
      return
    }
    setBoxSaving('loan', true)
    setBoxFeedback('loan', null, null)
    try {
      const payload = {
        employee_id: identity.id,
        saldo_pinjaman: parseNum(loan.saldo_pinjaman, 0),
        angsuran: parseNum(loan.angsuran, 0),
        status: loan.status || 'aktif',
        keterangan: String(loan.keterangan || '').trim() || null,
        updated_at: new Date().toISOString(),
      }
      if (loan.id) {
        const { error } = await sb
          .from('employee_loans')
          .update(payload)
          .eq('id', loan.id)
          .eq('employee_id', identity.id)
        if (error) throw error
      } else {
        const { error } = await sb.from('employee_loans').insert(payload)
        if (error) throw error
      }
      await loadAll(identity.id)
      setBoxFeedback('loan', 'success', 'Pinjaman karyawan tersimpan.')
    } catch (err) {
      setBoxFeedback('loan', 'error', err?.message || 'Gagal menyimpan pinjaman.')
    } finally {
      setBoxSaving('loan', false)
    }
  }

  const anyBusy = Boolean(importingBox) || deletingEmp || resettingPassword
  const canDeleteEmployee = Boolean(identity.id) && !isNewMode
  const deleteReadyToExecute = deleteAckChecked && !deletingEmp

  const primaryBevel = (key, disabled = false) =>
    bevelButtonStyle({
      bg: '#0284C7',
      border: '#0369A1',
      color: '#FFFFFF',
      lip: '#075985',
      pressed: pressedBtn === key,
      disabled,
    })

  const importBevel = (key, disabled = false) =>
    bevelButtonStyle({
      bg: '#F0F9FF',
      border: '#0284C7',
      color: '#0369A1',
      lip: '#075985',
      pressed: pressedBtn === key,
      disabled,
    })

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: 12, color: '#0F172A' }}>
      <AdminNav />

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 20 }}>Manajemen Karyawan</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={startNewEmployee}
            {...pressHandlers('newEmployee')}
            style={bevelButtonStyle({
              bg: '#0284C7',
              border: '#0369A1',
              color: '#FFFFFF',
              lip: '#075985',
              pressed: pressedBtn === 'newEmployee',
              padding: '7px 14px',
              fontSize: 13,
              borderRadius: 8,
            })}
          >
            + Tambah Karyawan Baru
          </button>

          <button
            type="button"
            disabled={!canDeleteEmployee || anyBusy}
            onClick={openDeleteModal}
            {...pressHandlers('deleteEmployee')}
            style={bevelButtonStyle({
              bg: '#FEF2F2',
              border: '#DC2626',
              color: '#991B1B',
              lip: '#B91C1C',
              pressed: pressedBtn === 'deleteEmployee',
              disabled: !canDeleteEmployee || anyBusy,
              padding: '7px 14px',
              fontSize: 13,
              borderRadius: 8,
            })}
          >
            Delete Karyawan
          </button>

          {isNewMode && (
            <button
              type="button"
              onClick={cancelNewEmployee}
              {...pressHandlers('cancelNewEmployee')}
              style={bevelButtonStyle({
                bg: '#FFFFFF',
                border: '#64748B',
                color: '#0F172A',
                lip: '#94A3B8',
                pressed: pressedBtn === 'cancelNewEmployee',
                padding: '7px 14px',
                fontSize: 13,
                borderRadius: 8,
              })}
            >
              Batal
            </button>
          )}
        </div>
      </div>

      {loading && <p style={{ margin: '6px 0' }}>Memuat data...</p>}
      {globalErr && <p style={{ margin: '6px 0', color: '#991B1B', fontWeight: 600 }}>{globalErr}</p>}

      {importReport && (
        <div
          style={{
            marginBottom: 10,
            padding: '9px 12px',
            borderRadius: 8,
            border: `1px solid ${importReport.ok ? '#86EFAC' : '#FCA5A5'}`,
            backgroundColor: importReport.ok ? '#F0FDF4' : '#FEF2F2',
            color: importReport.ok ? '#166534' : '#991B1B',
            fontSize: 12.5,
          }}
        >
          <div style={{ fontWeight: 700 }}>{importReport.summary}</div>
          {importReport.errors?.length > 0 && (
            <ul style={{ margin: '4px 0 0 18px' }}>
              {importReport.errors.slice(0, 8).map((msg, i) => (
                <li key={i}>{msg}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Panel Filter 2x2 */}
      <section style={{ ...filterCardStyle, marginBottom: 10 }}>
        <div style={grid2Style}>
          <label style={fieldLabelStyle}>
            <span>Cabang</span>
            <select
              value={filterBranchId}
              onChange={(e) => handleBranchFilterChange(e.target.value)}
              style={inputStyle}
            >
              <option value="">Semua Cabang</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nama}
                </option>
              ))}
            </select>
          </label>

          <label style={fieldLabelStyle}>
            <span>Jabatan</span>
            <select
              value={filterJabatan}
              onChange={(e) => handleJabatanFilterChange(e.target.value)}
              style={inputStyle}
            >
              <option value="">Semua Jabatan</option>
              {jabatanOptions.map((jab) => (
                <option key={jab} value={jab}>
                  {jab}
                </option>
              ))}
            </select>
          </label>

          <label style={fieldLabelStyle}>
            <span>Nama Karyawan</span>
            <select
              value={isNewMode ? '' : selectedId}
              onChange={(e) => {
                const found = filteredRows.find((r) => r.id === e.target.value)
                if (found) applyEmployeeToForms(found)
              }}
              style={inputStyle}
            >
              {isNewMode && <option value="">-- Mode Karyawan Baru --</option>}
              {filteredRows.length === 0 && <option value="">Tidak ada karyawan cocok</option>}
              {filteredRows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nama}
                </option>
              ))}
            </select>
          </label>

          <label style={fieldLabelStyle}>
            <span>Cari</span>
            <input
              type="text"
              placeholder="Ketik nama karyawan..."
              value={searchName}
              onChange={(e) => handleSearchNameChange(e.target.value)}
              style={inputStyle}
            />
          </label>
        </div>
      </section>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* KOTAK 0 (HANYA MUNCUL SAAT + TAMBAH KARYAWAN BARU): BUAT AKUN LOGIN (AUTH) */}
        {isNewMode && (
          <form
            onSubmit={handleCreateAuthUser}
            style={{ ...authCreateCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}
          >
            <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>Buat Akun Login (Auth)</h3>

            <div style={grid2Style}>
              <label style={fieldLabelStyle}>
                <span>
                  Nama Lengkap <RequiredStar />
                </span>
                <input
                  type="text"
                  required
                  placeholder="Nama karyawan"
                  value={authForm.nama}
                  onChange={(e) => {
                    const next = e.target.value
                    setAuthForm((prev) => ({ ...prev, nama: next }))
                    setIdentity((prev) => ({ ...prev, nama: next }))
                  }}
                  style={inputStyle}
                />
              </label>

              <label style={fieldLabelStyle}>
                <span>
                  NIP
                </span>
                <input
                  type="text"
                  placeholder="Contoh: 11"
                  value={authForm.nip}
                  onChange={(e) => {
                    const next = e.target.value
                    setAuthForm((prev) => ({ ...prev, nip: next }))
                    setIdentity((prev) => ({ ...prev, nip: next }))
                  }}
                  style={inputStyle}
                />
              </label>

              <label style={fieldLabelStyle}>
                <span>
                  Email Login <RequiredStar />
                </span>
                <input
                  type="email"
                  required
                  placeholder="karyawan@email.com"
                  value={authForm.email}
                  onChange={(e) => {
                    const nextEmail = e.target.value
                    setAuthForm((prev) => ({ ...prev, email: nextEmail }))
                    setIdentity((prev) => ({ ...prev, email: nextEmail }))
                  }}
                  style={inputStyle}
                />
              </label>

              <label style={fieldLabelStyle}>
                <span>
                  Password Awal <RequiredStar />
                </span>
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Minimal 6 karakter"
                  value={authForm.password}
                  onChange={(e) => {
                    const nextPass = e.target.value
                    setAuthForm((prev) => ({ ...prev, password: nextPass }))
                    setTempInitialPassword(nextPass)
                  }}
                  style={inputStyle}
                />
              </label>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={authForm.autoConfirm}
                    onChange={(e) => setAuthForm((prev) => ({ ...prev, autoConfirm: e.target.checked }))}
                  />
                  <span>Auto confirm user (tanpa email konfirmasi)</span>
                </label>
                <BoxFeedback status={feedback.auth} />
              </div>

              <button
                type="submit"
                disabled={creatingAuth || saving.auth}
                {...pressHandlers('createAuth')}
                style={bevelButtonStyle({
                  bg: '#059669',
                  border: '#047857',
                  color: '#FFFFFF',
                  lip: '#065F46',
                  pressed: pressedBtn === 'createAuth',
                  disabled: creatingAuth || saving.auth,
                  padding: '7px 14px',
                })}
              >
                {creatingAuth ? 'Membuat Akun...' : 'Buat Akun Karyawan'}
              </button>
            </div>
          </form>
        )}

        {/* KOTAK 1: IDENTITAS KEPEGAWAIAN */}
        <form onSubmit={handleSaveIdentity} style={{ ...identityCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>Identitas Kepegawaian</h3>

          <div style={grid2Style}>
            <label style={fieldLabelStyle}>
              <span>Nama Lengkap</span>
              <input
                type="text"
                required
                value={identity.nama}
                onChange={(e) => setIdentity({ ...identity, nama: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>NIP</span>
              <input
                type="text"
                value={identity.nip}
                onChange={(e) => setIdentity({ ...identity, nip: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>Jabatan</span>
              <select
                value={identity.jabatan}
                onChange={(e) => setIdentity({ ...identity, jabatan: e.target.value })}
                style={inputStyle}
              >
                <option value="">-- Pilih Jabatan --</option>
                {identity.jabatan && !DAFTAR_JABATAN.includes(identity.jabatan) && (
                  <option value={identity.jabatan}>{identity.jabatan} (lama)</option>
                )}
                {DAFTAR_JABATAN.map((j) => (
                  <option key={j} value={j}>{j}</option>
                ))}
              </select>
            </label>
            <label style={fieldLabelStyle}>
              <span>Cabang</span>
              <select
                value={identity.branch_id}
                onChange={(e) => setIdentity({ ...identity, branch_id: e.target.value })}
                style={inputStyle}
              >
                <option value="">-- Pilih Cabang --</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama}
                  </option>
                ))}
              </select>
            </label>
            <label style={fieldLabelStyle}>
              <span>No. Rekening (BCA)</span>
              <input
                type="text"
                value={identity.no_rekening}
                onChange={(e) => setIdentity({ ...identity, no_rekening: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>No. WA Karyawan (WA kredensial)</span>
              <input
                type="text"
                placeholder="081234567890"
                value={identity.wa_phone}
                onChange={(e) => {
                  const nextPhone = formatLocalPhone08(e.target.value)
                  setIdentity((prev) => ({ ...prev, wa_phone: nextPhone }))
                }}
                onBlur={() => saveWaPhoneLocal(identity.id, identity.email, identity.wa_phone)}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>Status Karyawan</span>
              <select
                value={identity.active ? 'aktif' : 'tidak_aktif'}
                onChange={(e) => setIdentity({ ...identity, active: e.target.value === 'aktif' })}
                style={inputStyle}
              >
                <option value="aktif">Aktif</option>
                <option value="tidak_aktif">Tidak Aktif</option>
              </select>
            </label>
            <label style={fieldLabelStyle}>
              <span>Role</span>
              <select
                value={identity.role}
                onChange={(e) => setIdentity({ ...identity, role: e.target.value })}
                style={inputStyle}
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label style={fieldLabelStyle}>
              <span>Mulai Absen</span>
              <input
                type="date"
                value={identity.tanggal_masuk || ''}
                onChange={(e) => setIdentity({ ...identity, tanggal_masuk: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>Mulai Bekerja</span>
              <input
                type="date"
                value={identity.mulai_bekerja || ''}
                onChange={(e) => setIdentity({ ...identity, mulai_bekerja: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>Sisa Cuti</span>
              <input
                type="number"
                value={identity.sisa_cuti}
                onChange={(e) => setIdentity({ ...identity, sisa_cuti: e.target.value })}
                style={inputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>Email Login (Auth)</span>
              <input
                type="email"
                disabled={isEmailLocked}
                placeholder="nama@email.com"
                value={identity.email}
                onChange={(e) => setIdentity({ ...identity, email: e.target.value })}
                style={isEmailLocked ? disabledInputStyle : inputStyle}
              />
            </label>
            <label style={{ ...fieldLabelStyle, gridColumn: '1 / -1' }}>
              <span>Auth User ID (UUID Auth)</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="text"
                  disabled={isAuthIdLocked}
                  placeholder="Kosongkan atau isi UUID manual jika darurat"
                  value={identity.auth_user_id}
                  onChange={(e) => setIdentity({ ...identity, auth_user_id: e.target.value })}
                  style={isAuthIdLocked ? disabledInputStyle : inputStyle}
                />
                {identity.auth_user_id && (
                  <button
                    type="button"
                    onClick={handleCopyAuthUserId}
                    {...pressHandlers('copyUuid')}
                    style={bevelButtonStyle({
                      bg: copiedUuid ? '#DCFCE7' : '#FFFFFF',
                      border: copiedUuid ? '#16A34A' : '#64748B',
                      color: copiedUuid ? '#166534' : '#0F172A',
                      lip: copiedUuid ? '#15803D' : '#94A3B8',
                      pressed: pressedBtn === 'copyUuid',
                      padding: '6px 10px',
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                    })}
                  >
                    {copiedUuid ? 'Tersalin' : 'Salin'}
                  </button>
                )}
              </div>
            </label>
          </div>

          {/* Info Aktivasi Ringkas & Guard H+1 */}
          <div
            style={{
              ...subBoxStyle,
              backgroundColor: '#F8FAFC',
              fontSize: 12,
            }}
          >
            {identity.tanggal_masuk ? (
              <span>
                Absensi dihitung mulai <b>{identity.tanggal_masuk}</b>
              </span>
            ) : currentActivation?.activated_date_wib ? (
              <span>
                Aktif H+0: <b>{currentActivation.activated_date_wib}</b> - absen H+1 (
                <b>{currentActivation.start_attendance_h1 || h1Wib}</b>)
              </span>
            ) : (
              <span>
                aktivasi hari ini - absen H+1 (<b>{h1Wib}</b>)
              </span>
            )}
          </div>

          {/* RESET PASSWORD MANUAL (ADMIN -> WA) */}
          {!isNewMode && identity.id && (
            <div
              style={{
                ...subBoxStyle,
                backgroundColor: '#FFFBEB',
                borderColor: '#FDE68A',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#92400E' }}>
                Reset Password Manual (Jika User Lupa &amp; Hubungi Admin via WA)
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder="Password baru (min. 6 karakter)"
                  value={resetPasswordInput}
                  onChange={(e) => setResetPasswordInput(e.target.value)}
                  style={{ ...inputStyle, flex: '1 1 220px' }}
                />
                <button
                  type="button"
                  disabled={resettingPassword || anyBusy}
                  onClick={() => setResetPasswordInput(generateTempPassword(10))}
                  {...pressHandlers('genPass')}
                  style={bevelButtonStyle({
                    bg: '#FFFFFF',
                    border: '#D97706',
                    color: '#92400E',
                    lip: '#B45309',
                    pressed: pressedBtn === 'genPass',
                    disabled: resettingPassword || anyBusy,
                    padding: '6px 11px',
                    fontSize: 12,
                    whiteSpace: 'nowrap',
                  })}
                >
                  Acak
                </button>
                <button
                  type="button"
                  disabled={resettingPassword || anyBusy}
                  onClick={handleResetEmployeePassword}
                  {...pressHandlers('resetPass')}
                  style={bevelButtonStyle({
                    bg: '#D97706',
                    border: '#B45306',
                    color: '#FFFFFF',
                    lip: '#92400E',
                    pressed: pressedBtn === 'resetPass',
                    disabled: resettingPassword || anyBusy,
                    padding: '6px 13px',
                    fontSize: 12,
                    whiteSpace: 'nowrap',
                  })}
                >
                  {resettingPassword ? 'Mereset...' : 'Set Password & Siapkan WA'}
                </button>
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <BoxFeedback status={feedback.identity} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={saving.identity || anyBusy}
                {...pressHandlers('saveIdentity')}
                style={primaryBevel('saveIdentity', saving.identity || anyBusy)}
              >
                {saving.identity ? 'Menyimpan...' : 'Simpan Identitas'}
              </button>
              <button
                type="button"
                onClick={handleCopyWaMessage}
                {...pressHandlers('copyWa')}
                style={bevelButtonStyle({
                  bg: copiedWaText ? '#DCFCE7' : '#FFFFFF',
                  border: copiedWaText ? '#16A34A' : '#64748B',
                  color: copiedWaText ? '#166534' : '#0F172A',
                  lip: copiedWaText ? '#15803D' : '#94A3B8',
                  pressed: pressedBtn === 'copyWa',
                  padding: '7px 12px',
                })}
              >
                {copiedWaText ? 'Pesan WA Tersalin' : 'Salin Pesan WA'}
              </button>
              <button
                type="button"
                onClick={handleSendWaCredentials}
                {...pressHandlers('sendWa')}
                style={bevelButtonStyle({
                  bg: '#16A34A',
                  border: '#15803D',
                  color: '#FFFFFF',
                  lip: '#166534',
                  pressed: pressedBtn === 'sendWa',
                  padding: '7px 12px',
                })}
              >
                Kirim WA Kredensial
              </button>
            </div>
          </div>
        </form>

        {/* SLIP KARYAWAN: unduh untuk cek ulang oleh admin */}
        {identity.id && (
          <div style={{ border: '1px solid #c4b5fd', background: '#f5f3ff', borderRadius: 10, padding: 14, display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>Slip Gaji &amp; THR</h3>
            <div style={grid2Style}>
              <label style={fieldLabelStyle}>
                Bulan Slip Gaji
                <input type="month" value={slipMonth} onChange={(e) => setSlipMonth(e.target.value)} style={inputStyle} />
                <button type="button" disabled={Boolean(slipBusy)} onClick={() => handleAdminSlip('gaji')}
                  {...pressHandlers('slip-gaji')}
                  style={bevelButtonStyle({
                    bg: '#2563eb',
                    border: '#1e3a8a',
                    color: '#FFFFFF',
                    lip: '#1e3a8a',
                    pressed: pressedBtn === 'slip-gaji',
                    disabled: Boolean(slipBusy),
                    padding: '10px 14px',
                    fontSize: 14,
                    borderRadius: 8,
                  })}
                >
                  {slipBusy === 'gaji' ? 'Membuat...' : 'Download Slip Gaji'}
                </button>
              </label>
              <label style={fieldLabelStyle}>
                Tahun THR
                <select value={slipYear} onChange={(e) => setSlipYear(e.target.value)} style={inputStyle}>
                  {[-1, 0, 1].map((d) => {
                    const y = String(Number(hariIniWib().slice(0, 4)) + d)
                    return <option key={y} value={y}>{y}</option>
                  })}
                </select>
                <button type="button" disabled={Boolean(slipBusy)} onClick={() => handleAdminSlip('thr')}
                  {...pressHandlers('slip-thr')}
                  style={bevelButtonStyle({
                    bg: '#d97706',
                    border: '#92400e',
                    color: '#FFFFFF',
                    lip: '#92400e',
                    pressed: pressedBtn === 'slip-thr',
                    disabled: Boolean(slipBusy),
                    padding: '10px 14px',
                    fontSize: 14,
                    borderRadius: 8,
                  })}
                >
                  {slipBusy === 'thr' ? 'Membuat...' : 'Download Slip THR'}
                </button>
              </label>
            </div>
            {slipInfo && <div style={{ textAlign: 'center', fontSize: 13 }}>{slipInfo}</div>}
          </div>
        )}

        {/* KOTAK 2: GAJI & POTONGAN */}
        <form onSubmit={handleSaveSalary} style={{ ...salaryCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>Gaji &amp; Potongan</h3>

          <div style={subBoxStyle}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>Komponen Gaji</div>
            <div style={grid2Style}>
              <RupiahInput
                label="Gaji Pokok"
                value={salary.gaji_pokok}
                onChange={(v) => setSalary({ ...salary, gaji_pokok: v })}
              />
              <RupiahInput
                label="Tunjangan Jabatan"
                value={salary.tunjangan_jabatan}
                onChange={(v) => setSalary({ ...salary, tunjangan_jabatan: v })}
              />
              <RupiahInput
                label="Tunjangan Hadir"
                value={salary.tunjangan_hadir}
                onChange={(v) => setSalary({ ...salary, tunjangan_hadir: v })}
              />
              <RupiahInput
                label="Makan & Transport"
                value={salary.makan_transport}
                onChange={(v) => setSalary({ ...salary, makan_transport: v })}
              />
              <RupiahInput
                label="Insentif Kinerja"
                value={salary.insentif_kinerja}
                onChange={(v) => setSalary({ ...salary, insentif_kinerja: v })}
              />
            </div>
          </div>

          <div style={subBoxStyle}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>Remunerasi / THR</div>
            <div style={grid2Style}>
              <RupiahInput
                label="THR"
                value={salary.thr}
                onChange={(v) => setSalary({ ...salary, thr: v })}
              />
              <RupiahInput
                label="PPh 21 THR"
                value={salary.pph_21_thr}
                onChange={(v) => setSalary({ ...salary, pph_21_thr: v })}
              />
            </div>
          </div>

          <div style={subBoxStyle}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>Potongan</div>
            <RupiahInput
              label="PPh 21"
              value={salary.pph_21}
              onChange={(v) => setSalary({ ...salary, pph_21: v })}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <BoxFeedback status={feedback.salary} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={saving.salary || anyBusy}
                {...pressHandlers('saveSalary')}
                style={primaryBevel('saveSalary', saving.salary || anyBusy)}
              >
                {saving.salary ? 'Menyimpan...' : 'Simpan Gaji & Potongan'}
              </button>
              <button
                type="button"
                disabled={saving.salary || anyBusy}
                onClick={() => salaryCsvRef.current?.click()}
                {...pressHandlers('importSalary')}
                style={importBevel('importSalary', saving.salary || anyBusy)}
              >
                {importingBox === 'salary' ? 'Mengimpor...' : 'Import Gaji'}
              </button>
              <input
                ref={salaryCsvRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) handleImportBoxCsv('salary', file)
                }}
              />
            </div>
          </div>
        </form>

        {/* KOTAK 3: BPJS KESEHATAN */}
        <form onSubmit={handleSaveBpjsKes} style={{ ...bpjsKesCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>BPJS Kesehatan</h3>

          <div style={grid2Style}>
            <label style={fieldLabelStyle}>
              <span>
                No. BPJS Kesehatan <RequiredStar />
              </span>
              <input
                type="text"
                required
                value={bpjsKes.no_bpjs_kesehatan}
                onChange={(e) => setBpjsKes({ ...bpjsKes, no_bpjs_kesehatan: e.target.value })}
                style={inputStyle}
              />
            </label>
            <RupiahInput
              label="Premi BPJS Kesehatan"
              value={bpjsKes.premi}
              onChange={(v) => setBpjsKes({ ...bpjsKes, premi: v })}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <BoxFeedback status={feedback.bpjsKes} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={saving.bpjsKes || anyBusy}
                {...pressHandlers('saveBpjsKes')}
                style={primaryBevel('saveBpjsKes', saving.bpjsKes || anyBusy)}
              >
                {saving.bpjsKes ? 'Menyimpan...' : 'Simpan BPJS Kesehatan'}
              </button>
              <button
                type="button"
                disabled={saving.bpjsKes || anyBusy}
                onClick={() => bpjsKesCsvRef.current?.click()}
                {...pressHandlers('importBpjsKes')}
                style={importBevel('importBpjsKes', saving.bpjsKes || anyBusy)}
              >
                {importingBox === 'bpjsKes' ? 'Mengimpor...' : 'Import BPJS Kes'}
              </button>
              <input
                ref={bpjsKesCsvRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) handleImportBoxCsv('bpjsKes', file)
                }}
              />
            </div>
          </div>
        </form>

        {/* KOTAK 4: BPJS KETENAGAKERJAAN */}
        <form onSubmit={handleSaveBpjsTk} style={{ ...bpjsTkCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>BPJS Ketenagakerjaan</h3>

          <label style={fieldLabelStyle}>
            <span>
              No. BPJS Tenaga Kerja <RequiredStar />
            </span>
            <input
              type="text"
              required
              value={bpjsTk.no_bpjs_tk}
              onChange={(e) => setBpjsTk({ ...bpjsTk, no_bpjs_tk: e.target.value })}
              style={inputStyle}
            />
          </label>

          <div style={grid2Style}>
            <div style={{ ...subBoxStyle, display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>Potongan</div>
              <RupiahInput
                label="BPJS Pensiun"
                value={bpjsTk.potongan_bpjs_pensiun}
                onChange={(v) => setBpjsTk({ ...bpjsTk, potongan_bpjs_pensiun: v })}
              />
              <RupiahInput
                label="BPJS Tenaga Kerja"
                value={bpjsTk.potongan_bpjs_tk}
                onChange={(v) => setBpjsTk({ ...bpjsTk, potongan_bpjs_tk: v })}
              />
            </div>

            <div style={{ ...subBoxStyle, display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>Subsidi Perusahaan</div>
              <RupiahInput
                label="BPJS Pensiun"
                value={bpjsTk.subsidi_bpjs_pensiun}
                onChange={(v) => setBpjsTk({ ...bpjsTk, subsidi_bpjs_pensiun: v })}
              />
              <RupiahInput
                label="BPJS Tenaga Kerja"
                value={bpjsTk.subsidi_bpjs_tk}
                onChange={(v) => setBpjsTk({ ...bpjsTk, subsidi_bpjs_tk: v })}
              />
              <RupiahInput
                label="BPJS Kematian"
                value={bpjsTk.bpjs_kematian}
                onChange={(v) => setBpjsTk({ ...bpjsTk, bpjs_kematian: v })}
              />
              <RupiahInput
                label="BPJS JKK"
                value={bpjsTk.bpjs_jkk}
                onChange={(v) => setBpjsTk({ ...bpjsTk, bpjs_jkk: v })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <BoxFeedback status={feedback.bpjsTk} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={saving.bpjsTk || anyBusy}
                {...pressHandlers('saveBpjsTk')}
                style={primaryBevel('saveBpjsTk', saving.bpjsTk || anyBusy)}
              >
                {saving.bpjsTk ? 'Menyimpan...' : 'Simpan BPJS Tenaga Kerja'}
              </button>
              <button
                type="button"
                disabled={saving.bpjsTk || anyBusy}
                onClick={() => bpjsTkCsvRef.current?.click()}
                {...pressHandlers('importBpjsTk')}
                style={importBevel('importBpjsTk', saving.bpjsTk || anyBusy)}
              >
                {importingBox === 'bpjsTk' ? 'Mengimpor...' : 'Import BPJS TK'}
              </button>
              <input
                ref={bpjsTkCsvRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) handleImportBoxCsv('bpjsTk', file)
                }}
              />
            </div>
          </div>
        </form>

        {/* KOTAK 5: PINJAMAN KARYAWAN */}
        <form onSubmit={handleSaveLoan} style={{ ...loanCardStyle, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16, textAlign: 'center' }}>Pinjaman Karyawan</h3>

          <div style={grid2Style}>
            <RupiahInput
              label="Saldo Pinjaman"
              value={loan.saldo_pinjaman}
              onChange={(v) => setLoan({ ...loan, saldo_pinjaman: v })}
            />
            <RupiahInput
              label="Angsuran / Bulan"
              value={loan.angsuran}
              onChange={(v) => setLoan({ ...loan, angsuran: v })}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <BoxFeedback status={feedback.loan} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={saving.loan || anyBusy}
                {...pressHandlers('saveLoan')}
                style={primaryBevel('saveLoan', saving.loan || anyBusy)}
              >
                {saving.loan ? 'Menyimpan...' : 'Simpan Pinjaman'}
              </button>
              <button
                type="button"
                disabled={saving.loan || anyBusy}
                onClick={() => loanCsvRef.current?.click()}
                {...pressHandlers('importLoan')}
                style={importBevel('importLoan', saving.loan || anyBusy)}
              >
                {importingBox === 'loan' ? 'Mengimpor...' : 'Import Pinjaman'}
              </button>
              <input
                ref={loanCsvRef}
                type="file"
                accept=".csv,text/csv"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) handleImportBoxCsv('loan', file)
                }}
              />
            </div>
          </div>
        </form>
      </div>

      {/* POP-UP LAYER KONFIRMASI DELETE KARYAWAN */}
      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-emp-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.58)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 9999,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 460,
              backgroundColor: '#FFFFFF',
              borderRadius: 12,
              border: '2px solid #DC2626',
              padding: 16,
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <h3
              id="delete-emp-title"
              style={{ margin: 0, fontSize: 17, color: '#991B1B', textAlign: 'center' }}
            >
              Konfirmasi Hapus Permanen Karyawan
            </h3>

            <div
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.45,
                color: '#334155',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <div>
                Anda akan menghapus <b>{identity.nama || '-'}</b> (NIP: <b>{identity.nip || '-'}</b>).
              </div>
              <div>Tindakan ini tidak bisa dibatalkan.</div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={deleteAckChecked}
                onChange={(e) => setDeleteAckChecked(e.target.checked)}
                style={{ margin: 0, width: 15, height: 15, flexShrink: 0 }}
              />
              <span>Saya memahami seluruh data karyawan ini akan terhapus.</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                disabled={deletingEmp}
                onClick={closeDeleteModal}
                style={bevelButtonStyle({
                  bg: '#F8FAFC',
                  border: '#94A3B8',
                  color: '#0F172A',
                  lip: '#CBD5E1',
                  disabled: deletingEmp,
                })}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!deleteReadyToExecute}
                onClick={handleConfirmDeleteEmployee}
                style={bevelButtonStyle({
                  bg: '#DC2626',
                  border: '#991B1B',
                  color: '#FFFFFF',
                  lip: '#7F1D1D',
                  disabled: !deleteReadyToExecute,
                })}
              >
                {deletingEmp ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}