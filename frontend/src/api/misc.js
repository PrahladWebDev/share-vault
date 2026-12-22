import { useQuery } from '@tanstack/react-query';
import api from './axios';

export const miscAPI = {
  getConfig: () => api.get('/config'),
  getNotifications: () => api.get('/notifications'),
  markNotificationsRead: () => api.post('/notifications/read'),
  createOrder: () => api.post('/billing/order'),
  verifyPayment: (data) => api.post('/billing/verify', data),
};

/** Which optional features this server has switched on. */
export const useConfig = () => {
  const { data } = useQuery({
    queryKey: ['config'],
    queryFn: () => miscAPI.getConfig().then((r) => r.data.data),
    staleTime: Infinity,
  });
  return data || { mail: false, googleClientId: null, pro: null };
};
