import api from './axios';

export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  refreshToken: () => api.post('/auth/refresh-token'),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (data) => api.post('/auth/reset-password', data),
  changePassword: (data) => api.put('/auth/change-password', data),
  getMe: () => api.get('/auth/me'),
  updateMe: (data) => api.patch('/auth/me', data),
  loginTwoFactor: (data) => api.post('/auth/login/2fa', data),
  google: (credential) => api.post('/auth/google', { credential }),
  googleConnect: (credential) => api.post('/auth/google/connect', { credential }),
  verifyEmail: (token) => api.post('/auth/verify-email', { token }),
  resendVerification: () => api.post('/auth/resend-verification'),
  setupTwoFactor: () => api.post('/auth/2fa/setup'),
  enableTwoFactor: (code) => api.post('/auth/2fa/enable', { code }),
  disableTwoFactor: (code) => api.post('/auth/2fa/disable', { code }),
  getSessions: () => api.get('/auth/sessions'),
  revokeSession: (id) => api.delete(`/auth/sessions/${id}`),
  revokeOtherSessions: () => api.delete('/auth/sessions/others'),
};
