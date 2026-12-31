import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

function bevelStyle({
  gradient,
  border,
  color,
  lip,
  hovered = false,
  pressed = false,
  disabled = false,
}) {
  return {
    padding: '10px 18px',
    borderRadius: 9,
    border: `1px solid ${border}`,
    backgroundImage: gradient,
    color,
    fontWeight: 700,
    fontSize: 13.5,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.55 : 1,
    filter: hovered && !pressed && !disabled ? 'brightness(1.04)' : 'none',
    boxShadow: disabled
      ? 'none'
      : pressed
        ? `inset 0 3px 6px rgba(15, 23, 42, 0.34), 0 1px 0 ${lip}`
        : `inset 0 2px 1px rgba(255,255,255,0.55), 0 4px 0 ${lip}, 0 7px 12px rgba(15,23,42,0.16)`,
    transform: disabled ? 'translateY(2px)' : pressed ? 'translateY(3px)' : hovered ? 'translateY(-1px)' : 'translateY(0)',
    transition: 'transform 70ms ease, box-shadow 70ms ease, filter 120ms ease',
  }
}

function readUrlAuthError() {
  if (typeof window === 'undefined') return ''
  const search = new URLSearchParams(window.location.search)
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash
  const hash = new URLSearchParams(hashRaw)

  return (
    search.get('error_description') ||
    hash.get('error_description') ||
    search.get('error') ||
    hash.get('error') ||
    ''
  )
}

export default function ResetPassword() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [ready, setReady] = useState(false)
  const [checking, setChecking] = useState(true)
  const [saving, setSaving] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [pressed, setPressed] = useState(false)
  const [status, setStatus] = useState(null)

  useEffect(() => {
    let active = true

    async function initRecovery() {
      const urlError = readUrlAuthError()
      if (urlError) {
        if (active) {
          setStatus({ type: 'error', message: decodeURIComponent(urlError.replace(/\+/g, ' ')) })
          setChecking(false)
        }
        return
      }

      const search = new URLSearchParams(window.location.search)
      const code = search.get('code')
      if (code) {
        const { error } = await sb.auth.exchangeCodeForSession(code)
        if (error && active) {
          setStatus({ type: 'error', message: error.message || 'Link reset tidak valid atau kadaluarsa.' })
        }
      }

      const { data } = await sb.auth.getSession()
      if (active) {
        if (data?.session) setReady(true)
        setChecking(false)
      }
    }

    initRecovery()

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY' || session) {
        setReady(true)
        setChecking(false)
      }
    })

    return () => {
      active = false
      sub?.subscription?.unsubscribe()
    }
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    setStatus(null)

    if (!ready) {
      setStatus({
        type: 'error',
        message: 'Sesi recovery belum aktif. Minta link reset password baru dari halaman Login.',
      })
      return
    }
    if (password.length < 6) {
      setStatus({ type: 'error', message: 'Password minimal 6 karakter.' })
      return
    }
    if (password !== confirm) {
      setStatus({ type: 'error', message: 'Konfirmasi password tidak sama.' })
      return
    }

    setSaving(true)
    try {
      const { error } = await sb.auth.updateUser({ password })
      if (error) throw error
      setStatus({ type: 'success', message: 'Password berhasil diperbarui. Mengalihkan ke Login...' })
      setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Gagal memperbarui password.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: '#FFFFFF', color: '#0F172A' }}>
      <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, textAlign: 'center' }}>Reset Password</h2>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password baru (min. 6 karakter)"
          style={{ padding: 9, borderRadius: 6, border: '1px solid #94A3B8' }}
        />
        <input
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Ulangi password baru"
          style={{ padding: 9, borderRadius: 6, border: '1px solid #94A3B8' }}
        />
        <button
          type="submit"
          disabled={saving || checking || !ready}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => {
            setHovered(false)
            setPressed(false)
          }}
          onPointerDown={() => setPressed(true)}
          onPointerUp={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
          style={bevelStyle({
            gradient: 'linear-gradient(180deg, #38BDF8 0%, #0284C7 55%, #0369A1 100%)',
            border: '#075985',
            color: '#FFFFFF',
            lip: '#0C4A6E',
            hovered,
            pressed,
            disabled: saving || checking || !ready,
          })}
        >
          {saving ? 'Menyimpan...' : 'Simpan Password Baru'}
        </button>

        {checking && (
          <div style={{ fontSize: 12, color: '#475569', textAlign: 'center' }}>
            Memverifikasi tautan reset...
          </div>
        )}
        {!checking && !ready && (
          <div style={{ fontSize: 12, color: '#475569', textAlign: 'center' }}>
            Sesi reset belum terdeteksi. Buka link terbaru dari email atau{' '}
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              style={{ border: 'none', background: 'none', color: '#0284C7', fontWeight: 700, cursor: 'pointer', padding: 0 }}
            >
              kembali ke Login
            </button>
            .
          </div>
        )}
        {status && (
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              color: status.type === 'error' ? '#991B1B' : '#166534',
              textAlign: 'center',
            }}
          >
            {status.message}
          </div>
        )}
      </form>
    </div>
  )
}