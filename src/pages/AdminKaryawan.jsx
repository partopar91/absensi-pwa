import { useEffect, useState } from 'react'
import AdminNav from '../components/AdminNav'
import { sb } from '../supabase'

const EMPTY_FORM = {
  id: null,
  auth_user_id: '',
  nip: '',
  nama: '',
  jabatan: '',
  no_rekening: '',
  sisa_cuti: 12,
  role: 'user',
  active: true,
  gaji_pokok: 0,
  tunjangan_jabatan: 0,
  tunjangan_hadir: 0,
  makan_transport: 0,
  pph_21: 0,
  no_bpjs_kesehatan: '',
  premi_bpjs_kes: 0,
  no_bpjs_tk: '',
  bpjs_jkk: 0,
  bpjs_kematian: 0,
  subsidi_bpjs_tk: 0,
  potongan_bpjs_tk: 0,
  subsidi_bpjs_pensiun: 0,
  potongan_bpjs_pensiun: 0,
  loan_id: null,
  saldo_pinjaman: 0,
  angsuran: 0,
  loan_status: 'aktif',
}

const cardStyle = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #CBD5E1',
  borderRadius: 12,
  padding: 16,
  boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)',
}

const inputStyle = {
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #CBD5E1',
  fontSize: 13.5,
  backgroundColor: '#F8FAFC',
  color: '#0F172A',
}

export default function AdminKaryawan() {
  const [rows, setRows] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [isNewMode, setIsNewMode] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  function applyEmployeeToForm(item) {
    setIsNewMode(false)
    setSelectedId(item.id)
    setMsg('')
    setErrMsg('')
    setForm({
      id: item.id,
      auth_user_id: item.auth_user_id ?? '',
      nip: item.nip ?? '',
      nama: item.nama ?? '',
      jabatan: item.jabatan ?? '',
      no_rekening: item.no_rekening ?? '',
      sisa_cuti: item.sisa_cuti ?? 12,
      role: item.role ?? 'user',
      active: item.active !== false,
      gaji_pokok: item.salary?.gaji_pokok ?? 0,
      tunjangan_jabatan: item.salary?.tunjangan_jabatan ?? 0,
      tunjangan_hadir: item.salary?.tunjangan_hadir ?? 0,
      makan_transport: item.salary?.makan_transport ?? 0,
      pph_21: item.salary?.pph_21 ?? 0,
      no_bpjs_kesehatan: item.bpjsKes?.no_bpjs_kesehatan ?? '',
      premi_bpjs_kes: item.bpjsKes?.premi ?? 0,
      no_bpjs_tk: item.bpjsTk?.no_bpjs_tk ?? '',
      bpjs_jkk: item.bpjsTk?.bpjs_jkk ?? 0,
      bpjs_kematian: item.bpjsTk?.bpjs_kematian ?? 0,
      subsidi_bpjs_tk: item.bpjsTk?.subsidi_bpjs_tk ?? 0,
      potongan_bpjs_tk: item.bpjsTk?.potongan_bpjs_tk ?? 0,
      subsidi_bpjs_pensiun: item.bpjsTk?.subsidi_bpjs_pensiun ?? 0,
      potongan_bpjs_pensiun: item.bpjsTk?.potongan_bpjs_pensiun ?? 0,
      loan_id: item.loan?.id ?? null,
      saldo_pinjaman: item.loan?.saldo_pinjaman ?? 0,
      angsuran: item.loan?.angsuran ?? 0,
      loan_status: item.loan?.status ?? 'aktif',
    })
  }

  async function loadAll(preferredId = '') {
    setLoading(true)
    setErrMsg('')
    try {
      const [
        { data: emps, error: empErr },
        { data: salaries },
        { data: bpjsKes },
        { data: bpjsTk },
        { data: loans },
      ] = await Promise.all([
        sb
          .from('employees')
          .select('id, auth_user_id, nip, nama, jabatan, no_rekening, sisa_cuti, role, active')
          .order('nama'),
        sb.from('employee_salaries').select('*'),
        sb.from('employee_bpjs_kesehatan').select('*'),
        sb.from('employee_bpjs_tk').select('*'),
        sb
          .from('employee_loans')
          .select('*')
          .eq('status', 'aktif')
          .order('updated_at', { ascending: false }),
      ])
      if (empErr) throw empErr

      const salMap = new Map((salaries || []).map((x) => [x.employee_id, x]))
      const kesMap = new Map((bpjsKes || []).map((x) => [x.employee_id, x]))
      const tkMap = new Map((bpjsTk || []).map((x) => [x.employee_id, x]))
      const loanMap = new Map()
      for (const ln of loans || []) {
        if (!loanMap.has(ln.employee_id)) loanMap.set(ln.employee_id, ln)
      }

      const merged = (emps || []).map((e) => ({
        ...e,
        salary: salMap.get(e.id) || null,
        bpjsKes: kesMap.get(e.id) || null,
        bpjsTk: tkMap.get(e.id) || null,
        loan: loanMap.get(e.id) || null,
      }))

      setRows(merged)
      const targetId = preferredId || selectedId
      const activeEmp = merged.find((x) => x.id === targetId) || merged[0]
      if (activeEmp && !isNewMode) {
        applyEmployeeToForm(activeEmp)
      }
    } catch (e) {
      setErrMsg(e?.message || 'Gagal memuat data karyawan.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  function startNewEmployee() {
    setIsNewMode(true)
    setSelectedId('')
    setMsg('')
    setErrMsg('')
    setForm({ ...EMPTY_FORM })
  }

  async function handleSave(e) {
    e.preventDefault()
    if (!String(form.nama || '').trim()) {
      setErrMsg('Nama karyawan wajib diisi.')
      return
    }
    setSaving(true)
    setMsg('')
    setErrMsg('')
    try {
      const empPayload = {
        nip: String(form.nip || '').trim() || null,
        nama: String(form.nama || '').trim(),
        jabatan: String(form.jabatan || '').trim() || null,
        no_rekening: String(form.no_rekening || '').trim() || null,
        sisa_cuti: Number(form.sisa_cuti) || 0,
        role: form.role || 'user',
        active: Boolean(form.active),
      }
      if (String(form.auth_user_id || '').trim()) {
        empPayload.auth_user_id = String(form.auth_user_id).trim()
      }

      let empId = form.id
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

      const { error: salErr } = await sb.from('employee_salaries').upsert(
        {
          employee_id: empId,
          gaji_pokok: Number(form.gaji_pokok) || 0,
          tunjangan_jabatan: Number(form.tunjangan_jabatan) || 0,
          tunjangan_hadir: Number(form.tunjangan_hadir) || 0,
          makan_transport: Number(form.makan_transport) || 0,
          pph_21: Number(form.pph_21) || 0,
        },
        { onConflict: 'employee_id' }
      )
      if (salErr) throw salErr

      const { error: kesErr } = await sb.from('employee_bpjs_kesehatan').upsert(
        {
          employee_id: empId,
          no_bpjs_kesehatan: form.no_bpjs_kesehatan || null,
          premi: Number(form.premi_bpjs_kes) || 0,
        },
        { onConflict: 'employee_id' }
      )
      if (kesErr) throw kesErr

      const { error: tkErr } = await sb.from('employee_bpjs_tk').upsert(
        {
          employee_id: empId,
          no_bpjs_tk: form.no_bpjs_tk || null,
          bpjs_jkk: Number(form.bpjs_jkk) || 0,
          bpjs_kematian: Number(form.bpjs_kematian) || 0,
          subsidi_bpjs_tk: Number(form.subsidi_bpjs_tk) || 0,
          potongan_bpjs_tk: Number(form.potongan_bpjs_tk) || 0,
          subsidi_bpjs_pensiun: Number(form.subsidi_bpjs_pensiun) || 0,
          potongan_bpjs_pensiun: Number(form.potongan_bpjs_pensiun) || 0,
        },
        { onConflict: 'employee_id' }
      )
      if (tkErr) throw tkErr

      const loanPayload = {
        employee_id: empId,
        nip: empPayload.nip,
        saldo_pinjaman: Number(form.saldo_pinjaman) || 0,
        angsuran: Number(form.angsuran) || 0,
        status: form.loan_status || 'aktif',
        updated_at: new Date().toISOString(),
      }
      if (form.loan_id) {
        const { error: lnErr } = await sb.from('employee_loans').update(loanPayload).eq('id', form.loan_id)
        if (lnErr) throw lnErr
      } else {
        const { error: lnErr } = await sb.from('employee_loans').insert(loanPayload)
        if (lnErr) throw lnErr
      }

      setIsNewMode(false)
      setSelectedId(empId)
      setMsg(form.id ? 'Data karyawan diperbarui.' : 'Karyawan baru berhasil ditambahkan.')
      await loadAll(empId)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan data karyawan.')
    } finally {
      setSaving(false)
    }
  }

  const numField = (label, key) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
      <span>{label}</span>
      <input
        type="number"
        step="any"
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        style={inputStyle}
      />
    </label>
  )

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: 16, color: '#0F172A' }}>
      <AdminNav />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Manajemen Karyawan</h2>
          <small style={{ color: '#475569' }}>Input karyawan baru, profil, gaji, BPJS, dan pinjaman aktif</small>
        </div>
        <button
          type="button"
          onClick={startNewEmployee}
          style={{
            padding: '9px 16px',
            borderRadius: 10,
            border: '1px solid #0284C7',
            backgroundColor: '#0284C7',
            color: '#FFFFFF',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          + Tambah Karyawan Baru
        </button>
      </div>

      {loading && <p>Memuat data...</p>}
      {msg && <p style={{ color: '#166534', fontWeight: 600 }}>{msg}</p>}
      {errMsg && <p style={{ color: '#991B1B', fontWeight: 600 }}>{errMsg}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {rows.map((r) => {
            const activeCard = !isNewMode && r.id === selectedId
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => applyEmployeeToForm(r)}
                style={{
                  ...cardStyle,
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: activeCard ? '#0284C7' : '#CBD5E1',
                  backgroundColor: activeCard ? '#F0F9FF' : '#FFFFFF',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{r.nama}</strong>
                  <span style={{ fontSize: 12, color: '#475569' }}>NIP: {r.nip || '-'}</span>
                </div>
                <div style={{ fontSize: 12.5, color: '#334155', marginTop: 4 }}>
                  {r.jabatan || '-'} • Role: {r.role || 'user'} • {r.active === false ? 'Nonaktif' : 'Aktif'}
                </div>
                <div style={{ fontSize: 12, color: '#0369A1', marginTop: 6 }}>
                  Saldo Pinjaman: Rp {Number(r.loan?.saldo_pinjaman || 0).toLocaleString('id-ID')} | Angsuran: Rp {Number(r.loan?.angsuran || 0).toLocaleString('id-ID')}
                </div>
              </button>
            )
          })}
        </div>

        <form onSubmit={handleSave} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ margin: 0 }}>
            {isNewMode ? 'Form Karyawan Baru' : `Edit: ${form.nama || '-'}`}
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Nama Lengkap *</span>
              <input type="text" required value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>NIP</span>
              <input type="text" value={form.nip} onChange={(e) => setForm({ ...form, nip: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Jabatan</span>
              <input type="text" value={form.jabatan} onChange={(e) => setForm({ ...form, jabatan: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>No. Rekening (BCA)</span>
              <input type="text" value={form.no_rekening} onChange={(e) => setForm({ ...form, no_rekening: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Role</span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} style={inputStyle}>
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Sisa Cuti</span>
              <input type="number" value={form.sisa_cuti} onChange={(e) => setForm({ ...form, sisa_cuti: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>Auth User ID (opsional, UUID Supabase Auth)</span>
              <input type="text" value={form.auth_user_id} onChange={(e) => setForm({ ...form, auth_user_id: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              <span>Karyawan Aktif</span>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {numField('Gaji Pokok', 'gaji_pokok')}
            {numField('Tunjangan Jabatan', 'tunjangan_jabatan')}
            {numField('Tunjangan Hadir', 'tunjangan_hadir')}
            {numField('Makan & Transport', 'makan_transport')}
            {numField('PPh 21', 'pph_21')}
            {numField('Premi BPJS Kesehatan', 'premi_bpjs_kes')}
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>No. BPJS Kesehatan</span>
              <input type="text" value={form.no_bpjs_kesehatan} onChange={(e) => setForm({ ...form, no_bpjs_kesehatan: e.target.value })} style={inputStyle} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
              <span>No. BPJS Tenaga Kerja</span>
              <input type="text" value={form.no_bpjs_tk} onChange={(e) => setForm({ ...form, no_bpjs_tk: e.target.value })} style={inputStyle} />
            </label>
            {numField('Subsidi BPJS Pensiun', 'subsidi_bpjs_pensiun')}
            {numField('Potongan BPJS Pensiun', 'potongan_bpjs_pensiun')}
            {numField('Subsidi BPJS TK', 'subsidi_bpjs_tk')}
            {numField('Potongan BPJS TK', 'potongan_bpjs_tk')}
            {numField('BPJS Kematian', 'bpjs_kematian')}
            {numField('BPJS JKK', 'bpjs_jkk')}
            {numField('Saldo Pinjaman', 'saldo_pinjaman')}
            {numField('Angsuran / Bulan', 'angsuran')}
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              padding: '11px 16px',
              borderRadius: 10,
              border: 'none',
              backgroundColor: '#0284C7',
              color: '#FFFFFF',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {saving ? 'Menyimpan...' : isNewMode ? 'Simpan Karyawan Baru' : 'Simpan Perubahan'}
          </button>
        </form>
      </div>
    </div>
  )
}