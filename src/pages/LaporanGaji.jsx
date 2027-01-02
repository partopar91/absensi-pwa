import { useEffect, useState } from 'react'
import XLSX from 'xlsx-js-style'
import { sb } from '../supabase'
import { buatSlipGajiPdf } from '../utils/slipGaji'

const AWAL = ['No.', 'Nama', 'NIP', 'Cabang', 'Jabatan', 'Mulai Kerja', 'No. HP']
const n = (v) => Number(v || 0)
const rp = (v) => n(v).toLocaleString('id-ID')
const tgl = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '')
const bulanIni = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).slice(0, 7)

const JUDUL = { bpjs_kes: 'BPJS Kesehatan', bpjs_tk: 'BPJS Tenaga Kerja', payroll: 'Payroll' }

async function ambilKaryawan() {
  const { data, error } = await sb
    .from('employees')
    .select('*, employee_branches(branch_id, branches(id, nama))')
    .eq('active', true)
  if (error) throw error
  // Akun Admin dan Simulasi tidak ikut laporan gaji
  return data
    .filter((e) => !['0', '1000'].includes(String(e.nip ?? '').trim()))
    .sort((a, b) => n(a.nip) - n(b.nip))
}

function cabang(emp) {
  const list = emp.employee_branches || []
  const pilih = list.find((x) => x.branch_id === emp.branch_id) || list[0]
  return { id: emp.branch_id || pilih?.branch_id || '', nama: pilih?.branches?.nama || '' }
}

async function susunLaporan(jenis, bulan) {
  const karyawan = await ambilKaryawan()
  const awal = (e, i) => [
    i + 1, e.nama, e.nip ?? '', cabang(e).nama, e.jabatan ?? '', tgl(e.mulai_bekerja), e.wa_phone ?? '',
  ]

  if (jenis === 'payroll') {
    const { data: holidays, error } = await sb.from('holidays').select('*').order('start_date')
    if (error) throw error
    const rows = []
    // Dihitung 5 orang sekaligus, memakai rumus yang sama dengan slip gaji
    for (let i = 0; i < karyawan.length; i += 5) {
      const hasil = await Promise.all(
        karyawan.slice(i, i + 5).map(async (e, j) => {
          const emp = { ...e }
          delete emp.created_at
          const slip = await buatSlipGajiPdf({
            emp,
            holidays,
            selectedSlipMonth: bulan,
            selectedBranch: cabang(e),
            hanyaHitung: true,
            notifyError: (m) => {
              throw new Error(`${e.nama}: ${m}`)
            },
            notifyStatus: () => {},
          })
          return [...awal(e, i + j), e.no_rekening ?? '', slip.takeHomePay]
        })
      )
      rows.push(...hasil)
    }
    return { kolom: [...AWAL, 'No. Rek', 'Take Home Pay'], grup: null, rows, angka: 8 }
  }

  const tabel = jenis === 'bpjs_kes' ? 'employee_bpjs_kesehatan' : 'employee_bpjs_tk'
  const { data, error } = await sb.from(tabel).select('*')
  if (error) throw error
  const peta = new Map(data.map((d) => [d.employee_id, d]))

  if (jenis === 'bpjs_kes') {
    const rows = karyawan.map((e, i) => {
      const d = peta.get(e.id) || {}
      const subsidi = Math.round(n(d.premi) * 0.8)
      const potongan = Math.round(n(d.premi) * 0.2)
      return [...awal(e, i), d.no_bpjs_kesehatan ?? '', subsidi, potongan, subsidi + potongan]
    })
    return {
      kolom: [...AWAL, 'No. BPJS Sehat', 'Subsidi BPJS Kesehatan', 'Potongan BPJS Kesehatan', 'Total'],
      grup: null,
      rows,
      angka: 8,
    }
  }

  const rows = karyawan.map((e, i) => {
    const d = peta.get(e.id) || {}
    const nilai = [
      d.subsidi_bpjs_pensiun, d.subsidi_bpjs_tk, d.bpjs_kematian, d.bpjs_jkk,
      d.potongan_bpjs_pensiun, d.potongan_bpjs_tk,
    ].map(n)
    return [...awal(e, i), d.no_bpjs_tk ?? '', ...nilai, nilai.reduce((a, b) => a + b, 0)]
  })
  return {
    kolom: [
      ...AWAL, 'No. BPJS TK', 'BPJS Pensiun', 'BPJS Tenaga Kerja', 'BPJS Kematian', 'BPJS JKK',
      'BPJS Pensiun', 'BPJS Tenaga Kerja', 'Total',
    ],
    // [judul, kolom awal, jumlah kolom]
    grup: [['Subsidi', 8, 4], ['Potongan', 12, 2]],
    rows,
    angka: 8,
  }
}

// Dua baris kepala tabel bila ada grup Subsidi/Potongan
function kepala({ kolom, grup }) {
  if (!grup) return [kolom.map((label, c) => ({ label, c }))]
  const dalam = (c) => grup.find(([, mulai, lebar]) => c >= mulai && c < mulai + lebar)
  const atas = []
  const bawah = []
  kolom.forEach((label, c) => {
    const g = dalam(c)
    if (!g) atas.push({ label, c, rowSpan: 2 })
    else {
      if (g[1] === c) atas.push({ label: g[0], c, colSpan: g[2] })
      bawah.push({ label, c })
    }
  })
  return [atas, bawah]
}

const sel = { border: '1px solid #cbd5e1', padding: '6px 8px', fontSize: 12, whiteSpace: 'nowrap' }

export default function LaporanGaji({ jenis }) {
  const [bulan, setBulan] = useState(bulanIni)
  const [lap, setLap] = useState(null)
  const [pesan, setPesan] = useState('Memuat data...')

  useEffect(() => {
    let batal = false
    setLap(null)
    setPesan('Memuat data...')
    susunLaporan(jenis, bulan)
      .then((hasil) => {
        if (batal) return
        setLap({ ...hasil, jenis })
        setPesan('')
      })
      .catch((err) => !batal && setPesan(err?.message || 'Gagal memuat laporan.'))
    return () => {
      batal = true
    }
  }, [jenis, bulan])

  const siap = lap && lap.jenis === jenis
  const total = siap
    ? lap.kolom.map((_, c) =>
        c === 1 ? 'TOTAL' : c >= lap.angka ? lap.rows.reduce((s, r) => s + n(r[c]), 0) : ''
      )
    : []

  function ekspor() {
    const baris = kepala(lap)
    const head = baris.map(() => lap.kolom.map(() => ''))
    const merges = []
    baris.forEach((row, r) =>
      row.forEach(({ label, c, rowSpan = 1, colSpan = 1 }) => {
        head[r][c] = label
        if (rowSpan > 1 || colSpan > 1) {
          merges.push({ s: { r, c }, e: { r: r + rowSpan - 1, c: c + colSpan - 1 } })
        }
      })
    )
    const ws = XLSX.utils.aoa_to_sheet([...head, ...lap.rows, total])
    ws['!merges'] = merges
    ws['!cols'] = lap.kolom.map((_, c) => ({ wch: c === 0 ? 5 : c === 1 ? 28 : 18 }))
    const range = XLSX.utils.decode_range(ws['!ref'])
    const garis = { style: 'thin', color: { rgb: '94A3B8' } }
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c })
        if (!ws[addr]) ws[addr] = { t: 's', v: '' }
        const tebal = r < head.length || r === range.e.r
        ws[addr].s = {
          font: { bold: tebal },
          alignment: { vertical: 'center', horizontal: r < head.length ? 'center' : undefined },
          border: { top: garis, bottom: garis, left: garis, right: garis },
        }
        if (ws[addr].t === 'n' && c >= lap.angka) ws[addr].z = '#,##0'
      }
    }
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, JUDUL[jenis])
    const akhiran = jenis === 'payroll' ? `-${bulan}` : ''
    XLSX.writeFile(wb, `${jenis.replace('_', '-')}${akhiran}.xlsx`)
  }

  const tampil = (v, c) => (typeof v === 'number' && c >= lap.angka ? rp(v) : v)

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>{JUDUL[jenis]}</strong>
        {jenis === 'payroll' && (
          <label>
            Bulan Gaji{' '}
            <input type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} />
          </label>
        )}
        <button
          type="button"
          disabled={!siap}
          onClick={ekspor}
          style={{
            background: '#059669', color: '#fff', border: '1px solid #047857', borderRadius: 8,
            padding: '7px 14px', fontWeight: 700, boxShadow: '0 3px 0 #065f46', cursor: 'pointer',
          }}
        >
          Ekspor Excel (.xlsx)
        </button>
      </div>
      {pesan && <p>{pesan}</p>}
      {siap && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', minWidth: '100%', background: '#fff' }}>
            <thead>
              {kepala(lap).map((row, r) => (
                <tr key={r}>
                  {row.map(({ label, c, rowSpan, colSpan }) => (
                    <th key={c} rowSpan={rowSpan} colSpan={colSpan} style={{ ...sel, background: '#e0f2fe' }}>
                      {label}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {[...lap.rows, total].map((row, r) => (
                <tr key={r} style={r === lap.rows.length ? { fontWeight: 700, background: '#f1f5f9' } : undefined}>
                  {row.map((v, c) => (
                    <td key={c} style={{ ...sel, textAlign: c >= lap.angka ? 'right' : 'left' }}>
                      {tampil(v, c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
