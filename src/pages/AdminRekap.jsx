import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import XLSX from 'xlsx-js-style'
import { sb } from '../supabase'

const borderStyle = {
  top: { style: 'thin', color: { rgb: '000000' } },
  bottom: { style: 'thin', color: { rgb: '000000' } },
  left: { style: 'thin', color: { rgb: '000000' } },
  right: { style: 'thin', color: { rgb: '000000' } },
}

function applyBorders(ws) {
  if (!ws['!ref']) return
  const range = XLSX.utils.decode_range(ws['!ref'])
  for (let r = range.s.r; r <= range.e.r; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      if (!ws[addr]) ws[addr] = { t: 's', v: '' }
      ws[addr].s = {
        ...(ws[addr].s || {}),
        border: borderStyle,
        alignment: {
          vertical: 'center',
          horizontal: r < 2 ? 'center' : ws[addr].s?.alignment?.horizontal || 'left',
        },
        font: {
          bold: r < 2,
        },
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

function formatTanggalSlash(dateStr) {
  if (!dateStr) return '-'
  const cleanDate = String(dateStr).split('T')[0]
  const parts = cleanDate.split('-')
  if (parts.length !== 3) return dateStr
  const [tahun, bulan, tanggal] = parts
  return `${tanggal}/${bulan}/${tahun}`
}

export default function AdminRekap() {
  const navigate = useNavigate()

  const [att, setAtt] = useState([])
  const [lvAll, setLvAll] = useState([])
  const [lvPendingCount, setLvPendingCount] = useState(0)
  const [mode, setMode] = useState('harian')
  const [loading, setLoading] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  async function loadData() {
    setLoading(true)
    setErrMsg('')

    const [{ data: attData, error: attErr }, { data: lvData, error: lvErr }] = await Promise.all([
      sb
        .from('attendance')
        .select('*, employees(nama, nip, sisa_cuti), branches(nama)')
        .order('tanggal', { ascending: true })
        .order('masuk_at', { ascending: true }),
      sb.from('leave_requests').select('*'),
    ])

    setLoading(false)

    if (attErr || lvErr) {
      setErrMsg(attErr?.message || lvErr?.message || 'Gagal memuat data rekap')
      return
    }

    const leaves = lvData || []
    const sortedAtt = [...(attData || [])].sort((a, b) => {
      const tglA = String(a.tanggal || '').split('T')[0]
      const tglB = String(b.tanggal || '').split('T')[0]
      if (tglA !== tglB) return tglA.localeCompare(tglB)
      return String(a.masuk_at || '').localeCompare(String(b.masuk_at || ''))
    })

    setAtt(sortedAtt)
    setLvAll(leaves)
    setLvPendingCount(leaves.filter((x) => x.status === 'Menunggu').length)
  }

  useEffect(() => {
    loadData()
  }, [])

  function stat(rows = att) {
    const total = rows.length
    const terlambat = rows.filter((r) => (r.late_minutes || 0) > 0).length
    const offline = rows.filter((r) => r.sumber === 'offline').length
    return { total, terlambat, offline }
  }

  const harianRows = useMemo(() => {
    return att.map((r) => {
      const tgl = String(r.tanggal || '').split('T')[0]
      const izinHariIni = lvAll.find(
        (l) =>
          l.employee_id === r.employee_id &&
          l.status !== 'Ditolak' &&
          tgl >= String(l.tanggal_mulai || '').split('T')[0] &&
          tgl <= String(l.tanggal_selesai || '').split('T')[0]
      )

      const jenisIzin = izinHariIni?.jenis || ''
      const isSakit = jenisIzin === 'Sakit'
      const isPerjadin = jenisIzin === 'Perjalanan Dinas'
      const isCuti = jenisIzin === 'Cuti'
      const adaIzin = isSakit || isPerjadin || isCuti

      const jamMasuk = formatJamWib(r.masuk_at)
      const jamPulang = formatJamWib(r.pulang_at)

      const rawStatus = String(r.status || '').trim()
      const statusLower = rawStatus.toLowerCase()
      const isTerlambat = (r.late_minutes || 0) > 0 || statusLower === 'terlambat'
      const tidakAbsenPagi = !r.masuk_at && !adaIzin
      const tidakAbsenSore = Boolean(r.masuk_at) && !r.pulang_at && !adaIzin
      const tidakMasuk = !r.masuk_at && !r.pulang_at && !adaIzin

      let statusMasuk = ''
      if (r.masuk_at) {
        if (isTerlambat) {
          statusMasuk = 'Terlambat'
        } else if (statusLower === 'warning') {
          statusMasuk = 'Warning'
        } else {
          statusMasuk = ''
        }
      }

      const statusPulang = tidakAbsenSore ? 'tidak absen' : ''

      return {
        id: r.id,
        tanggal: formatTanggalSlash(r.tanggal),
        nip: r.employees?.nip ?? '-',
        pegawai: r.employees?.nama || r.employee_id || '-',
        cabang: r.branches?.nama || r.branch_id || '-',
        masukJam: jamMasuk,
        masukStatus: statusMasuk,
        pulangJam: jamPulang,
        pulangStatus: statusPulang,
        ijinSakit: isSakit ? '✓' : '',
        ijinPerjadin: isPerjadin ? '✓' : '',
        ijinCuti: isCuti ? '✓' : '',
        sisaCuti: r.employees?.sisa_cuti ?? '',
        potTerlambat: isTerlambat ? '✓' : '',
        potTidakMasuk: tidakMasuk ? '✓' : '',
        potTidakAbsenPagi: tidakAbsenPagi ? '✓' : '',
        potTidakAbsenSore: tidakAbsenSore ? '✓' : '',
      }
    })
  }, [att, lvAll])

  const rekapRows = useMemo(() => {
    if (mode === 'harian') return harianRows

    if (mode === 'bulanan') {
      const map = new Map()
      for (const r of att) {
        const bulan = (r.tanggal || '').slice(0, 7) || '-'
        const cur = map.get(bulan) || {
          bulan,
          jumlah_absen: 0,
          terlambat: 0,
          offline: 0,
        }
        cur.jumlah_absen += 1
        if ((r.late_minutes || 0) > 0) cur.terlambat += 1
        if (r.sumber === 'offline') cur.offline += 1
        map.set(bulan, cur)
      }
      return Array.from(map.values())
    }

    const map = new Map()
    for (const r of att) {
      const nip = r.employees?.nip || '-'
      const nama = r.employees?.nama || r.employee_id || '-'
      const key = `${nip}__${nama}`
      const cur = map.get(key) || {
        nip,
        nama,
        hadir: 0,
        terlambat: 0,
        offline: 0,
      }
      cur.hadir += 1
      if ((r.late_minutes || 0) > 0) cur.terlambat += 1
      if (r.sumber === 'offline') cur.offline += 1
      map.set(key, cur)
    }
    return Array.from(map.values())
  }, [att, harianRows, mode])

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
        'Sisa Cuti',
        'Potongan',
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
        'Cuti',
        '',
        'Terlambat',
        'Tidak masuk',
        'Tidak Absen Pagi',
        'Tidak Absen Sore',
      ]
      const rows = harianRows.map((r) => [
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
        r.ijinCuti,
        r.sisaCuti,
        r.potTerlambat,
        r.potTidakMasuk,
        r.potTidakAbsenPagi,
        r.potTidakAbsenSore,
      ])

      const ws = XLSX.utils.aoa_to_sheet([header1, header2, ...rows])
      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
        { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
        { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
        { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
        { s: { r: 0, c: 4 }, e: { r: 0, c: 5 } },
        { s: { r: 0, c: 6 }, e: { r: 0, c: 7 } },
        { s: { r: 0, c: 8 }, e: { r: 0, c: 10 } },
        { s: { r: 0, c: 11 }, e: { r: 1, c: 11 } },
        { s: { r: 0, c: 12 }, e: { r: 0, c: 15 } },
      ]
      applyBorders(ws)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Rekap')
      XLSX.writeFile(wb, 'rekap-absensi-harian.xlsx')
      return
    }

    const ws = XLSX.utils.json_to_sheet(rekapRows)
    applyBorders(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap')
    XLSX.writeFile(wb, `rekap-absensi-${mode}.xlsx`)
  }

  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

  const ringkasan = stat(att)

  return (
    <div style={{ maxWidth: 1300, margin: '0 auto', padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0 }}>Dashboard Admin - Rekap Absensi</h2>
          <small>
            Total: <strong>{ringkasan.total}</strong> | Terlambat: <strong>{ringkasan.terlambat}</strong> |
            Offline: <strong>{ringkasan.offline}</strong> | Izin Menunggu: <strong>{lvPendingCount}</strong>
          </small>
        </div>
        <button onClick={handleLogout}>Keluar</button>
      </div>

      {loading && <p>Memuat data...</p>}
      {errMsg && <p style={{ color: 'crimson', fontWeight: 600 }}>{errMsg}</p>}

      <div style={{ display: 'flex', gap: 8, margin: '14px 0', flexWrap: 'wrap' }}>
        <button onClick={() => setMode('harian')} disabled={mode === 'harian'}>
          Harian
        </button>
        <button onClick={() => setMode('bulanan')} disabled={mode === 'bulanan'}>
          Bulanan
        </button>
        <button onClick={() => setMode('rekap_karyawan')} disabled={mode === 'rekap_karyawan'}>
          Rekap Karyawan
        </button>
        <button onClick={handleExportExcel}>Ekspor Excel (.xlsx)</button>
        <button onClick={loadData}>Muat Ulang</button>
      </div>

      {mode === 'harian' && (
        <div style={{ overflowX: 'auto' }}>
          <table
            border="1"
            cellPadding="6"
            style={{ borderCollapse: 'collapse', width: '100%', whiteSpace: 'nowrap' }}
          >
            <thead>
              <tr>
                <th rowSpan="2">Tanggal</th>
                <th rowSpan="2">NIP</th>
                <th rowSpan="2">Pegawai</th>
                <th rowSpan="2">Cabang</th>
                <th colSpan="2">Masuk</th>
                <th colSpan="2">Pulang</th>
                <th colSpan="3">Ijin</th>
                <th rowSpan="2">Sisa Cuti</th>
                <th colSpan="4">Potongan</th>
              </tr>
              <tr>
                <th>Jam</th>
                <th>Status</th>
                <th>Jam</th>
                <th>Status</th>
                <th>Sakit</th>
                <th>Perjalanan Dinas</th>
                <th>Cuti</th>
                <th>Terlambat</th>
                <th>Tidak masuk</th>
                <th>Tidak Absen Pagi</th>
                <th>Tidak Absen Sore</th>
              </tr>
            </thead>
            <tbody>
              {harianRows.length === 0 ? (
                <tr>
                  <td colSpan="16" style={{ textAlign: 'center' }}>
                    Belum ada data absensi.
                  </td>
                </tr>
              ) : (
                harianRows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ textAlign: 'center' }}>{r.tanggal}</td>
                    <td style={{ textAlign: 'right' }}>{r.nip}</td>
                    <td>{r.pegawai}</td>
                    <td>{r.cabang}</td>
                    <td style={{ textAlign: 'center' }}>{r.masukJam}</td>
                    <td>{r.masukStatus}</td>
                    <td style={{ textAlign: 'center' }}>{r.pulangJam}</td>
                    <td>{r.pulangStatus}</td>
                    <td style={{ textAlign: 'center' }}>{r.ijinSakit}</td>
                    <td style={{ textAlign: 'center' }}>{r.ijinPerjadin}</td>
                    <td style={{ textAlign: 'center' }}>{r.ijinCuti}</td>
                    <td style={{ textAlign: 'center' }}>{r.sisaCuti}</td>
                    <td style={{ textAlign: 'center' }}>{r.potTerlambat}</td>
                    <td style={{ textAlign: 'center' }}>{r.potTidakMasuk}</td>
                    <td style={{ textAlign: 'center' }}>{r.potTidakAbsenPagi}</td>
                    <td style={{ textAlign: 'center' }}>{r.potTidakAbsenSore}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {mode === 'bulanan' && (
        <table border="1" cellPadding="6" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th>Bulan</th>
              <th>Jumlah Absen</th>
              <th>Terlambat</th>
              <th>Offline</th>
            </tr>
          </thead>
          <tbody>
            {rekapRows.length === 0 ? (
              <tr>
                <td colSpan="4">Belum ada data rekap bulanan.</td>
              </tr>
            ) : (
              rekapRows.map((row) => (
                <tr key={row.bulan}>
                  <td>{row.bulan}</td>
                  <td>{row.jumlah_absen}</td>
                  <td>{row.terlambat}</td>
                  <td>{row.offline}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}

      {mode === 'rekap_karyawan' && (
        <table border="1" cellPadding="6" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th>NIP</th>
              <th>Nama Karyawan</th>
              <th>Hadir</th>
              <th>Terlambat</th>
              <th>Offline</th>
            </tr>
          </thead>
          <tbody>
            {rekapRows.length === 0 ? (
              <tr>
                <td colSpan="5">Belum ada data rekap karyawan.</td>
              </tr>
            ) : (
              rekapRows.map((row) => (
                <tr key={`${row.nip}-${row.nama}`}>
                  <td>{row.nip}</td>
                  <td>{row.nama}</td>
                  <td>{row.hadir}</td>
                  <td>{row.terlambat}</td>
                  <td>{row.offline}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}