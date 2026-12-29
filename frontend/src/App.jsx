import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import AppLayout from './components/layout/AppLayout';

// Auth pages
import LoginPage from './pages/auth/LoginPage';
import RegisterPage from './pages/auth/RegisterPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';

// User pages
import DashboardPage from './pages/dashboard/DashboardPage';
import UploadPage from './pages/dashboard/UploadPage';
import MyFilesPage from './pages/dashboard/MyFilesPage';
import LinksPage from './pages/dashboard/LinksPage';
import SettingsPage from './pages/dashboard/SettingsPage';

// Admin pages
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminFilesPage from './pages/admin/AdminFilesPage';
import AdminReportsPage from './pages/admin/AdminReportsPage';
import AdminLogsPage from './pages/admin/AdminLogsPage';

// Public
import ShareDownloadPage from './pages/ShareDownloadPage';
import TextViewerPage from './pages/TextViewerPage';
import BundlePage from './pages/BundlePage';
import RequestUploadPage from './pages/RequestUploadPage';
import VerifyEmailPage from './pages/auth/VerifyEmailPage';
import { PrivacyPage, TermsPage } from './pages/LegalPages';
import NotFoundPage from './pages/NotFoundPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 1000 * 60 * 2,
      refetchOnWindowFocus: false,
    },
  },
});

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            {/* Public routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/share/:token" element={<ShareDownloadPage />} />
            <Route path="/view/:token" element={<TextViewerPage />} />
            <Route path="/b/:token" element={<BundlePage />} />
            <Route path="/r/:token" element={<RequestUploadPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />

            {/* Protected routes */}
            <Route
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/upload" element={<UploadPage />} />
              <Route path="/files" element={<MyFilesPage />} />
              <Route path="/links" element={<LinksPage />} />
              <Route path="/settings" element={<SettingsPage />} />

              {/* Admin routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminUsersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/files"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminFilesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/reports"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/logs"
                element={
                  <ProtectedRoute adminOnly>
                    <AdminLogsPage />
                  </ProtectedRoute>
                }
              />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>

          <Toaster
            position="top-right"
            toastOptions={{
              duration: 4000,
              style: {
                background: 'rgb(var(--vault-panel))',
                color: '#e5e7eb',
                border: '1px solid rgb(var(--vault-border) / 0.7)',
                borderRadius: '16px',
                fontSize: '14px',
                padding: '12px 16px',
                boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
              },
              success: {
                iconTheme: { primary: '#34d399', secondary: 'rgb(var(--vault-panel))' },
              },
              error: {
                iconTheme: { primary: '#f87171', secondary: 'rgb(var(--vault-panel))' },
              },
            }}
          />
        </AuthProvider>
      </BrowserRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
