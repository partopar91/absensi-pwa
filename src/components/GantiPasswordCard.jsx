import { useEffect, useState } from 'react'
import { sb } from '../supabase'

export default function GantiPasswordCard({ onSuccess }) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setIsDark(e.matches)
    setIsDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const cardStyle = {
    borderRadius: 10,
    padding: 12,
    backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
    border: isDark ? '1px solid #334155' : '1px solid #CBD5E1',
    boxShadow: isDark
      ? '0 2px 8px rgba(0, 0, 0, 0.35)'
      : '0 1px 4px rgba(15, 23, 42, 0.04)',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  }

  const inputStyle = {
    padding: '7px 10px',
    borderRadius: 7,
    border: isDark ? '1px solid #475569' : '1px solid #CBD5E1',
    fontSize: 13,
    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
    color: isDark ? '#F8FAFC' : '#0F172A',
    width: '100%',
    boxSizing: 'border-box',
  }

  const [pressed, setPressed] = useState(false)

  // Tombol aktif hanya jika kedua kolom valid
  const off =
    saving ||
    newPassword.trim().length < 6 ||
    newPassword.trim() !== confirmPassword.trim()
  const down = pressed && !off

  const buttonStyle = {
    minWidth: 170,
    padding: '9px 18px',
    borderRadius: 10,
    fontWeight: 700,
    fontSize: 13,
    border: `1px solid ${off ? (isDark ? '#334155' : '#CBD5E1') : isDark ? '#60A5FA' : '#2563EB'}`,
    background: off
      ? isDark ? '#1E293B' : '#E2E8F0'
      : isDark
        ? 'linear-gradient(180deg, #2563EB, #1E3A8A)'
        : 'linear-gradient(180deg, #DBEAFE, #93C5FD)',
    color: off ? (isDark ? '#64748B' : '#94A3B8') : isDark ? '#F8FAFC' : '#0F172A',
    cursor: off ? 'not-allowed' : 'pointer',
    boxShadow: off
      ? 'none'
      : down
        ? 'inset 0 2px 5px rgba(30, 58, 138, 0.35)'
        : `0 4px 0 ${isDark ? '#172554' : '#1D4ED8'}, 0 6px 12px rgba(37, 99, 235, 0.2)`,
    transform: down ? 'translateY(3px)' : 'none',
    transition: 'transform 0.08s, box-shadow 0.08s',
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setFeedback(null)

    const cleanPassword = newPassword.trim()
    if (cleanPassword.length < 6) {
      setFeedback({ type: 'error', message: 'Password baru minimal 6 karakter.' })
      return
    }
    if (cleanPassword !== confirmPassword.trim()) {
      setFeedback({ type: 'error', message: 'Konfirmasi password tidak sama.' })
      return
    }

    setSaving(true)
    try {
      const { error } = await sb.auth.updateUser({ password: cleanPassword })
      if (error) throw error

      setNewPassword('')
      setConfirmPassword('')
      setFeedback({ type: 'success', message: 'Password berhasil diperbarui.' })
      if (onSuccess) onSuccess()
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Gagal mengganti password.',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} style={cardStyle}>
      <h3
        style={{
          margin: 0,
          fontSize: 16,
          textAlign: 'center',
          color: isDark ? '#F1F5F9' : '#0F172A',
        }}
      >
        Ganti Password
      </h3>

      <label
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          fontSize: 12.5,
          color: isDark ? '#E2E8F0' : '#1E293B',
        }}
      >
        <span>Password Baru</span>
        <input
          type="password"
          minLength={6}
          required
          autoComplete="new-password"
          placeholder="Minimal 6 karakter"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          style={inputStyle}
        />
      </label>

      <label
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          fontSize: 12.5,
          color: isDark ? '#E2E8F0' : '#1E293B',
        }}
      >
        <span>Ulangi Password Baru</span>
        <input
          type="password"
          minLength={6}
          required
          autoComplete="new-password"
          placeholder="Ketik ulang password baru"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          style={inputStyle}
        />
      </label>

      {feedback?.message && (
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            textAlign: 'center',
            color:
              feedback.type === 'error'
                ? isDark
                  ? '#FCA5A5'
                  : '#991B1B'
                : isDark
                  ? '#86EFAC'
                  : '#166534',
          }}
        >
          {feedback.message}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          marginTop: 4,
        }}
      >
        <button
          type="submit"
          disabled={off}
          style={buttonStyle}
          onPointerDown={() => setPressed(true)}
          onPointerUp={() => setPressed(false)}
          onPointerLeave={() => setPressed(false)}
          onPointerCancel={() => setPressed(false)}
        >
          {saving ? 'Menyimpan...' : 'Simpan Password'}
        </button>
      </div>
    </form>
  )
}