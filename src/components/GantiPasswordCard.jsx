import { useState } from 'react'
import { sb } from '../supabase'

const cardStyle = {
  borderRadius: 10,
  padding: 12,
  backgroundColor: '#F8FAFC',
  border: '1px solid #CBD5E1',
  boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
}

const inputStyle = {
  padding: '6px 9px',
  borderRadius: 7,
  border: '1px solid #CBD5E1',
  fontSize: 13,
  backgroundColor: '#FFFFFF',
  color: '#0F172A',
  width: '100%',
  boxSizing: 'border-box',
}

export default function GantiPasswordCard({ onSuccess }) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)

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
      <h3 style={{ margin: 0, fontSize: 16 }}>Ganti Password</h3>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5 }}>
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

      <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5 }}>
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

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: feedback?.type === 'error' ? '#991B1B' : '#166534',
          }}
        >
          {feedback?.message || ''}
        </span>

        <button
          type="submit"
          disabled={saving}
          style={{
            padding: '7px 14px',
            borderRadius: 7,
            border: '1px solid #0369A1',
            backgroundColor: '#0284C7',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: 12.5,
            cursor: saving ? 'not-allowed' : 'pointer',
            opacity: saving ? 0.65 : 1,
          }}
        >
          {saving ? 'Menyimpan...' : 'Simpan Password'}
        </button>
      </div>
    </form>
  )
}