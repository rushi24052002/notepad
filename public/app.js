// ==========================================================================
// CRYPTNOTEPAD - CLIENT APP CODE (WINDOWS 10 NOTEPAD WORKSPACE SIMULATION)
// ==========================================================================

// Global state variables
let ws = null;
let roomName = "";
let passphrase = "";
let nickname = "";
let roomHash = "";
let encryptionKey = null;
let serverAddress = "";
let chatHistory = [];
let selfDestructTimer = 0; // seconds, 0 = off
let fileAttachmentsMap = new Map(); // filename -> { dataUrl, size }
let promptStartIndex = 0;
let isDecoyActive = false;
let e2eeEnabled = true;
let soundNotificationsEnabled = true;
let desktopNotificationsEnabled = false;

// UI Elements cache
let textarea = null;
let statusLeft = null;
let statusCursor = null;

// ==========================================================================
// INITIALIZATION & EVENT LEAGUE
// ==========================================================================

document.addEventListener("DOMContentLoaded", () => {
  textarea = document.getElementById("notepad-textarea");
  statusLeft = document.getElementById("status-left-message");
  statusCursor = document.getElementById("status-cursor-pos");

  // Setup Menu Clicks & Document Menu Dismiss
  setupNotepadMenus();

  // Setup Lobby dialog events
  setupLobbyDialog();

  // Setup Custom About Box
  setupAboutBox();

  // Textarea caret boundaries & typing listeners
  setupEditorInputHandling();

  // File Upload listener
  document.getElementById("file-uploader").addEventListener("change", handleFileUpload);

  // Esc key for panic trigger
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      triggerPanicDecoy();
    }
  });

  // Render initial blank state
  renderTextDocument();
});

// ==========================================================================
// NOTEPAD MENU SYSTEM CONTROLLER
// ==========================================================================

function setupNotepadMenus() {
  const menuTitles = document.querySelectorAll(".notepad-menu-bar .menu-title");
  
  menuTitles.forEach(title => {
    title.addEventListener("click", (e) => {
      e.stopPropagation();
      const parent = title.parentElement;
      const wasActive = parent.classList.contains("active");
      
      // Close other menus
      closeAllMenus();

      if (!wasActive) {
        parent.classList.add("active");
      }
    });

    // Handle mouseover menus when one is already active (standard menu traversal)
    title.addEventListener("mouseover", () => {
      const activeMenu = document.querySelector(".menu-item-wrapper.active");
      if (activeMenu && activeMenu !== title.parentElement) {
        activeMenu.classList.remove("active");
        title.parentElement.classList.add("active");
      }
    });
  });

  // Dismiss dropdowns when clicking outside
  document.addEventListener("click", () => {
    closeAllMenus();
  });

  // Menu action items mapping
  document.getElementById("menu-file-new").addEventListener("click", () => {
    if (confirm("Clear local text? This will reset your active workspace.")) {
      chatHistory = [];
      fileAttachmentsMap.clear();
      renderTextDocument();
    }
  });

  document.getElementById("menu-file-open").addEventListener("click", () => {
    openModal("open-file-modal");
  });

  document.getElementById("menu-file-save").addEventListener("click", () => {
    handleSaveAction();
  });

  document.getElementById("menu-file-import").addEventListener("click", () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      alert("Please open a secure file tunnel first.");
      return;
    }
    document.getElementById("file-uploader").click();
  });

  document.getElementById("menu-file-exit").addEventListener("click", () => {
    triggerPanicDecoy();
  });

  document.getElementById("menu-edit-clear").addEventListener("click", () => {
    if (confirm("Clear decrypted chat history logs?")) {
      chatHistory = [];
      renderTextDocument();
      logStatusMessage("Chat history cleared locally.");
    }
  });

  // Word wrap toggling
  const wrapOption = document.getElementById("menu-format-wordwrap");
  wrapOption.addEventListener("click", () => {
    const wrapChecked = wrapOption.classList.toggle("checked");
    if (wrapChecked) {
      textarea.className = "wrap-on";
    } else {
      textarea.className = "wrap-off";
    }
  });

  // Self destruct submenu timers
  const timerOptions = [
    { el: document.getElementById("sd-off"), val: 0 },
    { el: document.getElementById("sd-5"), val: 5 },
    { el: document.getElementById("sd-30"), val: 30 },
    { el: document.getElementById("sd-60"), val: 60 }
  ];

  timerOptions.forEach(opt => {
    opt.el.addEventListener("click", () => {
      // Clear checked state
      timerOptions.forEach(o => o.el.classList.remove("checked"));
      opt.el.classList.add("checked");
      selfDestructTimer = opt.val;
      logStatusMessage(`Self-destruct timer set to: ${opt.val === 0 ? 'Off' : opt.val + 's'}`);
    });
  });

  // E2EE Toggling
  const e2eeOption = document.getElementById("menu-format-e2ee");
  e2eeOption.addEventListener("click", () => {
    e2eeEnabled = e2eeOption.classList.toggle("checked");
    updateIndicatorDot(ws && ws.readyState === WebSocket.OPEN);
    
    const status = e2eeEnabled ? "ENABLED" : "DISABLED";
    chatHistory.push({
      type: "system",
      content: `E2EE Encryption ${status} by user`,
      time: formatTime()
    });
    renderTextDocument();
    logStatusMessage(`E2EE Encryption ${status}`);
  });

  // Sound Notifications Toggling
  const soundOption = document.getElementById("menu-view-sound");
  soundOption.addEventListener("click", () => {
    soundNotificationsEnabled = soundOption.classList.toggle("checked");
    logStatusMessage(`Sound alerts ${soundNotificationsEnabled ? 'enabled' : 'disabled'}`);
  });

  // Desktop Notifications Toggling
  const desktopOption = document.getElementById("menu-view-desktop");
  desktopOption.addEventListener("click", async () => {
    if (!desktopNotificationsEnabled) {
      // Request permission
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        desktopNotificationsEnabled = true;
        desktopOption.classList.add("checked");
        logStatusMessage("Desktop notifications enabled.");
      } else {
        desktopNotificationsEnabled = false;
        desktopOption.classList.remove("checked");
        logStatusMessage("Notification permission denied.");
      }
    } else {
      desktopNotificationsEnabled = false;
      desktopOption.classList.remove("checked");
      logStatusMessage("Desktop notifications disabled.");
    }
  });

  // Status Indicator Dot E2EE Toggle click handler
  document.getElementById("connection-status-dot").addEventListener("click", () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    
    e2eeEnabled = !e2eeEnabled;
    if (e2eeEnabled) {
      e2eeOption.classList.add("checked");
    } else {
      e2eeOption.classList.remove("checked");
    }
    
    updateIndicatorDot(true);
    
    const status = e2eeEnabled ? "ENABLED" : "DISABLED";
    chatHistory.push({
      type: "system",
      content: `E2EE Encryption ${status} by user (clicked status indicator)`,
      time: formatTime()
    });
    renderTextDocument();
    logStatusMessage(`E2EE Encryption ${status}`);
  });

  // Global hotkeys handler
  window.addEventListener("keydown", (e) => {
    if (isDecoyActive) return;

    // Ctrl+O or Cmd+O
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
      e.preventDefault();
      openModal("open-file-modal");
    }
    // Ctrl+S or Cmd+S
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      handleSaveAction();
    }
    // Ctrl+I or Cmd+I
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
      e.preventDefault();
      if (ws && ws.readyState === WebSocket.OPEN) {
        document.getElementById("file-uploader").click();
      } else {
        alert("Please connect a secure tunnel first.");
      }
    }
  });
}

function closeAllMenus() {
  document.querySelectorAll(".menu-item-wrapper").forEach(m => m.classList.remove("active"));
}

function logStatusMessage(msg) {
  if (statusLeft) {
    statusLeft.textContent = msg;
    setTimeout(() => {
      if (statusLeft.textContent === msg) {
        statusLeft.textContent = ws && ws.readyState === WebSocket.OPEN ? `Tunnel: Connected /room/${roomName}` : "Ready";
      }
    }, 4000);
  }
}

// ==========================================================================
// EDITOR CARET LOCKING & KEYBOARD MESSAGE PARSING
// ==========================================================================

function setupEditorInputHandling() {
  // Lock caret selection so user cannot backspace or select past promptStartIndex
  const enforceSelection = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (textarea.selectionStart < promptStartIndex) {
      textarea.setSelectionRange(promptStartIndex, promptStartIndex);
    }
  };

  textarea.addEventListener("click", enforceSelection);
  textarea.addEventListener("keyup", enforceSelection);
  textarea.addEventListener("select", enforceSelection);
  textarea.addEventListener("focus", enforceSelection);

  // Monitor line/column for status bar
  const updateStatusBarPos = () => {
    const val = textarea.value;
    const selStart = textarea.selectionStart;
    const lines = val.substring(0, selStart).split("\n");
    const ln = lines.length;
    const col = lines[lines.length - 1].length + 1;
    statusCursor.textContent = `Ln ${ln}, Col ${col}`;
  };

  textarea.addEventListener("input", updateStatusBarPos);
  textarea.addEventListener("click", updateStatusBarPos);
  textarea.addEventListener("keyup", updateStatusBarPos);

  // Intercept Key presses to block editing past boundary, or submit on Enter
  textarea.addEventListener("keydown", async (e) => {
    updateStatusBarPos();
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      // If not connected, block all typing
      if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "Enter") {
        e.preventDefault();
        openModal("open-file-modal");
      }
      return;
    }

    // Intercept Backspace at the boundary
    if (e.key === "Backspace" && textarea.selectionStart <= promptStartIndex) {
      e.preventDefault();
      return;
    }

    // Intercept delete keys or other operations
    if (textarea.selectionStart < promptStartIndex) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "PageUp" && e.key !== "PageDown") {
        e.preventDefault();
        return;
      }
    }

    // Enter key submits E2EE payload
    if (e.key === "Enter") {
      e.preventDefault();
      const messageText = textarea.value.substring(promptStartIndex);
      if (messageText.trim().length > 0) {
        await sendEncryptedChatMessage(messageText);
      }
    }
  });
}

// Triggered when File -> Save (Ctrl+S) is pressed or highlighted EULA extraction triggered
async function handleSaveAction() {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    alert("No active session tunnel to save E2EE buffers.");
    return;
  }

  // File download extraction check!
  // Highlight file name inside notepad, and press Ctrl+S to download
  const selStart = textarea.selectionStart;
  const selEnd = textarea.selectionEnd;
  const selectedText = textarea.value.substring(selStart, selEnd).trim();

  if (selectedText && fileAttachmentsMap.has(selectedText)) {
    const attachment = fileAttachmentsMap.get(selectedText);
    downloadSecureFile(selectedText, attachment.dataUrl);
    logStatusMessage(`Decrypted and extracted attachment: ${selectedText}`);
    return;
  }

  // Normal submit if typing and click save
  const messageText = textarea.value.substring(promptStartIndex);
  if (messageText.trim().length > 0) {
    await sendEncryptedChatMessage(messageText);
    logStatusMessage("Message dispatched.");
  } else {
    logStatusMessage("Workspace encryption state: SAVED");
  }
}

// ==========================================================================
// E2EE CRYPTOGRAPHY HELPERS
// ==========================================================================

async function hashString(value) {
  const encoder = new TextEncoder();
  const data = encoder.encode(value.trim().toLowerCase());
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

async function deriveKey(password, saltString = "cryptide-salt-static-2026") {
  const encoder = new TextEncoder();
  const passwordBytes = encoder.encode(password);
  const saltBytes = encoder.encode(saltString);

  const baseKey = await crypto.subtle.importKey(
    "raw",
    passwordBytes,
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 100000,
      hash: "SHA-256"
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptPayload(plaintext, cryptoKey) {
  const encoder = new TextEncoder();
  const dataBytes = encoder.encode(plaintext);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    cryptoKey,
    dataBytes
  );
  
  return {
    iv: btoa(String.fromCharCode(...iv)),
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertextBuffer)))
  };
}

async function decryptPayload(base64Iv, base64Ciphertext, cryptoKey) {
  try {
    const iv = new Uint8Array(atob(base64Iv).split("").map(c => c.charCodeAt(0)));
    const ciphertext = new Uint8Array(atob(base64Ciphertext).split("").map(c => c.charCodeAt(0)));
    
    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv },
      cryptoKey,
      ciphertext
    );
    
    const decoder = new TextDecoder();
    return decoder.decode(decryptedBuffer);
  } catch (err) {
    throw new Error("DECRYPT_FAILED");
  }
}

function formatTime(timestamp = Date.now()) {
  const date = new Date(timestamp);
  return date.toTimeString().split(' ')[0];
}

function playNotificationBeep() {
  if (!soundNotificationsEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioContextClass();
    
    // Play a dual-tone clean retro notification beep
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
    gain1.gain.setValueAtTime(0.04, ctx.currentTime);
    gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start();
    osc1.stop(ctx.currentTime + 0.12);

    setTimeout(() => {
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(1174.66, ctx.currentTime); // D6 note
      gain2.gain.setValueAtTime(0.04, ctx.currentTime);
      gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start();
      osc2.stop(ctx.currentTime + 0.12);
    }, 80);
  } catch (e) {
    console.error("Audio beep generation failed:", e);
  }
}

function triggerReceiveNotification(sender, textContent, filename) {
  // Sound Notification
  if (soundNotificationsEnabled) {
    playNotificationBeep();
  }

  // System Notification (if backgrounded)
  if (desktopNotificationsEnabled && document.hidden) {
    try {
      const bodyText = filename ? `📎 Shared file: ${filename}` : textContent;
      new Notification(`Message from ${sender}`, {
        body: bodyText,
        icon: "data:image/svg+xml;utf8,<svg viewBox='0 0 24 24' fill='%230078d7' xmlns='http://www.w3.org/2000/svg'><path d='M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z'/></svg>"
      });
    } catch (e) {
      console.error("Failed to trigger Notification API:", e);
    }
  }
}

// ==========================================================================
// DIALOG MODAL CONTROLLER (LOBBY & ABOUT)
// ==========================================================================

function openModal(id) {
  document.getElementById(id).classList.add("active");
  
  if (id === "open-file-modal") {
    document.getElementById("modal-room-id").focus();
    document.getElementById("modal-status-text").className = "modal-status";
    document.getElementById("modal-status-text").textContent = "";
    
    const serverInput = document.getElementById("modal-server-ip");
    if (!serverInput.value) {
      serverInput.value = window.location.host || "localhost:3000";
    }
  }
}

function closeModal(id) {
  document.getElementById(id).classList.remove("active");
}

function setupLobbyDialog() {
  document.getElementById("modal-close-x").addEventListener("click", () => closeModal("open-file-modal"));
  document.getElementById("modal-btn-cancel").addEventListener("click", () => closeModal("open-file-modal"));
  
  document.getElementById("modal-btn-open").addEventListener("click", submitConnectionForm);
  
  // Submit modal on enter
  const modalInputs = document.querySelectorAll(".dialog-input");
  modalInputs.forEach(input => {
    input.addEventListener("keypress", (e) => {
      if (e.key === "Enter") submitConnectionForm();
    });
  });

  // Modal folders decoration selector
  const items = document.querySelectorAll(".file-grid-item");
  items.forEach(item => {
    item.addEventListener("click", () => {
      items.forEach(i => i.style.background = "transparent");
      item.style.background = "rgba(0, 120, 215, 0.15)";
      
      const fileName = item.querySelector(".file-grid-name").textContent;
      if (fileName.includes(".")) {
        document.getElementById("modal-room-id").value = fileName.split(".")[0];
      }
    });
  });
}

async function submitConnectionForm() {
  const roomInput = document.getElementById("modal-room-id");
  const serverInput = document.getElementById("modal-server-ip");
  const passInput = document.getElementById("modal-passphrase");
  const nickInput = document.getElementById("modal-nickname");
  const statusMsg = document.getElementById("modal-status-text");

  roomName = roomInput.value.trim();
  serverAddress = serverInput.value.trim();
  passphrase = passInput.value;
  nickname = nickInput.value.trim();

  if (!roomName || !serverAddress || !passphrase || !nickname) {
    statusMsg.className = "modal-status";
    statusMsg.textContent = "All dialog form properties must be declared.";
    return;
  }

  statusMsg.className = "modal-status loading";
  statusMsg.textContent = "Importing key certificates and generating local keyring...";

  try {
    roomHash = await hashString(roomName);
    encryptionKey = await deriveKey(passphrase);
    
    statusMsg.textContent = "Connecting to socket gateway port...";
    connectWebSocket();
  } catch (err) {
    statusMsg.className = "modal-status";
    statusMsg.textContent = "Key import error: " + err.message;
  }
}

function setupAboutBox() {
  document.getElementById("menu-help-about").addEventListener("click", () => openModal("about-modal"));
  document.getElementById("about-close-x").addEventListener("click", () => closeModal("about-modal"));
  document.getElementById("about-btn-ok").addEventListener("click", () => {
    closeModal("about-modal");
    if (isDecoyActive) {
      restoreFromDecoy();
    }
  });

  // Double click about dialog triggers decoy restoring
  document.querySelector(".about-box").addEventListener("dblclick", () => {
    if (isDecoyActive) {
      closeModal("about-modal");
      restoreFromDecoy();
    }
  });
}

// ==========================================================================
// WEBSOCKET COMM CHANNELS
// ==========================================================================

function connectWebSocket() {
  let wsUrl = serverAddress;
  
  // Format WS URL protocol
  if (!wsUrl.startsWith("ws://") && !wsUrl.startsWith("wss://")) {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    wsUrl = wsUrl.replace(/^https?:\/\//i, ""); // strip HTTP headers if entered
    wsUrl = `${protocol}//${wsUrl}`;
  }

  const statusMsg = document.getElementById("modal-status-text");
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    statusMsg.className = "modal-status success";
    statusMsg.textContent = "Connected! Relaying credentials...";
    
    ws.send(JSON.stringify({
      type: "join",
      roomHash: roomHash,
      username: nickname
    }));

    // Keep WebSocket connection alive on Render (avoids 10-minute idle timeout)
    if (window.pingInterval) clearInterval(window.pingInterval);
    window.pingInterval = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ping" }));
      }
    }, 30000);
  };

  ws.onmessage = async (event) => {
    try {
      const data = JSON.parse(event.data);

      if (data.type === "system") {
        if (data.action === "joined") {
          closeModal("open-file-modal");
          document.title = `notes.txt - Notepad`;
          
          updateIndicatorDot(true);
          logStatusMessage(`Connected /room/${roomName}`);
          
          chatHistory.push({
            type: "system",
            content: `CryptNotepad secure E2EE workspace initialized`,
            time: formatTime(data.timestamp)
          });
          
          renderTextDocument();
        } else if (data.action === "join") {
          chatHistory.push({
            type: "system",
            content: `User '${data.username}' connected to workspace E2EE key ring`,
            time: formatTime(data.timestamp)
          });
          renderTextDocument();
          logStatusMessage(`Alias '${data.username}' connected.`);
        } else if (data.action === "leave") {
          chatHistory.push({
            type: "system",
            content: `User '${data.username}' dropped connection from keyring`,
            time: formatTime(data.timestamp)
          });
          renderTextDocument();
        }
      }

      else if (data.type === "chat") {
        let decryptedText = "";
        let decryptError = false;
        let packetEncrypted = data.isEncrypted !== false;

        if (packetEncrypted) {
          try {
            decryptedText = await decryptPayload(data.iv, data.ciphertext, encryptionKey);
          } catch (err) {
            decryptedText = data.ciphertext;
            decryptError = true;
          }
        } else {
          decryptedText = data.text;
        }

        const msgId = "msg-" + Math.random().toString(36).substring(2, 9);
        const msgObj = {
          type: "chat",
          msgId: msgId,
          sender: data.username,
          time: formatTime(data.timestamp),
          decryptError: decryptError,
          isEncrypted: packetEncrypted,
          ciphertext: data.ciphertext || ""
        };

        if (data.filename) {
          msgObj.isAttachment = true;
          msgObj.filename = data.filename;
          msgObj.filesize = data.filetype; // repurposed

          if (!decryptError) {
            fileAttachmentsMap.set(data.filename, {
              dataUrl: decryptedText,
              size: data.filetype
            });
          }
        } else {
          msgObj.isAttachment = false;
          msgObj.content = decryptedText;
        }

        // Fire alert notifications
        triggerReceiveNotification(data.username, decryptedText, msgObj.isAttachment ? data.filename : "");

        chatHistory.push(msgObj);
        logStatusMessage(`Incoming transmission from ${data.username}`);

        // Self-destruct triggers E2EE memory wipe
        if (selfDestructTimer > 0) {
          setTimeout(() => {
            const idx = chatHistory.findIndex(m => m.msgId === msgId);
            if (idx !== -1) {
              chatHistory.splice(idx, 1);
            }
            if (data.filename) {
              fileAttachmentsMap.delete(data.filename);
            }
            renderTextDocument();
          }, selfDestructTimer * 1000);
        }

        renderTextDocument();
      }

    } catch (err) {
      console.error("Transmission relay parse error:", err);
    }
  };

  ws.onerror = (err) => {
    statusMsg.className = "modal-status";
    statusMsg.textContent = "Websocket port closed. Verify backend is running.";
    updateIndicatorDot(false);
  };

  ws.onclose = () => {
    if (window.pingInterval) clearInterval(window.pingInterval);
    updateIndicatorDot(false);
    logStatusMessage("Connection disconnected. Reconnecting in 3s...");
    
    // Auto-reconnect if it wasn't a deliberate panic wipe
    if (!isDecoyActive && roomHash) {
      setTimeout(() => {
        logStatusMessage("Attempting automatic reconnection...");
        connectWebSocket();
      }, 3000);
    }
  };
}

function updateIndicatorDot(connected) {
  const dot = document.querySelector("#connection-status-dot .status-indicator-dot");
  const label = document.querySelector("#connection-status-dot .status-indicator-label");
  
  if (connected) {
    if (e2eeEnabled) {
      dot.className = "status-indicator-dot green";
      label.textContent = `SECURE - ${roomName}`;
    } else {
      dot.className = "status-indicator-dot yellow";
      label.textContent = `UNSECURED - ${roomName}`;
    }
  } else {
    dot.className = "status-indicator-dot red";
    label.textContent = "Local File Mode";
  }
}

// Send message (either E2EE encrypted or plaintext)
async function sendEncryptedChatMessage(messageText) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  try {
    const payload = {
      type: "chat",
      isEncrypted: e2eeEnabled
    };

    if (e2eeEnabled) {
      const encrypted = await encryptPayload(messageText, encryptionKey);
      payload.iv = encrypted.iv;
      payload.ciphertext = encrypted.ciphertext;
    } else {
      payload.text = messageText;
    }

    ws.send(JSON.stringify(payload));

    const msgId = "msg-" + Math.random().toString(36).substring(2, 9);
    chatHistory.push({
      type: "chat",
      msgId: msgId,
      sender: nickname,
      time: formatTime(),
      decryptError: false,
      isAttachment: false,
      isEncrypted: e2eeEnabled,
      content: messageText
    });

    if (selfDestructTimer > 0) {
      setTimeout(() => {
        const idx = chatHistory.findIndex(m => m.msgId === msgId);
        if (idx !== -1) {
          chatHistory.splice(idx, 1);
        }
        renderTextDocument();
      }, selfDestructTimer * 1000);
    }

    renderTextDocument();
  } catch (err) {
    alert("Message sending failed: " + err.message);
  }
}

// ==========================================================================
// FILE SHARING (ENCRYPTED BASE64 ATTACHMENTS)
// ==========================================================================

function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  if (file.size > 2 * 1024 * 1024) {
    alert("File payload size threshold exceeded (2MB).");
    return;
  }

  const reader = new FileReader();
  reader.onload = async () => {
    const fileDataUrl = reader.result;

    try {
      const payload = {
        type: "chat",
        filename: file.name,
        filetype: formatBytes(file.size),
        isEncrypted: e2eeEnabled
      };

      if (e2eeEnabled) {
        logStatusMessage(`Encrypting file payload: ${file.name}`);
        const encrypted = await encryptPayload(fileDataUrl, encryptionKey);
        payload.iv = encrypted.iv;
        payload.ciphertext = encrypted.ciphertext;
      } else {
        logStatusMessage(`Sending unencrypted file payload: ${file.name}`);
        payload.text = fileDataUrl;
      }

      ws.send(JSON.stringify(payload));

      const msgId = "msg-" + Math.random().toString(36).substring(2, 9);
      chatHistory.push({
        type: "chat",
        msgId: msgId,
        sender: nickname,
        time: formatTime(),
        decryptError: false,
        isAttachment: true,
        isEncrypted: e2eeEnabled,
        filename: file.name,
        filesize: formatBytes(file.size)
      });

      fileAttachmentsMap.set(file.name, {
        dataUrl: fileDataUrl,
        size: formatBytes(file.size)
      });

      if (selfDestructTimer > 0) {
        setTimeout(() => {
          const idx = chatHistory.findIndex(m => m.msgId === msgId);
          if (idx !== -1) chatHistory.splice(idx, 1);
          fileAttachmentsMap.delete(file.name);
          renderTextDocument();
        }, selfDestructTimer * 1000);
      }

      renderTextDocument();
      logStatusMessage(`File attached and broadcast: ${file.name}`);
    } catch (err) {
      alert("File encryption failed: " + err.message);
    }
  };

  reader.readAsDataURL(file);
}

function downloadSecureFile(filename, dataUrl) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

// ==========================================================================
// NOTEPAD DOCUMENT RENDER ENGINE
// ==========================================================================

function renderTextDocument() {
  let logText = "";
  
  if (ws && ws.readyState === WebSocket.OPEN) {
    if (e2eeEnabled) {
      logText += `--- SECURE SESSION INITIALIZED: ${roomName.toUpperCase()} ---\r\n`;
    } else {
      logText += `--- SECURE SESSION SUSPENDED: E2EE DISABLED ---\r\n`;
    }
    
    chatHistory.forEach(msg => {
      const time = msg.time;
      const sender = msg.sender;
      
      if (msg.type === "system") {
        logText += `[${time}] [SYSTEM] ${msg.content}\r\n`;
      } else if (msg.type === "chat") {
        const encryptTag = msg.isEncrypted === false ? " [UNSECURED]" : "";
        if (msg.decryptError) {
          logText += `[${time}] ${sender}: [ENCRYPTION_ERROR: ${msg.ciphertext.substring(0, 16)}...]\r\n`;
        } else if (msg.isAttachment) {
          logText += `[${time}] ${sender}${encryptTag}: [FILE_ATTACHMENT: ${msg.filename} (${msg.filesize}) - Highlight filename & Ctrl+S to Extract]\r\n`;
        } else {
          logText += `[${time}] ${sender}${encryptTag}: ${msg.content}\r\n`;
        }
      }
    });
    
    logText += `[${formatTime()}] ${nickname}: `;
  } else {
    logText += `Welcome to Notepad.\r\n`;
    logText += `Use File -> Open... to secure your channel.\r\n`;
  }
  
  textarea.value = logText;
  promptStartIndex = textarea.value.length;
  
  textarea.scrollTop = textarea.scrollHeight;
  textarea.focus();
  textarea.setSelectionRange(promptStartIndex, promptStartIndex);
}

// ==========================================================================
// PANIC / COLD STANDBY DECOY ACTIONS
// ==========================================================================

function triggerPanicDecoy() {
  // Wipe session memory
  passphrase = "";
  encryptionKey = null;
  chatHistory = [];
  fileAttachmentsMap.clear();

  if (window.pingInterval) {
    clearInterval(window.pingInterval);
  }

  if (ws) {
    ws.close();
    ws = null;
  }

  // Clear inputs and logs
  textarea.value = "";
  promptStartIndex = 0;
  isDecoyActive = true;

  // Toggle Visibility
  document.getElementById("notepad-app").classList.remove("active");
  document.getElementById("decoy-notepad-app").classList.add("active");
  document.title = "LICENSE.txt - Notepad";
  
  updateIndicatorDot(false);
  
  console.log("Panic EULA sequence complete. Channels closed.");
}

function restoreFromDecoy() {
  isDecoyActive = false;
  document.title = "Untitled - Notepad";
  document.getElementById("decoy-notepad-app").classList.remove("active");
  document.getElementById("notepad-app").classList.add("active");
  
  // Clear inputs
  document.getElementById("modal-room-id").value = "";
  document.getElementById("modal-server-ip").value = "";
  document.getElementById("modal-passphrase").value = "";
  document.getElementById("modal-nickname").value = "";
  
  renderTextDocument();
  openModal("open-file-modal");
}
