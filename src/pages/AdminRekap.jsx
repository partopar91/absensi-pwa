import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { sb } from '../supabase'

function formatJamWib(isoStr) {
  if (!isoStr) return '-'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoStr))
}

function formatTanggal(dateStr) {
  if (!dateStr) return '-'
  const cleanDate = String(dateStr).split('T')[0]
  const parts = cleanDate.split('-')
  if (parts.length !== 3) return dateStr
  const [tahun, bulan, tanggal] = parts
  return `${tanggal}-${bulan}-${tahun}`
}

export default function AdminRekap() {
  const navigate = useNavigate()

  const [att, setAtt] = useState([])
  const [lv, setLv] = useState([])
  const [mode, setMode] = useState('harian')
  const [selfieUrl, setSelfieUrl] = useState('')
  const [koreksi, setKoreksi] = useState({ id: '', status: '', catatan: '' })
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  async function loadData() {
    setLoading(true)
    setErrMsg('')

    const [{ data: attData, error: attErr }, { data: lvData, error: lvErr }] = await Promise.all([
      sb
        .from('attendance')
        .select('*, employees(nama, nip), branches(nama)')
        .order('tanggal', { ascending: false }),
      sb.from('leaves').select('*, employees(nama, nip)').eq('status', 'Menunggu'),
    ])

    setLoading(false)

    if (attErr || lvErr) {
      setErrMsg(attErr?.message || lvErr?.message || 'Gagal memuat data rekap')
      return
    }

    setAtt(attData || [])
    setLv(lvData || [])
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

  const rekapRows = useMemo(() => {
    if (mode === 'harian') return att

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

    // mode === 'rekap_karyawan'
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
  }, [att, mode])

  function handleExportExcel() {
    const dataEkspor =
      mode === 'harian'
        ? att.map((r) => ({
            tanggal: formatTanggal(r.tanggal) === '-' ? '' : formatTanggal(r.tanggal),
            nip: r.employees?.nip || '',
            nama: r.employees?.nama || r.employee_id || '',
            cabang: r.branches?.nama || r.branch_id || '',
            jam_masuk: formatJamWib(r.masuk_at) === '-' ? '' : formatJamWib(r.masuk_at),
            jam_pulang: formatJamWib(r.pulang_at) === '-' ? '' : formatJamWib(r.pulang_at),
            status: r.status || '',
            terlambat_menit: r.late_minutes || 0,
            jarak_m: r.jarak_m ?? '',
            sumber: r.sumber || 'online',
            catatan: r.catatan || '',
          }))
        : rekapRows

    const ws = XLSX.utils.json_to_sheet(dataEkspor)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Rekap')
    XLSX.writeFile(wb, `rekap-absensi-${mode}.xlsx`)
  }

  async function handleLihatSelfie(path) {
    if (!path) return
    setErrMsg('')
    const { data, error } = await sb.storage.from('selfies').createSignedUrl(path, 60)
    if (error || !data?.signedUrl) {
      setErrMsg(error?.message || 'Gagal membuat signed URL selfie')
      return
    }
    setSelfieUrl(data.signedUrl)
  }

  async function handleSimpanKoreksi(e) {
    e.preventDefault()
    if (!koreksi.id) return
    setErrMsg('')
    setMsg('')

    const { error } = await sb
      .from('attendance')
      .update({
        status: koreksi.status,
        catatan: koreksi.catatan,
      })
      .eq('id', koreksi.id)

    if (error) {
      setErrMsg(error.message)
      return
    }

    setMsg('Koreksi data absensi berhasil disimpan.')
    setKoreksi({ id: '', status: '', catatan: '' })
    await loadData()
  }

  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

  const ringkasan = stat(att)

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0 }}>Dashboard Admin - Rekap Absensi</h2>
          <small>
            Total: <strong>{ringkasan.total}</strong> | Terlambat: <strong>{ringkasan.terlambat}</strong> |
            Offline: <strong>{ringkasan.offline}</strong> | Izin Menunggu: <strong>{lv.length}</strong>
          </small>
        </div>
        <button onClick={handleLogout}>Keluar</button>
      </div>

      {loading && <p>Memuat data...</p>}
      {msg && <p style={{ color: 'green', fontWeight: 600 }}>{msg}</p>}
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

      {selfieUrl && (
        <div style={{ marginBottom: 14, padding: 10, border: '1px solid #ccc', borderRadius: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <strong>Foto Selfie (berlaku 60 detik)</strong>
            <button onClick={() => setSelfieUrl('')}>Tutup</button>
          </div>
          <img src={selfieUrl} alt="Selfie Pegawai" style={{ maxHeight: 240, borderRadius: 4 }} />
        </div>
      )}

      {mode === 'harian' && (
        <table border="1" cellPadding="6" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>NIP</th>
              <th>Pegawai</th>
              <th>Cabang</th>
              <th>Jam Masuk</th>
              <th>Jam Pulang</th>
              <th>Status</th>
              <th>Telat</th>
              <th>Catatan</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {att.length === 0 ? (
              <tr>
                <td colSpan="10">Belum ada data absensi.</td>
              </tr>
            ) : (
              att.map((r) => (
                <tr key={r.id}>
                  <td>{formatTanggal(r.tanggal)}</td>
                  <td>{r.employees?.nip || '-'}</td>
                  <td>{r.employees?.nama || r.employee_id}</td>
                  <td>{r.branches?.nama || r.branch_id}</td>
                  <td>{formatJamWib(r.masuk_at)}</td>
                  <td>{formatJamWib(r.pulang_at)}</td>
                  <td>{r.status || '-'}</td>
                  <td>{r.late_minutes ? `${r.late_minutes} mnt` : '-'}</td>
                  <td>{r.catatan || '-'}</td>
                  <td>
                    {r.selfie_path && (
                      <button onClick={() => handleLihatSelfie(r.selfie_path)}>Selfie</button>
                    )}{' '}
                    <button
                      onClick={() =>
                        setKoreksi({
                          id: r.id,
                          status: r.status || '',
                          catatan: r.catatan || '',
                        })
                      }
                    >
                      Koreksi
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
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

      {koreksi.id && (
        <form
          onSubmit={handleSimpanKoreksi}
          style={{ marginTop: 16, padding: 12, border: '1px solid #ccc', borderRadius: 6 }}
        >
          <h4 style={{ marginTop: 0 }}>Form Koreksi Absensi</h4>
          <input
            type="text"
            value={koreksi.status}
            onChange={(e) => setKoreksi({ ...koreksi, status: e.target.value })}
            placeholder="Status (contoh: Hadir / Izin / Terlambat)"
            style={{ marginRight: 8, padding: 6 }}
          />
          <input
            type="text"
            value={koreksi.catatan}
            onChange={(e) => setKoreksi({ ...koreksi, catatan: e.target.value })}
            placeholder="Catatan koreksi"
            style={{ marginRight: 8, padding: 6, minWidth: 240 }}
          />
          <button type="submit" style={{ padding: '6px 12px' }}>
            Simpan Koreksi
          </button>
          <button
            type="button"
            onClick={() => setKoreksi({ id: '', status: '', catatan: '' })}
            style={{ marginLeft: 6, padding: '6px 12px' }}
          >
            Batal
          </button>
        </form>
      )}
    </div>
  )
}
```