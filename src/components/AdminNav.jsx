import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { sb } from '../supabase'

const NAV_ITEMS = [
  { to: '/admin/rekap', label: '1. Dashboard' },
  { to: '/admin/karyawan', label: '2. Karyawan' },
  { to: '/admin/pengaturan', label: '3. Pengaturan' },
]

function bevelStyle({
  bg,
  border,
  color,
  lip,
  highlight = 'rgba(255, 255, 255, 0.5)',
  pressed = false,
  active = false,
  padding = '7px 14px',
  fontSize = 13.5,
  borderRadius = 6,
}) {
  const isDown = pressed || active
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding,
    borderRadius,
    textDecoration: 'none',
    fontWeight: 700,
    fontSize,
    border: `1px solid ${border}`,
    backgroundColor: bg,
    color,
    cursor: 'pointer',
    boxShadow: pressed
      ? `inset 0 2px 4px rgba(15, 23, 42, 0.25), 0 1px 0 ${lip}`
      : active
      ? `inset 0 1px 3px rgba(15, 23, 42, 0.2), 0 1px 0 ${lip}`
      : `inset 0 1px 0 ${highlight}, 0 3px 0 ${lip}`,
    transform: pressed ? 'translateY(2px)' : active ? 'translateY(1px)' : 'translateY(0)',
    transition: 'transform 70ms ease, box-shadow 70ms ease, background-color 120ms ease',
  }
}

export default function AdminNav() {
  const navigate = useNavigate()
  const [pressedKey, setPressedKey] = useState('')

  const pressHandlers = (key) => ({
    onPointerDown: () => setPressedKey(key),
    onPointerUp: () => setPressedKey((cur) => (cur === key ? '' : cur)),
    onPointerLeave: () => setPressedKey((cur) => (cur === key ? '' : cur)),
    onPointerCancel: () => setPressedKey((cur) => (cur === key ? '' : cur)),
    onBlur: () => setPressedKey((cur) => (cur === key ? '' : cur)),
  })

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
        boxShadow: '0 1px 4px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            {...pressHandlers(item.to)}
            style={({ isActive }) =>
              bevelStyle({
                bg: isActive ? '#0284C7' : '#FFFFFF',
                border: isActive ? '#0369A1' : '#CBD5E1',
                color: isActive ? '#FFFFFF' : '#0F172A',
                lip: isActive ? '#075985' : '#94A3B8',
                pressed: pressedKey === item.to,
                active: isActive,
              })
            }
          >
            {item.label}
          </NavLink>
        ))}
      </div>

      <button
        type="button"
        onClick={handleLogout}
        {...pressHandlers('logout')}
        style={bevelStyle({
          bg: '#FFE4E6',
          border: '#FDA4AF',
          color: '#9F1239',
          lip: '#FB7185',
          pressed: pressedKey === 'logout',
          padding: '6px 12px',
          fontSize: 13,
        })}
      >
        Keluar
      </button>
    </nav>
  )
}