import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    background: 'linear-gradient(180deg, #eef2f7 0%, #dce3ec 100%)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    boxSizing: 'border-box',
  },
  card: {
    width: '100%',
    maxWidth: 400,
    background: '#ffffff',
    border: '1px solid #cbd5e1',
    borderRadius: 10,
    padding: '28px 26px',
    boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08), inset 0 1px 0 #ffffff',
    boxSizing: 'border-box',
  },
  header: {
    marginBottom: 22,
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: 14,
  },
  title: {
    margin: 0,
    fontSize: 22,
    fontWeight: 700,
    color: '#0f172a',
    letterSpacing: '-0.01em',
  },
  subtitle: {
    margin: '4px 0 0',
    fontSize: 13,
    color: '#64748b',
  },
  field: {
    marginBottom: 15,
  },
  label: {
    display: 'block',
    fontSize: 13,
    fontWeight: 600,
    color: '#1e293b',
    marginBottom: 6,
  },
  input: {
    width: '100%',
    padding: '10px 12px',
    fontSize: 14,
    color: '#0f172a',
    background: '#f8fafc',
    border: '1px solid #94a3b8',
    borderRadius: 6,
    boxShadow: 'inset 0 1px 2px rgba(15, 23, 42, 0.08)',
    outline: 'none',
    boxSizing: 'border-box',
  },
  error: {
    margin: '0 0 14px',
    padding: '9px 12px',
    fontSize: 13,
    color: '#991b1b',
    background: '#fef2f2',
    border: '1px solid #fecaca',
    borderRadius: 6,
  },
  bevelBtn: {
    width: '100%',
    padding: '11px 18px',
    fontSize: 14,
    fontWeight: 700,
    color: '#ffffff',
    background: 'linear-gradient(180deg, #2563eb 0%, #1d4ed8 55%, #1e40af 100%)',
    border: '1px solid #172554',
    borderTopColor: '#60a5fa',
    borderRadius: 7,
    cursor: 'pointer',
    textShadow: '0 -1px 0 rgba(15, 23, 42, 0.45)',
    boxShadow:
      'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 4px 0 #1e3a8a, 0 7px 14px rgba(15, 23, 42, 0.2)',
    transition: 'transform 80ms ease, box-shadow 80ms ease, filter 120ms ease',
  },
  bevelBtnDisabled: {
    opacity: 0.72,
    cursor: 'not-allowed',
    boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 2px 0 #1e3a8a',
    transform: 'translateY(2px)',
  },
}

export default function Login() {
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [pressed, setPressed] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const raw = identifier.trim()
    const pass = password.trim()
    let data
    let authErr

    if (raw.includes('@')) {
      ;({ data, error: authErr } = await sb.auth.signInWithPassword({ email: raw, password: pass }))
    } else {
      // Login NIP: email dicari di server, tidak pernah dikirim ke browser sebelum password benar
      const res = await sb.functions.invoke('login-nip', { body: { nip: raw, password: pass } })
      if (res.error) {
        const status = res.error.context?.status
        authErr = {
          message: status === 401 ? 'NIP atau password salah.' : 'Login NIP sedang bermasalah. Coba pakai email.',
        }
      } else {
        ;({ data, error: authErr } = await sb.auth.setSession(res.data))
      }
    }

    if (authErr) {
      setLoading(false)
      setError(authErr.message)
      return
    }

    const { data: emp, error: empErr } = await sb
      .from('employees')
      .select('role, active')
      .eq('auth_user_id', data.user.id)
      .single()

    setLoading(false)

    if (empErr || !emp?.active) {
      setError('Data pegawai tidak ditemukan atau akun nonaktif.')
      return
    }

    if (emp.role === 'admin') {
      navigate('/admin/rekap', { replace: true })
    } else {
      navigate('/absen', { replace: true })
    }
  }

  const buttonStyle = {
    ...styles.bevelBtn,
    ...(loading ? styles.bevelBtnDisabled : null),
    ...(pressed && !loading
      ? {
          transform: 'translateY(3px)',
          boxShadow:
            'inset 0 2px 4px rgba(15, 23, 42, 0.45), 0 1px 0 #1e3a8a',
        }
      : null),
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.header}>
          <h2 style={styles.title}>Login Absensi</h2>
          <p style={styles.subtitle}>Masuk menggunakan NIP atau email terdaftar</p>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={styles.field}>
            <label style={styles.label} htmlFor="login-identifier">
              NIP atau Email
            </label>
            <input
              id="login-identifier"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Contoh: 1 atau nama@gmail.com"
              required
              autoComplete="username"
              style={styles.input}
            />
          </div>

          <div style={{ ...styles.field, marginBottom: 18 }}>
            <label style={styles.label} htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimal 6 digit/karakter"
              required
              autoComplete="current-password"
              style={styles.input}
            />
          </div>

          {error && <p style={styles.error}>{error}</p>}

          <button
            type="submit"
            disabled={loading}
            style={buttonStyle}
            onMouseDown={() => setPressed(true)}
            onMouseUp={() => setPressed(false)}
            onMouseLeave={() => setPressed(false)}
            onTouchStart={() => setPressed(true)}
            onTouchEnd={() => setPressed(false)}
          >
            {loading ? 'Masuk...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  )
}