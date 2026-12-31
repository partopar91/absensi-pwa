import { useState } from 'react'
import { sb } from '../supabase'

const RESET_REDIRECT_URL = 'https://absensi-pwa-dusky.vercel.app/reset-password'

function bevelButtonStyle({
  gradient,
  border,
  color,
  lip,
  highlight = 'rgba(255, 255, 255, 0.55)',
  hovered = false,
  pressed = false,
  disabled = false,
}) {
  if (disabled) {
    return {
      padding: '10px 18px',
      borderRadius: 9,
      border: `1px solid ${border}`,
      backgroundImage: gradient,
      color,
      fontWeight: 700,
      fontSize: 13.5,
      letterSpacing: '0.01em',
      cursor: 'not-allowed',
      opacity: 0.55,
      boxShadow: 'none',
      transform: 'translateY(2px)',
      transition: 'transform 70ms ease, box-shadow 70ms ease, filter 120ms ease',
    }
  }

  return {
    padding: '10px 18px',
    borderRadius: 9,
    border: `1px solid ${border}`,
    backgroundImage: gradient,
    color,
    fontWeight: 700,
    fontSize: 13.5,
    letterSpacing: '0.01em',
    cursor: 'pointer',
    filter: hovered && !pressed ? 'brightness(1.04)' : 'none',
    boxShadow: pressed
      ? `inset 0 3px 6px rgba(15, 23, 42, 0.34), 0 1px 0 ${lip}, 0 2px 4px rgba(15, 23, 42, 0.14)`
      : `inset 0 2px 1px ${highlight}, inset 0 -2px 2px rgba(15, 23, 42, 0.14), 0 4px 0 ${lip}, 0 7px 12px rgba(15, 23, 42, 0.16)`,
    transform: pressed ? 'translateY(3px)' : hovered ? 'translateY(-1px)' : 'translateY(0)',
    transition: 'transform 70ms ease, box-shadow 70ms ease, filter 120ms ease',
  }
}

export default function Login({ onSuccess }) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [hoveredBtn, setHoveredBtn] = useState('')
  const [pressedBtn, setPressedBtn] = useState('')
  const [loadingLogin, setLoadingLogin] = useState(false)
  const [loadingReset, setLoadingReset] = useState(false)
  const [status, setStatus] = useState(null) // { type: 'error' | 'success', message: string }

  const buttonInteractions = (key) => ({
    onPointerEnter: () => setHoveredBtn(key),
    onPointerLeave: () => {
      setHoveredBtn((cur) => (cur === key ? '' : cur))
      setPressedBtn((cur) => (cur === key ? '' : cur))
    },
    onPointerDown: () => setPressedBtn(key),
    onPointerUp: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onPointerCancel: () => setPressedBtn((cur) => (cur === key ? '' : cur)),
    onBlur: () => {
      setHoveredBtn((cur) => (cur === key ? '' : cur))
      setPressedBtn((cur) => (cur === key ? '' : cur))
    },
  })

  async function resolveEmailFromIdentifier(raw) {
    const val = String(raw || '').trim()
    if (!val) return ''
    if (val.includes('@')) return val.toLowerCase()

    const { data, error } = await sb
      .from('employees')
      .select('email')
      .eq('nip', val)
      .maybeSingle()

    if (error) return ''
    return String(data?.email || '').trim().toLowerCase()
  }

  async function handleLogin(e) {
    e.preventDefault()
    setStatus(null)

    const raw = String(identifier || '').trim()
    if (!raw || !password) {
      setStatus({ type: 'error', message: 'NIP/Email dan password wajib diisi.' })
      return
    }

    setLoadingLogin(true)
    try {
      const email = await resolveEmailFromIdentifier(raw)
      if (!email) {
        throw new Error('Email untuk NIP tersebut tidak ditemukan. Coba masukkan email login.')
      }

      const { data, error } = await sb.auth.signInWithPassword({
        email,
        password,
      })
      if (error) throw error

      setStatus({ type: 'success', message: 'Login berhasil.' })
      if (typeof onSuccess === 'function') onSuccess(data)
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Gagal masuk.' })
    } finally {
      setLoadingLogin(false)
    }
  }

  async function handleResetPassword() {
    setStatus(null)
    const raw = String(identifier || '').trim()
    if (!raw) {
      setStatus({
        type: 'error',
        message: 'Isi Email (atau NIP yang terdaftar) dulu sebelum klik Reset Password.',
      })
      return
    }

    setLoadingReset(true)
    try {
      const email = await resolveEmailFromIdentifier(raw)
      if (!email) {
        throw new Error('Masukkan alamat email yang valid untuk reset password.')
      }

      const { error } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: RESET_REDIRECT_URL,
      })
      if (error) throw error

      setStatus({
        type: 'success',
        message: `Link reset password dikirim ke ${email}. Cek inbox/spam.`,
      })
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Gagal mengirim reset password.' })
    } finally {
      setLoadingReset(false)
    }
  }

  const busy = loadingLogin || loadingReset

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        backgroundColor: '#FFFFFF',
        color: '#0F172A',
      }}
    >
      <form
        onSubmit={handleLogin}
        style={{
          width: '100%',
          maxWidth: 380,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          textAlign: 'center',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>Login Absensi</h2>

        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 14,
            color: '#475569',
          }}
        >
          <span>NIP atau Email</span>
          <input
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="absensi.akhsan@gmail.com"
            autoComplete="username"
            style={{
              padding: '9px 12px',
              borderRadius: 6,
              border: '1px solid #94A3B8',
              fontSize: 14.5,
              color: '#0F172A',
              backgroundColor: '#FFFFFF',
            }}
          />
        </label>

        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 14,
            color: '#475569',
          }}
        >
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            style={{
              padding: '9px 12px',
              borderRadius: 6,
              border: '1.5px solid #0F172A',
              fontSize: 14.5,
              color: '#0F172A',
              backgroundColor: '#FFFFFF',
            }}
          />
        </label>

        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginTop: 6,
          }}
        >
          <button
            type="submit"
            disabled={busy}
            {...buttonInteractions('login')}
            style={bevelButtonStyle({
              gradient: 'linear-gradient(180deg, #38BDF8 0%, #0284C7 55%, #0369A1 100%)',
              border: '#075985',
              color: '#FFFFFF',
              lip: '#0C4A6E',
              highlight: 'rgba(255, 255, 255, 0.55)',
              hovered: hoveredBtn === 'login',
              pressed: pressedBtn === 'login',
              disabled: busy,
            })}
          >
            {loadingLogin ? 'Masuk...' : 'Masuk'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleResetPassword}
            {...buttonInteractions('reset')}
            style={bevelButtonStyle({
              gradient: 'linear-gradient(180deg, #FFFFFF 0%, #F1F5F9 60%, #E2E8F0 100%)',
              border: '#64748B',
              color: '#0F172A',
              lip: '#94A3B8',
              highlight: 'rgba(255, 255, 255, 0.92)',
              hovered: hoveredBtn === 'reset',
              pressed: pressedBtn === 'reset',
              disabled: busy,
            })}
          >
            {loadingReset ? 'Mengirim...' : 'Reset Password'}
          </button>
        </div>

        {status?.message && (
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: status.type === 'error' ? '#991B1B' : '#166534',
            }}
          >
            {status.message}
          </div>
        )}
      </form>
    </div>
  )
}