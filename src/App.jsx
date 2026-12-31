import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { sb } from './supabase'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import Absen from './pages/Absen'
import AdminRekap from './pages/AdminRekap'
import AdminKaryawan from './pages/AdminKaryawan'
import AdminPengaturan from './pages/AdminPengaturan'

function Guard({ children, roleRequired }) {
  const [state, setState] = useState({ loading: true, user: null, role: null })

  useEffect(() => {
    let active = true
    async function check() {
      const { data: { user } } = await sb.auth.getUser()
      if (!user) {
        if (active) setState({ loading: false, user: null, role: null })
        return
      }
      const { data: emp } = await sb
        .from('employees')
        .select('role, active')
        .eq('auth_user_id', user.id)
        .single()

      if (active) {
        setState({
          loading: false,
          user,
          role: emp?.active ? emp.role : null,
        })
      }
    }
    check()
    return () => { active = false }
  }, [])

  if (state.loading) return <div style={{ padding: 24 }}>Memeriksa sesi...</div>
  if (!state.user) return <Navigate to="/login" replace />
  if (roleRequired && state.role !== roleRequired) {
    return <Navigate to={state.role === 'admin' ? '/admin/rekap' : '/absen'} replace />
  }
  return children
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route
          path="/absen"
          element={
            <Guard>
              <Absen />
            </Guard>
          }
        />
        <Route
          path="/admin/rekap"
          element={
            <Guard roleRequired="admin">
              <AdminRekap />
            </Guard>
          }
        />
        <Route
          path="/admin/karyawan"
          element={
            <Guard roleRequired="admin">
              <AdminKaryawan />
            </Guard>
          }
        />
        <Route
          path="/admin/pengaturan"
          element={
            <Guard roleRequired="admin">
              <AdminPengaturan />
            </Guard>
          }
        />
        <Route path="/admin/*" element={<Navigate to="/admin/rekap" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  )
}