import { Navigate, Route, Routes } from 'react-router-dom'
import AdminApp from './modules/admin/AdminApp'
import JoinPage from './modules/join/JoinPage'

// One entry per module (admin; the host registration form; website and agency panels later).
export default function App() {
  return (
    <Routes>
      <Route path="/admin/*" element={<AdminApp />} />
      {/* Host registration link sent on WhatsApp */}
      <Route path="/join/:token" element={<JoinPage />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  )
}
