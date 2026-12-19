/* =========================================================
   ECOTRACK UG CHATBOT LOGIC
   ========================================================= */
(function () {
  const toggle = document.getElementById('chat-toggle');
  const windowEl = document.getElementById('chat-window');
  const messagesContainer = document.getElementById('chat-messages');
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('chat-send');

  // Bot Knowledge Base
  const botKnowledge = {
    greetings: ["hi", "hello", "hey", "good morning", "good afternoon"],
    ussd: ["ussd", "sms", "feature phone", "no smartphone", "code", "*240#"],
    schedule: ["schedule", "pickup", "book", "collect", "when"],
    track: ["track", "where", "driver", "collector", "status", "arriving"],
    waste: ["waste", "categories", "types", "plastic", "organic", "glass", "paper", "metal", "ewaste", "recycle"],
    account: ["account", "login", "signup", "register", "password", "access"],
    contact: ["contact", "help", "human", "support", "email", "phone", "call"],
    climate: ["climate", "carbon", "co2", "emissions", "impact", "environment"]
  };

  const botResponses = {
    default: "I'm not sure about that. You can ask me about scheduling pickups, waste categories, or our USSD code. Or type 'contact' to reach our team.",
    greeting: "Hello! 👋 I'm the EcoTrack Assistant. How can I help you manage your waste today?",
    ussd: "If you don't have a smartphone, you can use our full platform via USSD! Simply dial **\\*240#** on any mobile phone (MTN or Airtel) to declare waste, track pickups, and check your impact.",
    schedule: "To schedule a pickup:\n1. Log in to the **Resident Dashboard**.\n2. Click **Schedule Pickup**.\n3. Choose your date, time slot, and waste type.\n4. Confirm! A collector will be assigned to your zone.",
    track: "You can track your active pickup in real-time! Go to the **Track Pickup** tab in your Resident Dashboard. You'll see a live map, the driver's name, and an estimated arrival time.",
    waste: "We collect 6 main categories:\n🍃 **Organic** (Food, garden)\n🧴 **Plastic** (Bottles, packaging)\n **Paper** (Cardboard, cartons)\n🍾 **Glass** (Jars, bottles)\n🥫 **Metal** (Cans, foil)\n💻 **E-Waste** (Devices, batteries)\n\nPlease sort them before pickup!",
    account: "To access your account, click the **Login** button at the top right. If you don't have an account yet, click **Get Started** to request access. Verification usually takes less than 24 hours.",
    contact: "Need human help? You can reach our Kampala team at:\n📞 **+256 700 000 000**\n✉️ **hello@ecotrack.ug**\nOr visit our [Contact Page](contact.html) to send a message.",
    climate: "EcoTrack uses the IPCC First-Order Decay model to estimate your climate impact. When your waste is verified and disposed of correctly, we calculate the CO2e avoided and add it to your personal Green Ledger!"
  };

  let chatInitialized = false;

  // Toggle Chat Window
  toggle.addEventListener('click', () => {
    const isOpen = windowEl.classList.toggle('is-open');
    toggle.classList.toggle('is-open', isOpen);
    toggle.setAttribute('aria-expanded', isOpen);
    
    if (isOpen && !chatInitialized) {
      initChat();
      chatInitialized = true;
    }
    
    if (isOpen) input.focus();
  });

  // Handle Sending
  function handleSend() {
    const text = input.value.trim();
    if (!text) return;
    
    addMessage(text, 'user');
    input.value = '';
    processBotResponse(text);
  }

  sendBtn.addEventListener('click', handleSend);
  input.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleSend();
  });

  // Add Message to UI
  function addMessage(text, sender, isHTML = false) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender}`;
    
    if (isHTML) {
      msgDiv.innerHTML = text;
    } else {
      // Convert newlines to <br> and bold text
      const formatted = text.replace(/\n/g, '<br>').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
      msgDiv.innerHTML = formatted;
    }
    
    messagesContainer.appendChild(msgDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  // Show Typing Indicator
  function showTyping() {
    const typingDiv = document.createElement('div');
    typingDiv.className = 'typing-indicator';
    typingDiv.id = 'typing-indicator';
    typingDiv.innerHTML = '<span></span><span></span><span></span>';
    messagesContainer.appendChild(typingDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  function removeTyping() {
    const typing = document.getElementById('typing-indicator');
    if (typing) typing.remove();
  }

  // Process User Input
  function processBotResponse(userText) {
    showTyping();
    const lowerText = userText.toLowerCase();
    let responseKey = 'default';

    // Keyword Matching
    for (const [key, keywords] of Object.entries(botKnowledge)) {
      if (keywords.some(k => lowerText.includes(k))) {
        responseKey = key;
        break;
      }
    }

    // Simulate network delay
    setTimeout(() => {
      removeTyping();
      
      let responseText = botResponses[responseKey] || botResponses.default;
      
      // Special handling for greetings to show quick replies
      if (responseKey === 'greeting' || (responseKey === 'default' && lowerText.length < 5)) {
         addMessage(responseText, 'bot', true);
         showQuickReplies();
      } else {
         addMessage(responseText, 'bot', true);
      }
    }, 800 + Math.random() * 600);
  }

  // Quick Reply Chips
  function showQuickReplies() {
    const repliesDiv = document.createElement('div');
    repliesDiv.className = 'quick-replies';
    
    const options = [
      { text: "How do I use USSD?", key: "ussd" },
      { text: "Schedule a pickup", key: "schedule" },
      { text: "Waste categories", key: "waste" },
      { text: "Track my collector", key: "track" },
      { text: "Contact support", key: "contact" }
    ];

    options.forEach(opt => {
      const btn = document.createElement('button');
      btn.className = 'quick-reply-btn';
      btn.textContent = opt.text;
      btn.addEventListener('click', () => {
        repliesDiv.remove(); // Remove chips after selection
        addMessage(opt.text, 'user');
        processBotResponse(opt.text);
      });
      repliesDiv.appendChild(btn);
    });

    messagesContainer.appendChild(repliesDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  // Initialize Chat
  function initChat() {
    setTimeout(() => {
      addMessage(botResponses.greeting, 'bot', true);
      showQuickReplies();
    }, 500);
  }

})();