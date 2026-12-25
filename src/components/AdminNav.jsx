import { NavLink, useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

const NAV_ITEMS = [
  { to: '/admin/rekap', label: '1. Dashboard' },
  { to: '/admin/karyawan', label: '2. Karyawan' },
  { to: '/admin/pengaturan', label: '3. Pengaturan' },
]

export default function AdminNav() {
  const navigate = useNavigate()

  async function handleLogout() {
    await sb.auth.signOut()
    navigate('/login', { replace: true })
  }

  return (
    <nav
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '10px 14px',
        marginBottom: 14,
        backgroundColor: '#F8FAFC',
        border: '1px solid #CBD5E1',
        borderRadius: 8,
      }}
    >
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            style={({ isActive }) => ({
              padding: '7px 14px',
              borderRadius: 6,
              textDecoration: 'none',
              fontWeight: 700,
              fontSize: 13.5,
              border: '1px solid',
              borderColor: isActive ? '#0284C7' : '#CBD5E1',
              backgroundColor: isActive ? '#0284C7' : '#FFFFFF',
              color: isActive ? '#FFFFFF' : '#0F172A',
            })}
          >
            {item.label}
          </NavLink>
        ))}
      </div>

      <button
        type="button"
        onClick={handleLogout}
        style={{
          padding: '6px 12px',
          fontSize: 13,
          fontWeight: 700,
          borderRadius: 6,
          border: '1px solid #FDA4AF',
          backgroundColor: '#FFE4E6',
          color: '#9F1239',
          cursor: 'pointer',
        }}
      >
        Keluar
      </button>
    </nav>
  )
}