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
      border: disabled ? '1px solid #cbd5e1' : `1px solid ${isDark ? darkBorder : lightBorder}`,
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
    if (x < 100) return `${spell(Math.floor(x / 10))} Puluh ${spell(x % 10)}`.trim()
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

function buildTakeHomePayBannerPng(widthMm, heightMm, amountText, terbilangText) {
        if (typeof document === 'undefined') return null
        const scale = 2.5
        const pxPerMm = 3.78
        const w = Math.max(1, Math.round(widthMm * pxPerMm * scale))
        const h = Math.max(1, Math.round(heightMm * pxPerMm * scale))
        const radius = Math.min(w, h) * 0.16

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
        grad.addColorStop(0, '#0369a1')
        grad.addColorStop(0.55, '#0284c7')
        grad.addColorStop(1, '#0ea5e9')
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

        ctx.fillStyle = 'rgba(240, 249, 255, 0.96)'
        ctx.font = `700 ${Math.round(h * 0.16)}px Helvetica, Arial, sans-serif`
        ctx.fillText('TAKE HOME PAY', w / 2, h * 0.22)

        ctx.fillStyle = '#ffffff'
        ctx.font = `700 ${Math.round(h * 0.29)}px Helvetica, Arial, sans-serif`
        ctx.fillText(amountText, w / 2, h * 0.55)

        ctx.fillStyle = 'rgba(240, 249, 255, 0.92)'
        ctx.font = `italic ${Math.round(h * 0.135)}px Helvetica, Arial, sans-serif`
        ctx.fillText(terbilangText, w / 2, h * 0.83)

        return canvas.toDataURL('image/png')
      }

      const rekeningText = emp.no_rekening ? `BCA - ${emp.no_rekening}` : 'BCA -'
      doc.text('No. Rekening', rightLabelX, 59)
      doc.text(':', rightColonX, 59)
      doc.text(rekeningText, rightValX, 59)

      // 3 Kolom kartu: 1 baris per item, header center, tinggi proporsional (tidak dipaksa penuh)
      const gap = 4.5
      const colW = (pageW - margin * 2 - gap * 2) / 3
      const cardTop = 72
      const cardH = 92

      const drawCard = (x, title, items, totalVal, lipRgb, headerBgRgb, totalBgRgb) => {
        const headerH = 12.5
        const lipH = 3.0
        const padX = 3.8

        doc.setFillColor(248, 250, 252)
        doc.roundedRect(x, cardTop, colW, cardH, 3, 3, 'F')

        doc.setFillColor(lipRgb[0], lipRgb[1], lipRgb[2])
        doc.setDrawColor(lipRgb[0], lipRgb[1], lipRgb[2])
        doc.setLineWidth(0.35)
        doc.roundedRect(x, cardTop, colW, lipH + 2, 3, 3, 'FD')

        doc.setFillColor(headerBgRgb[0], headerBgRgb[1], headerBgRgb[2])
        doc.rect(x, cardTop + lipH, colW, headerH - lipH, 'F')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.35)
        doc.roundedRect(x, cardTop, colW, cardH, 3, 3, 'S')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.3)
        doc.line(x, cardTop + headerH, x + colW, cardTop + headerH)

        // Header center
        doc.setTextColor(15, 23, 42)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(7.6)
        doc.text(title, x + colW / 2, cardTop + lipH + 6.3, { align: 'center' })

        // Item rincian (1 baris wajib)
        let y = cardTop + 21.5
        for (const [label, val] of items) {
          doc.setFont('helvetica', 'normal')
          doc.setFontSize(7.1)
          const valW = doc.getTextWidth(val)
          const maxLabelW = colW - padX * 2 - valW - 2.5
          let labelSize = 7.1
          doc.setFontSize(labelSize)
          while (doc.getTextWidth(label) > maxLabelW && labelSize > 6.1) {
            labelSize -= 0.2
            doc.setFontSize(labelSize)
          }

          doc.setTextColor(51, 65, 85)
          doc.text(label, x + padX, y)

          doc.setFont('helvetica', 'normal')
          doc.setFontSize(7.1)
          doc.setTextColor(15, 23, 42)
          doc.text(val, x + colW - padX, y, { align: 'right' })
          y += 9.5
        }

        // Baris Total
        const totalBarY = cardTop + cardH - 12.5
        doc.setFillColor(totalBgRgb[0], totalBgRgb[1], totalBgRgb[2])
        doc.roundedRect(x + 2, totalBarY, colW - 4, 10.5, 2, 2, 'F')

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.2)
        doc.setTextColor(15, 23, 42)
        doc.text('Total', x + padX, totalBarY + 7.1)
        doc.text(fmtRp(totalVal), x + colW - padX, totalBarY + 7.1, { align: 'right' })
      }

      // Banner Take Home Pay lebih naik & ringkas
      const bannerY = cardTop + cardH + 8
      const bannerW = pageW - margin * 2
      const bannerH = 25
      const bannerPng = buildTakeHomePayBannerPng(
        bannerW,
        bannerH,
        fmtRp(takeHomePay),
        terbilangRupiah(takeHomePay)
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

  // State untuk download rekap harian & slip gaji PDF per bulan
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
  const [downloadingSlipPdf, setDownloadingSlipPdf] = useState(false)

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
    setSelectedSlipMonth((prev) =>
      sortedMonths.includes(prev) ? prev : sortedMonths[0]
    )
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
      const idCandidates = Array.from(
        new Set([emp.id, emp.auth_user_id].filter(Boolean))
      )

      // Potongan absensi diambil dari bulan sebelumnya (mis. Desember -> November)
      const prevMonthYm = getPreviousMonthYm(selectedSlipMonth)
      const [pYear, pMonth] = prevMonthYm.split('-')
      const pLastDay = new Date(Number(pYear), Number(pMonth), 0).getDate()
      const prevStartDate = `${prevMonthYm}-01`
      const prevEndDate = `${prevMonthYm}-${String(pLastDay).padStart(2, '0')}`

      const [
        { data: attData, error: attErr },
        { data: lvData, error: lvErr },
        { data: setData },
      ] = await Promise.all([
        sb
          .from('attendance')
          .select('*')
          .in('employee_id', idCandidates)
          .gte('tanggal', prevStartDate)
          .lte('tanggal', prevEndDate)
          .order('tanggal', { ascending: true }),
        sb.from('leaves').select('*').in('employee_id', idCandidates),
        sb.from('settings').select('out_from').maybeSingle(),
      ])

      if (attErr || lvErr) {
        setErrorMsg(
          attErr?.message || lvErr?.message || 'Gagal mengambil data potongan absensi.'
        )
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

      let potonganAbsensi = 0
      for (const r of attData || []) {
        const tgl = toIsoDateOnly(r.tanggal)
        const izinHariIni = leaveByDate.get(tgl)
        const jenisIzin = String(izinHariIni?._kategori || '').trim().toLowerCase()
        const isSakit = jenisIzin === 'sakit'
        const isPerjadin =
          jenisIzin === 'perjalanan dinas' || jenisIzin === 'perjadin'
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

        const isEarlyOutRecord =
          !adaIzin &&
          !isTidakMasukIzin &&
          !isFieldOut &&
          ((jamPulangDetik !== null && jamPulangDetik < outFromSec) ||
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
        if (tidakMasuk) potonganAbsensi += 50000
        if (tidakAbsenPagi && noInApprovalLower !== 'disetujui') potonganAbsensi += 5000
        if (tidakAbsenSore && noOutApprovalLower !== 'disetujui') potonganAbsensi += 5000
        if (isFieldIn && !isApprovedFieldIn) potonganAbsensi += 5000
        if (isFieldOut && !isApprovedFieldOut) potonganAbsensi += 5000
      }

      // Komponen sementara (menunggu integrasi data gaji/payroll)
      const gajiPokok = 0
      const tunjanganJabatan = 0
      const tunjanganHadir = 0
      const makanTransport = 0
      const totalGross = gajiPokok + tunjanganJabatan + tunjanganHadir + makanTransport

      const subBpjsPensiun = 0
      const subBpjsKesehatan = 0
      const subBpjsTk = 0
      const subBpjsKematian = 0
      const subBpjsJkk = 0
      const totalSubsidi =
        subBpjsPensiun + subBpjsKesehatan + subBpjsTk + subBpjsKematian + subBpjsJkk

      const potBpjsPensiun = 0
      const potBpjsKesehatan = 0
      const potBpjsTk = 0
      const pinjamanKaryawan = 0
      const pph21 = 0
      const totalPotonganNeto =
        potBpjsPensiun +
        potBpjsKesehatan +
        potBpjsTk +
        potonganAbsensi +
        pinjamanKaryawan +
        pph21

      const takeHomePay = totalGross - totalPotonganNeto
      const fmtRp = (v) => `Rp ${Number(v || 0).toLocaleString('id-ID')}`

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
      const pageW = doc.internal.pageSize.getWidth()
      const margin = 14

      // Header perusahaan & judul Slip Gaji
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

      // Box identitas karyawan (titik dua sejajar per kolom + prefix BCA -)
      doc.setFillColor(241, 245, 249)
      doc.roundedRect(margin, 41, pageW - margin * 2, 24, 3, 3, 'F')
      doc.setTextColor(30, 41, 59)
      doc.setFontSize(9.5)

      const leftLabelX = margin + 6
      const leftColonX = margin + 27
      const leftValX = margin + 30

      const rightLabelX = pageW / 2 + 4
      const rightColonX = pageW / 2 + 30
      const rightValX = pageW / 2 + 33

      doc.text('Nama', leftLabelX, 50)
      doc.text(':', leftColonX, 50)
      doc.text(String(emp.nama || '-'), leftValX, 50)

      doc.text('NIP', leftLabelX, 59)
      doc.text(':', leftColonX, 59)
      doc.text(String(emp.nip || '-'), leftValX, 59)

      doc.text('Jabatan', rightLabelX, 50)
      doc.text(':', rightColonX, 50)
      doc.text(String(emp.jabatan || '-'), rightValX, 50)

      doc.text('No. Rekening', rightLabelX, 59)
      doc.text(':', rightColonX, 59)
      doc.text(`BCA - ${emp.no_rekening || '-'}`, rightValX, 59)

      // 3 Kolom kartu: top lip melengkung + band judul terang + garis pemisah tipis
      const gap = 5
      const colW = (pageW - margin * 2 - gap * 2) / 3
      const cardTop = 73
      const cardH = 112

      const drawCard = (x, title, items, totalVal, lipRgb, headerBgRgb, totalBgRgb) => {
        const headerH = 13.5
        const lipH = 3.2

        doc.setFillColor(248, 250, 252)
        doc.roundedRect(x, cardTop, colW, cardH, 3, 3, 'F')

        doc.setFillColor(lipRgb[0], lipRgb[1], lipRgb[2])
        doc.setDrawColor(lipRgb[0], lipRgb[1], lipRgb[2])
        doc.setLineWidth(0.35)
        doc.roundedRect(x, cardTop, colW, lipH + 2, 3, 3, 'FD')

        doc.setFillColor(headerBgRgb[0], headerBgRgb[1], headerBgRgb[2])
        doc.rect(x, cardTop + lipH, colW, headerH - lipH, 'F')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.35)
        doc.roundedRect(x, cardTop, colW, cardH, 3, 3, 'S')

        doc.setDrawColor(203, 213, 225)
        doc.setLineWidth(0.3)
        doc.line(x, cardTop + headerH, x + colW, cardTop + headerH)

        doc.setTextColor(15, 23, 42)
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(8.2)
        doc.text(title, x + 5, cardTop + lipH + 6.7)

        doc.setFont('helvetica', 'normal')
        doc.setFontSize(8.5)
        let y = cardTop + 25
        for (const [label, val] of items) {
          doc.setTextColor(51, 65, 85)
          doc.text(label, x + 5, y, { maxWidth: colW - 34 })
          doc.setTextColor(15, 23, 42)
          doc.text(val, x + colW - 5, y, { align: 'right' })
          y += 11
        }

        const totalBarY = cardTop + cardH - 14
        doc.setFillColor(totalBgRgb[0], totalBgRgb[1], totalBgRgb[2])
        doc.roundedRect(x + 2, totalBarY, colW - 4, 12, 2, 2, 'F')

        doc.setFont('helvetica', 'bold')
        doc.setFontSize(9)
        doc.setTextColor(15, 23, 42)
        doc.text('Total', x + 5, totalBarY + 8)
        doc.text(fmtRp(totalVal), x + colW - 5, totalBarY + 8, { align: 'right' })
      }

      drawCard(
        margin,
        'PENGHASILAN GROSS',
        [
          ['Gaji Pokok', fmtRp(gajiPokok)],
          ['Tunjangan Jabatan', fmtRp(tunjanganJabatan)],
          ['Tunjangan Hadir', fmtRp(tunjanganHadir)],
          ['Makan & Transport', fmtRp(makanTransport)],
        ],
        totalGross,
        [2, 132, 199],
        [224, 242, 254],
        [224, 242, 254]
      )

      drawCard(
        margin + colW + gap,
        'SUBSIDI PERUSAHAAN',
        [
          ['BPJS Pensiun', fmtRp(subBpjsPensiun)],
          ['BPJS Kesehatan', fmtRp(subBpjsKesehatan)],
          ['BPJS Tenaga Kerja', fmtRp(subBpjsTk)],
          ['BPJS Kematian', fmtRp(subBpjsKematian)],
          ['BPJS Kecelakaan Kerja', fmtRp(subBpjsJkk)],
        ],
        totalSubsidi,
        [30, 64, 175],
        [219, 234, 254],
        [219, 234, 254]
      )

      drawCard(
        margin + (colW + gap) * 2,
        'POTONGAN NETO',
        [
          ['BPJS Pensiun', fmtRp(potBpjsPensiun)],
          ['BPJS Kesehatan', fmtRp(potBpjsKesehatan)],
          ['BPJS Tenaga Kerja', fmtRp(potBpjsTk)],
          ['Potongan Absensi', fmtRp(potonganAbsensi)],
          ['Pinjaman Karyawan', fmtRp(pinjamanKaryawan)],
          ['PPh 21', fmtRp(pph21)],
        ],
        totalPotonganNeto,
        [15, 23, 42],
        [226, 232, 240],
        [226, 232, 240]
      )

      // Banner Take Home Pay: canvas gradasi halus dengan proporsi contoh awal
      const bannerY = cardTop + cardH + 11
      const bannerW = pageW - margin * 2
      const bannerH = 29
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
        doc.setFontSize(9)
        doc.text('TAKE HOME PAY', pageW / 2, bannerY + 8, { align: 'center' })
        doc.setFontSize(15)
        doc.text(fmtRp(takeHomePay), pageW / 2, bannerY + 17.5, { align: 'center' })
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(8)
        doc.text(terbilangRupiah(takeHomePay), pageW / 2, bannerY + 24.5, {
          align: 'center',
        })
      }

      // Footer
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(100, 116, 139)
      doc.text(
        'Dokumen digital ini sah dan diterbitkan otomatis oleh sistem tanpa tanda tangan maupun cap basah; harap jaga kerahasiaan data.',
        pageW / 2,
        bannerY + bannerH + 9,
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
        { label: 'Periode', value: formatNamaBulan(selectedMonth), y: 22.5 },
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
    lightBg: '#f3faff',
    darkBorder: '#0369a1',
    darkBg: 'rgba(12, 74, 110, 0.24)',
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

  const downloadPdfBtn = bevelButtonStyle({
    isDark,
    disabled: downloadingPdf || !emp,
    lightTop: '#e0f2fe',
    lightBottom: '#bae6fd',
    lightBorder: '#38bdf8',
    lightLip: '#0284c7',
    lightGlow: 'rgba(2, 132, 199, 0.2)',
    darkTop: '#0369a1',
    darkBottom: '#0c4a6e',
    darkBorder: '#38bdf8',
    darkLip: '#082f49',
    padding: '9px 15px',
    fontSize: 13.5,
  })

  const downloadSlipBtn = bevelButtonStyle({
    isDark,
    disabled: downloadingSlipPdf || !emp,
    lightTop: '#eef2ff',
    lightBottom: '#c7d2fe',
    lightBorder: '#818cf8',
    lightLip: '#4f46e5',
    lightGlow: 'rgba(79, 70, 229, 0.2)',
    darkTop: '#4338ca',
    darkBottom: '#312e81',
    darkBorder: '#818cf8',
    darkLip: '#1e1b4b',
    padding: '9px 15px',
    fontSize: 13.5,
  })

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

      {statusMsg && (
        <p style={{ color: statusColor, fontWeight: 600, whiteSpace: 'pre-line' }}>
          {statusMsg}
        </p>
      )}
      {errorMsg && <p style={{ color: 'crimson', fontWeight: 600 }}>{errorMsg}</p>}

      {/* Kartu 1: Cabang + Kamera + Masuk/Pulang */}
      <div style={mainCardStyle}>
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

      {/* Kartu 2: Absensi Lapangan */}
      <div style={fieldCardStyle}>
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
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>

          <button
            type="button"
            disabled={fieldDisabled}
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
                {submitting && activeKind === 'field_out' ? 'Memproses...' : 'Absen Pulang'}
              </span>
              <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.85 }}>Lapangan</span>
            </span>
          </button>
        </div>
      </div>

      {/* Kartu 3: Pengajuan Ijin */}
      <div style={izinCardStyle}>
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

      {/* Kartu 4: Download PDF */}
      <div style={rekapCardStyle}>
        <h3
          style={{
            marginTop: 0,
            marginBottom: 8,
            lineHeight: 1.2,
          }}
        >
          Download PDF
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
              {downloadingPdf ? 'Membuat PDF...' : 'Rekap Absensi'}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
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
            <button
              type="button"
              disabled={downloadingSlipPdf || !emp}
              onClick={handleDownloadSlipGajiPdf}
              style={{ ...downloadSlipBtn.style, width: '100%' }}
              {...bindBevelHandlers(
                downloadingSlipPdf || !emp,
                downloadSlipBtn.restShadow,
                'inset 0 2px 5px rgba(49, 46, 129, 0.35)'
              )}
            >
              {downloadingSlipPdf ? 'Membuat PDF...' : 'Slip Gaji'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}