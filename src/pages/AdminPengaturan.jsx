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

const subBoxStyle = {
  border: '1px solid #E2E8F0',
  borderRadius: 10,
  padding: 14,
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

const primaryBtnStyle = {
  padding: '10px 18px',
  borderRadius: 10,
  border: 'none',
  backgroundColor: '#0284C7',
  color: '#FFFFFF',
  fontWeight: 700,
  cursor: 'pointer',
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
  const [newHoliday, setNewHoliday] = useState({
    start_date: '',
    end_date: '',
    label: '',
    kind: 'holiday',
  })

  const [savingNormal, setSavingNormal] = useState(false)
  const [savingPuasa, setSavingPuasa] = useState(false)
  const [deletingCheckedPuasa, setDeletingCheckedPuasa] = useState(false)
  const [savingRadius, setSavingRadius] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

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
    const [{ data: setRow }, { data: schedRows }, { data: brRows }, { data: holRows }] =
      await Promise.all([
        sb.from('settings').select('*').eq('id', 1).maybeSingle(),
        sb.from('out_schedules').select('*').order('start_date', { ascending: false }),
        sb.from('branches').select('id, nama, radius_m').order('nama'),
        sb.from('holidays').select('id, start_date, end_date, label, kind').order('start_date'),
      ])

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
    setHolidays(holRows || [])
  }

  useEffect(() => {
    loadAll()
  }, [])

  async function handleSaveNormal(e) {
    e.preventDefault()
    setSavingNormal(true)
    setMsg('')
    setErrMsg('')
    try {
      const lateRaw = String(settingsForm.late_after || '').trim()
      const lateDb =
        lateRaw === '07:59' ? '07:59:59' : normalizeTimeDb(settingsForm.late_after, '07:59')

      const payload = {
        id: 1,
        in_from: normalizeTimeDb(settingsForm.in_from, '07:45'),
        late_after: lateDb,
        out_from: normalizeTimeDb(settingsForm.out_from, '17:00'),
        radius_m: Number(settingsForm.radius_m) || 50,
      }

      const { error } = await sb.from('settings').upsert(payload, { onConflict: 'id' })
      if (error) throw error

      setMsg('Pengaturan kehadiran normal (settings) tersimpan ke Supabase.')
      await loadAll()
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan pengaturan settings.')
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

      setMsg('Jadwal bulan puasa (out_schedules) tersimpan ke Supabase.')
      await loadAll(savedId)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menyimpan jadwal bulan puasa.')
    } finally {
      setSavingPuasa(false)
    }
  }

  async function handleDeletePuasa(id) {
    if (!id) return
    setErrMsg('')
    const { error } = await sb.from('out_schedules').delete().eq('id', id)
    if (error) {
      setErrMsg(error.message)
      return
    }
    setSelectedScheduleIds((prev) => prev.filter((item) => item !== id))
    setMsg('Jadwal bulan puasa dihapus dari Supabase.')
    await loadAll(null)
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
      setMsg('Jadwal bulan puasa tercentang dihapus dari Supabase.')
      await loadAll(removedActiveForm ? null : puasaForm.id)
    } catch (err) {
      setErrMsg(err?.message || 'Gagal menghapus jadwal bulan puasa tercentang.')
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
      setMsg('Radius cabang tersimpan ke Supabase.')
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
        {/* KOTAK 1: Jam Kerja Normal (settings) + Jam Kerja Bulan Puasa (out_schedules) */}
        <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <form onSubmit={handleSaveNormal} style={{ ...subBoxStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0 }}>Jam Kerja &amp; Toleransi (WIB) — settings</h3>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Masuk (in_from)</span>
                <input
                  type="time"
                  value={settingsForm.in_from}
                  onChange={(e) => setSettingsForm({ ...settingsForm, in_from: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Batas Terlambat (late_after)</span>
                <input
                  type="time"
                  value={settingsForm.late_after}
                  onChange={(e) => setSettingsForm({ ...settingsForm, late_after: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Pulang Standar (out_from)</span>
                <input
                  type="time"
                  value={settingsForm.out_from}
                  onChange={(e) => setSettingsForm({ ...settingsForm, out_from: e.target.value })}
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Radius Default (radius_m)</span>
                <input
                  type="number"
                  value={settingsForm.radius_m}
                  onChange={(e) => setSettingsForm({ ...settingsForm, radius_m: e.target.value })}
                  style={inputStyle}
                />
              </label>
            </div>
            <button type="submit" disabled={savingNormal} style={{ ...primaryBtnStyle, alignSelf: 'flex-start' }}>
              {savingNormal ? 'Menyimpan...' : 'Simpan Jam Normal'}
            </button>
          </form>

          <form onSubmit={handleSavePuasa} style={{ ...subBoxStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0 }}>Jam Kerja &amp; Toleransi (WIB) Bulan Puasa — out_schedules</h3>
              <button
                type="button"
                onClick={() => applyScheduleToForm(null)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid #0284C7',
                  backgroundColor: '#E0F2FE',
                  color: '#0369A1',
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                + Jadwal Baru
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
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
                <span>Tanggal Mulai (start_date)</span>
                <input
                  type="date"
                  value={puasaForm.start_date}
                  onChange={(e) => setPuasaForm({ ...puasaForm, start_date: e.target.value })}
                  required
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Tanggal Selesai (end_date)</span>
                <input
                  type="date"
                  value={puasaForm.end_date}
                  onChange={(e) => setPuasaForm({ ...puasaForm, end_date: e.target.value })}
                  required
                  style={inputStyle}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                <span>Jam Pulang Puasa (out_from)</span>
                <input
                  type="time"
                  value={puasaForm.out_from}
                  onChange={(e) => setPuasaForm({ ...puasaForm, out_from: e.target.value })}
                  required
                  style={inputStyle}
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" disabled={savingPuasa} style={primaryBtnStyle}>
                {savingPuasa
                  ? 'Menyimpan...'
                  : puasaForm.id
                    ? `Update Jadwal #${puasaForm.id}`
                    : 'Simpan Jadwal Puasa'}
              </button>
              {puasaForm.id && (
                <button
                  type="button"
                  onClick={() => handleDeletePuasa(puasaForm.id)}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #FDA4AF',
                    backgroundColor: '#FFE4E6',
                    color: '#9F1239',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Hapus Jadwal
                </button>
              )}
              {selectedScheduleIds.length > 0 && (
                <button
                  type="button"
                  disabled={deletingCheckedPuasa}
                  onClick={handleDeleteCheckedPuasa}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    border: '1px solid #FDA4AF',
                    backgroundColor: '#FFE4E6',
                    color: '#9F1239',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {deletingCheckedPuasa
                    ? 'Menghapus...'
                    : `Hapus Tercentang (${selectedScheduleIds.length})`}
                </button>
              )}
            </div>

            {outSchedules.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table
                  border="1"
                  cellPadding="6"
                  style={{ width: '100%', borderCollapse: 'collapse', borderColor: '#CBD5E1', fontSize: 13, backgroundColor: '#FFFFFF' }}
                >
                  <thead>
                    <tr style={{ backgroundColor: '#F1F5F9' }}>
                      <th>Label</th>
                      <th>Mulai</th>
                      <th>Selesai</th>
                      <th>Jam Pulang</th>
                      <th style={{ width: 76 }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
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
                        style={{
                          backgroundColor: puasaForm.id === sc.id ? '#F0F9FF' : '#FFFFFF',
                        }}
                      >
                        <td>{sc.label || '-'}</td>
                        <td>{normalizeDateInput(sc.start_date)}</td>
                        <td>{normalizeDateInput(sc.end_date)}</td>
                        <td style={{ textAlign: 'center' }}>{normalizeTimeInput(sc.out_from, '-')}</td>
                        <td style={{ textAlign: 'center' }}>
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
        <form onSubmit={handleSaveRadius} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ margin: 0 }}>Radius Cabang</h3>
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

          <button type="submit" disabled={savingRadius} style={{ ...primaryBtnStyle, alignSelf: 'flex-start' }}>
            {savingRadius ? 'Menyimpan...' : 'Simpan Radius Cabang'}
          </button>
        </form>

        {/* KOTAK 3: Hari Libur & Cuti Bersama */}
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
    </div>
  )
}