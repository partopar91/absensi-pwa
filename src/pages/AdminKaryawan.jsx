import AdminRekap from './pages/AdminRekap'
import AdminKaryawan from './pages/AdminKaryawan'
import AdminPengaturan from './pages/AdminPengaturan'

// di dalam <Routes>:
<Route path="/admin" element={<Navigate to="/admin/rekap" replace />} />
<Route path="/admin/rekap" element={<AdminRekap />} />
<Route path="/admin/karyawan" element={<AdminKaryawan />} />
<Route path="/admin/pengaturan" element={<AdminPengaturan />} />