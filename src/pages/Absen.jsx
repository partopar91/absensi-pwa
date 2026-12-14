import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, set } from 'idb-keyval'
import { sb } from '../supabase'
import { kirimAbsen } from '../utils/absenClient'

const fieldStyle = {
  width: '100%',
  padding: 8,
  marginTop: 4,
  boxSizing: 'border-box',
}

export default function Absen() {
  const navigate = useNavigate()
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const [emp, setEmp] = useState(null)
  const [branches, setBranches] = useState([])
  const [branchId, setBranchId] = useState('')
  const [note, setNote] = useState('')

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
    keterangan: '',
  })
  const [statusMsg, setStatusMsg] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setIsDark(e.matches)
    setIsDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    let mounted = true

    async function loadInitial() {
      const {
        data: { user },
      } = await sb.auth.getUser()
      if (!user) return

      const { data: empData, error: empErr } = await sb
        .from('employees')
        .select('id, nama, nip, role, employee_branches(branch_id, branches(id, nama))')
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
  }, [])

  async function handleBranchChange(val) {
    setErrorMsg('')
    setBranchId(val)
    if (val) {
      await set('selected_branch_id', val)
    }
  }

  async function handleAbsen(kind) {
    setErrorMsg('')
    setStatusMsg('')

    const activeBranchId = branchId || branches[0]?.id || ''
    if (!activeBranchId) {
      setErrorMsg('Pilih cabang terlebih dahulu.')
      return
    }

    setSubmitting(true)
    try {
      const res = await kirimAbsen({
        kind,
        branchId: activeBranchId,
        videoEl: videoRef.current,
        note,
        simDateTime: simEnabled && simDateTime ? simDateTime : undefined,
      })

      if (kind === 'in') {
        let baseMsg = 'Absen masuk berhasil. Tepat waktu.'
        if (res?.status === 'Warning') {
          baseMsg = 'Absen masuk berhasil. Warning.'
        } else if ((res?.late || 0) > 0) {
          baseMsg = `Absen masuk berhasil. Terlambat ${res.late} menit.`
        }

        if (res?.forgot_prev_out) {
          setStatusMsg(`${baseMsg}\nKemarin lupa absen`)
        } else {
          setStatusMsg(baseMsg)
        }
      } else {
        const isEarly = Boolean(res?.early_out)
        const isForgotIn = res?.status === 'Lupa Absen'
        if (isEarly && isForgotIn) {
          setStatusMsg('Absen pulang berhasil\nPulang cepat & Lupa absen pagi')
        } else if (isEarly) {
          setStatusMsg('Absen pulang berhasil\nPulang cepat')
        } else if (isForgotIn) {
          setStatusMsg('Absen pulang berhasil\nLupa absen pagi')
        } else {
          setStatusMsg('Absen pulang berhasil.')
        }
      }

      setNote('')
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal memproses absen')
    } finally {
      setSubmitting(false)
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

    const { error } = await sb.from('leave_requests').insert({
      employee_id: emp.id,
      jenis: izinForm.jenis,
      tanggal_mulai: izinForm.tanggal_mulai,
      tanggal_selesai: izinForm.tanggal_selesai,
      keterangan: izinForm.keterangan,
      status: 'Menunggu',
    })

    if (error) {
      setErrorMsg(error.message)
    } else {
      setStatusMsg('Pengajuan ijin berhasil dikirim.')
      setIzinForm({
        jenis: 'Sakit',
        tanggal_mulai: '',
        tanggal_selesai: '',
        keterangan: '',
      })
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
    statusMsg.includes('Kemarin lupa absen')
      ? '#d97706'
      : statusMsg.includes('Terlambat')
        ? 'crimson'
        : 'green'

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
          <label>Cabang</label>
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

        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button
            disabled={submitting}
            onClick={() => handleAbsen('in')}
            style={{ flex: 1, padding: 10 }}
          >
            {submitting ? 'Memproses...' : 'Absen Masuk'}
          </button>
          <button
            disabled={submitting}
            onClick={() => handleAbsen('out')}
            style={{ flex: 1, padding: 10 }}
          >
            {submitting ? 'Memproses...' : 'Absen Pulang'}
          </button>
        </div>

        <div
          style={{
            textAlign: 'right',
            marginTop: 3,
            marginBottom: -6,
            fontSize: 9.5,
            lineHeight: 1,
            fontStyle: 'italic',
            color: isDark ? '#ffffff' : '#000000',
          }}
        >
          Copyright : Akhsan Khan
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
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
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
          <div style={{ marginBottom: 8 }}>
            <label>Keterangan</label>
            <input
              type="text"
              value={izinForm.keterangan}
              onChange={(e) => setIzinForm({ ...izinForm, keterangan: e.target.value })}
              required
              style={fieldStyle}
            />
          </div>
          <button type="submit" style={{ padding: '8px 14px' }}>
            Kirim Pengajuan
          </button>
        </form>
      </div>
    </div>
  )
}