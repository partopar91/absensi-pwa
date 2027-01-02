import { useEffect, useState } from 'react'
import AdminNav from '../components/AdminNav'
import { sb } from '../supabase'

const MONTH_OPTIONS = [
  ['01', 'Januari'],
  ['02', 'Februari'],
  ['03', 'Maret'],
  ['04', 'April'],
  ['05', 'Mei'],
  ['06', 'Juni'],
  ['07', 'Juli'],
  ['08', 'Agustus'],
  ['09', 'September'],
  ['10', 'Oktober'],
  ['11', 'November'],
  ['12', 'Desember'],
]

const MONTH_NAME_MAP = new Map(MONTH_OPTIONS)

const cardStyle = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #CBD5E1',
  borderRadius: 12,
  padding: 16,
  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
}

const normalBoxStyle = {
  border: '1px solid #CBD5E1',
  borderRadius: 10,
  padding: 14,
  backgroundColor: '#F4F8FB',
}

const puasaBoxStyle = {
  border: '1px solid #E6D5B8',
  borderRadius: 10,
  padding: 14,
  backgroundColor: '#FDF8EE',
}

const radiusCardStyle = {
  ...cardStyle,
  border: '1px solid #CFE0E8',
  backgroundColor: '#F6FAFC',
}

const holidayCardStyle = {
  ...cardStyle,
  border: '1px solid #C8DFD5',
  backgroundColor: '#F4FAF7',
}

const backupCardStyle = {
  ...cardStyle,
  border: '1px solid #CBD5E1',
  backgroundColor: '#F8FAFC',
}

const inputStyle = {
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #CBD5E1',
  fontSize: 13.5,
  backgroundColor: '#FFFFFF',
  color: '#0F172A',
}

function bevelButtonStyle({
  bg,
  border,
  color,
  lip,
  highlight = 'rgba(255, 255, 255, 0.48)',
  pressed = false,
  disabled = false,
  padding = '10px 14px',
  fontSize = 13.5,
  borderRadius = 10,
  alignSelf,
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
      textAlign: 'center',
      ...(alignSelf ? { alignSelf } : {}),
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
    textAlign: 'center',
    ...(alignSelf ? { alignSelf } : {}),
    cursor: 'pointer',
    boxShadow: pressed
      ? `inset 0 2px 4px rgba(15, 23, 42, 0.24), 0 1px 0 ${lip}`
      : `inset 0 1px 0 ${highlight}, 0 3px 0 ${lip}`,
    transform: pressed ? 'translateY(2px)' : 'translateY(0)',
    transition: 'transform 70ms ease, box-shadow 70ms ease, background-color 120ms ease',
  }
}

function normalizeTimeInput(val, fallback) {
  if (!val) return fallback
  return String(val).slice(0, 5)
}

function normalizeTimeDb(val, fallback) {
  const hhmm = normalizeTimeInput(val, fallback)
  const raw = String(val || '').trim()
  if (/^\d{2}:\d{2}:\d{2}$/.test(raw)) return raw
  return `${hhmm}:00`
}

function normalizeDateInput(val) {
  if (!val) return ''
  return String(val).slice(0, 10)
}

function formatDisplayDate(val) {
  const iso = normalizeDateInput(val)
  if (!iso) return '-'
  const parts = iso.split('-')
  if (parts.length !== 3) return iso
  const [yyyy, mm, dd] = parts
  return `${dd}-${mm}-${yyyy}`
}

function formatHolidayKind(kind) {
  if (kind === 'holiday') return 'Libur Nasional'
  if (kind === 'joint_leave') return 'Cuti Bersama'
  if (kind === 'weekend_override') return 'Masuk Sabtu/Minggu'
  return kind || '-'
}

function sanitizeFilePart(val, fallback = 'NA') {
  const s = String(val || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return s || fallback
}

function getPhotoPathsFromRow(row) {
  const paths = []
  for (const col of [
    'selfie_in',
    'selfie_out',
    'photo_in',
    'photo_out',
    'foto_masuk',
    'foto_pulang',
    'foto_masuk_path',
    'foto_pulang_path',
    'bukti_url',
    'bukti_path',
    'file_path',
  ]) {
    const v = row?.[col]
    if (typeof v === 'string' && v.trim()) paths.push(v.trim())
  }
  return paths
}

function extractEpochMsFromFilename(path) {
  const base = String(path || '').split('/').pop() || ''
  const match = base.match(/^(\d{13}|\d{10})/)
  if (!match) return null
  const num = Number(match[1])
  return match[1].length === 10 ? num * 1000 : num
}

function isPathInYearMonth(path, updatedAt, ym) {
  const [y, m] = ym.split('-').map(Number)
  const startMs = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0)).getTime()
  const endMs = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)).getTime()

  // Folder user/tahun/bulan adalah penentu utama (nama file berisi waktu unggah asli)
  const folder = /(?:^|\/)(\d{4})\/(\d{2})\//.exec(String(path || ''))
  if (folder) return `${folder[1]}-${folder[2]}` === ym

  const fileMs = extractEpochMsFromFilename(path)
  if (fileMs) return fileMs >= startMs && fileMs <= endMs

  if (updatedAt) {
    const updMs = Date.parse(updatedAt)
    if (!Number.isNaN(updMs)) return updMs >= startMs && updMs <= endMs
  }
  return false
}

async function listBucketFilesSafe(bucket, prefix = '') {
  const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000 })
  if (error) {
    return {
      files: [],
      errors: [`${bucket}/${prefix || '.'}: ${error.message}`],
    }
  }

  const files = []
  const errors = []
  for (const item of data || []) {
    const fullPath = prefix ? `${prefix}/${item.name}` : item.name
    if (item.id === null) {
      const sub = await listBucketFilesSafe(bucket, fullPath)
      files.push(...sub.files)
      errors.push(...sub.errors)
    } else {
      files.push({
        bucket,
        path: fullPath,
        updated_at: item.updated_at || item.created_at || '',
      })
    }
  }
  return { files, errors }
}

async function loadJsZipOrNull() {
  try {
    const mod = await import('jszip')
    return mod?.default || mod
  } catch {
    return null
  }
}

// Supabase membatasi baris per permintaan (biasanya 1.000), jadi diambil bertahap sampai habis.
// Urutan tambahan berdasarkan id menjaga agar tidak ada baris terlewat atau dobel.
async function semuaBaris(buatQuery) {
  const semua = []
  for (;;) {
    const { data, error } = await buatQuery()
      .order('id', { ascending: true })
      .range(semua.length, semua.length + 999)
    if (error) return { data: null, error }
    if (!data.length) return { data: semua, error: null }
    semua.push(...data)
  }
}

export default function AdminPengaturan() {
  const [settingsForm, setSettingsForm] = useState({
    in_from: '07:45',
    late_after: '07:59',
    out_from: '17:00',
    radius_m: 50,
  })

  const [outSchedules, setOutSchedules] = useState([])
  const [selectedScheduleIds, setSelectedScheduleIds] = useState([])
  const [puasaForm, setPuasaForm] = useState({
    id: null,
    label: 'Puasa',
    start_date: '',
    end_date: '',
    out_from: '16:30',
  })

  const [branches, setBranches] = useState([])
  const [holidays, setHolidays] = useState([])
  const [selectedHolidayIds, setSelectedHolidayIds] = useState([])
  const [newHoliday, setNewHoliday] = useState({
    start_date: '',
    end_date: '',
    label: '',
    kind: 'holiday',
  })

  const nowDate = new Date()
  const [backupYear, setBackupYear] = useState(String(nowDate.getFullYear()))
  const [backupMonth, setBackupMonth] = useState(
    String(nowDate.getMonth() + 1).padStart(2, '0')
  )
  const [backupBusy, setBackupBusy] = useState('')
  const [downloadProgress, setDownloadProgress] = useState('')

  const [pressedBtn, setPressedBtn] = useState('')
  const [savingNormal, setSavingNormal] = useState(false)
  const [savingPuasa, setSavingPuasa] = useState(false)
  const [deletingCheckedPuasa, setDeletingCheckedPuasa] = useState(false)
  const [savingRadius, setSavingRadius] = useState(false)
  const [savingHoliday, setSavingHoliday] = useState(false)
  const [deletingCheckedHolidays, setDeletingCheckedHolidays] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  const backupYm = `${backupYear}-${backupMonth}`
  const backupLabel = `${MONTH_NAME_MAP.get(backupMonth) || backupMonth} ${backupYear}`
  const backupStart = `${backupYm}-01`
  const backupEnd = new Date(Number(backupYear), Number(backupMonth), 0)
    .toISOString()
    .slice(0, 10)

  const pressHandlers = (key) => ({
    onPointerDown: () => setPressedBtn(key),
    onPointerUp: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerLeave: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerCancel: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onBlur: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
  })

  function applyScheduleToForm(row) {
    if (!row) {
      setPuasaForm({
        id: null,
        label: 'Puasa',
        start_date: '',
        end_date: '',
        out_from: '16:30',
      })
      return
    }
    setPuasaForm({
      id: row.id,
      label: row.label || 'Puasa',
      start_date: normalizeDateInput(row.start_date),
      end_date: normalizeDateInput(row.end_date),
      out_from: normalizeTimeInput(row.out_from, '16:30'),
    })
  }

  async function loadAll(preferredScheduleId = null) {
    setErrMsg('')
    const [
      { data: setRow, error: setErr },
      { data: schedRows, error: schedErr },
      { data: brRows, error: brErr },
      { data: holRows, error: holErr },
    ] = await Promise.all([
      sb.from('settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('out_schedules').select('*').order('start_date', { ascending: false }),
      sb.from('branches').select('id, nama, radius_m').order('nama'),
      sb.from('holidays').select('id, start_date, end_date, label, kind').order('start_date'),
    ])

    const firstErr = setErr || schedErr || brErr || holErr
    if (firstErr) {
      setErrMsg(firstErr.message || 'Gagal memuat data pengaturan.')
    }

    if (setRow) {
      setSettingsForm({
        in_from: normalizeTimeInput(setRow.in_from, '07:45'),
        late_after: normalizeTimeInput(setRow.late_after, '07:59'),
        out_from: normalizeTimeInput(setRow.out_from, '17:00'),
        radius_m: Number(setRow.radius_m) || 50,
      })
    }

    const listSched = schedRows || []
    setOutSchedules(listSched)
    setSelectedScheduleIds((prev) =>
      prev.filter((id) => listSched.some((sc) => sc.id === id))
    )

    const targetId = preferredScheduleId ?? puasaForm.id
    const selected = listSched.find((x) => x.id === targetId) || listSched[0] || null
    applyScheduleToForm(selected)

    setBranches(brRows || [])

    const listHol = holRows || []
    setHolidays(listHol)
    setSelectedHolidayIds((prev) =>
      prev.filter((id) => listHol.some((h) => h.id === id))
    )
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleSaveNormal(e) {
    e.preventDefault()
    setSavingNormal(true)
    setMsg('')
    setErrMsg('')
    try {
      const lateRaw = String(settingsForm.late_after || '').trim()
      const lateDb =
        lateRaw === '07:59'
          ? '07:59:59'
          : normalizeTimeDb(settingsForm.late_after, '07:59')

      const payload = {
        id: 1,
        in_from: normalizeTimeDb(settingsForm.in_from, '07:45'),
        late_after: lateDb,
        out_from: normalizeTimeDb(settingsForm.out_from, '17:00'),
        radius_m: Number(settingsForm.radius_m) || 50,
      }

      const { error } = await sb.from('settings').upsert(payload, { onConflict: 'id' })
      if (error) throw error

      setMsg('Pengaturan kehadiran normal tersimpan.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan pengaturan jam normal.')
    } finally {
      setSavingNormal(false)
    }
  }

  async function handleSavePuasa(e) {
    e.preventDefault()
    if (!puasaForm.start_date || !puasaForm.end_date) {
      setErrMsg('Tanggal mulai dan selesai bulan puasa wajib diisi.')
      return
    }
    setSavingPuasa(true)
    setMsg('')
    setErrMsg('')
    try {
      const payload = {
        label: String(puasaForm.label || 'Puasa').trim() || 'Puasa',
        start_date: puasaForm.start_date,
        end_date: puasaForm.end_date,
        out_from: normalizeTimeDb(puasaForm.out_from, '16:30'),
      }

      let savedId = puasaForm.id
      if (puasaForm.id) {
        const { error } = await sb
          .from('out_schedules')
          .update(payload)
          .eq('id', puasaForm.id)
        if (error) throw error
      } else {
        const { data, error } = await sb
          .from('out_schedules')
          .insert(payload)
          .select('id')
          .single()
        if (error) throw error
        savedId = data.id
      }

      setMsg('Jadwal bulan puasa tersimpan.')
      await loadAll(savedId)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan jadwal bulan puasa.')
    } finally {
      setSavingPuasa(false)
    }
  }

  function toggleScheduleCheck(id) {
    setSelectedScheduleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  function toggleAllScheduleChecks() {
    if (selectedScheduleIds.length === outSchedules.length) {
      setSelectedScheduleIds([])
    } else {
      setSelectedScheduleIds(outSchedules.map((sc) => sc.id))
    }
  }

  async function handleDeleteCheckedPuasa() {
    if (selectedScheduleIds.length === 0) return
    setDeletingCheckedPuasa(true)
    setErrMsg('')
    setMsg('')
    try {
      const { error } = await sb
        .from('out_schedules')
        .delete()
        .in('id', selectedScheduleIds)
      if (error) throw error

      const removedActiveForm = selectedScheduleIds.includes(puasaForm.id)
      setSelectedScheduleIds([])
      setMsg('Jadwal bulan puasa tercentang dihapus.')
      await loadAll(removedActiveForm ? null : puasaForm.id)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus jadwal bulan puasa.')
    } finally {
      setDeletingCheckedPuasa(false)
    }
  }

  async function handleSaveRadius(e) {
    e.preventDefault()
    setSavingRadius(true)
    setMsg('')
    setErrMsg('')
    try {
      for (const b of branches) {
        const { error } = await sb
          .from('branches')
          .update({ radius_m: Number(b.radius_m) || 50 })
          .eq('id', b.id)
        if (error) throw error
      }
      setMsg('Radius cabang tersimpan.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan radius cabang.')
    } finally {
      setSavingRadius(false)
    }
  }

  async function handleAddHoliday(e) {
    e.preventDefault()
    if (!newHoliday.start_date || !newHoliday.label) return
    setSavingHoliday(true)
    setErrMsg('')
    setMsg('')
    try {
      const { error } = await sb.from('holidays').insert({
        start_date: newHoliday.start_date,
        end_date: newHoliday.end_date || newHoliday.start_date,
        label: newHoliday.label.trim(),
        kind: newHoliday.kind,
      })
      if (error) throw error
      setNewHoliday({ start_date: '', end_date: '', label: '', kind: 'holiday' })
      setMsg('Hari libur ditambahkan.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menambahkan hari libur.')
    } finally {
      setSavingHoliday(false)
    }
  }

  function toggleHolidayCheck(id) {
    setSelectedHolidayIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  function toggleAllHolidayChecks() {
    if (selectedHolidayIds.length === holidays.length) {
      setSelectedHolidayIds([])
    } else {
      setSelectedHolidayIds(holidays.map((h) => h.id))
    }
  }

  async function handleDeleteCheckedHolidays() {
    if (selectedHolidayIds.length === 0) return
    setDeletingCheckedHolidays(true)
    setErrMsg('')
    setMsg('')
    try {
      const { error } = await sb.from('holidays').delete().in('id', selectedHolidayIds)
      if (error) throw error
      setSelectedHolidayIds([])
      setMsg('Hari libur tercentang dihapus.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus hari libur.')
    } finally {
      setDeletingCheckedHolidays(false)
    }
  }

  async function loadEmployeeAndBranchMaps() {
    const [{ data: empRows }, { data: brRows }] = await Promise.all([
      sb.from('employees').select('id, auth_user_id, nama, branch_id'),
      sb.from('branches').select('id, nama'),
    ])

    const branchMap = new Map()
    for (const b of brRows || []) {
      branchMap.set(String(b.id), b.nama || 'TanpaCabang')
    }

    const empMap = new Map()
    for (const e of empRows || []) {
      const info = {
        nama: e.nama || e.id,
        branch_id: e.branch_id || '',
      }
      if (e.id) empMap.set(String(e.id), info)
      if (e.auth_user_id) empMap.set(String(e.auth_user_id), info)
    }

    return { empMap, branchMap }
  }

  async function collectMonthStorageTargets() {
    const { data: attRows, error: attErr } = await semuaBaris(() =>
      sb
        .from('attendance')
        .select('*')
        .gte('tanggal', backupStart)
        .lte('tanggal', backupEnd)
    )
    if (attErr) throw attErr

    const rows = attRows || []
    const colPaths = new Set(rows.flatMap(getPhotoPathsFromRow))

    const selfiesRes = await listBucketFilesSafe('selfies')
    const buktiRes = await listBucketFilesSafe('Bukti')
    const allFiles = [...selfiesRes.files, ...buktiRes.files]
    const listErrors = [...selfiesRes.errors, ...buktiRes.errors]

    // Dipakai untuk Download dan Hapus: hanya foto milik periode ini
    const targets = allFiles.filter(
      (f) => colPaths.has(f.path) || isPathInYearMonth(f.path, f.updated_at, backupYm)
    )

    return { rows, selfiesRes, buktiRes, allFiles, listErrors, targets }
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  function buildCsvFromRows(rows, filename, label) {
    if (!rows.length) {
      setErrMsg(`Tidak ada data ${label} untuk periode ${backupLabel}.`)
      return false
    }
    const headers = Object.keys(rows[0])
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [
      headers.join(';'),
      ...rows.map((r) => headers.map((h) => esc(r[h])).join(';')),
    ].join('\n')

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    triggerBlobDownload(blob, filename)
    return true
  }

  async function handleDownloadAttendanceCsv() {
    const yakin = window.confirm(
      `Apakah Anda yakin ingin mengunduh data absensi periode ${backupLabel}?`
    )
    if (!yakin) return

    setBackupBusy('csv')
    setErrMsg('')
    setMsg('')
    try {
      const [{ data, error }, { empMap, branchMap }] = await Promise.all([
        semuaBaris(() =>
          sb
            .from('attendance')
            .select('*')
            .gte('tanggal', backupStart)
            .lte('tanggal', backupEnd)
            .order('tanggal', { ascending: true })
        ),
        loadEmployeeAndBranchMaps(),
      ])
      if (error) throw error

      const rows = (data || []).map((r) => {
        const empInfo = empMap.get(String(r.employee_id || ''))
        const brId = r.branch_id || empInfo?.branch_id || ''
        return {
          ...r,
          nama_karyawan: empInfo?.nama || '',
          nama_cabang: branchMap.get(String(brId)) || '',
        }
      })

      if (buildCsvFromRows(rows, `attendance_${backupYm}.csv`, 'absensi')) {
        const info = `Data absensi periode ${backupLabel} (${rows.length} baris) sudah diunduh.`
        setMsg(info)
        window.alert(info)
      }
    } catch (err) {
      setErrMsg(err?.message || 'Gagal mengunduh data absensi.')
    } finally {
      setBackupBusy('')
    }
  }

  async function handleDownloadLeavesCsv() {
    const yakin = window.confirm(
      `Apakah Anda yakin ingin mengunduh data ijin periode ${backupLabel}?`
    )
    if (!yakin) return

    setBackupBusy('csvLeaves')
    setErrMsg('')
    setMsg('')
    try {
      const [{ data, error }, { empMap, branchMap }] = await Promise.all([
        semuaBaris(() =>
          sb
            .from('leaves')
            .select('*')
            .gte('tanggal', backupStart)
            .lte('tanggal', backupEnd)
            .order('tanggal', { ascending: true })
        ),
        loadEmployeeAndBranchMaps(),
      ])
      if (error) throw error

      const rows = (data || []).map((r) => {
        const empInfo = empMap.get(String(r.employee_id || ''))
        const brId = r.branch_id || empInfo?.branch_id || ''
        return {
          ...r,
          nama_karyawan: empInfo?.nama || '',
          nama_cabang: branchMap.get(String(brId)) || '',
        }
      })

      if (buildCsvFromRows(rows, `leaves_${backupYm}.csv`, 'ijin')) {
        const info = `Data ijin periode ${backupLabel} (${rows.length} baris) sudah diunduh.`
        setMsg(info)
        window.alert(info)
      }
    } catch (err) {
      setErrMsg(err?.message || 'Gagal mengunduh data ijin.')
    } finally {
      setBackupBusy('')
    }
  }

  // Batas bulan menurut WIB untuk kolom audit_log.waktu
  function getAuditRange() {
    const y = Number(backupYear)
    const m = Number(backupMonth)
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
    return { from: `${backupYm}-01T00:00:00+07:00`, to: `${next}-01T00:00:00+07:00` }
  }

  async function handleDownloadAuditCsv() {
    if (!window.confirm(`Apakah Anda yakin ingin mengunduh audit log periode ${backupLabel}?`)) return

    setBackupBusy('csvAudit')
    setErrMsg('')
    setMsg('')
    try {
      const { from, to } = getAuditRange()
      const all = []
      // Supabase membatasi jumlah baris per permintaan, jadi diambil bertahap
      let lastId = 0
      for (;;) {
        const { data, error } = await sb
          .from('audit_log')
          .select('*')
          .gte('waktu', from)
          .lt('waktu', to)
          .gt('id', lastId)
          .order('id', { ascending: true })
          .limit(1000)
        if (error) throw error
        if (!data?.length) break
        all.push(...data)
        lastId = data[data.length - 1].id
      }

      const rows = all.map((r) => ({
        ...r,
        data_lama: r.data_lama ? JSON.stringify(r.data_lama) : '',
        data_baru: r.data_baru ? JSON.stringify(r.data_baru) : '',
      }))

      if (buildCsvFromRows(rows, `audit_log_${backupYm}.csv`, 'audit log')) {
        const info = `Audit log periode ${backupLabel} (${rows.length} baris) sudah diunduh.`
        setMsg(info)
        window.alert(info)
      }
    } catch (err) {
      setErrMsg(err?.message || 'Gagal mengunduh audit log.')
    } finally {
      setBackupBusy('')
    }
  }

  async function handleDeleteAuditMonth() {
    if (!window.confirm(`Apakah Anda yakin ingin MENGHAPUS audit log periode ${backupLabel}? Pastikan sudah diunduh.`)) return
    if (!window.confirm(`Konfirmasi ulang: hapus permanen audit log periode ${backupLabel}?`)) return

    setBackupBusy('delAudit')
    setErrMsg('')
    setMsg('')
    try {
      const { from, to } = getAuditRange()
      const { error, count } = await sb
        .from('audit_log')
        .delete({ count: 'exact' })
        .gte('waktu', from)
        .lt('waktu', to)
      if (error) throw error
      if (!count) {
        setErrMsg(
          `Tidak ada audit log yang terhapus untuk ${backupLabel}. Periksa apakah datanya ada dan izin hapus (RLS) sudah dibuat.`
        )
        return
      }
      const info = `Audit log periode ${backupLabel} sudah dihapus (${count} baris).`
      setMsg(info)
      window.alert(info)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus audit log.')
    } finally {
      setBackupBusy('')
    }
  }

  async function handleDownloadStoragePhotos() {
    const yakin = window.confirm(
      `Apakah Anda yakin ingin mengunduh foto periode ${backupLabel}?`
    )
    if (!yakin) return

    setBackupBusy('dlPhoto')
    setDownloadProgress('')
    setErrMsg('')
    setMsg('')
    try {
      const [
        { rows, selfiesRes, buktiRes, allFiles, listErrors, targets },
        { empMap, branchMap },
      ] = await Promise.all([collectMonthStorageTargets(), loadEmployeeAndBranchMaps()])

      if (!allFiles.length) {
        setErrMsg(
          `Tidak ada foto terbaca (${listErrors.join(' | ') || 'kosong atau akses ditolak'}).`
        )
        return
      }
      if (!targets.length) {
        setErrMsg(
          `0 foto cocok untuk periode ${backupLabel} (absensi: ${rows.length}, selfies: ${selfiesRes.files.length}, Bukti: ${buktiRes.files.length}).`
        )
        return
      }

      const JSZip = await loadJsZipOrNull()
      const zip = JSZip ? new JSZip() : null

      let processed = 0
      let firstErr = ''
      const failedFiles = []

      for (let i = 0; i < targets.length; i += 1) {
        const f = targets[i]
        setDownloadProgress(`Mengambil ${i + 1}/${targets.length}...`)
        const { data: blob, error } = await sb.storage.from(f.bucket).download(f.path)
        if (error || !blob) {
          const reason = `${f.bucket}/${f.path}: ${error?.message || 'kosong'}`
          if (!firstErr) firstErr = reason
          failedFiles.push(reason)
          continue
        }

        const folderEmpId = f.path.split('/')[0]
        const empInfo = empMap.get(folderEmpId)
        const branchName = branchMap.get(String(empInfo?.branch_id || '')) || 'TanpaCabang'
        const empName = empInfo?.nama || folderEmpId

        const safeName = `${f.bucket}_${backupYm}_${sanitizeFilePart(branchName)}_${sanitizeFilePart(empName)}_${sanitizeFilePart(f.path.replace(/\//g, '_'))}`
        if (zip) {
          zip.file(`${backupYm}/${sanitizeFilePart(branchName)}/${safeName}`, blob)
          processed += 1
        } else {
          triggerBlobDownload(blob, safeName)
          processed += 1
          await new Promise((r) => setTimeout(r, 150))
        }
      }

      if (processed === 0) {
        setErrMsg(`Gagal mengunduh ${targets.length} foto (${firstErr || 'diblokir browser'}).`)
        return
      }

      if (zip) {
        setDownloadProgress('Menyiapkan paket...')
        if (failedFiles.length) {
          zip.file('_errors.txt', failedFiles.join('\n'))
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' })
        triggerBlobDownload(zipBlob, `foto_storage_${backupYm}.zip`)
        const info = `Foto periode ${backupLabel} (${processed}/${targets.length} foto) sudah diunduh.${
          failedFiles.length ? ` Gagal: ${failedFiles.length} foto.` : ''
        }`
        setMsg(info)
        window.alert(info)
      } else {
        const info = `Foto periode ${backupLabel} (${processed}/${targets.length} foto) sudah diunduh.${
          firstErr ? ` Kendala pertama: ${firstErr}` : ''
        }`
        setMsg(info)
        window.alert(info)
      }
    } catch (err) {
      setErrMsg(err?.message || 'Gagal mengunduh foto.')
    } finally {
      setDownloadProgress('')
      setBackupBusy('')
    }
  }

  async function handleDeleteAttendanceMonth() {
    const yakin1 = window.confirm(
      `Apakah Anda yakin ingin MENGHAPUS data absensi periode ${backupLabel}? Pastikan data sudah diunduh.`
    )
    if (!yakin1) return

    const yakin2 = window.confirm(
      `Konfirmasi ulang: hapus permanen data absensi periode ${backupLabel}?`
    )
    if (!yakin2) return

    setBackupBusy('delDb')
    setErrMsg('')
    setMsg('')
    try {
      const { data: deletedRows, error } = await sb
        .from('attendance')
        .delete()
        .gte('tanggal', backupStart)
        .lte('tanggal', backupEnd)
        .select('id')
      if (error) throw error
      const count = deletedRows?.length || 0
      const info = `Data absensi periode ${backupLabel} sudah dihapus (${count} baris).`
      setMsg(info)
      window.alert(info)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus data absensi.')
    } finally {
      setBackupBusy('')
    }
  }

  async function handleDeleteLeavesMonth() {
    const yakin1 = window.confirm(
      `Apakah Anda yakin ingin MENGHAPUS data ijin periode ${backupLabel}? Pastikan data sudah diunduh.`
    )
    if (!yakin1) return

    const yakin2 = window.confirm(
      `Konfirmasi ulang: hapus permanen data ijin periode ${backupLabel}?`
    )
    if (!yakin2) return

    setBackupBusy('delLeaves')
    setErrMsg('')
    setMsg('')
    try {
      const { data: deletedRows, error } = await sb
        .from('leaves')
        .delete()
        .gte('tanggal', backupStart)
        .lte('tanggal', backupEnd)
        .select('id')
      if (error) throw error
      const count = deletedRows?.length || 0
      const info = `Data ijin periode ${backupLabel} sudah dihapus (${count} baris).`
      setMsg(info)
      window.alert(info)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus data ijin.')
    } finally {
      setBackupBusy('')
    }
  }

  async function handleDeleteStoragePhotosMonth() {
    const yakin1 = window.confirm(
      `Apakah Anda yakin ingin MENGHAPUS foto periode ${backupLabel}? Pastikan foto sudah diunduh.`
    )
    if (!yakin1) return

    const yakin2 = window.confirm(
      `Konfirmasi ulang: hapus permanen foto periode ${backupLabel}?`
    )
    if (!yakin2) return

    setBackupBusy('delPhoto')
    setErrMsg('')
    setMsg('')
    try {
      const { targets } = await collectMonthStorageTargets()
      const byBucket = { selfies: [], Bukti: [] }
      for (const f of targets) {
        if (byBucket[f.bucket]) byBucket[f.bucket].push(f.path)
      }

      let deletedCount = 0
      const errors = []
      for (const [bucket, paths] of Object.entries(byBucket)) {
        if (!paths.length) continue
        const { error } = await sb.storage.from(bucket).remove(paths)
        if (error) {
          errors.push(`${bucket}: ${error.message}`)
          continue
        }
        deletedCount += paths.length
      }

      if (errors.length) {
        setErrMsg(`Terhapus ${deletedCount} foto, namun ada kendala: ${errors.join(' | ')}`)
      } else {
        const info = `Foto periode ${backupLabel} sudah dihapus (${deletedCount} foto).`
        setMsg(info)
        window.alert(info)
      }
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus foto.')
    } finally {
      setBackupBusy('')
    }
  }

  const primaryBevel = (key, disabled = false, alignSelf) =>
    bevelButtonStyle({
      bg: '#0284C7',
      border: '#0369A1',
      color: '#FFFFFF',
      lip: '#075985',
      pressed: pressedBtn === key,
      disabled,
      alignSelf,
    })

  const dangerBevel = (key, disabled = false) =>
    bevelButtonStyle({
      bg: '#DC2626',
      border: '#B91C1C',
      color: '#FFFFFF',
      lip: '#991B1B',
      pressed: pressedBtn === key,
      disabled,
    })

  const puasaDeleteDisabled = deletingCheckedPuasa || selectedScheduleIds.length === 0
  const holidayDeleteDisabled = deletingCheckedHolidays || selectedHolidayIds.length === 0
  const backupDisabled = Boolean(backupBusy)

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: 16, color: '#0F172A' }}>
      <AdminNav />

      <div style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, textAlign: 'center' }}>Pengaturan Absensi</h2>
      </div>

      {msg && (
        <p
          style={{
            marginTop: 0,
            marginBottom: 14,
            color: '#166534',
            backgroundColor: '#DCFCE7',
            padding: '8px 12px',
            borderRadius: 8,
            fontWeight: 600,
          }}
        >
          {msg}
        </p>
      )}
      {errMsg && (
        <p
          style={{
            marginTop: 0,
            marginBottom: 14,
            color: '#991B1B',
            backgroundColor: '#FEE2E2',
            padding: '8px 12px',
            borderRadius: 8,
            fontWeight: 600,
          }}
        >
          {errMsg}
        </p>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* KOTAK 1: Jam Kerja Normal + Jam Kerja Bulan Puasa */}
        <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <form
            onSubmit={handleSaveNormal}
            style={{ ...normalBoxStyle, display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <h3 style={{ margin: 0, textAlign: 'center' }}>Jam Kerja &amp; Toleransi (WIB)</h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 12,
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Masuk</span>
                <input
                  type="time"
                  value={settingsForm.in_from}
                  onChange={(e) => setSettingsForm({ ...settingsForm, in_from: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Batas Terlambat</span>
                <input
                  type="time"
                  value={settingsForm.late_after}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, late_after: e.target.value })
                  }
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Pulang</span>
                <input
                  type="time"
                  value={settingsForm.out_from}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, out_from: e.target.value })
                  }
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Radius Default (m)</span>
                <input
                  type="number"
                  value={settingsForm.radius_m}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, radius_m: e.target.value })
                  }
                  style={inputStyle}
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingNormal}
              {...pressHandlers('saveNormal')}
              style={primaryBevel('saveNormal', savingNormal, 'flex-start')}
            >
              {savingNormal ? 'Menyimpan...' : 'Simpan Jam Normal'}
            </button>
          </form>

          <form
            onSubmit={handleSavePuasa}
            style={{ ...puasaBoxStyle, display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <h3 style={{ margin: 0, textAlign: 'center' }}>
              Jam Kerja &amp; Toleransi (WIB) Bulan Puasa
            </h3>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: 12,
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Label</span>
                <input
                  type="text"
                  value={puasaForm.label}
                  onChange={(e) => setPuasaForm({ ...puasaForm, label: e.target.value })}
                  placeholder="Puasa Tahap 2"
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Tanggal Mulai</span>
                <input
                  type="date"
                  value={puasaForm.start_date}
                  onChange={(e) =>
                    setPuasaForm({ ...puasaForm, start_date: e.target.value })
                  }
                  required
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Tanggal Selesai</span>
                <input
                  type="date"
                  value={puasaForm.end_date}
                  onChange={(e) => setPuasaForm({ ...puasaForm, end_date: e.target.value })}
                  required
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Pulang Puasa</span>
                <input
                  type="time"
                  value={puasaForm.out_from}
                  onChange={(e) => setPuasaForm({ ...puasaForm, out_from: e.target.value })}
                  required
                  style={inputStyle}
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => applyScheduleToForm(null)}
                {...pressHandlers('newPuasa')}
                style={bevelButtonStyle({
                  bg: '#F0FDFA',
                  border: '#0F766E',
                  color: '#0F766E',
                  lip: '#115E59',
                  pressed: pressedBtn === 'newPuasa',
                  padding: '10px 14px',
                  fontSize: 13,
                })}
              >
                + Jadwal Baru
              </button>
              <button
                type="submit"
                disabled={savingPuasa}
                {...pressHandlers('savePuasa')}
                style={primaryBevel('savePuasa', savingPuasa)}
              >
                {savingPuasa
                  ? 'Menyimpan...'
                  : puasaForm.id
                    ? 'Update'
                    : 'Simpan Jadwal Puasa'}
              </button>
              <button
                type="button"
                disabled={puasaDeleteDisabled}
                onClick={handleDeleteCheckedPuasa}
                {...pressHandlers('delPuasa')}
                style={bevelButtonStyle({
                  bg: '#FFE4E6',
                  border: '#FDA4AF',
                  color: '#9F1239',
                  lip: '#FB7185',
                  pressed: pressedBtn === 'delPuasa',
                  disabled: puasaDeleteDisabled,
                  padding: '10px 14px',
                })}
              >
                {deletingCheckedPuasa ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>

            {outSchedules.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table
                  border="1"
                  cellPadding="6"
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    borderColor: '#CBD5E1',
                    fontSize: 13,
                    backgroundColor: '#FFFFFF',
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: '#FEF3C7' }}>
                      <th>Label</th>
                      <th>Mulai</th>
                      <th>Selesai</th>
                      <th>Jam Pulang</th>
                      <th style={{ width: 76 }}>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={
                              outSchedules.length > 0 &&
                              selectedScheduleIds.length === outSchedules.length
                            }
                            onChange={toggleAllScheduleChecks}
                          />
                          <span>Hapus</span>
                        </label>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {outSchedules.map((sc) => (
                      <tr
                        key={sc.id}
                        onClick={() => applyScheduleToForm(sc)}
                        style={{
                          backgroundColor: puasaForm.id === sc.id ? '#FEF9C3' : '#FFFFFF',
                          cursor: 'pointer',
                        }}
                      >
                        <td>{sc.label || '-'}</td>
                        <td>{formatDisplayDate(sc.start_date)}</td>
                        <td>{formatDisplayDate(sc.end_date)}</td>
                        <td style={{ textAlign: 'center' }}>
                          {normalizeTimeInput(sc.out_from, '-')}
                        </td>
                        <td
                          style={{ textAlign: 'center' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Pilih hapus ${sc.label || sc.id}`}
                            checked={selectedScheduleIds.includes(sc.id)}
                            onChange={() => toggleScheduleCheck(sc.id)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </form>
        </div>

        {/* KOTAK 2: Radius Cabang */}
        <form
          onSubmit={handleSaveRadius}
          style={{ ...radiusCardStyle, display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <h3 style={{ margin: 0, textAlign: 'center' }}>Radius Cabang</h3>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 10,
            }}
          >
            {branches.map((b, idx) => (
              <label
                key={b.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  fontSize: 13,
                }}
              >
                <span>{b.nama}</span>
                <input
                  type="number"
                  value={b.radius_m ?? 50}
                  onChange={(e) => {
                    const next = [...branches]
                    next[idx] = { ...next[idx], radius_m: e.target.value }
                    setBranches(next)
                  }}
                  style={{ ...inputStyle, width: 88, textAlign: 'right' }}
                />
              </label>
            ))}
          </div>

          <button
            type="submit"
            disabled={savingRadius}
            {...pressHandlers('saveRadius')}
            style={primaryBevel('saveRadius', savingRadius, 'flex-start')}
          >
            {savingRadius ? 'Menyimpan...' : 'Simpan Radius Cabang'}
          </button>
        </form>

        {/* KOTAK 3: Hari Libur & Cuti Bersama */}
        <div style={holidayCardStyle}>
          <h3 style={{ marginTop: 0, textAlign: 'center' }}>Hari Libur &amp; Cuti Bersama</h3>
          <form
            onSubmit={handleAddHoliday}
            style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input
                type="date"
                value={newHoliday.start_date}
                onChange={(e) =>
                  setNewHoliday({ ...newHoliday, start_date: e.target.value })
                }
                required
                style={inputStyle}
              />
              <input
                type="date"
                value={newHoliday.end_date}
                onChange={(e) =>
                  setNewHoliday({ ...newHoliday, end_date: e.target.value })
                }
                style={inputStyle}
              />
              <input
                type="text"
                placeholder="Keterangan libur"
                value={newHoliday.label}
                onChange={(e) => setNewHoliday({ ...newHoliday, label: e.target.value })}
                required
                style={{ ...inputStyle, flex: 1, minWidth: 180 }}
              />
              <select
                value={newHoliday.kind}
                onChange={(e) => setNewHoliday({ ...newHoliday, kind: e.target.value })}
                style={inputStyle}
              >
                <option value="holiday">Libur Nasional</option>
                <option value="joint_leave">Cuti Bersama</option>
                <option value="weekend_override">Masuk Sabtu/Minggu</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="submit"
                disabled={savingHoliday}
                {...pressHandlers('addHoliday')}
                style={bevelButtonStyle({
                  bg: '#CCFBF1',
                  border: '#0F766E',
                  color: '#115E59',
                  lip: '#0F766E',
                  pressed: pressedBtn === 'addHoliday',
                  disabled: savingHoliday,
                  padding: '8px 14px',
                  borderRadius: 8,
                })}
              >
                {savingHoliday ? 'Menyimpan...' : '+ Tambah'}
              </button>
              <button
                type="button"
                disabled={holidayDeleteDisabled}
                onClick={handleDeleteCheckedHolidays}
                {...pressHandlers('delHoliday')}
                style={bevelButtonStyle({
                  bg: '#FFE4E6',
                  border: '#FDA4AF',
                  color: '#9F1239',
                  lip: '#FB7185',
                  pressed: pressedBtn === 'delHoliday',
                  disabled: holidayDeleteDisabled,
                  padding: '8px 14px',
                  borderRadius: 8,
                })}
              >
                {deletingCheckedHolidays ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </form>

          <div style={{ overflowX: 'auto' }}>
            <table
              border="1"
              cellPadding="6"
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                borderColor: '#CBD5E1',
                fontSize: 13,
                backgroundColor: '#FFFFFF',
              }}
            >
              <thead>
                <tr style={{ backgroundColor: '#E6F4EE' }}>
                  <th>Mulai</th>
                  <th>Selesai</th>
                  <th>Keterangan</th>
                  <th>Jenis</th>
                  <th style={{ width: 76 }}>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={
                          holidays.length > 0 &&
                          selectedHolidayIds.length === holidays.length
                        }
                        onChange={toggleAllHolidayChecks}
                      />
                      <span>Hapus</span>
                    </label>
                  </th>
                </tr>
              </thead>
              <tbody>
                {holidays.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDisplayDate(h.start_date)}</td>
                    <td>{formatDisplayDate(h.end_date)}</td>
                    <td>{h.label}</td>
                    <td>{formatHolidayKind(h.kind)}</td>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        aria-label={`Pilih hapus ${h.label || h.id}`}
                        checked={selectedHolidayIds.includes(h.id)}
                        onChange={() => toggleHolidayCheck(h.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* KOTAK 4: Backup & Hapus Data Bulanan */}
        <div
          style={{ ...backupCardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <h3 style={{ margin: 0, textAlign: 'center' }}>Backup &amp; Hapus Data Bulanan</h3>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Tahun</span>
              <select
                value={backupYear}
                onChange={(e) => setBackupYear(e.target.value)}
                style={inputStyle}
              >
                {Array.from({ length: 3 }, (_, i) => String(new Date().getFullYear() - 2 + i)).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Bulan</span>
              <select
                value={backupMonth}
                onChange={(e) => setBackupMonth(e.target.value)}
                style={inputStyle}
              >
                {MONTH_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {val} - {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ textAlign: 'center', fontWeight: 600 }}>Download</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDownloadAttendanceCsv}
              {...pressHandlers('dlCsv')}
              style={{ ...primaryBevel('dlCsv', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'csv' ? 'Mengunduh...' : 'Absensi'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDownloadStoragePhotos}
              {...pressHandlers('dlPhoto')}
              style={{ ...primaryBevel('dlPhoto', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'dlPhoto'
                ? downloadProgress || 'Mengunduh...'
                : 'Foto'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDownloadLeavesCsv}
              {...pressHandlers('dlLeaves')}
              style={{ ...primaryBevel('dlLeaves', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'csvLeaves' ? 'Mengunduh...' : 'Ijin'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDownloadAuditCsv}
              {...pressHandlers('dlAudit')}
              style={{ ...primaryBevel('dlAudit', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'csvAudit' ? 'Mengunduh...' : 'Audit Log'}
            </button>
          </div>

          <div style={{ textAlign: 'center', fontWeight: 600 }}>Hapus</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDeleteAttendanceMonth}
              {...pressHandlers('delDb')}
              style={{ ...dangerBevel('delDb', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'delDb' ? 'Menghapus...' : 'Absensi'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDeleteStoragePhotosMonth}
              {...pressHandlers('delPhoto')}
              style={{ ...dangerBevel('delPhoto', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'delPhoto' ? 'Menghapus...' : 'Foto'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDeleteLeavesMonth}
              {...pressHandlers('delLeaves')}
              style={{ ...dangerBevel('delLeaves', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'delLeaves' ? 'Menghapus...' : 'Ijin'}
            </button>
            <button
              type="button"
              disabled={backupDisabled}
              onClick={handleDeleteAuditMonth}
              {...pressHandlers('delAudit')}
              style={{ ...dangerBevel('delAudit', backupDisabled), width: '100%', paddingLeft: 4, paddingRight: 4 }}
            >
              {backupBusy === 'delAudit' ? 'Menghapus...' : 'Audit Log'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}