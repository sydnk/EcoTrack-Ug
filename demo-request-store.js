(function () {
  const STORAGE_KEY = 'ecotrack_demo_requests_v1';
  const CHANNEL_NAME = 'ecotrack-demo-requests';
  const channel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel(CHANNEL_NAME)
    : null;
  const transitions = {
    pending: ['assigned', 'issue'],
    assigned: ['collected', 'issue'],
    issue: ['assigned', 'collected'],
    collected: []
  };

  function getAll() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    let requests;
    try {
      requests = JSON.parse(raw);
    } catch (error) {
      throw new Error('Saved demo pickup requests are invalid JSON.');
    }
    if (!Array.isArray(requests)) {
      throw new Error('Saved demo pickup requests must be a list.');
    }
    return requests;
  }

  function save(requests) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(requests));
    if (channel) channel.postMessage({ type: 'requests-updated' });
  }

  function create(details) {
    const now = new Date().toISOString();
    const request = {
      ...details,
      id: `ET-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      updates: [{
        actor: 'Resident',
        status: 'pending',
        message: 'Pickup requested.',
        at: now
      }]
    };
    save([request, ...getAll()]);
    return request;
  }

  function updateStatus(id, status, message, actor) {
    const requests = getAll();
    const request = requests.find(item => item.id === id);
    if (!request) throw new Error('This demo pickup request no longer exists.');
    if (!transitions[request.status] || !transitions[request.status].includes(status)) {
      throw new Error(`Cannot change a request from ${request.status} to ${status}.`);
    }

    const now = new Date().toISOString();
    request.status = status;
    request.updatedAt = now;
    request.updates.push({ actor, status, message, at: now });
    save(requests);
    return request;
  }

  function subscribe(callback) {
    const onStorage = event => {
      if (event.key === STORAGE_KEY || event.key === null) callback(getAll());
    };
    const onBroadcast = () => callback(getAll());
    window.addEventListener('storage', onStorage);
    if (channel) channel.addEventListener('message', onBroadcast);

    return function unsubscribe() {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.removeEventListener('message', onBroadcast);
    };
  }

  window.EcoTrackDemoRequests = { getAll, create, updateStatus, subscribe };
})();
