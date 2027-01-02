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
    const slip = await hitungSlip(karyawan, bulan)
    const rows = karyawan.map((e, i) => [...awal(e, i), e.no_rekening ?? '', slip[i].takeHomePay])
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
// Untuk BPJS TK (15 kolom): huruf lebih kecil dan teks boleh turun baris
const selRingkas = { ...sel, padding: '5px 3px', fontSize: 11, whiteSpace: 'normal' }

// Hitung slip 5 orang sekaligus, memakai rumus yang sama dengan slip gaji
async function hitungSlip(karyawan, bulan) {
  const { data: holidays, error } = await sb.from('holidays').select('*').order('start_date')
  if (error) throw error
  const hasil = []
  for (let i = 0; i < karyawan.length; i += 5) {
    const bagian = await Promise.all(
      karyawan.slice(i, i + 5).map(async (e) => {
        const emp = { ...e }
        delete emp.created_at
        return buatSlipGajiPdf({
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
      })
    )
    hasil.push(...bagian)
  }
  return hasil
}

// "Balung - KK Puger" termasuk kelompok "Balung"
const induk = (nama) => String(nama || '').split(' - ')[0].trim()

const NAMA_BLN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

function susunJurnal(data) {
  const jml = (f) => data.reduce((t, x) => t + n(f(x)), 0)
  const komisaris = (x) => /komisaris/i.test(x.jabatan || '')
  const insentif = jml((x) => x.slip.insentifKinerja)
  const debet = [
    ['Gaji Pokok', jml((x) => (komisaris(x) ? 0 : x.slip.gajiPokok))],
    ['Honorarium', jml((x) => (komisaris(x) ? x.slip.gajiPokok : 0))],
    ['Tunjangan Jabatan', jml((x) => x.slip.tunjanganJabatan)],
    ['Tunjangan Hadir', jml((x) => x.slip.tunjanganHadir)],
    ['Makan & Transport', jml((x) => x.slip.makanTransport)],
    ...(insentif > 0 ? [['Insentif Kinerja', insentif]] : []),
  ]
  const potKes = jml((x) => x.slip.potKesehatan)
  const potTk = jml((x) => x.slip.potTenagaKerja)
  const subKes = jml((x) => x.slip.subKesehatan)
  const subTk = jml((x) => x.slip.subTenagaKerja)
  const kredit = [
    ['Take Home Pay Payroll', jml((x) => x.slip.takeHomePay)],
    ['Potongan absensi', jml((x) => x.slip.potonganAbsensi)],
    ['Pinjaman karyawan', jml((x) => x.slip.pinjaman)],
    ['PPh 21', jml((x) => x.slip.pph21)],
    ['BPJS Kesehatan', potKes],
    ['BPJS Tenaga Kerja', potTk],
  ]
  const total = (baris) => [...baris, ['total', baris.reduce((t, [, v]) => t + v, 0)]]
  const subsidi = total([['BPJS Kesehatan', subKes], ['BPJS Tenaga Kerja', subTk]])
  // Baris kosong disisipkan sebelum total agar total kiri dan kanan sejajar
  const sejajar = (pasangan) => {
    const tinggi = Math.max(...pasangan.map((b) => b.baris.length))
    return pasangan.map((b) => {
      const isi = [...b.baris]
      while (isi.length < tinggi) isi.splice(isi.length - 1, 0, ['', null])
      return { ...b, baris: isi }
    })
  }
  // Setiap pasangan tampil berdampingan: kiri dan kanan
  return [
    [
      { judul: 'Debet', baris: total(debet) },
      { judul: 'Kredit', baris: total(kredit) },
    ],
    [
      { judul: 'Subsidi Perusahaan', baris: subsidi },
      { judul: 'Subsidi Perusahaan', baris: subsidi },
    ],
    [
      { judul: 'Total Iuran BPJS Kesehatan', baris: [['BPJS Kesehatan', potKes + subKes]] },
      { judul: 'Total Iuran BPJS Tenaga Kerja', baris: [['BPJS Tenaga Kerja', potTk + subTk]] },
    ],
  ].map(sejajar)
}

// Selisih total Debet dan Kredit (0 = seimbang)
const selisihJurnal = (blok) => blok[0][0].baris.at(-1)[1] - blok[0][1].baris.at(-1)[1]
const teksSeimbang = (selisih) => (selisih === 0 ? '✓ Seimbang' : `Tidak seimbang, selisih ${rp(selisih)}`)

function eksporJurnal(blok, namaCabang, periode, bulan) {
  const isi = [['Cabang', `: ${namaCabang}`], ['Periode', `: ${periode}`], []]
  const gaya = []
  const garis = { style: 'thin', color: { rgb: '000000' } }
  const merges = []
  blok.forEach((pasangan, urutan) => {
    const awal = isi.length
    const tinggi = Math.max(...pasangan.map((b) => b.baris.length)) + 1
    for (let r = 0; r < tinggi; r++) isi.push(['', '', '', '', ''])
    pasangan.forEach((b, sisi) => {
      const c = sisi * 3
      isi[awal][c] = b.judul
      merges.push({ s: { r: awal, c }, e: { r: awal, c: c + 1 } })
      b.baris.forEach(([label, nilai], i) => {
        isi[awal + 1 + i][c] = label
        isi[awal + 1 + i][c + 1] = nilai ?? ''
      })
      for (let r = 0; r <= b.baris.length; r++) {
        for (const k of [c, c + 1]) gaya.push({ r: awal + r, c: k, judul: r === 0, total: r > 0 && b.baris[r - 1][0] === 'total' })
      }
    })
    if (urutan === 0) isi.push([teksSeimbang(selisihJurnal(blok))])
    isi.push([])
  })
  const ws = XLSX.utils.aoa_to_sheet(isi)
  ws['!merges'] = merges
  ws['!cols'] = [{ wch: 26 }, { wch: 18 }, { wch: 3 }, { wch: 26 }, { wch: 18 }]
  gaya.forEach(({ r, c, judul, total }) => {
    const addr = XLSX.utils.encode_cell({ r, c })
    if (!ws[addr]) ws[addr] = { t: 's', v: '' }
    ws[addr].s = {
      font: { bold: judul || total },
      alignment: { horizontal: judul ? 'center' : ws[addr].t === 'n' ? 'right' : 'left' },
      fill: judul ? { patternType: 'solid', fgColor: { rgb: 'B7FFFF' } }
        : total ? { patternType: 'solid', fgColor: { rgb: 'E8FFFF' } } : undefined,
      border: {
        top: total ? { style: 'double', color: { rgb: '000000' } } : garis,
        bottom: garis, left: garis, right: garis,
      },
    }
    if (ws[addr].t === 'n') ws[addr].z = '#,##0;-#,##0;"-"'
  })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Jurnal Gaji')
  XLSX.writeFile(wb, `jurnal-gaji-${namaCabang.toLowerCase().replace(/\s+/g, '-')}-${bulan}.xlsx`)
}

const tombolEkspor = {
  background: '#059669', color: '#fff', border: '1px solid #047857', borderRadius: 8,
  padding: '7px 14px', fontWeight: 700, boxShadow: '0 3px 0 #065f46', cursor: 'pointer',
}

// Huruf dan ukuran yang sama untuk semua pilihan di atas tabel
const labelPilih = { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }
const kotakPilih = {
  fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: '#0f172a', background: '#fff',
  border: '1px solid #94a3b8', borderRadius: 8, padding: '6px 10px', height: 34, boxSizing: 'border-box',
}

function JurnalGaji() {
  const [bulan, setBulan] = useState(bulanIni)
  const [pilih, setPilih] = useState('All')
  const [hasil, setHasil] = useState(null)
  const [pesan, setPesan] = useState('Memuat data...')

  useEffect(() => {
    let batal = false
    setHasil(null)
    setPesan('Memuat data...')
    ;(async () => {
      const karyawan = await ambilKaryawan()
      const { data: branches, error } = await sb.from('branches').select('nama').order('nama')
      if (error) throw error
      const slip = await hitungSlip(karyawan, bulan)
      if (batal) return
      setHasil({
        kelompok: [...new Set(branches.map((b) => induk(b.nama)))],
        data: karyawan.map((e, i) => ({ jabatan: e.jabatan, kelompok: induk(cabang(e).nama), slip: slip[i] })),
      })
      setPesan('')
    })().catch((err) => !batal && setPesan(err?.message || 'Gagal memuat jurnal.'))
    return () => {
      batal = true
    }
  }, [bulan])

  const periode = `${NAMA_BLN[Number(bulan.slice(5)) - 1]} ${bulan.slice(0, 4)}`
  const blok = hasil
    ? susunJurnal(hasil.data.filter((x) => pilih === 'All' || x.kelompok === pilih))
    : null

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>Jurnal Gaji</strong>
        <label style={labelPilih}>
          Cabang
          <select style={kotakPilih} value={pilih} onChange={(e) => setPilih(e.target.value)}>
            <option value="All">All</option>
            {(hasil?.kelompok || []).map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <label style={labelPilih}>
          Periode
          <input style={kotakPilih} type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} />
        </label>
        <button type="button" disabled={!blok} onClick={() => eksporJurnal(blok, pilih, periode, bulan)} style={tombolEkspor}>
          Ekspor Excel (.xlsx)
        </button>
      </div>
      {pesan && <p>{pesan}</p>}
      {blok &&
        blok.map((pasangan, i) => (
          <div key={i} style={{ display: 'grid', gap: 6 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {pasangan.map((b, sisi) => (
              <table key={sisi} style={{ borderCollapse: 'collapse', border: '1px solid #000', background: '#fff', alignSelf: 'start', width: '100%' }}>
                <thead>
                  <tr>
                    <th colSpan={2} style={{ background: '#b7ffff', padding: 6, borderBottom: '1px solid #000' }}>{b.judul}</th>
                  </tr>
                </thead>
                <tbody>
                  {b.baris.map(([label, nilai], r) => (
                    <tr
                      key={r}
                      style={label === 'total' ? { fontWeight: 700, borderTop: '3px double #000', background: '#e8ffff' } : undefined}
                    >
                      <td style={{ padding: '4px 10px', textAlign: 'left' }}>{label || '\u00a0'}</td>
                      <td style={{ padding: '4px 10px', textAlign: 'right' }}>
                        {nilai === null ? '' : nilai === 0 ? '-' : rp(nilai)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
          {i === 0 && (
            <div style={{ textAlign: 'center', fontWeight: 700, color: selisihJurnal(blok) === 0 ? '#166534' : '#b91c1c' }}>
              {teksSeimbang(selisihJurnal(blok))}
            </div>
          )}
          </div>
        ))}
    </div>
  )
}

export default function LaporanGaji({ jenis }) {
  return jenis === 'jurnal' ? <JurnalGaji /> : <LaporanTabel jenis={jenis} />
}

function LaporanTabel({ jenis }) {
  const [bulan, setBulan] = useState(bulanIni)
  const [lap, setLap] = useState(null)
  const [pilihCabang, setPilihCabang] = useState('All')
  const [pilihNama, setPilihNama] = useState('All')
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
  // Kolom 1 = Nama, kolom 3 = Cabang
  const kelompok = siap ? [...new Set(lap.rows.map((r) => induk(r[3])).filter(Boolean))].sort() : []
  const diCabang = siap ? lap.rows.filter((r) => pilihCabang === 'All' || induk(r[3]) === pilihCabang) : []
  const daftarNama = diCabang.map((r) => r[1])
  const rows = diCabang
    .filter((r) => pilihNama === 'All' || r[1] === pilihNama)
    .map((r, i) => [i + 1, ...r.slice(1)])
  const total = siap
    ? lap.kolom.map((_, c) =>
        c === 1 ? 'TOTAL' : c >= lap.angka ? rows.reduce((s, r) => s + n(r[c]), 0) : ''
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
    const ws = XLSX.utils.aoa_to_sheet([...head, ...rows, total])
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

  const gayaSel = jenis === 'bpjs_tk' ? selRingkas : sel
  const tampil = (v, c) => (typeof v === 'number' && c >= lap.angka ? rp(v) : v)

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>{JUDUL[jenis]}</strong>
        {jenis === 'payroll' && (
          <label style={labelPilih}>
            Bulan Gaji
            <input style={kotakPilih} type="month" value={bulan} onChange={(e) => e.target.value && setBulan(e.target.value)} />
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
        <label style={labelPilih}>
          Cabang
          <select
            style={kotakPilih}
            value={pilihCabang}
            onChange={(e) => {
              setPilihCabang(e.target.value)
              setPilihNama('All')
            }}
          >
            <option value="All">All</option>
            {kelompok.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <label style={labelPilih}>
          Nama
          <select style={kotakPilih} value={pilihNama} onChange={(e) => setPilihNama(e.target.value)}>
            <option value="All">All</option>
            {daftarNama.map((nm) => (
              <option key={nm} value={nm}>{nm}</option>
            ))}
          </select>
        </label>
      </div>
      {pesan && <p>{pesan}</p>}
      {siap && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', minWidth: '100%', background: '#fff' }}>
            <thead>
              {kepala(lap).map((row, r) => (
                <tr key={r}>
                  {row.map(({ label, c, rowSpan, colSpan }) => (
                    <th key={c} rowSpan={rowSpan} colSpan={colSpan} style={{ ...gayaSel, background: '#e0f2fe' }}>
                      {label}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {[...rows, total].map((row, r) => (
                <tr key={r} style={r === rows.length ? { fontWeight: 700, background: '#f1f5f9' } : undefined}>
                  {row.map((v, c) => (
                    <td
                      key={c}
                      style={{ ...gayaSel, textAlign: c >= lap.angka ? 'right' : 'left', ...(c >= lap.angka || c === 2 || c === 5 ? { whiteSpace: 'nowrap' } : null) }}
                    >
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
