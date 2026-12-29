import api from './axios';
import { isTextFile } from '../utils/textFile';

const API = process.env.REACT_APP_API_URL || '/api';
const withKey = (url, key) => (key ? `${url}${url.includes('?') ? '&' : '?'}k=${encodeURIComponent(key)}` : url);

export const filesAPI = {
  // Uploads
  startUpload: (data, signal) => api.post('/files/uploads', data, { signal }),
  uploadChunk: (id, index, blob, onLoaded, signal) =>
    api.put(`/files/uploads/${id}/${index}`, blob, {
      headers: { 'Content-Type': 'application/octet-stream' },
      timeout: 0,
      signal,
      onUploadProgress: (evt) => onLoaded?.(evt.loaded),
    }),
  completeUpload: (id, options) => api.post(`/files/uploads/${id}/complete`, { options }),
  getUploadStatus: (id) => api.get(`/files/${id}/status`),
  getUploadLimit: () => api.get('/files/upload-limit'),

  // Links. `key` unlocks password-protected files (see unlock) or the owner's own.
  getViewUrl: (token, key) => withKey(`${API}/files/share/${token}?view=1`, key),
  // Where a View button leads: text files to our viewer page, the rest to the file
  // itself. The key goes after # so it stays out of server logs.
  getOpenUrl: (token, mimeType, key) =>
    isTextFile(mimeType) ? `/view/${token}${key ? `#a=${encodeURIComponent(key)}` : ''}` : filesAPI.getViewUrl(token, key),
  getDownloadUrl: (token, key) => withKey(`${API}/files/share/${token}`, key),
  getThumbUrl: (token, key) => withKey(`${API}/files/share/${token}/thumb`, key),
  getFileInfo: (token, key) => api.get(withKey(`/files/share/${token}/info`, key)),
  unlock: (token, password) => api.post(`/files/share/${token}/unlock`, { password }),
  report: (token, data) => api.post(`/files/share/${token}/report`, data),

  // My files
  getMyFiles: (params) => api.get('/files/my-files', { params }),
  updateFile: (id, data) => api.patch(`/files/${id}`, data),
  deleteFile: (id) => api.delete(`/files/${id}`),
  bulk: (data) => api.post('/files/bulk', data),
  generateShareLink: (id) => api.post(`/files/${id}/share-link`),
  emailLink: (id, data) => api.post(`/files/${id}/email`, data),
  getAnalytics: (id) =>
    api.get(`/files/${id}/analytics`, { params: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }),
  getDashboardStats: () => api.get('/files/dashboard/stats'),

  getFolders: () => api.get('/files/folders'),
  createFolder: (name) => api.post('/files/folders', { name }),
  renameFolder: (id, name) => api.patch(`/files/folders/${id}`, { name }),
  deleteFolder: (id) => api.delete(`/files/folders/${id}`),
};

export const bundlesAPI = {
  list: () => api.get('/bundles'),
  create: (data) => api.post('/bundles', data),
  remove: (id) => api.delete(`/bundles/${id}`),
  open: (token, key) => api.get(withKey(`/bundles/open/${token}`, key)),
  unlock: (token, password) => api.post(`/bundles/open/${token}/unlock`, { password }),
  getZipUrl: (token, key) => withKey(`${API}/bundles/open/${token}/zip`, key),
};

export const requestsAPI = {
  list: () => api.get('/requests'),
  create: (data) => api.post('/requests', data),
  close: (id) => api.delete(`/requests/${id}`),
  open: (token) => api.get(`/requests/open/${token}`),
  send: (token, file, name, onProgress) => {
    const data = new FormData();
    if (name) data.append('name', name);
    data.append('file', file);
    return api.post(`/requests/open/${token}/upload`, data, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
      onUploadProgress: (evt) => evt.total && onProgress?.(Math.round((evt.loaded * 100) / evt.total)),
    });
  },
};
