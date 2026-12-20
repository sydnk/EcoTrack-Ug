(function () {
  const api = window.EcoTrackAPI;
  const auth = window.EcoTrackAuth;
  const buttons = Array.from(document.querySelectorAll('[data-action="notifications"]'));
  const badges = buttons.map(button => button.querySelector('.badge')).filter(Boolean);
  const isResident = /resident-ai\.html$/i.test(window.location.pathname);
  const pickupView = isResident ? 'track' : 'pickups';
  let notifications = [];
  let knownIds = new Set();
  let initialized = false;
  let panelOpen = false;
  let activeConversation = null;
  let notificationContent;
  let notificationDialog;
  let conversationTimer;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }

  function formatTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-UG');
  }

  function setBadge(count) {
    badges.forEach(badge => {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.dataset.count = String(count);
      const button = badge.closest('button');
      if (button) button.setAttribute('aria-label', `Notifications, ${count} unread`);
    });
  }

  function navigateToPickup() {
    const link = document.querySelector(`#dash-nav a[data-view="${pickupView}"]`);
    if (link) link.click();
    else window.location.hash = `#${pickupView}`;
  }

  function addDialog() {
    const wrapper = document.createElement('div');
    wrapper.id = 'notification-overlay';
    wrapper.className = 'notification-overlay';
    wrapper.hidden = true;
    wrapper.innerHTML = `
      <section class="notification-dialog" role="dialog" aria-modal="true" aria-labelledby="notification-title">
        <header class="notification-header">
          <div>
            <h2 id="notification-title">Notifications</h2>
            <p id="notification-subtitle">Pickup requests and messages from your EcoTrack contacts.</p>
          </div>
          <button type="button" class="notification-close" aria-label="Close">×</button>
        </header>
        <div id="notification-content" class="notification-content"></div>
      </section>`;
    document.body.appendChild(wrapper);
    notificationDialog = wrapper;
    notificationContent = wrapper.querySelector('#notification-content');
    wrapper.querySelector('.notification-close').addEventListener('click', closeDialog);
    wrapper.addEventListener('click', event => {
      if (event.target === wrapper) closeDialog();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !wrapper.hidden) closeDialog();
    });
    wrapper.addEventListener('click', async event => {
      const notificationButton = event.target.closest('[data-notification-open]');
      if (notificationButton) {
        const item = notifications.find(value => value.id === notificationButton.dataset.notificationOpen);
        if (!item) return;
        closeDialog();
        navigateToPickup();
        if (item.kind === 'message' && item.request_id) openConversation(item.request_id);
        return;
      }
    });
  }

  function openDialog() {
    if (!notificationDialog) addDialog();
    panelOpen = true;
    notificationDialog.hidden = false;
    notificationDialog.querySelector('#notification-title').textContent = 'Notifications';
    notificationDialog.querySelector('#notification-subtitle').textContent =
      'Pickup requests and messages from your EcoTrack contacts.';
    renderNotifications();
    if (auth && auth.getToken()) {
      api.markNotificationsRead()
        .then(refreshNotifications)
        .catch(showError);
    }
    notificationDialog.querySelector('.notification-close').focus();
  }

  function closeDialog() {
    if (!notificationDialog) return;
    notificationDialog.hidden = true;
    panelOpen = false;
    activeConversation = null;
    window.clearInterval(conversationTimer);
    conversationTimer = undefined;
  }

  function renderNotifications(errorMessage) {
    if (!notificationContent) return;
    if (!auth || !auth.getToken()) {
      notificationContent.innerHTML = `
        <p class="notification-empty">Sign in to receive live pickup and message updates. Demo activity is saved only in this browser.</p>`;
      return;
    }
    if (errorMessage) {
      notificationContent.innerHTML = `<p class="notification-error">${escapeHtml(errorMessage)}</p>`;
      return;
    }
    if (!notifications.length) {
      notificationContent.innerHTML = '<p class="notification-empty">You are all caught up. New pickup requests and messages will appear here.</p>';
      return;
    }
    notificationContent.innerHTML = `
      <div class="notification-list">
        ${notifications.map(item => `
          <button type="button" class="notification-item${item.is_read ? '' : ' unread'}" data-notification-open="${escapeHtml(item.id)}">
            <span class="notification-item-icon">${item.kind === 'message' ? '✉️' : item.kind === 'pickup_requested' ? '♻️' : '📦'}</span>
            <span class="notification-item-copy">
              <strong>${escapeHtml(item.title)}</strong>
              <span>${escapeHtml(item.body)}</span>
              <small>${escapeHtml(item.actor_name || 'EcoTrack')} · ${escapeHtml(formatTime(item.created_at))}</small>
            </span>
            <span class="notification-item-open">Open</span>
          </button>`).join('')}
      </div>`;
  }

  function showError(error) {
    console.error(error);
    if (panelOpen && !activeConversation) {
      renderNotifications(error.message || 'Notifications could not be loaded. Please try again.');
    }
  }

  async function refreshNotifications() {
    if (!auth || !auth.getToken()) {
      setBadge(0);
      return;
    }
    const latest = await api.listNotifications();
    const incoming = initialized
      ? latest.filter(item => !item.is_read && !knownIds.has(item.id))
      : [];
    knownIds = new Set(latest.map(item => item.id));
    notifications = latest;
    initialized = true;
    setBadge(latest.filter(item => !item.is_read).length);
    if (panelOpen && !activeConversation) renderNotifications();
    if (incoming.length && typeof window.toast === 'function') {
      const item = incoming[0];
      window.toast(`${item.title}: ${item.body}`);
    }
  }

  async function loadMessages(requestId) {
    if (!notificationContent || activeConversation !== requestId) return;
    const messages = await api.listPickupMessages(requestId);
    if (activeConversation !== requestId) return;
    if (!notificationDialog.hidden) renderConversation(requestId, messages);
  }

  function renderConversation(requestId, messages, errorMessage) {
    notificationDialog.querySelector('#notification-title').textContent = 'Pickup messages';
    notificationDialog.querySelector('#notification-subtitle').textContent = `Request ${requestId}`;
    notificationContent.innerHTML = `
      ${errorMessage ? `<p class="notification-error">${escapeHtml(errorMessage)}</p>` : ''}
      <div class="conversation-messages" aria-live="polite">
        ${messages.length ? messages.map(message => `
          <article class="conversation-message">
            <strong>${escapeHtml(message.sender_name)}</strong>
            <p>${escapeHtml(message.body)}</p>
            <time>${escapeHtml(formatTime(message.created_at))}</time>
          </article>`).join('') : '<p class="notification-empty">No messages yet. Send the first update.</p>'}
      </div>
      <form class="conversation-form">
        <label for="conversation-message-input">Message</label>
        <textarea id="conversation-message-input" name="body" maxlength="2000" rows="3" required placeholder="Write an update about this pickup"></textarea>
        <div class="conversation-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-back-notifications>Back to notifications</button>
          <button type="submit" class="btn btn-primary btn-sm">Send message</button>
        </div>
      </form>`;
    notificationContent.querySelector('[data-back-notifications]').addEventListener('click', () => {
      activeConversation = null;
      window.clearInterval(conversationTimer);
      notificationDialog.querySelector('#notification-title').textContent = 'Notifications';
      notificationDialog.querySelector('#notification-subtitle').textContent =
        'Pickup requests and messages from your EcoTrack contacts.';
      renderNotifications();
    });
    notificationContent.querySelector('.conversation-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const input = form.elements.body;
      const body = input.value.trim();
      const submit = form.querySelector('[type="submit"]');
      if (!body) return;
      submit.disabled = true;
      try {
        await api.sendPickupMessage(requestId, body);
        input.value = '';
        await loadMessages(requestId);
        await refreshNotifications();
      } catch (error) {
        console.error(error);
        renderConversation(requestId, messages, error.message);
      } finally {
        submit.disabled = false;
      }
    });
  }

  async function openConversation(requestId) {
    if (!auth || !auth.getToken()) return openDialog();
    if (!notificationDialog) addDialog();
    activeConversation = requestId;
    panelOpen = true;
    notificationDialog.hidden = false;
    notificationContent.innerHTML = '<p class="notification-empty">Loading pickup conversation…</p>';
    try {
      await api.markNotificationsRead();
      await refreshNotifications();
      await loadMessages(requestId);
      window.clearInterval(conversationTimer);
      conversationTimer = window.setInterval(() => {
        if (!document.hidden && activeConversation === requestId) {
          loadMessages(requestId).catch(error => {
            console.error(error);
            renderConversation(requestId, [], error.message);
          });
        }
      }, 8000);
    } catch (error) {
      console.error(error);
      renderConversation(requestId, [], error.message);
    }
  }

  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="notifications"]')) {
      openDialog();
      return;
    }
    const messageButton = event.target.closest('[data-conversation]');
    if (messageButton) openConversation(messageButton.dataset.conversation);
  });

  if (!notificationDialog) addDialog();
  if (auth && auth.getToken()) {
    refreshNotifications().catch(showError);
    window.setInterval(() => {
      if (!document.hidden) refreshNotifications().catch(showError);
    }, 12000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshNotifications().catch(showError);
    });
  } else {
    setBadge(0);
  }
})();
