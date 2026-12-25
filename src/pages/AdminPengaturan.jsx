import { useEffect, useState } from 'react'
import AdminNav from '../components/AdminNav'
import { sb } from '../supabase'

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

export default function AdminPengaturan() {
  const [settingsForm, setSettingsForm] = useState({
    work_start: '08:00',
    warning_after: '07:55',
    late_after: '08:00',
    out_from: '17:00',
  })
  const [branches, setBranches] = useState([])
  const [holidays, setHolidays] = useState([])
  const [newHoliday, setNewHoliday] = useState({
    start_date: '',
    end_date: '',
    label: '',
    kind: 'holiday',
  })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  async function loadAll() {
    setErrMsg('')
    const [{ data: setRow }, { data: brRows }, { data: holRows }] = await Promise.all([
      sb.from('settings').select('*').maybeSingle(),
      sb.from('branches').select('id, nama, radius_m').order('nama'),
      sb.from('holidays').select('id, start_date, end_date, label, kind').order('start_date'),
    ])
    if (setRow) {
      setSettingsForm({
        work_start: String(setRow.work_start || '08:00').slice(0, 5),
        warning_after: String(setRow.warning_after || '07:55').slice(0, 5),
        late_after: String(setRow.late_after || '08:00').slice(0, 5),
        out_from: String(setRow.out_from || '17:00').slice(0, 5),
      })
    }
    setBranches(brRows || [])
    setHolidays(holRows || [])
  }

  useEffect(() => {
    loadAll()
  }, [])

  async function handleSaveSettings(e) {
    e.preventDefault()
    setSaving(true)
    setMsg('')
    setErrMsg('')
    try {
      const payload = {
        id: 1,
        work_start: `${settingsForm.work_start}:00`,
        warning_after: `${settingsForm.warning_after}:00`,
        late_after: `${settingsForm.late_after}:00`,
        out_from: `${settingsForm.out_from}:00`,
      }
      const { error: setErr } = await sb.from('settings').upsert(payload, { onConflict: 'id' })
      if (setErr) throw setErr

      for (const b of branches) {
        const { error: brErr } = await sb
          .from('branches')
          .update({ radius_m: Number(b.radius_m) || 50 })
          .eq('id', b.id)
        if (brErr) throw brErr
      }

      setMsg('Pengaturan jam kerja & radius cabang tersimpan.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan pengaturan.')
    } finally {
      setSaving(false)
    }
  }

  async function handleAddHoliday(e) {
    e.preventDefault()
    if (!newHoliday.start_date || !newHoliday.label) return
    setErrMsg('')
    const { error } = await sb.from('holidays').insert({
      start_date: newHoliday.start_date,
      end_date: newHoliday.end_date || newHoliday.start_date,
      label: newHoliday.label,
      kind: newHoliday.kind,
    })
    if (error) {
      setErrMsg(error.message)
      return
    }
    setNewHoliday({ start_date: '', end_date: '', label: '', kind: 'holiday' })
    setMsg('Hari libur ditambahkan.')
    await loadAll()
  }

  async function handleDeleteHoliday(id) {
    setErrMsg('')
    const { error } = await sb.from('holidays').delete().eq('id', id)
    if (error) {
      setErrMsg(error.message)
      return
    }
    setMsg('Hari libur dihapus.')
    await loadAll()
  }

  return (
    <div style={{ maxWidth: 1000, margin: '0 auto', padding: 16, color: '#0F172A' }}>
      <AdminNav />

      <div style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>Pengaturan Absensi</h2>
        <small style={{ color: '#475569' }}>
          Jam kerja, batas warning/terlambat, jam pulang, radius cabang, dan hari libur
        </small>
      </div>

      {msg && <p style={{ color: '#166534', fontWeight: 600 }}>{msg}</p>}
      {errMsg && <p style={{ color: '#991B1B', fontWeight: 600 }}>{errMsg}</p>}

      <form
        onSubmit={handleSaveSettings}
        style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16 }}
      >
        <h3 style={{ margin: 0 }}>Jam Kerja &amp; Toleransi (WIB)</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
            <span>Jam Masuk</span>
            <input
              type="time"
              value={settingsForm.work_start}
              onChange={(e) => setSettingsForm({ ...settingsForm, work_start: e.target.value })}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
            <span>Batas Warning</span>
            <input
              type="time"
              value={settingsForm.warning_after}
              onChange={(e) => setSettingsForm({ ...settingsForm, warning_after: e.target.value })}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
            <span>Batas Terlambat</span>
            <input
              type="time"
              value={settingsForm.late_after}
              onChange={(e) => setSettingsForm({ ...settingsForm, late_after: e.target.value })}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
            <span>Jam Pulang Standar</span>
            <input
              type="time"
              value={settingsForm.out_from}
              onChange={(e) => setSettingsForm({ ...settingsForm, out_from: e.target.value })}
              style={inputStyle}
            />
          </label>
        </div>

        <h3 style={{ margin: '4px 0 0' }}>Radius Cabang</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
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
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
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
          disabled={saving}
          style={{
            alignSelf: 'flex-start',
            padding: '10px 18px',
            borderRadius: 10,
            border: 'none',
            backgroundColor: '#0284C7',
            color: '#FFFFFF',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </button>
      </form>

      <div style={cardStyle}>
        <h3 style={{ marginTop: 0 }}>Hari Libur &amp; Cuti Bersama</h3>
        <form onSubmit={handleAddHoliday} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <input
            type="date"
            value={newHoliday.start_date}
            onChange={(e) => setNewHoliday({ ...newHoliday, start_date: e.target.value })}
            required
            style={inputStyle}
          />
          <input
            type="date"
            value={newHoliday.end_date}
            onChange={(e) => setNewHoliday({ ...newHoliday, end_date: e.target.value })}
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
          <button
            type="submit"
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #0284C7',
              backgroundColor: '#E0F2FE',
              color: '#0369A1',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            + Tambah
          </button>
        </form>

        <div style={{ overflowX: 'auto' }}>
          <table
            border="1"
            cellPadding="6"
            style={{ width: '100%', borderCollapse: 'collapse', borderColor: '#CBD5E1', fontSize: 13 }}
          >
            <thead>
              <tr style={{ backgroundColor: '#F8FAFC' }}>
                <th>Mulai</th>
                <th>Selesai</th>
                <th>Keterangan</th>
                <th>Jenis</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {holidays.map((h) => (
                <tr key={h.id}>
                  <td>{h.start_date}</td>
                  <td>{h.end_date}</td>
                  <td>{h.label}</td>
                  <td>{h.kind}</td>
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      onClick={() => handleDeleteHoliday(h.id)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        border: '1px solid #FDA4AF',
                        backgroundColor: '#FFE4E6',
                        color: '#9F1239',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Hapus
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}