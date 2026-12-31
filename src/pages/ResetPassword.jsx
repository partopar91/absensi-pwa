import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

function bevelStyle({ bg, border, color, lip, disabled = false }) {
  return {
    padding: '9px 16px',
    borderRadius: 8,
    border: `1px solid ${border}`,
    backgroundColor: bg,
    color,
    fontWeight: 700,
    fontSize: 13.5,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.58 : 1,
    boxShadow: disabled ? 'none' : `inset 0 1px 0 rgba(255,255,255,0.45), 0 3px 0 ${lip}`,
  }
}

export default function ResetPassword() {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState(null)

  useEffect(() => {
    let active = true
    sb.auth.getSession().then(({ data }) => {
      if (active && data?.session) setReady(true)
    })
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (!active) return
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true)
    })
    return () => {
      active = false
      sub?.subscription?.unsubscribe()
    }
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    setStatus(null)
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
      setStatus({ type: 'success', message: 'Password berhasil diperbarui.' })
      setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (err) {
      setStatus({ type: 'error', message: err?.message || 'Gagal memperbarui password.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0, textAlign: 'center' }}>Reset Password</h2>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password baru (min. 6 karakter)" style={{ padding: 9, borderRadius: 6, border: '1px solid #94A3B8' }} />
        <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Ulangi password baru" style={{ padding: 9, borderRadius: 6, border: '1px solid #94A3B8' }} />
        <button type="submit" disabled={saving} style={bevelStyle({ bg: '#0284C7', border: '#0369A1', color: '#fff', lip: '#075985', disabled: saving })}>
          {saving ? 'Menyimpan...' : 'Simpan Password Baru'}
        </button>
        {!ready && <div style={{ fontSize: 12, color: '#475569', textAlign: 'center' }}>Buka halaman ini lewat link reset dari email.</div>}
        {status && <div style={{ fontSize: 12.5, fontWeight: 600, color: status.type === 'error' ? '#991B1B' : '#166534', textAlign: 'center' }}>{status.message}</div>}
      </form>
    </div>
  )
}
