import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, set } from 'idb-keyval'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { sb } from '../supabase'
import { kirimAbsen } from '../utils/absenClient'

const fieldStyle = {
  width: '100%',
  padding: 8,
  marginTop: 4,
  boxSizing: 'border-box',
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

function formatNamaBulan(ym) {
  if (!ym || !ym.includes('-')) return ym || '-'
  const [tahun, bulan] = ym.split('-')
  const namaBulan = [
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
  const idx = Number(bulan) - 1
  return `${namaBulan[idx] || bulan} ${tahun}`
}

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
  const navigate = useNavigate()
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const lastGeoRef = useRef({ lat: null, lng: null })

  const [emp, setEmp] = useState(null)
  const [branches, setBranches] = useState([])
  const [branchId, setBranchId] = useState('')
  const [note, setNote] = useState('')

  // GPS otomatis + reverse geocoding alamat untuk Absensi Lapangan
  const [gpsCoords, setGpsCoords] = useState(null)
  const [gpsAddress, setGpsAddress] = useState('')
  const [gpsStatus, setGpsStatus] = useState('Mencari lokasi GPS...')

  // Mode simulasi untuk uji coba lintas hari, bulan, tahun, dan jam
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

  // State untuk download rekap harian PDF per bulan
  const currentMonthDefault = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date())
  }, [])
  const [selectedMonth, setSelectedMonth] = useState(currentMonthDefault)
  const [monthOptions, setMonthOptions] = useState([currentMonthDefault])
  const [downloadingPdf, setDownloadingPdf] = useState(false)

  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [activeKind, setActiveKind] = useState('') // 'in' | 'out' | 'field_in' | 'field_out'

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setIsDark(e.matches)
    setIsDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Deteksi lokasi GPS real + reverse geocoding nama jalan, desa, kecamatan, kabupaten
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
    return {
      meters,
      radius,
      insideRadius: meters <= radius,
      branchName: selectedBranch.nama,
    }
  }, [gpsCoords, selectedBranch])

  async function refreshMonthOptions(employeeObj) {
    if (!employeeObj?.id) return
    const idCandidates = Array.from(
      new Set([employeeObj.id, employeeObj.auth_user_id].filter(Boolean))
    )

    const [{ data: attDates }, { data: lvDates }] = await Promise.all([
      sb.from('attendance').select('tanggal').in('employee_id', idCandidates),
      sb.from('leaves').select('tanggal').in('employee_id', idCandidates),
    ])

    const monthsSet = new Set([currentMonthDefault])
    for (const row of attDates || []) {
      const ym = toIsoDateOnly(row.tanggal).slice(0, 7)
      if (ym) monthsSet.add(ym)
    }
    for (const lv of lvDates || []) {
      for (const dt of getLeaveEntryDates(lv)) {
        const ym = dt.slice(0, 7)
        if (ym) monthsSet.add(ym)
      }
    }

    const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a))
    setMonthOptions(sortedMonths)
    setSelectedMonth((prev) => (sortedMonths.includes(prev) ? prev : sortedMonths[0]))
  }

  useEffect(() => {
    let mounted = true

    async function loadInitial() {
      const {
        data: { user },
      } = await sb.auth.getUser()
      if (!user) return

      const { data: empData, error: empErr } = await sb
        .from('employees')
        .select(
          'id, auth_user_id, nama, nip, role, sisa_cuti, employee_branches(branch_id, branches(id, nama, lat, lng, radius_m))'
        )
        .eq('auth_user_id', user.id)
        .single()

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

  async function handleBranchChange(val) {
    setErrorMsg('')
    setBranchId(val)
    if (val) {
      await set('selected_branch_id', val)
    }
  }

  async function handleAbsen(kind, isField = false) {
    setErrorMsg('')
    setStatusMsg('')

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
        if (kind === 'in') {
          setStatusMsg('Absen masuk Lapangan berhasil.')
        } else {
          setStatusMsg('Absen pulang Lapangan berhasil.')
        }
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
        const baseOutMsg = isEarly ? 'Absen pulang cepat berhasil' : 'Absen pulang berhasil.'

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
      const idCandidates = Array.from(new Set([emp.id, emp.auth_user_id].filter(Boolean)))
      const [yearStr, monthStr] = selectedMonth.split('-')
      const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate()
      const startDate = `${selectedMonth}-01`
      const endDate = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`

      const [{ data: attData, error: attErr }, { data: lvData, error: lvErr }, { data: setData }] =
        await Promise.all([
          sb
            .from('attendance')
            .select('*, branches(nama)')
            .in('employee_id', idCandidates)
            .gte('tanggal', startDate)
            .lte('tanggal', endDate)
            .order('tanggal', { ascending: true })
            .order('masuk_at', { ascending: true }),
          sb.from('leaves').select('*').in('employee_id', idCandidates),
          sb.from('settings').select('out_from').maybeSingle(),
        ])

      if (attErr || lvErr) {
        setErrorMsg(attErr?.message || lvErr?.message || 'Gagal mengambil data rekap harian.')
        return
      }

      const outFromSec = parseTimeToSec(setData?.out_from, 17 * 3600)
      const leaves = (lvData || []).filter(
        (l) => String(l.status || '').trim().toLowerCase() !== 'ditolak'
      )

      const leaveByDate = new Map()
      for (const l of leaves) {
        const cat = getLeaveEntryCategory(l)
        for (const dt of getLeaveEntryDates(l)) {
          if (!leaveByDate.has(dt)) {
            leaveByDate.set(dt, { ...l, _date: dt, _kategori: cat })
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

      const merged = [...(attData || []), ...syntheticLeaveRows].sort((a, b) => {
        const tglA = toIsoDateOnly(a.tanggal)
        const tglB = toIsoDateOnly(b.tanggal)
        if (tglA !== tglB) return tglA.localeCompare(tglB)
        return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
      })

      if (merged.length === 0) {
        setErrorMsg(`Tidak ada data absensi pada bulan ${formatNamaBulan(selectedMonth)}.`)
        return
      }

      let totalSakit = 0
      let totalPerjadin = 0
      let totalIjinTidakMasuk = 0
      let totalCuti = 0
      let totalPotTerlambat = 0
      let totalPotPulangCepat = 0
      let totalPotTidakMasuk = 0
      let totalPotTidakAbsenPagi = 0
      let totalPotTidakAbsenSore = 0
      let totalPotLapanganPagi = 0
      let totalPotLapanganSore = 0

      const bodyRows = merged.map((r) => {
        const tgl = toIsoDateOnly(r.tanggal)
        const izinHariIni = leaveByDate.get(tgl)

        const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
        const isSakit = jenisIzin === 'sakit'
        const isPerjadin = jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
        const isCuti = jenisIzin === 'cuti'
        const isTidakMasukIzin = jenisIzin === 'tidak masuk'
        const adaIzin = isSakit || isPerjadin || isCuti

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
        const fieldInApprovalLower = String(r.field_in_approval || approvalLower || '')
          .trim()
          .toLowerCase()
        const isApprovedFieldIn =
          isFieldIn && (fieldInApprovalLower === 'disetujui' || statusLower === 'lapangan acc')

        const earlyStatusLower = String(r.early_out_status || '').trim().toLowerCase()
        const earlyApprovalLower = String(r.early_out_approval || '').trim().toLowerCase()

        const isFieldOut =
          !adaIzin &&
          !isTidakMasukIzin &&
          (earlyStatusLower === 'lapangan' ||
            earlyStatusLower === 'lapangan acc' ||
            Boolean(r.is_field_out) ||
            Boolean(r.field_out))
        const fieldOutApprovalLower = String(r.field_out_approval || earlyApprovalLower || '')
          .trim()
          .toLowerCase()
        const isApprovedFieldOut =
          isFieldOut &&
          (fieldOutApprovalLower === 'disetujui' || earlyStatusLower === 'lapangan acc')

        const isLateRecord =
          !isFieldIn &&
          ((r.late_minutes || 0) > 0 ||
            statusLower === 'terlambat' ||
            statusLower === 'terlambat acc')
        const isApprovedLate =
          isLateRecord && (approvalLower === 'disetujui' || statusLower === 'terlambat acc')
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
          (noInApprovalLower === 'disetujui' || noInStatusLower === 'tidak absen pagi acc')
        const isUnapprovedNoIn = tidakAbsenPagi && !isApprovedNoIn

        const noOutStatusLower = String(r.no_out_status || '').trim().toLowerCase()
        const noOutApprovalLower = String(r.no_out_approval || '').trim().toLowerCase()
        const isNoOutRecord =
          tidakAbsenSore ||
          noOutStatusLower === 'tidak absen sore' ||
          noOutStatusLower === 'tidak absen sore acc'
        const isApprovedNoOut =
          isNoOutRecord &&
          (noOutApprovalLower === 'disetujui' || noOutStatusLower === 'tidak absen sore acc')
        const isUnapprovedNoOut = isNoOutRecord && !isApprovedNoOut

        let statusMasuk = ''
        if (r.masuk_at) {
          if (isFieldIn) statusMasuk = 'Lapangan'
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
            Number(partsWib[0]) * 3600 + Number(partsWib[1]) * 60 + Number(partsWib[2] || 0)
        }

        const isEarlyOutRecord =
          !adaIzin &&
          !isTidakMasukIzin &&
          !isFieldOut &&
          ((jamPulangDetik !== null && jamPulangDetik < outFromSec) ||
            earlyStatusLower === 'pulang cepat' ||
            earlyStatusLower === 'pulang cepat acc')
        const isApprovedEarlyOut =
          isEarlyOutRecord &&
          (earlyApprovalLower === 'disetujui' || earlyStatusLower === 'pulang cepat acc')
        const isUnapprovedEarlyOut = isEarlyOutRecord && !isApprovedEarlyOut

        const statusPulang = tidakAbsenSore
          ? 'Tidak absen'
          : isFieldOut
            ? 'Lapangan'
            : isEarlyOutRecord
              ? 'Pulang cepat'
              : ''

        const potTerlambat = isUnapprovedLate ? 10000 : 0
        const potPulangCepat = isUnapprovedEarlyOut ? 10000 : 0
        const potTidakMasuk = tidakMasuk ? 50000 : 0
        const potTidakAbsenPagi = isUnapprovedNoIn ? 5000 : 0
        const potTidakAbsenSore = isUnapprovedNoOut ? 5000 : 0
        const potLapanganPagi = isFieldIn && !isApprovedFieldIn ? 5000 : 0
        const potLapanganSore = isFieldOut && !isApprovedFieldOut ? 5000 : 0

        if (isSakit) totalSakit += 1
        if (isPerjadin) totalPerjadin += 1
        if (isTidakMasukIzin) totalIjinTidakMasuk += 1
        if (isCuti) totalCuti += 1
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
        : String(Math.max(0, baseSisaCuti - totalCuti))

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
        { label: 'Periode', value: formatNamaBulan(selectedMonth), y: 27 },
      ]
      leftItems.forEach((item) => {
        doc.text(item.label, 14, item.y)
        doc.text(':', 34, item.y)
        doc.text(String(item.value), 37, item.y)
      })

      const rightItems = [
        { label: 'Sisa Cuti', value: sisaCutiPdf, y: 18 },
        {
          label: 'Total Potongan',
          value: `Rp ${totalKeseluruhanPotongan.toLocaleString('id-ID')}`,
          y: 22.5,
        },
      ]
      rightItems.forEach((item) => {
        doc.text(item.label, 145, item.y)
        doc.text(':', 175, item.y)
        doc.text(item.value, 178, item.y)
      })

      const runAutoTable = typeof autoTable === 'function' ? autoTable : doc.autoTable
      runAutoTable(doc, {
        startY: 32,
        theme: 'grid',
        styles: {
          fontSize: 7.5,
          cellPadding: 1.6,
          lineColor: [0, 0, 0],
          lineWidth: 0.1,
          textColor: [20, 20, 20],
        },
        headStyles: {
          fillColor: [235, 238, 242],
          textColor: [0, 0, 0],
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
          if (data.section === 'body') {
            const isTotalRow = data.row.index === bodyRows.length - 1
            if (isTotalRow) {
              data.cell.styles.fontStyle = 'bold'
              data.cell.styles.fillColor = [243, 244, 246]
              return
            }
            const val = String(data.cell.raw || '').trim().toLowerCase()
            if (data.column.index === 3 || data.column.index === 5) {
              if (val === 'terlambat') {
                data.cell.styles.textColor = [220, 38, 38]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'terlambat acc' || val === 'pulang cepat acc') {
                data.cell.styles.textColor = [22, 163, 74]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'warning') {
                data.cell.styles.textColor = [217, 119, 6]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'lupa absen') {
                data.cell.styles.textColor = [124, 58, 237]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'pulang cepat') {
                data.cell.styles.textColor = [29, 78, 216]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'tidak absen') {
                data.cell.styles.textColor = [154, 52, 18]
                data.cell.styles.fontStyle = 'bold'
              } else if (val === 'lapangan') {
                data.cell.styles.textColor = [15, 118, 110]
                data.cell.styles.fontStyle = 'bold'
              }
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

  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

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

  const inDisabled = submitting || !emp
  const outDisabled = submitting || !emp
  const insideBranchRadius = Boolean(branchDistanceInfo?.insideRadius)
  const fieldDisabled = submitting || !emp || insideBranchRadius

  const inShadowRest = inDisabled
    ? 'inset 0 1px 2px rgba(0, 0, 0, 0.08)'
    : isDark
      ? 'inset 0 1px 0 rgba(134, 239, 172, 0.3), 0 2px 0 #042010, 0 4px 8px rgba(0, 0, 0, 0.28)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 2px 0 #86efac, 0 4px 8px rgba(21, 128, 61, 0.12)'

  const outShadowRest = outDisabled
    ? 'inset 0 1px 2px rgba(0, 0, 0, 0.08)'
    : isDark
      ? 'inset 0 1px 0 rgba(226, 232, 240, 0.25), 0 2px 0 #0f172a, 0 4px 8px rgba(0, 0, 0, 0.28)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 2px 0 #cbd5e1, 0 4px 8px rgba(15, 23, 42, 0.1)'

  const fieldInShadowRest = fieldDisabled
    ? 'inset 0 1px 2px rgba(0, 0, 0, 0.08)'
    : isDark
      ? 'inset 0 1px 0 rgba(94, 234, 212, 0.3), 0 2px 0 #115e59, 0 4px 8px rgba(0, 0, 0, 0.28)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 2px 0 #5eead4, 0 4px 8px rgba(15, 118, 110, 0.14)'

  const fieldOutShadowRest = fieldDisabled
    ? 'inset 0 1px 2px rgba(0, 0, 0, 0.08)'
    : isDark
      ? 'inset 0 1px 0 rgba(252, 211, 77, 0.3), 0 2px 0 #92400e, 0 4px 8px rgba(0, 0, 0, 0.28)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 2px 0 #fcd34d, 0 4px 8px rgba(180, 83, 9, 0.14)'

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', padding: 16, colorScheme: 'light dark' }}>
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
            {emp ? `${emp.nama} / ${emp.nip || '-'}` : 'Memuat profil...'}
          </small>
        </div>
        <button onClick={handleLogout}>Keluar</button>
      </div>

      {statusMsg && (
        <p style={{ color: statusColor, fontWeight: 600, whiteSpace: 'pre-line' }}>
          {statusMsg}
        </p>
      )}
      {errorMsg && <p style={{ color: 'crimson', fontWeight: 600 }}>{errorMsg}</p>}

      <div style={{ marginTop: 14, padding: 12, border: '1px solid #ccc', borderRadius: 8 }}>
        <div style={{ marginBottom: 10 }}>
          <label style={{ fontWeight: 700 }}>Cabang</label>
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
            onClick={() => handleAbsen('in', false)}
            aria-label="Absen Masuk"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 54,
              padding: '10px 12px',
              borderRadius: 10,
              border: inDisabled
                ? '1px solid #cbd5e1'
                : isDark
                  ? '1px solid #22c55e'
                  : '1px solid #4ade80',
              background: inDisabled
                ? isDark
                  ? '#1f2937'
                  : '#f3f4f6'
                : isDark
                  ? 'linear-gradient(180deg, #14532d 0%, #052e16 100%)'
                  : 'linear-gradient(180deg, #ffffff 0%, #dcfce7 100%)',
              color: inDisabled ? '#9ca3af' : isDark ? '#f9fafb' : '#111827',
              cursor: inDisabled ? 'not-allowed' : 'pointer',
              opacity: inDisabled ? 0.72 : 1,
              boxShadow: inShadowRest,
              transition: 'transform 90ms ease, box-shadow 90ms ease',
            }}
            onPointerDown={(e) => {
              if (inDisabled) return
              e.currentTarget.style.transform = 'translateY(2px)'
              e.currentTarget.style.boxShadow = isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(21, 128, 61, 0.25)'
            }}
            onPointerUp={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = inShadowRest
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = inShadowRest
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={inDisabled ? '#9ca3af' : '#15803d'}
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
            onClick={() => handleAbsen('out', false)}
            aria-label="Absen Pulang"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 54,
              padding: '10px 12px',
              borderRadius: 10,
              border: outDisabled
                ? '1px solid #cbd5e1'
                : isDark
                  ? '1px solid #64748b'
                  : '1px solid #cbd5e1',
              background: outDisabled
                ? isDark
                  ? '#1f2937'
                  : '#f3f4f6'
                : isDark
                  ? 'linear-gradient(180deg, #334155 0%, #1e293b 100%)'
                  : 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 100%)',
              color: outDisabled ? '#9ca3af' : isDark ? '#f9fafb' : '#111827',
              cursor: outDisabled ? 'not-allowed' : 'pointer',
              opacity: outDisabled ? 0.72 : 1,
              boxShadow: outShadowRest,
              transition: 'transform 90ms ease, box-shadow 90ms ease',
            }}
            onPointerDown={(e) => {
              if (outDisabled) return
              e.currentTarget.style.transform = 'translateY(2px)'
              e.currentTarget.style.boxShadow = isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(15, 23, 42, 0.2)'
            }}
            onPointerUp={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = outShadowRest
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = outShadowRest
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={outDisabled ? '#9ca3af' : '#6b7280'}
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
            marginTop: 7,
            marginBottom: -4,
            fontSize: 9.5,
            lineHeight: 1,
            fontStyle: 'italic',
            color: isDark ? '#ffffff' : '#000000',
          }}
        >
          Copyright : Akhsan Khan
        </div>
      </div>

      {/* Card Absensi Lapangan (di luar radius kantor, memakai kamera yang sama) */}
      <div style={{ marginTop: 18, padding: 12, border: '1px solid #ccc', borderRadius: 8 }}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 8,
            lineHeight: 1.2,
            textAlign: 'center',
          }}
        >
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
              Jarak ke {branchDistanceInfo.branchName}: {branchDistanceInfo.meters} m (radius{' '}
              {branchDistanceInfo.radius} m) —{' '}
              <strong style={{ color: insideBranchRadius ? '#d97706' : '#0f766e' }}>
                {insideBranchRadius
                  ? 'Dalam radius (tombol lapangan dikunci)'
                  : 'Luar radius'}
              </strong>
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
            onClick={() => handleAbsen('in', true)}
            aria-label="Absen Masuk Lapangan"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 54,
              padding: '8px 10px',
              borderRadius: 10,
              border: fieldDisabled
                ? '1px solid #cbd5e1'
                : isDark
                  ? '1px solid #14b8a6'
                  : '1px solid #2dd4bf',
              background: fieldDisabled
                ? isDark
                  ? '#1f2937'
                  : '#f3f4f6'
                : isDark
                  ? 'linear-gradient(180deg, #115e59 0%, #042f2e 100%)'
                  : 'linear-gradient(180deg, #f0fdfa 0%, #ccfbf1 100%)',
              color: fieldDisabled ? '#9ca3af' : isDark ? '#f0fdfa' : '#0f172a',
              cursor: fieldDisabled ? 'not-allowed' : 'pointer',
              opacity: fieldDisabled ? 0.65 : 1,
              boxShadow: fieldInShadowRest,
              transition: 'transform 90ms ease, box-shadow 90ms ease',
            }}
            onPointerDown={(e) => {
              if (fieldDisabled) return
              e.currentTarget.style.transform = 'translateY(2px)'
              e.currentTarget.style.boxShadow = isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(15, 118, 110, 0.25)'
            }}
            onPointerUp={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = fieldInShadowRest
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = fieldInShadowRest
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={fieldDisabled ? '#9ca3af' : '#0f766e'}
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
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>

          <button
            type="button"
            disabled={fieldDisabled}
            onClick={() => handleAbsen('out', true)}
            aria-label="Absen Pulang Lapangan"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 54,
              padding: '8px 10px',
              borderRadius: 10,
              border: fieldDisabled
                ? '1px solid #cbd5e1'
                : isDark
                  ? '1px solid #f59e0b'
                  : '1px solid #fbbf24',
              background: fieldDisabled
                ? isDark
                  ? '#1f2937'
                  : '#f3f4f6'
                : isDark
                  ? 'linear-gradient(180deg, #92400e 0%, #451a03 100%)'
                  : 'linear-gradient(180deg, #fffbeb 0%, #fef3c7 100%)',
              color: fieldDisabled ? '#9ca3af' : isDark ? '#fffbeb' : '#0f172a',
              cursor: fieldDisabled ? 'not-allowed' : 'pointer',
              opacity: fieldDisabled ? 0.65 : 1,
              boxShadow: fieldOutShadowRest,
              transition: 'transform 90ms ease, box-shadow 90ms ease',
            }}
            onPointerDown={(e) => {
              if (fieldDisabled) return
              e.currentTarget.style.transform = 'translateY(2px)'
              e.currentTarget.style.boxShadow = isDark
                ? 'inset 0 2px 4px rgba(0, 0, 0, 0.4)'
                : 'inset 0 2px 4px rgba(180, 83, 9, 0.25)'
            }}
            onPointerUp={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = fieldOutShadowRest
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = fieldOutShadowRest
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke={fieldDisabled ? '#9ca3af' : '#b45309'}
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
                {submitting && activeKind === 'field_out' ? 'Memproses...' : 'Absen Pulang'}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>
        </div>
      </div>

      <div style={{ marginTop: 18, padding: 12, border: '1px solid #ccc', borderRadius: 8 }}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 8,
            lineHeight: 1.2,
          }}
        >
          Pengajuan Ijin
        </h3>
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
                onChange={(e) => setIzinForm({ ...izinForm, tanggal_mulai: e.target.value })}
                required
                style={fieldStyle}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label>Selesai</label>
              <input
                type="date"
                value={izinForm.tanggal_selesai}
                onChange={(e) => setIzinForm({ ...izinForm, tanggal_selesai: e.target.value })}
                required
                style={fieldStyle}
              />
            </div>
          </div>
          <button type="submit" style={{ padding: '8px 14px' }}>
            Kirim Pengajuan
          </button>
        </form>
      </div>

      <div style={{ marginTop: 18, padding: 12, border: '1px solid #ccc', borderRadius: 8 }}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 8,
            lineHeight: 1.2,
          }}
        >
          Rekap Harian
        </h3>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            style={{ flex: 1, padding: 8, boxSizing: 'border-box' }}
          >
            {monthOptions.map((ym) => (
              <option key={ym} value={ym}>
                {formatNamaBulan(ym)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={downloadingPdf || !emp}
            onClick={handleDownloadRekapPdf}
            style={{ padding: '8px 14px', whiteSpace: 'nowrap' }}
          >
            {downloadingPdf ? 'Membuat PDF...' : 'Download PDF'}
          </button>
        </div>
      </div>
    </div>
  )
}