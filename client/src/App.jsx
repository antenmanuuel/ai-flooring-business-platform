import { Route, Routes, useLocation } from 'react-router'
import { useAuth } from './auth/AuthContext'
import AssistantChat from './components/AssistantChat'
import AdminLayout from './components/admin/AdminLayout'
import ClientDetail from './pages/admin/ClientDetail'
import Clients from './pages/admin/Clients'
import Products from './pages/admin/Products'
import Quotes from './pages/admin/Quotes'
import Requests from './pages/admin/Requests'
import Bills from './pages/admin/Bills'
import InvoiceDetail from './pages/admin/InvoiceDetail'
import Inbox from './pages/admin/Inbox'
import NewClient from './pages/admin/NewClient'
import NewClientRequest from './pages/admin/NewClientRequest'
import Orders from './pages/admin/Orders'
import Reports from './pages/admin/Reports'
import RequestDetail from './pages/admin/RequestDetail'
import ClientAccount from './pages/ClientAccount'
import ClientDashboard from './pages/ClientDashboard'
import ClientProject from './pages/ClientProject'
import Contact from './pages/Contact'
import EditRequest from './pages/EditRequest'
import Overview from './pages/admin/Overview'
import ForgotPassword from './pages/ForgotPassword'
import Home from './pages/Home'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import Register from './pages/Register'
import RequestQuote from './pages/RequestQuote'
import ResetPassword from './pages/ResetPassword'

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
        <Route path="/contact" element={<Contact />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/client" element={<ClientDashboard />} />
        <Route path="/client/request" element={<RequestQuote />} />
        <Route path="/client/requests/:id" element={<ClientProject />} />
        <Route path="/client/requests/:id/edit" element={<EditRequest />} />
        <Route path="/client/account" element={<ClientAccount />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Overview />} />
          <Route path="clients" element={<Clients />} />
          <Route path="products" element={<Products />} />
          <Route path="requests" element={<Requests />} />
          <Route path="requests/:id" element={<RequestDetail />} />
          <Route path="quotes" element={<Quotes />} />
          <Route path="clients/new" element={<NewClient />} />
          <Route path="clients/:id" element={<ClientDetail />} />
          <Route path="clients/:id/request" element={<NewClientRequest />} />
          <Route path="orders" element={<Orders />} />
          <Route path="bills" element={<Bills />} />
          <Route path="bills/:id" element={<InvoiceDetail />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="reports" element={<Reports />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      {/* The AI assistant. The key starts a new conversation when someone logs in or out. */}
      {!noChat(pathname) && <AssistantChat key={chatVariant} variant={chatVariant} />}
    </>
  )
}

export default App
