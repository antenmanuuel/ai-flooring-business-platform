import { Route, Routes, useLocation } from 'react-router'
import { useAuth } from './auth/AuthContext'
import AssistantChat from './components/AssistantChat'
import AdminLayout from './components/admin/AdminLayout'
import ClientDetail from './pages/admin/ClientDetail'
import Clients from './pages/admin/Clients'
import Products from './pages/admin/Products'
import Quotes from './pages/admin/Quotes'
import Requests from './pages/admin/Requests'
import ComingSoon from './pages/admin/ComingSoon'
import RequestDetail from './pages/admin/RequestDetail'
import ClientAccount from './pages/ClientAccount'
import ClientDashboard from './pages/ClientDashboard'
import ClientProject from './pages/ClientProject'
import Overview from './pages/admin/Overview'
import ForgotPassword from './pages/ForgotPassword'
import Home from './pages/Home'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import Register from './pages/Register'
import RequestQuote from './pages/RequestQuote'
import ResetPassword from './pages/ResetPassword'

const adminSections = ['Orders', 'Bills', 'Reports']

// Pages without the website chat: the login, sign-up and password reset forms, and Anna's dashboard
// (which has its own).
const FORM_PAGES = ['/login', '/register', '/forgot-password', '/reset-password']
const noChat = (pathname) => FORM_PAGES.includes(pathname) || pathname.startsWith('/admin')

function App() {
  const { pathname } = useLocation()
  const { client } = useAuth()
  // A logged-in client gets the assistant that also knows their own projects.
  const chatVariant = client?.role === 'client' ? 'client' : 'public'
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/client" element={<ClientDashboard />} />
        <Route path="/client/request" element={<RequestQuote />} />
        <Route path="/client/requests/:id" element={<ClientProject />} />
        <Route path="/client/account" element={<ClientAccount />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Overview />} />
          <Route path="clients" element={<Clients />} />
          <Route path="products" element={<Products />} />
          <Route path="requests" element={<Requests />} />
          <Route path="requests/:id" element={<RequestDetail />} />
          <Route path="quotes" element={<Quotes />} />
          <Route path="clients/:id" element={<ClientDetail />} />
          {adminSections.map((title) => (
            <Route key={title} path={title.toLowerCase()} element={<ComingSoon title={title} />} />
          ))}
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      {/* The AI assistant. The key starts a new conversation when someone logs in or out. */}
      {!noChat(pathname) && <AssistantChat key={chatVariant} variant={chatVariant} />}
    </>
  )
}

export default App
