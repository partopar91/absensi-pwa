import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

export default function Login() {
  const navigate = useNavigate()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const raw = identifier.trim()
    const email = raw.includes('@') ? raw : `${raw}@perusahaan.local`

    const { data, error: authErr } = await sb.auth.signInWithPassword({
      email,
      password: password.trim(),
    })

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

  return (
    <div style={{ maxWidth: 380, margin: '48px auto', padding: 20 }}>
      <h2>Login Absensi</h2>
      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: 12 }}>
          <label>NIP atau Email</label>
          <input
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Contoh: 1 atau nama@perusahaan.local"
            required
            style={{ width: '100%', padding: 8, marginTop: 4, boxSizing: 'border-box' }}
          />
        </div>
        <div style={{ marginBottom: 12 }}>
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimal 6 digit/karakter"
            required
            style={{ width: '100%', padding: 8, marginTop: 4, boxSizing: 'border-box' }}
          />
        </div>
        {error && <p style={{ color: 'crimson' }}>{error}</p>}
        <button type="submit" disabled={loading} style={{ padding: '8px 16px' }}>
          {loading ? 'Masuk...' : 'Masuk'}
        </button>
      </form>
    </div>
  )
}