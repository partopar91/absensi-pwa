// --- IMPORTS & KONFIGURASI AWAL ---
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, set } from 'idb-keyval'
import { sb } from '../supabase'
import { kirimAbsen } from '../utils/absenClient'
import {
  enumerateDatesInclusive,
  formatNamaBulan,
  getEmployeeIdCandidates,
  getLeaveEntryDates,
  toIsoDateOnly,
} from '../utils/pdfShared'
import GantiPasswordCard from '../components/GantiPasswordCard'

// --- STYLE FORM ---
const fieldStyle = {
  width: '100%',
  padding: 8,
  marginTop: 4,
  boxSizing: 'border-box',
}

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

  const isInsideBranchRadius = Boolean(branchDistanceInfo?.insideRadius)
  const fieldDisabled = submitting || isInsideBranchRadius

  // --- REFRESH OPSI BULAN REKAP & SLIP ---
  async function refreshMonthOptions(employeeObj) {
    if (!employeeObj?.id) return
    const idCandidates = getEmployeeIdCandidates(employeeObj)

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

  // --- LOAD PROFIL PEGAWAI & KAMERA ---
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
          'id, auth_user_id, nama, nip, role, sisa_cuti, jabatan, no_rekening, npwp, employee_branches(branch_id, branches(id, nama, lat, lng, radius_m))'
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

  // --- 4 HANDLER DOWNLOAD PDF (DYNAMIC IMPORT) ---
  async function handleDownloadSlipGajiPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }
    if (!selectedSlipMonth) {
      setErrorMsg('Pilih bulan slip gaji terlebih dahulu.')
      return
    }

    setDownloadingSlipPdf(true)
    try {
      const { generateSlipGajiPdf } = await import('../utils/pdfSlip')
      await generateSlipGajiPdf({
        sb,
        emp,
        selectedBranch,
        selectedSlipMonth,
      })
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF slip gaji.')
    } finally {
      setDownloadingSlipPdf(false)
    }
  }

  async function handleDownloadSlipThrPdf() {
    setErrorMsg('')
    if (!emp?.id) {
      setErrorMsg('Data pegawai belum termuat.')
      return
    }

    const tahunThr = (selectedSlipMonth || currentMonthDefault).slice(0, 4)
    const konfirmasi = window.confirm(
      `Unduh Slip THR Tahun ${tahunThr} atas nama ${emp.nama || 'pegawai'}?`
    )
    if (!konfirmasi) return

    setDownloadingThrPdf(true)
    try {
      const { generateSlipThrPdf } = await import('../utils/pdfSlip')
      await generateSlipThrPdf({
        sb,
        emp,
        selectedBranch,
        tahunThr,
      })
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF slip THR.')
    } finally {
      setDownloadingThrPdf(false)
    }
  }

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
      const { generateRekapBulananYtdPdf } = await import('../utils/pdfRekap')
      await generateRekapBulananYtdPdf({
        sb,
        emp,
        selectedBranch,
        selectedMonth,
      })
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF rekap bulanan (YTD).')
    } finally {
      setDownloadingYtdPdf(false)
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
      const { generateRekapHarianPdf } = await import('../utils/pdfRekap')
      await generateRekapHarianPdf({
        sb,
        emp,
        selectedBranch,
        selectedMonth,
      })
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal membuat PDF rekap harian.')
    } finally {
      setDownloadingPdf(false)
    }
  }

  // --- STYLE TOMBOL BEVEL ---
  const btnAbsenIn = bevelButtonStyle({
    isDark,
    disabled: submitting,
    lightTop: '#ffffff',
    lightBottom: '#e0f2fe',
    lightBorder: '#0284c7',
    lightLip: '#0369a1',
    lightGlow: 'rgba(2, 132, 199, 0.25)',
    darkTop: '#0284c7',
    darkBottom: '#0369a1',
    darkBorder: '#38bdf8',
    darkLip: '#0c4a6e',
    darkText: '#f0f9ff',
    lightText: '#0c4a6e',
    minHeight: 46,
    padding: '10px 18px',
    fontSize: 14.5,
  })

  const btnAbsenOut = bevelButtonStyle({
    isDark,
    disabled: submitting,
    lightTop: '#ffffff',
    lightBottom: '#e0e7ff',
    lightBorder: '#4f46e5',
    lightLip: '#3730a3',
    lightGlow: 'rgba(79, 70, 229, 0.22)',
    darkTop: '#4f46e5',
    darkBottom: '#3730a3',
    darkBorder: '#818cf8',
    darkLip: '#1e1b4b',
    darkText: '#eef2ff',
    lightText: '#1e1b4b',
    minHeight: 46,
    padding: '10px 18px',
    fontSize: 14.5,
  })

  const btnFieldIn = bevelButtonStyle({
    isDark,
    disabled: fieldDisabled,
    lightTop: '#ffffff',
    lightBottom: '#ccfbf1',
    lightBorder: '#0d9488',
    lightLip: '#0f766e',
    lightGlow: 'rgba(13, 148, 136, 0.22)',
    darkTop: '#0f766e',
    darkBottom: '#115e59',
    darkBorder: '#2dd4bf',
    darkLip: '#134e4a',
    darkText: '#f0fdfa',
    lightText: '#115e59',
    minHeight: 44,
    padding: '9px 16px',
    fontSize: 14,
  })

  const btnFieldOut = bevelButtonStyle({
    isDark,
    disabled: fieldDisabled,
    lightTop: '#ffffff',
    lightBottom: '#fef3c7',
    lightBorder: '#d97706',
    lightLip: '#b45309',
    lightGlow: 'rgba(217, 119, 6, 0.22)',
    darkTop: '#d97706',
    darkBottom: '#b45309',
    darkBorder: '#fbbf24',
    darkLip: '#78350f',
    darkText: '#fffbeb',
    lightText: '#78350f',
    minHeight: 44,
    padding: '9px 16px',
    fontSize: 14,
  })

  const btnSubmitIzin = bevelButtonStyle({
    isDark,
    disabled: false,
    lightTop: '#ffffff',
    lightBottom: '#dbeafe',
    lightBorder: '#2563eb',
    lightLip: '#1d4ed8',
    lightGlow: 'rgba(37, 99, 235, 0.2)',
    darkTop: '#2563eb',
    darkBottom: '#1d4ed8',
    darkBorder: '#60a5fa',
    darkLip: '#1e3a8a',
    darkText: '#eff6ff',
    lightText: '#1e3a8a',
    padding: '8px 16px',
    fontSize: 13.5,
  })

  const btnPdfRekap = bevelButtonStyle({
    isDark,
    disabled: downloadingPdf || !emp,
    lightTop: '#ffffff',
    lightBottom: '#dcfce7',
    lightBorder: '#16a34a',
    lightLip: '#15803d',
    lightGlow: 'rgba(22, 163, 74, 0.22)',
    darkTop: '#16a34a',
    darkBottom: '#15803d',
    darkBorder: '#4ade80',
    darkLip: '#14532d',
    darkText: '#f0fdf4',
    lightText: '#14532d',
    padding: '8px 14px',
    fontSize: 13.5,
  })

  const btnPdfYtd = bevelButtonStyle({
    isDark,
    disabled: downloadingYtdPdf || !emp,
    lightTop: '#ffffff',
    lightBottom: '#e0f2fe',
    lightBorder: '#0284c7',
    lightLip: '#0369a1',
    lightGlow: 'rgba(2, 132, 199, 0.22)',
    darkTop: '#0284c7',
    darkBottom: '#0369a1',
    darkBorder: '#38bdf8',
    darkLip: '#0c4a6e',
    darkText: '#f0f9ff',
    lightText: '#0c4a6e',
    padding: '8px 14px',
    fontSize: 13.5,
  })

  const btnPdfSlip = bevelButtonStyle({
    isDark,
    disabled: downloadingSlipPdf || !emp,
    lightTop: '#ffffff',
    lightBottom: '#e0e7ff',
    lightBorder: '#4338ca',
    lightLip: '#3730a3',
    lightGlow: 'rgba(67, 56, 202, 0.22)',
    darkTop: '#4338ca',
    darkBottom: '#3730a3',
    darkBorder: '#818cf8',
    darkLip: '#1e1b4b',
    darkText: '#eef2ff',
    lightText: '#1e1b4b',
    padding: '8px 14px',
    fontSize: 13.5,
  })

  const btnPdfThr = bevelButtonStyle({
    isDark,
    disabled: downloadingThrPdf || !emp,
    lightTop: '#ffffff',
    lightBottom: '#fef3c7',
    lightBorder: '#d97706',
    lightLip: '#b45309',
    lightGlow: 'rgba(217, 119, 6, 0.22)',
    darkTop: '#d97706',
    darkBottom: '#b45309',
    darkBorder: '#fbbf24',
    darkLip: '#78350f',
    darkText: '#fffbeb',
    lightText: '#78350f',
    padding: '8px 14px',
    fontSize: 13.5,
  })

  const btnLogout = bevelButtonStyle({
    isDark,
    disabled: false,
    lightTop: '#ffffff',
    lightBottom: '#fee2e2',
    lightBorder: '#dc2626',
    lightLip: '#b91c1c',
    lightGlow: 'rgba(220, 38, 38, 0.2)',
    darkTop: '#dc2626',
    darkBottom: '#b91c1c',
    darkBorder: '#f87171',
    darkLip: '#7f1d1d',
    darkText: '#fef2f2',
    lightText: '#7f1d1d',
    padding: '7px 14px',
    fontSize: 13.5,
  })

  // --- RENDER UTAMA ---
  return (
    <div
      style={{
        maxWidth: 540,
        margin: '24px auto',
        padding: 16,
        fontFamily: 'system-ui, sans-serif',
        color: isDark ? '#f1f5f9' : '#0f172a',
        background: isDark ? '#0b1120' : '#ffffff',
        minHeight: '100vh',
        borderRadius: 14,
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <h2 style={{ margin: 0, lineHeight: 1.2, fontWeight: 800 }}>
          Absensi Pegawai
        </h2>
        <button
          type="button"
          onClick={async () => {
            await sb.auth.signOut()
            navigate('/login', { replace: true })
          }}
          style={btnLogout.style}
          {...bindBevelHandlers(
            false,
            btnLogout.restShadow,
            'inset 0 2px 4px rgba(0, 0, 0, 0.35)'
          )}
        >
          Logout
        </button>
      </div>

      {emp && (
        <p style={{ marginTop: 8, color: isDark ? '#cbd5e1' : '#334155' }}>
          Halo, <b>{emp.nama}</b> ({emp.nip || '-'}) — Sisa cuti:{' '}
          <b>{emp.sisa_cuti ?? '-'}</b>
        </p>
      )}

      {/* KARTU KAMERA & LOKASI GPS */}
      <div
        style={cardSurfaceStyle({
          isDark,
          lightBorder: '#bae6fd',
          lightBg: '#f0f9ff',
          darkBorder: '#0369a1',
          darkBg: '#0c2336',
        })}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={{
            width: '100%',
            borderRadius: 8,
            background: '#000',
            aspectRatio: '4 / 3',
            objectFit: 'cover',
          }}
        />
        <div
          style={{
            marginTop: 8,
            fontSize: 13,
            color: isDark ? '#bae6fd' : '#0369a1',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            textAlign: 'center',
          }}
        >
          <div>
            <b>Lokasi GPS:</b> {gpsStatus}
          </div>
          {branchDistanceInfo && (
            <div
              style={{
                fontSize: 12.5,
                color: branchDistanceInfo.insideRadius
                  ? isDark
                    ? '#4ade80'
                    : '#15803d'
                  : isDark
                    ? '#fbbf24'
                    : '#b45309',
              }}
            >
              Jarak ke {branchDistanceInfo.branchName}:{' '}
              <b>{branchDistanceInfo.meters} m</b> (radius{' '}
              {branchDistanceInfo.radius} m —{' '}
              {branchDistanceInfo.insideRadius
                ? 'Dalam radius'
                : 'Luar radius'}
              )
            </div>
          )}
        </div>
      </div>

      {/* PILIH CABANG & KETERANGAN */}
      <div style={{ marginTop: 14 }}>
        <label style={{ display: 'block', fontWeight: 600, textAlign: 'center' }}>
          Cabang
        </label>
        <select
          value={branchId}
          onChange={(e) => handleBranchChange(e.target.value)}
          style={{
            ...fieldStyle,
            background: isDark ? '#1e293b' : '#ffffff',
            color: isDark ? '#f8fafc' : '#0f172a',
            border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
            borderRadius: 8,
          }}
        >
          {branches.length === 0 && (
            <option value="">-- Belum ada cabang --</option>
          )}
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nama}
            </option>
          ))}
        </select>
      </div>

      <div style={{ marginTop: 12 }}>
        <label style={{ display: 'block', fontWeight: 600, textAlign: 'center' }}>
          Keterangan (opsional)
        </label>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Contoh: Dinas luar / kunjungan nasabah"
          style={{
            ...fieldStyle,
            background: isDark ? '#1e293b' : '#ffffff',
            color: isDark ? '#f8fafc' : '#0f172a',
            border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
            borderRadius: 8,
          }}
        />
      </div>

      {/* SIMULASI WAKTU (OPSIONAL) */}
      <div
        style={cardSurfaceStyle({
          isDark,
          lightBorder: '#e2e8f0',
          lightBg: '#f8fafc',
          darkBorder: '#334155',
          darkBg: '#1e293b',
        })}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="checkbox"
            checked={simEnabled}
            onChange={(e) => setSimEnabled(e.target.checked)}
          />
          <span style={{ fontWeight: 600 }}>Simulasi Tanggal & Jam Absen</span>
        </label>
        {simEnabled && (
          <input
            type="datetime-local"
            value={simDateTime}
            onChange={(e) => setSimDateTime(e.target.value)}
            style={{
              ...fieldStyle,
              marginTop: 8,
              background: isDark ? '#0f172a' : '#ffffff',
              color: isDark ? '#f8fafc' : '#0f172a',
              border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
              borderRadius: 8,
            }}
          />
        )}
      </div>

      {/* TOMBOL ABSEN MASUK / PULANG CABANG */}
      <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleAbsen('in', false)}
          style={{ ...btnAbsenIn.style, flex: 1 }}
          {...bindBevelHandlers(
            submitting,
            btnAbsenIn.restShadow,
            'inset 0 2px 5px rgba(12, 74, 110, 0.45)'
          )}
        >
          {submitting && activeKind === 'in'
            ? 'Mengirim...'
            : 'Absen Masuk'}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleAbsen('out', false)}
          style={{ ...btnAbsenOut.style, flex: 1 }}
          {...bindBevelHandlers(
            submitting,
            btnAbsenOut.restShadow,
            'inset 0 2px 5px rgba(30, 27, 75, 0.45)'
          )}
        >
          {submitting && activeKind === 'out'
            ? 'Mengirim...'
            : 'Absen Pulang'}
        </button>
      </div>

      {/* TOMBOL ABSEN LAPANGAN */}
      <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
        <button
          type="button"
          disabled={fieldDisabled}
          onClick={() => handleAbsen('in', true)}
          style={{ ...btnFieldIn.style, flex: 1 }}
          {...bindBevelHandlers(
            fieldDisabled,
            btnFieldIn.restShadow,
            'inset 0 2px 5px rgba(19, 78, 74, 0.45)'
          )}
        >
          {submitting && activeKind === 'field_in'
            ? 'Mengirim...'
            : 'Lapangan Masuk'}
        </button>
        <button
          type="button"
          disabled={fieldDisabled}
          onClick={() => handleAbsen('out', true)}
          style={{ ...btnFieldOut.style, flex: 1 }}
          {...bindBevelHandlers(
            fieldDisabled,
            btnFieldOut.restShadow,
            'inset 0 2px 5px rgba(120, 53, 15, 0.45)'
          )}
        >
          {submitting && activeKind === 'field_out'
            ? 'Mengirim...'
            : 'Lapangan Pulang'}
        </button>
      </div>

      {/* NOTIFIKASI STATUS & ERROR */}
      {statusMsg && (
        <div
          style={{
            marginTop: 14,
            padding: 10,
            borderRadius: 8,
            background: isDark ? '#052e16' : '#dcfce7',
            color: isDark ? '#86efac' : '#166534',
            whiteSpace: 'pre-line',
            fontWeight: 600,
          }}
        >
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div
          style={{
            marginTop: 14,
            padding: 10,
            borderRadius: 8,
            background: isDark ? '#450a0a' : '#fee2e2',
            color: isDark ? '#fca5a5' : '#991b1b',
            whiteSpace: 'pre-line',
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* FORM PENGAJUAN IJIN */}
      <form
        onSubmit={handleIzinSubmit}
        style={cardSurfaceStyle({
          isDark,
          lightBorder: '#dbeafe',
          lightBg: '#eff6ff',
          darkBorder: '#1d4ed8',
          darkBg: '#172554',
        })}
      >
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>
          Pengajuan Ijin
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontWeight: 600, textAlign: 'center' }}>
              Jenis Ijin
            </label>
            <select
              value={izinForm.jenis}
              onChange={(e) =>
                setIzinForm((p) => ({ ...p, jenis: e.target.value }))
              }
              style={{
                ...fieldStyle,
                background: isDark ? '#0f172a' : '#ffffff',
                color: isDark ? '#f8fafc' : '#0f172a',
                border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
                borderRadius: 8,
              }}
            >
              <option value="Sakit">Sakit</option>
              <option value="Perjalanan Dinas">Perjalanan Dinas</option>
              <option value="Cuti">Cuti</option>
              <option value="Tidak Masuk">Tidak Masuk</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontWeight: 600, textAlign: 'center' }}>
                Tanggal Mulai
              </label>
              <input
                type="date"
                required
                value={izinForm.tanggal_mulai}
                onChange={(e) =>
                  setIzinForm((p) => ({
                    ...p,
                    tanggal_mulai: e.target.value,
                  }))
                }
                style={{
                  ...fieldStyle,
                  background: isDark ? '#0f172a' : '#ffffff',
                  color: isDark ? '#f8fafc' : '#0f172a',
                  border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
                  borderRadius: 8,
                }}
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontWeight: 600, textAlign: 'center' }}>
                Tanggal Selesai
              </label>
              <input
                type="date"
                required
                value={izinForm.tanggal_selesai}
                onChange={(e) =>
                  setIzinForm((p) => ({
                    ...p,
                    tanggal_selesai: e.target.value,
                  }))
                }
                style={{
                  ...fieldStyle,
                  background: isDark ? '#0f172a' : '#ffffff',
                  color: isDark ? '#f8fafc' : '#0f172a',
                  border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
                  borderRadius: 8,
                }}
              />
            </div>
          </div>
          <button
            type="submit"
            style={btnSubmitIzin.style}
            {...bindBevelHandlers(
              false,
              btnSubmitIzin.restShadow,
              'inset 0 2px 4px rgba(30, 58, 138, 0.45)'
            )}
          >
            Ajukan Ijin
          </button>
        </div>
      </form>

      {/* REKAP ABSENSI (HARIAN & BULANAN YTD) */}
      <div
        style={cardSurfaceStyle({
          isDark,
          lightBorder: '#bbf7d0',
          lightBg: '#f0fdf4',
          darkBorder: '#15803d',
          darkBg: '#052e16',
        })}
      >
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>
          Rekap Absensi
        </h3>
        <div
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
              background: isDark ? '#0f172a' : '#ffffff',
              color: isDark ? '#f8fafc' : '#0f172a',
            }}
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
            style={btnPdfRekap.style}
            {...bindBevelHandlers(
              downloadingPdf || !emp,
              btnPdfRekap.restShadow,
              'inset 0 2px 4px rgba(20, 83, 45, 0.45)'
            )}
          >
            {downloadingPdf ? 'Membuat PDF...' : 'PDF Rekap Harian'}
          </button>
          <button
            type="button"
            disabled={downloadingYtdPdf || !emp}
            onClick={handleDownloadRekapBulananYtdPdf}
            style={btnPdfYtd.style}
            {...bindBevelHandlers(
              downloadingYtdPdf || !emp,
              btnPdfYtd.restShadow,
              'inset 0 2px 4px rgba(12, 74, 110, 0.45)'
            )}
          >
            {downloadingYtdPdf ? 'Membuat PDF...' : 'PDF Rekap Bulanan (YTD)'}
          </button>
        </div>
      </div>

      {/* SLIP GAJI & SLIP THR */}
      <div
        style={cardSurfaceStyle({
          isDark,
          lightBorder: '#c7d2fe',
          lightBg: '#eef2ff',
          darkBorder: '#4338ca',
          darkBg: '#1e1b4b',
        })}
      >
        <h3 style={{ ...sectionHeadingStyle(isDark), textAlign: 'center' }}>
          Slip Gaji & Slip THR
        </h3>
        <div
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            flexWrap: 'wrap',
            justifyContent: 'center',
          }}
        >
          <select
            value={selectedSlipMonth}
            onChange={(e) => setSelectedSlipMonth(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              border: `1px solid ${isDark ? '#475569' : '#cbd5e1'}`,
              background: isDark ? '#0f172a' : '#ffffff',
              color: isDark ? '#f8fafc' : '#0f172a',
            }}
          >
            {monthOptions.map((ym) => (
              <option key={ym} value={ym}>
                {formatNamaBulan(ym)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={downloadingSlipPdf || !emp}
            onClick={handleDownloadSlipGajiPdf}
            style={btnPdfSlip.style}
            {...bindBevelHandlers(
              downloadingSlipPdf || !emp,
              btnPdfSlip.restShadow,
              'inset 0 2px 4px rgba(30, 27, 75, 0.45)'
            )}
          >
            {downloadingSlipPdf ? 'Membuat PDF...' : 'PDF Slip Gaji'}
          </button>
          <button
            type="button"
            disabled={downloadingThrPdf || !emp}
            onClick={handleDownloadSlipThrPdf}
            style={btnPdfThr.style}
            {...bindBevelHandlers(
              downloadingThrPdf || !emp,
              btnPdfThr.restShadow,
              'inset 0 2px 4px rgba(120, 53, 15, 0.45)'
            )}
          >
            {downloadingThrPdf ? 'Membuat PDF...' : 'PDF Slip THR'}
          </button>
        </div>
      </div>

      {/* GANTI PASSWORD */}
      <div style={{ marginTop: 18 }}>
        <GantiPasswordCard isDark={isDark} />
      </div>
    </div>
  )
}