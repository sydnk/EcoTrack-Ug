(function () {
  const baseUrl = (window.ECOTRACK_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

  async function request(path, options) {
    const config = options || {};
    const headers = new Headers(config.headers || {});
    if (config.auth) {
      const token = sessionStorage.getItem('ecotrack_access_token');
      if (!token) throw new Error('You are signed out. Please sign in again.');
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (config.body && !(config.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method: config.method || 'GET',
        headers,
        body: config.body instanceof FormData
          ? config.body
          : config.body
            ? JSON.stringify(config.body)
            : undefined
      });
    } catch {
      throw new Error('Cannot reach the EcoTrack API. Check that the backend is running and try again.');
    }

    if (config.responseType === 'blob') {
      if (!response.ok) throw new Error(`The API request failed (${response.status}).`);
      return response.blob();
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('EcoTrack API returned an unreadable response. Check that the backend URL is correct.');
    }
    if (!response.ok) {
      const detail = data.detail;
      const message = Array.isArray(detail)
        ? detail.map(item => item.msg).join(' ')
        : detail || 'The request could not be completed.';
      throw new Error(message);
    }
    return data;
  }

  window.EcoTrackAuth = {
    register: payload => request('/api/auth/register', { method: 'POST', body: payload }),
    login: payload => request('/api/auth/login', { method: 'POST', body: payload }),
    getCurrentUser: () => request('/api/auth/me', { auth: true }),
    getToken: () => sessionStorage.getItem('ecotrack_access_token'),
    clearToken: () => sessionStorage.removeItem('ecotrack_access_token'),
    saveToken(token) {
      sessionStorage.setItem('ecotrack_access_token', token);
    }
  };

  window.EcoTrackAPI = {
    listPickups: () => request('/api/pickups', { auth: true }),
    classifyWaste: file => {
      const body = new FormData();
      body.append('photo', file);
      return request('/api/classify', { method: 'POST', body, auth: true });
    },
    listNotifications: () => request('/api/notifications', { auth: true }),
    markNotificationsRead: () => request('/api/notifications/read', {
      method: 'POST',
      auth: true
    }),
    listPickupMessages: id => request(
      `/api/pickups/${encodeURIComponent(id)}/messages`,
      { auth: true }
    ),
    sendPickupMessage: (id, body) => request(
      `/api/pickups/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: { body }, auth: true }
    ),
    createPickup: formData => request('/api/pickups', {
      method: 'POST',
      body: formData,
      auth: true
    }),
    updatePickupStatus: (id, status, message) => request(
      `/api/pickups/${encodeURIComponent(id)}/status`,
      { method: 'PATCH', body: { status, message }, auth: true }
    ),
    loadPickupPhoto: path => request(path, { auth: true, responseType: 'blob' })
  };
})();
