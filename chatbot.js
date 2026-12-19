/* EcoTrack UG prototype assistant */
(function () {
  'use strict';

  function ensureMarkup() {
    if (document.getElementById('chat-toggle')) return;

    const chat = document.createElement('div');
    chat.innerHTML = `
      <button type="button" class="chatbot-toggle" id="chat-toggle"
              aria-label="Open EcoTrack prototype assistant" aria-expanded="false"
              aria-controls="chat-window">
        <svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>
        </svg>
        <span class="close-icon" aria-hidden="true">×</span>
      </button>
      <section class="chatbot-window" id="chat-window" aria-label="EcoTrack prototype assistant" aria-hidden="true">
        <div class="chat-header">
          <div class="chat-header-avatar" aria-hidden="true">E</div>
          <div class="chat-header-info">
            <h4>EcoTrack Assistant</h4>
            <p>Prototype guidance</p>
          </div>
        </div>
        <div class="chat-messages" id="chat-messages" role="log" aria-live="polite" aria-relevant="additions"></div>
        <div class="chat-input-area">
          <input id="chat-input" type="text" maxlength="500" autocomplete="off"
                 aria-label="Message EcoTrack prototype assistant" placeholder="Ask about the prototype…" />
          <button type="button" class="chat-send-btn" id="chat-send" aria-label="Send message">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4Z"/>
            </svg>
          </button>
        </div>
      </section>`;
    document.body.appendChild(chat);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  function start() {
    ensureMarkup();

    const toggle = document.getElementById('chat-toggle');
    const windowEl = document.getElementById('chat-window');
    const messagesContainer = document.getElementById('chat-messages');
    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send');
    if (!toggle || !windowEl || !messagesContainer || !input || !sendBtn) return;

    const knowledge = [
      { key: 'ussd', keywords: ['ussd', 'sms', 'feature phone', 'no smartphone', '*240#'] },
      { key: 'schedule', keywords: ['schedule', 'pickup', 'book', 'collect', 'when'] },
      { key: 'track', keywords: ['track', 'where', 'driver', 'collector', 'status', 'arriving'] },
      { key: 'waste', keywords: ['waste', 'categories', 'types', 'plastic', 'organic', 'glass', 'paper', 'metal', 'ewaste', 'recycle'] },
      { key: 'account', keywords: ['account', 'login', 'signup', 'register', 'password', 'access'] },
      { key: 'contact', keywords: ['contact', 'help', 'human', 'support', 'email', 'phone', 'call'] },
      { key: 'climate', keywords: ['climate', 'carbon', 'co2', 'emissions', 'impact', 'environment'] }
    ];

    const responses = {
      ussd: 'The USSD/SMS journey is an interactive prototype. *240# and network gateway integration are illustrative, not live services.',
      schedule: 'Open the Resident dashboard and use Schedule Pickup to choose a waste type, date, time, and address. The prototype stores the selection locally for that page session.',
      track: 'The Track Pickup view demonstrates estimated arrival and route status. It is sample data, not a live GPS or collector feed.',
      waste: 'The prototype has Organic, Plastic, Paper, Glass, Metal, and E-Waste categories. Separate waste streams before collection.',
      account: 'The login and signup pages demonstrate role-based navigation. They do not authenticate users or create real accounts.',
      contact: 'Open the Contact page for the prototype contact form and role-specific topics. Form submissions are not sent to a server.',
      climate: 'The platform prototype illustrates IPCC FOD-style climate estimates using placeholder parameters. These figures are provisional and not certified offsets.',
      greeting: 'Hello! I can explain EcoTrack’s resident, collector, USSD, and climate prototype views.',
      default: 'I can help with the prototype’s pickup scheduling, tracking, waste categories, access pages, or climate estimates. Try one of the options below.'
    };

    let initialized = false;
    let responseTimer = null;
    let typingEl = null;

    function setOpen(open) {
      windowEl.classList.toggle('is-open', open);
      windowEl.setAttribute('aria-hidden', String(!open));
      toggle.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close EcoTrack prototype assistant' : 'Open EcoTrack prototype assistant');
      if (open) {
        if (!initialized) {
          initialized = true;
          setTimeout(() => {
            addMessage(responses.greeting, 'bot');
            showQuickReplies();
          }, 300);
        }
        setTimeout(() => input.focus(), 50);
      } else {
        toggle.focus();
      }
    }

    toggle.addEventListener('click', () => {
      setOpen(!windowEl.classList.contains('is-open'));
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && windowEl.classList.contains('is-open')) setOpen(false);
    });

    function addMessage(text, sender) {
      const message = document.createElement('div');
      message.className = `message ${sender}`;
      message.textContent = text;
      messagesContainer.appendChild(message);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function showTyping() {
      removeTyping();
      typingEl = document.createElement('div');
      typingEl.className = 'typing-indicator';
      typingEl.setAttribute('aria-label', 'Assistant is typing');
      for (let i = 0; i < 3; i++) typingEl.appendChild(document.createElement('span'));
      messagesContainer.appendChild(typingEl);
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function removeTyping() {
      if (typingEl) typingEl.remove();
      typingEl = null;
    }

    function process(text) {
      const lower = text.toLowerCase().trim();
      let key = 'default';
      for (const greeting of ['hi', 'hello', 'hey', 'good morning', 'good afternoon']) {
        if (lower === greeting || lower.startsWith(greeting + ' ')) {
          key = 'greeting';
          break;
        }
      }
      if (key === 'default') {
        const match = knowledge.find(item => item.keywords.some(keyword => lower.includes(keyword)));
        if (match) key = match.key;
      }

      showTyping();
      if (responseTimer) clearTimeout(responseTimer);
      responseTimer = setTimeout(() => {
        removeTyping();
        addMessage(responses[key] || responses.default, 'bot');
        if (key === 'default' || key === 'greeting') showQuickReplies();
      }, 650);
    }

    function handleSend() {
      const text = input.value.trim();
      if (!text) return;
      addMessage(text, 'user');
      input.value = '';
      process(text);
    }

    sendBtn.addEventListener('click', handleSend);
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleSend();
      }
    });

    function showQuickReplies() {
      const old = messagesContainer.querySelector('.quick-replies');
      if (old) old.remove();

      const replies = [
        ['How do I use USSD?', 'ussd'],
        ['Schedule a pickup', 'schedule'],
        ['Waste categories', 'waste'],
        ['Track my collector', 'track'],
        ['Contact support', 'contact']
      ];
      const container = document.createElement('div');
      container.className = 'quick-replies';
      replies.forEach(([label, key]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'quick-reply-btn';
        button.textContent = label;
        button.addEventListener('click', () => {
          container.remove();
          addMessage(label, 'user');
          process(label);
        });
        container.appendChild(button);
      });
      messagesContainer.appendChild(container);
    }
  }
})();
