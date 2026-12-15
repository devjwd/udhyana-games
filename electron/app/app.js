// Udhyana Games - Ultimate Reception & Admin Engine

const DEFAULT_CONSOLES = [
  {
    id: 'PS5',
    name: 'station 1 ( ps5 )',
    type: 'PS5',
    rate: 300,
    games: [
      'EA Sports FC 25',
      'Tekken 8',
      'Mortal Kombat 1',
      'Marvel’s Spider-Man 2',
      'God of War Ragnarök',
      'Call of Duty: Warzone',
      'GTA V',
      'Fortnite',
      'Rocket League',
      'Gran Turismo 7'
    ]
  },
  {
    id: 'Xbox series X',
    name: 'station 2 ( xbox series X )',
    type: 'Xbox Series X',
    rate: 300,
    games: [
      'EA Sports FC 25',
      'Tekken 8',
      'Mortal Kombat 1',
      'Forza Horizon 5',
      'Call of Duty: Warzone',
      'GTA V',
      'Halo Infinite',
      'Fortnite',
      'Rocket League',
      'Need for Speed Unbound'
    ]
  },
  {
    id: 'Xbox series X(2)',
    name: 'Station 3 ( xbox series X )',
    type: 'Xbox Series X',
    rate: 300,
    games: [
      'EA Sports FC 25',
      'Tekken 8',
      'Mortal Kombat 1',
      'Forza Horizon 5',
      'Call of Duty: Warzone',
      'GTA V',
      'Halo Infinite',
      'Fortnite',
      'Rocket League',
      'Need for Speed Unbound'
    ]
  },
  {
    id: 'steerin wheel + ps4',
    name: 'station 4 ( steering wheel )',
    type: 'Racing Rig',
    rate: 300,
    games: [
      'Forza Horizon 5',
      'Gran Turismo 7',
      'Need for Speed Unbound',
      'Assetto Corsa',
      'F1 24',
      'Dirt Rally 2.0',
      'GTA V'
    ]
  }
];

const DEFAULT_SNACKS = [
  { id: 'snack-1', name: 'Red Bull Energy Drink', price: 500 },
  { id: 'snack-2', name: 'Sting / Monster Energy', price: 250 },
  { id: 'snack-3', name: 'Coca-Cola / Sprite (345ml)', price: 150 },
  { id: 'snack-4', name: 'Lays / Kurkure Chips', price: 200 },
  { id: 'snack-5', name: 'Dairy Milk / KitKat Bar', price: 300 },
  { id: 'snack-6', name: 'Mineral Water (500ml)', price: 100 },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function hashPin(pin) {
  const data = new TextEncoder().encode(String(pin));
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// App State
let state = {
  activeTab: 'register',
  activeAdminTab: 'revenue',
  consoles: [...DEFAULT_CONSOLES],
  snacks: [...DEFAULT_SNACKS],
  activeSessions: {}, // { consoleId: { playerName, phone, startTime, endTime, totalSeconds, controllers, totalPaid, isPaused, pausedRemainingMs } }
  waitlist: [],
  cart: [],
  history: [], // operational log
  sales: [],   // financial audit records
  members: [], // [{ name, phone, visits }]
  selectedMember: null, // { id, username, fullName, phone, rank, loyaltyPoints }
  upcomingBookings: [],
  offlineQueue: [],
  isCloudConnected: false,
  discountPercent: 0,
  paymentMethod: 'cash',
  selectedConsoleId: null,
  gameSearchQuery: '',
  selectedDurationHours: 1,
  selectedControllersCount: 0,
  baseRate: 300,
  ctrlRate: 100,
  adminPin: '',
  isAdminUnlocked: false,
  shiftStartTime: Date.now(),
};
let isStateLoaded = false;
let requestedTabDuringStateLoad = null;

// Sound Alert for Expired Station
function playExpireChime() {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
    osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.6);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.6);
  } catch (e) {
    console.error('Audio chime error:', e);
  }
}

// Reception state is persisted by Electron in reception-data.json.
async function loadState() {
  // Clear legacy v4 key if present
  try {
    localStorage.removeItem('udhyana_terminal_v4');
  } catch {}

  try {
    let savedState = await window.terminalAPI?.loadAppState?.();
    const hasElectronState = Boolean(savedState);
    if (!savedState) {
      const saved = localStorage.getItem('udhyana_terminal_v5');
      savedState = saved ? JSON.parse(saved) : null;
      if (savedState && !savedState.adminPin) {
        savedState.adminPin = localStorage.getItem('udhyana_admin_pin') || '';
      }
    }
    if (!savedState && window.terminalAPI?.loadLocalState) {
      const snapshot = await window.terminalAPI.loadLocalState();
      if (snapshot) {
        const asTimestamp = (value) => {
          if (typeof value === 'number') return value;
          const parsed = new Date(value).getTime();
          return Number.isFinite(parsed) ? parsed : Date.now();
        };
        const activeSessions = {};
        const snapshotSessions = Array.isArray(snapshot.activeSessions)
          ? snapshot.activeSessions
          : Object.entries(snapshot.activeSessions || {}).map(([consoleId, session]) => ({ consoleId, ...session }));
        snapshotSessions.forEach((session) => {
          if (!session.consoleId) return;
          activeSessions[session.consoleId] = {
            id: session.id || session.sessionId,
            playerName: session.playerName || session.guestName || 'Guest',
            phone: session.phone,
            userId: session.userId,
            startTime: asTimestamp(session.startTime),
            endTime: asTimestamp(session.endTime),
            isPaused: session.isPaused || session.status === 'PAUSED',
            pausedRemainingMs: session.pausedRemainingMs || (session.pausedRemainingSeconds || 0) * 1000,
          };
        });
        savedState = {
          consoles: Array.isArray(snapshot.consoles) ? snapshot.consoles.map((consoleInfo) => ({
            ...consoleInfo,
            name: consoleInfo.name || consoleInfo.hardwareTitle || consoleInfo.id,
            rate: consoleInfo.rate ?? consoleInfo.hourlyRate,
            games: consoleInfo.games || [],
          })) : undefined,
          snacks: Array.isArray(snapshot.snacks) ? snapshot.snacks : undefined,
          members: Array.isArray(snapshot.members) ? snapshot.members.map((member) => ({
            ...member,
            name: member.name || member.fullName || member.username || '',
          })).filter((member) => member.name) : [],
          activeSessions,
          upcomingBookings: snapshot.upcomingBookings || snapshot.bookings || [],
          baseRate: snapshot.baseRate || snapshot.pricing?.baseRate,
          ctrlRate: snapshot.extraControllerRate || snapshot.pricing?.extraControllerRate,
        };
      }
    }
    if (savedState && typeof savedState === 'object') {
      state = { ...state, ...savedState };
    }
    if (!Array.isArray(state.offlineQueue)) state.offlineQueue = [];
    if (!Array.isArray(state.members)) state.members = [];
    if (!Array.isArray(state.consoles)) state.consoles = [...DEFAULT_CONSOLES];
    if (!Array.isArray(state.snacks)) state.snacks = [...DEFAULT_SNACKS];
    if (!state.activeSessions || typeof state.activeSessions !== 'object') state.activeSessions = {};
    const validTabs = ['register', 'monitor', 'waitlist', 'history', 'tv-display', 'tv-control', 'pod-simulator', 'admin'];
    if (!validTabs.includes(state.activeTab)) state.activeTab = 'register';
    if (!hasElectronState && window.terminalAPI?.saveAppState) {
      if (await saveState()) {
        localStorage.removeItem('udhyana_terminal_v5');
        localStorage.removeItem('udhyana_admin_pin');
      }
    }
  } catch (err) {
    console.error('Failed to load local reception data:', err);
  }

  if (requestedTabDuringStateLoad) {
    state.activeTab = requestedTabDuringStateLoad;
  }
  isStateLoaded = true;

  // Keep saved stations authoritative. The cloud catalog can add or remove stations.
}

function saveState() {
  if (!isStateLoaded) return Promise.resolve(false);
  const savedState = {
    consoles: state.consoles,
    snacks: state.snacks,
    activeTab: state.activeTab,
    activeSessions: state.activeSessions,
    waitlist: state.waitlist,
    history: state.history,
    sales: state.sales,
    members: state.members,
    upcomingBookings: state.upcomingBookings,
    offlineQueue: state.offlineQueue,
    baseRate: state.baseRate,
    ctrlRate: state.ctrlRate,
    adminPin: state.adminPin,
    shiftStartTime: state.shiftStartTime,
  };
  if (window.terminalAPI?.saveAppState) {
    return window.terminalAPI.saveAppState(savedState).then((success) => {
      if (!success) throw new Error('Electron did not persist reception state.');
      return true;
    }).catch((err) => {
      console.error('Failed to save local reception data:', err);
      return false;
    });
  } else {
    localStorage.setItem('udhyana_terminal_v5', JSON.stringify(savedState));
    return Promise.resolve(true);
  }
}

// Live Clock
function updateClock() {
  const now = new Date();
  const clockEl = document.getElementById('live-clock');
  if (clockEl) clockEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
setInterval(updateClock, 1000);
updateClock();

// 1. Render Station Picker
function renderConsolesSelector() {
  const container = document.getElementById('console-selector');
  if (!container) return;
  container.innerHTML = '';

  const now = Date.now();
  const query = (state.gameSearchQuery || '').trim().toLowerCase();
  const clearBtn = document.getElementById('clear-game-search-btn');
  const filterBadge = document.getElementById('station-filter-badge');

  if (clearBtn) clearBtn.style.display = query ? 'inline-block' : 'none';
  if (filterBadge) {
    filterBadge.style.display = query ? 'inline-block' : 'none';
    filterBadge.textContent = query ? `Game: "${state.gameSearchQuery}"` : '';
  }

  state.consoles.forEach((c) => {
    const session = state.activeSessions[c.id];
    const isSelected = state.selectedConsoleId === c.id;
    let isOccupied = false;
    let isExpired = false;
    let statusText = 'Available';
    let statusClass = 'text-avail';
    let subInfo = '';

    const consoleGames = Array.isArray(c.games) ? c.games : [];
    const matchesGame = query !== '' ? consoleGames.some(g => g.toLowerCase().includes(query)) : true;

    if (session) {
      isOccupied = true;
      if (session.isPaused) {
        statusText = `${session.playerName || 'Player'} (PAUSED)`;
        statusClass = 'text-paused';
      } else {
        const remainingMs = session.endTime - now;
        if (remainingMs <= 0) {
          isExpired = true;
          const overtimeSec = Math.max(0, Math.floor((now - session.endTime) / 1000));
          const overtimeMins = Math.floor(overtimeSec / 60);
          const overtimeSecsRemainder = overtimeSec % 60;
          const overtimeFormatted = overtimeMins > 0 
            ? `+${overtimeMins}m ${overtimeSecsRemainder}s` 
            : `+${overtimeSec}s`;
          statusText = `EXPIRED (${overtimeFormatted})`;
          statusClass = 'text-expired';
          const expiredAtStr = new Date(session.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          subInfo = `<span class="chip-expired-time">Ended at ${expiredAtStr} • ${session.playerName || 'Player'}</span>`;
        } else {
          const minsLeft = Math.ceil(remainingMs / 60000);
          statusText = session.playerName || 'Active';
          statusClass = 'text-busy';
          subInfo = `<span class="chip-remaining-time">${minsLeft}m left</span>`;
        }
      }
    }

    let gameMatchTag = '';
    if (query) {
      if (matchesGame) {
        const matchedName = consoleGames.find(g => g.toLowerCase().includes(query)) || query;
        gameMatchTag = `<span class="chip-game-match-tag">🎮 Installed: ${matchedName}</span>`;
      } else {
        gameMatchTag = `<span class="chip-game-match-tag" style="color: #64748b;">❌ Not Installed</span>`;
      }
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    let extraClass = '';
    if (query) {
      extraClass = matchesGame ? 'matching-game' : 'not-matching-game';
    }
    btn.className = `station-chip ${isSelected ? 'active' : ''} ${isOccupied ? 'occupied' : ''} ${isExpired ? 'station-chip-expired' : ''} ${extraClass}`;
    
    btn.innerHTML = `
      <div>
        <span>${c.name}</span>
        ${gameMatchTag}
      </div>
      <div class="chip-status-wrap">
        <span class="chip-status ${statusClass}">${statusText}</span>
        ${subInfo}
      </div>
    `;

    btn.onclick = () => {
      if (isOccupied && !isExpired) return;
      if (isExpired) {
        // If expired, selecting it allows staff to quick-view or switch to monitor
        switchTab('monitor');
        return;
      }
      state.selectedConsoleId = c.id;
      renderConsolesSelector();
    };

    container.appendChild(btn);
  });
}

// 2. Render Cafe Items
function renderSnacks() {
  const container = document.getElementById('snacks-grid');
  if (!container) return;
  container.innerHTML = '';

  state.snacks.forEach((snack) => {
    const div = document.createElement('button');
    div.type = 'button';
    div.className = 'cafe-item-btn';
    div.innerHTML = `
      <span class="cafe-name">${escapeHtml(snack.name)}</span>
      <span class="cafe-price">PKR ${escapeHtml(snack.price)}</span>
    `;
    div.onclick = () => addToCart({ type: 'snack', id: snack.id, name: snack.name, price: snack.price });
    container.appendChild(div);
  });
}

// 3. Render Cart
function renderCart() {
  const container = document.getElementById('cart-items');
  const totalEl = document.getElementById('cart-total');
  const checkoutBtn = document.getElementById('checkout-btn');
  if (!container || !totalEl || !checkoutBtn) return;

  if (state.cart.length === 0) {
    container.innerHTML = '<div class="empty-state">No items added yet.</div>';
    totalEl.textContent = 'PKR 0';
    checkoutBtn.disabled = true;
    return;
  }

  container.innerHTML = '';
  let subtotal = 0;

  state.cart.forEach((item, index) => {
    subtotal += item.price;
    const row = document.createElement('div');
    row.className = 'cart-row-item';
    row.innerHTML = `
      <div>
        <div class="cart-row-title">${escapeHtml(item.name)}</div>
        ${item.sub ? `<div class="cart-row-sub">${escapeHtml(item.sub)}</div>` : ''}
      </div>
      <div style="display: flex; align-items: center;">
        <span class="cart-row-price">PKR ${escapeHtml(item.price)}</span>
        <button class="cart-remove-btn" onclick="removeFromCart(${index})">×</button>
      </div>
    `;
    container.appendChild(row);
  });

  let total = subtotal;
  if (state.discountPercent > 0) {
    const discountAmount = Math.round(subtotal * (state.discountPercent / 100));
    total = Math.max(0, subtotal - discountAmount);
    totalEl.innerHTML = `<span style="font-size: 0.8rem; text-decoration: line-through; color: #64748b; margin-right: 6px;">PKR ${subtotal}</span> PKR ${total}`;
  } else {
    totalEl.textContent = `PKR ${total}`;
  }

  checkoutBtn.disabled = false;
}

// 4. Render Station Timers (Lounge Monitor)
function renderStationsMonitor() {
  const container = document.getElementById('stations-grid');
  if (!container) return;
  container.innerHTML = '';
  let activeCount = 0;

  state.consoles.forEach((c) => {
    const session = state.activeSessions[c.id];
    const tile = document.createElement('div');

    if (!session) {
      const upcomingBooking = (state.upcomingBookings || []).find(b => b.consoleId === c.id || b.consoleName === c.name);
      const bookingBadge = upcomingBooking
        ? `<div class="station-reserved-badge">📅 Res: ${escapeHtml(upcomingBooking.playerName)} (${escapeHtml(new Date(upcomingBooking.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))})</div>`
        : '';

      tile.className = 'station-tile';
      tile.innerHTML = `
        <div class="station-tile-header">
          <span class="station-tile-title">${escapeHtml(c.name)}</span>
          <span class="badge-tag tag-avail">Available</span>
        </div>
        <div class="station-timer-screen">
          <div class="timer-nums timer-c-idle">00:00:00</div>
        </div>
        <div class="station-player-meta">
          <span class="player-meta-lbl">Status</span>
          <span class="player-meta-name" style="color: #64748b;">Ready for player</span>
          ${bookingBadge}
        </div>
        <div class="station-tile-actions" style="grid-template-columns: 1fr;">
          <button class="btn btn-primary btn-sm btn-block" onclick="quickAssign('${c.id}')">Assign Station</button>
        </div>
      `;
    } else {
      activeCount++;
      const now = Date.now();
      let remainingSec = 0;

      if (session.isPaused) {
        remainingSec = Math.max(0, Math.floor(session.pausedRemainingMs / 1000));
      } else {
        const remainingMs = session.endTime - now;
        remainingSec = Math.max(0, Math.floor(remainingMs / 1000));
      }
      
      let badgeClass = 'tag-busy';
      let badgeText = 'Active';
      let tileStatus = 'status-busy';
      let timerColor = 'timer-c-busy';
      let timerSubHtml = '';

      const endTimeStr = new Date(session.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      if (session.isPaused) {
        badgeClass = 'tag-paused';
        badgeText = 'PAUSED';
        tileStatus = 'status-paused';
        timerColor = 'timer-c-paused';
        timerSubHtml = `<div class="timer-sub-label">Session Paused</div>`;
      } else if (remainingSec === 0) {
        const overtimeSec = Math.max(0, Math.floor((now - session.endTime) / 1000));
        badgeClass = 'tag-danger';
        badgeText = 'EXPIRED';
        tileStatus = 'status-expired';
        timerColor = 'timer-c-danger';
        timerSubHtml = `<div class="timer-sub-label timer-sub-expired">⚠️ Overtime: +${formatTime(overtimeSec)} • Expired at ${endTimeStr}</div>`;
        if (!session.expiredAlertFired) {
          session.expiredAlertFired = true;
          playExpireChime();
        }
      } else if (remainingSec < 900) { // Under 15m
        badgeClass = 'tag-warn';
        badgeText = '< 15m Left';
        tileStatus = 'status-warn';
        timerColor = 'timer-c-warn';
        timerSubHtml = `<div class="timer-sub-label">Ends at ${endTimeStr}</div>`;
      } else {
        timerSubHtml = `<div class="timer-sub-label">Ends at ${endTimeStr}</div>`;
      }

      const overtimeSec = remainingSec === 0 && !session.isPaused 
        ? Math.max(0, Math.floor((now - session.endTime) / 1000)) 
        : 0;

      tile.className = `station-tile ${tileStatus}`;
      tile.innerHTML = `
        <div class="station-tile-header">
          <span class="station-tile-title">${escapeHtml(c.name)}</span>
          <span class="badge-tag ${badgeClass}">${badgeText}</span>
        </div>
        <div class="station-timer-screen">
          <div class="timer-nums ${timerColor}">
            ${remainingSec === 0 && !session.isPaused ? `+${formatTime(overtimeSec)}` : formatTime(remainingSec)}
          </div>
          ${timerSubHtml}
        </div>
        <div class="station-player-meta">
          <span class="player-meta-lbl">${remainingSec === 0 && !session.isPaused ? 'Expired Player' : 'Player'}</span>
          <span class="player-meta-name">${escapeHtml(session.playerName)} ${session.controllers > 0 ? `(+${escapeHtml(session.controllers)} Ctrl)` : ''}</span>
        </div>
        <div class="station-tile-actions">
          <button class="btn btn-primary btn-sm" onclick="openExtendModal('${c.id}')">+ Add Time</button>
          <button class="btn btn-subtle btn-sm" onclick="openTransferModal('${c.id}')">Transfer</button>
          <button class="btn btn-subtle btn-sm" onclick="togglePauseSession('${c.id}')">${session.isPaused ? 'Resume' : 'Pause'}</button>
          <button class="btn btn-subtle btn-sm text-danger" onclick="endSession('${c.id}')">${remainingSec === 0 ? 'Check Out' : 'End'}</button>
        </div>
      `;
    }

    container.appendChild(tile);
  });

  const countBadge = document.getElementById('active-sessions-count');
  if (countBadge) countBadge.textContent = activeCount;
  const activeStat = document.getElementById('stat-active-players');
  if (activeStat) activeStat.textContent = activeCount;
}

// 5. Render Waitlist
function renderWaitlist() {
  const tbody = document.getElementById('waitlist-tbody');
  const countBadge = document.getElementById('waitlist-count');
  if (countBadge) countBadge.textContent = state.waitlist.length;
  if (!tbody) return;

  tbody.innerHTML = '';

  if (state.waitlist.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">Queue is currently empty.</td></tr>';
    return;
  }

  state.waitlist.forEach((item, index) => {
    const tr = document.createElement('tr');
    const elapsedMins = Math.floor((Date.now() - item.addedAt) / 60000);
    tr.innerHTML = `
      <td>${index + 1}</td>
      <td><strong>${item.name}</strong></td>
      <td><span class="badge-tag tag-busy">${item.station}</span></td>
      <td>${elapsedMins}m ago</td>
      <td>
        <button class="btn btn-primary btn-sm" onclick="assignFromWaitlist(${index})">Assign</button>
        <button class="btn btn-subtle btn-sm text-danger" onclick="removeFromWaitlist(${index})">×</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// 6. Render Daily History Log
function renderHistory() {
  const tbody = document.getElementById('sales-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  let sessionCount = 0;
  let snackCount = 0;

  state.history.forEach((entry) => {
    if (entry.type === 'session') sessionCount++;
    if (entry.type === 'snack' || entry.items?.some(i => i.type === 'snack')) snackCount++;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><span style="font-family: var(--font-mono); font-size: 0.8rem; color: #94a3b8;">${entry.time}</span></td>
      <td><strong>${entry.description}</strong></td>
      <td><span class="badge-tag tag-avail">${entry.paymentMethod.toUpperCase()}</span></td>
      <td><span style="color: #10b981; font-weight: 600; font-size: 0.82rem;">Completed</span></td>
    `;
    tbody.appendChild(tr);
  });

  const sessionStat = document.getElementById('stat-total-sessions');
  const snackStat = document.getElementById('stat-total-snacks');
  if (sessionStat) sessionStat.textContent = sessionCount;
  if (snackStat) snackStat.textContent = snackCount;
}

// =========================================================
// STATION OPERATIONAL HELPERS: PAUSE & TRANSFER
// =========================================================

window.togglePauseSession = function(consoleId) {
  const session = state.activeSessions[consoleId];
  if (!session) return;

  if (!session.isPaused) {
    // Pause session
    session.isPaused = true;
    session.pausedRemainingMs = Math.max(0, session.endTime - Date.now());
    if (window.terminalAPI?.sessionAction) {
      window.terminalAPI.sessionAction('PAUSE', { consoleId, remainingSeconds: Math.floor(session.pausedRemainingMs / 1000) }).catch(() => {
        queueOfflineMutation('PAUSE', { consoleId, remainingSeconds: Math.floor(session.pausedRemainingMs / 1000) });
      });
    }
  } else {
    // Resume session
    session.isPaused = false;
    session.endTime = Date.now() + (session.pausedRemainingMs || 0);
    if (window.terminalAPI?.sessionAction) {
      window.terminalAPI.sessionAction('RESUME', { consoleId }).catch(() => {
        queueOfflineMutation('RESUME', { consoleId });
      });
    }
    delete session.pausedRemainingMs;
  }

  saveState();
  renderStationsMonitor();
};

let transferringFromConsoleId = null;

window.openTransferModal = function(fromConsoleId) {
  transferringFromConsoleId = fromConsoleId;
  const session = state.activeSessions[fromConsoleId];
  const sourceConsole = state.consoles.find(c => c.id === fromConsoleId);

  document.getElementById('transfer-modal-title').textContent = `Transfer: ${sourceConsole?.name}`;
  document.getElementById('transfer-modal-subtitle').textContent = `Player: ${session?.playerName}`;

  const select = document.getElementById('transfer-dest-select');
  select.innerHTML = '';

  const freeConsoles = state.consoles.filter(c => !state.activeSessions[c.id]);
  if (freeConsoles.length === 0) {
    select.innerHTML = '<option value="">No free stations available</option>';
    document.getElementById('confirm-transfer-btn').disabled = true;
  } else {
    document.getElementById('confirm-transfer-btn').disabled = false;
    freeConsoles.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.name} (${c.type})`;
      select.appendChild(opt);
    });
  }

  document.getElementById('transfer-modal').classList.add('active');
};

document.getElementById('cancel-transfer-btn').onclick = () => {
  document.getElementById('transfer-modal').classList.remove('active');
};

document.getElementById('confirm-transfer-btn').onclick = () => {
  if (!transferringFromConsoleId) return;
  const destConsoleId = document.getElementById('transfer-dest-select').value;
  if (!destConsoleId) return;

  const session = state.activeSessions[transferringFromConsoleId];
  if (!session) return;

  const sourceConsole = state.consoles.find(c => c.id === transferringFromConsoleId);
  const destConsole = state.consoles.find(c => c.id === destConsoleId);

  // Move session to destination
  const fromConsoleId = transferringFromConsoleId;
  state.activeSessions[destConsoleId] = { ...session };
  delete state.activeSessions[fromConsoleId];

  if (window.terminalAPI?.sessionAction) {
    window.terminalAPI.sessionAction('TRANSFER', {
      fromConsoleId,
      toConsoleId: destConsoleId,
    }).then((res) => {
      if (res && res.isOffline) {
        setCloudStatus(false);
      } else if (res && res.success) {
        setCloudStatus(true);
      }
    }).catch((err) => {
      console.warn('[Transfer Sync] Failed, queued locally:', err);
      setCloudStatus(false);
      queueOfflineMutation('TRANSFER', { fromConsoleId, toConsoleId: destConsoleId });
    });
  }

  state.history.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    description: `Station Transferred: ${sourceConsole?.name} ➔ ${destConsole?.name} (${session.playerName})`,
    paymentMethod: 'system',
    type: 'session',
  });

  document.getElementById('transfer-modal').classList.remove('active');
  saveState();
  renderConsolesSelector();
  renderStationsMonitor();
  renderHistory();
  alert(`Transferred ${session.playerName} to ${destConsole?.name}!`);
};

// =========================================================
// MEMBER AUTOCOMPLETE SEARCH (WITH CLOUD DB LOOKUP)
// =========================================================

const playerInput = document.getElementById('player-name');
const phoneInput = document.getElementById('player-phone');
const suggestionsBox = document.getElementById('member-suggestions');
const memberBadge = document.getElementById('selected-member-badge');
const clearMemberBtn = document.getElementById('clear-member-btn');

function setSelectedMember(member) {
  state.selectedMember = member;
  if (!member) {
    if (memberBadge) memberBadge.style.display = 'none';
    return;
  }

  if (memberBadge) {
    const rankEl = document.getElementById('member-rank-tag');
    const nameEl = document.getElementById('member-name-tag');
    const pointsEl = document.getElementById('member-points-tag');
    if (rankEl) {
      rankEl.textContent = (member.rank || 'ROOKIE').toUpperCase();
      rankEl.className = `member-rank-tag rank-${(member.rank || 'rookie').toLowerCase()}`;
    }
    if (nameEl) nameEl.textContent = member.fullName || member.username || member.name;
    if (pointsEl) pointsEl.textContent = `🪙 ${member.loyaltyPoints || 0} Pts`;
    memberBadge.style.display = 'inline-flex';
  }
}

if (clearMemberBtn) {
  clearMemberBtn.onclick = () => {
    setSelectedMember(null);
    playerInput.value = '';
    if (phoneInput) phoneInput.value = '';
  };
}

let searchDebounceTimer = null;

async function handleMemberSearch(query) {
  if (!query) {
    suggestionsBox.style.display = 'none';
    return;
  }

  // 1. Check local members first
  const localMatches = state.members.filter(m =>
    m.name.toLowerCase().includes(query) || (m.phone && m.phone.includes(query))
  );

  // 2. Query cloud database via terminalAPI
  let cloudMatches = [];
  if (window.terminalAPI?.searchMembers) {
    try {
      const res = await window.terminalAPI.searchMembers(query);
      if (res && res.success && res.members) {
        cloudMatches = res.members;
        const cachedMembers = new Map(state.members.map((member) => [member.id || `${member.name}:${member.phone || ''}`, member]));
        cloudMatches.forEach((member) => {
          const name = member.fullName || member.username;
          if (!name) return;
          const cached = {
            id: member.id,
            name,
            username: member.username,
            phone: member.phone,
            rank: member.rank || 'Rookie',
            loyaltyPoints: member.loyaltyPoints || 0,
            playtimeHours: member.playtimeHours || 0,
          };
          cachedMembers.set(cached.id || `${cached.name}:${cached.phone || ''}`, cached);
        });
        state.members = [...cachedMembers.values()];
        saveState();
        setCloudStatus(true);
      }
    } catch (err) {
      console.warn('[Search] Cloud DB search failed, using local cache:', err);
    }
  }

  // Combine and deduplicate
  const combined = [];
  const seenNames = new Set();

  cloudMatches.forEach(cm => {
    const displayName = cm.fullName || cm.username;
    seenNames.add(displayName.toLowerCase());
    combined.push({
      id: cm.id,
      name: displayName,
      username: cm.username,
      phone: cm.phone,
      rank: cm.rank || 'Rookie',
      loyaltyPoints: cm.loyaltyPoints || 0,
      playtimeHours: cm.playtimeHours || 0,
    });
  });

  localMatches.forEach(lm => {
    if (!seenNames.has(lm.name.toLowerCase())) {
      combined.push({
        id: null,
        name: lm.name,
        username: null,
        phone: lm.phone,
        rank: 'Rookie',
        loyaltyPoints: 0,
        playtimeHours: 0,
      });
    }
  });

  if (combined.length === 0) {
    suggestionsBox.style.display = 'none';
    return;
  }

  suggestionsBox.innerHTML = '';
  combined.slice(0, 6).forEach(m => {
    const item = document.createElement('div');
    item.className = 'member-suggestion-item';
    const rankClass = `rank-${(m.rank || 'rookie').toLowerCase()}`;

    item.innerHTML = `
      <div class="suggestion-info">
        <span class="suggestion-name">${m.name}</span>
        <span class="suggestion-tag">${m.username ? `@${m.username}` : ''} ${m.phone ? `• ${m.phone}` : ''}</span>
      </div>
      <div class="suggestion-meta">
        <span class="rank-badge ${rankClass}">${m.rank || 'ROOKIE'}</span>
        <span class="points-pill">🪙 ${m.loyaltyPoints || 0} pts</span>
      </div>
    `;

    item.onclick = () => {
      playerInput.value = m.name;
      if (phoneInput && m.phone) phoneInput.value = m.phone;
      setSelectedMember(m);
      suggestionsBox.style.display = 'none';
    };

    suggestionsBox.appendChild(item);
  });

  suggestionsBox.style.display = 'block';
}

if (playerInput && suggestionsBox) {
  playerInput.oninput = () => {
    const val = playerInput.value.trim().toLowerCase();
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => handleMemberSearch(val), 150);
  };

  if (phoneInput) {
    phoneInput.oninput = () => {
      const val = phoneInput.value.trim();
      if (val.length >= 3) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => handleMemberSearch(val), 150);
      }
    };
  }

  document.addEventListener('click', (e) => {
    if (!playerInput.contains(e.target) && !suggestionsBox.contains(e.target)) {
      suggestionsBox.style.display = 'none';
    }
  });
}

// =========================================================
// GAME SEARCH & GAMES DIRECTORY LIBRARY
// =========================================================

const gameSearchInput = document.getElementById('game-search-input');
const gameSuggestionsBox = document.getElementById('game-suggestions-dropdown');
const clearGameSearchBtn = document.getElementById('clear-game-search-btn');
const openGamesDirBtn = document.getElementById('open-games-directory-btn');
const gamesModal = document.getElementById('games-library-modal');
const closeGamesModalBtn = document.getElementById('close-games-modal-btn');
const gamesModalFilterInput = document.getElementById('games-modal-filter-input');
const gamesLibraryGrid = document.getElementById('games-library-grid');

function getAllUniqueGames() {
  const gamesMap = new Map();
  state.consoles.forEach(c => {
    (c.games || []).forEach(g => {
      const key = g.toLowerCase();
      if (!gamesMap.has(key)) {
        gamesMap.set(key, { name: g, stations: [] });
      }
      gamesMap.get(key).stations.push(c);
    });
  });
  return Array.from(gamesMap.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function renderGameSuggestions(query) {
  if (!gameSuggestionsBox) return;
  if (!query) {
    gameSuggestionsBox.style.display = 'none';
    return;
  }

  const allGames = getAllUniqueGames();
  const matches = allGames.filter(g => g.name.toLowerCase().includes(query));

  if (matches.length === 0) {
    gameSuggestionsBox.innerHTML = `
      <div class="game-suggestion-item" style="color: #94a3b8; font-size: 0.8rem; cursor: default;">
        <span>No stations currently have "${query}" installed</span>
      </div>
    `;
    gameSuggestionsBox.style.display = 'block';
    return;
  }

  gameSuggestionsBox.innerHTML = '';
  matches.slice(0, 6).forEach(g => {
    const div = document.createElement('div');
    div.className = 'game-suggestion-item';

    const tagsHtml = g.stations.map(st => {
      const isOccupied = !!state.activeSessions[st.id];
      return `<span class="sugg-station-tag ${isOccupied ? 'busy' : 'avail'}">${st.name} (${isOccupied ? 'In-Use' : 'Free'})</span>`;
    }).join('');

    div.innerHTML = `
      <div>
        <div class="sugg-title">🎮 ${g.name}</div>
      </div>
      <div class="sugg-stations">
        ${tagsHtml}
      </div>
    `;

    div.onclick = () => {
      if (gameSearchInput) gameSearchInput.value = g.name;
      state.gameSearchQuery = g.name;
      gameSuggestionsBox.style.display = 'none';
      
      // Auto-select first available station with this game
      const firstAvailable = g.stations.find(st => !state.activeSessions[st.id]);
      if (firstAvailable) {
        state.selectedConsoleId = firstAvailable.id;
      }
      renderConsolesSelector();
    };

    gameSuggestionsBox.appendChild(div);
  });

  gameSuggestionsBox.style.display = 'block';
}

if (gameSearchInput) {
  gameSearchInput.oninput = () => {
    const val = gameSearchInput.value.trim();
    state.gameSearchQuery = val;
    renderGameSuggestions(val.toLowerCase());
    renderConsolesSelector();
  };

  document.addEventListener('click', (e) => {
    if (gameSuggestionsBox && !gameSearchInput.contains(e.target) && !gameSuggestionsBox.contains(e.target)) {
      gameSuggestionsBox.style.display = 'none';
    }
  });
}

if (clearGameSearchBtn) {
  clearGameSearchBtn.onclick = () => {
    if (gameSearchInput) gameSearchInput.value = '';
    state.gameSearchQuery = '';
    if (gameSuggestionsBox) gameSuggestionsBox.style.display = 'none';
    renderConsolesSelector();
  };
}

function renderGamesLibraryGrid(filterQuery = '') {
  if (!gamesLibraryGrid) return;
  gamesLibraryGrid.innerHTML = '';

  const allGames = getAllUniqueGames();
  const filtered = filterQuery
    ? allGames.filter(g => g.name.toLowerCase().includes(filterQuery.toLowerCase()))
    : allGames;

  if (filtered.length === 0) {
    gamesLibraryGrid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; color: #94a3b8; padding: 2rem;">
        <div style="font-size: 2rem; margin-bottom: 0.5rem;">🎮</div>
        <p>No games found matching "${filterQuery}"</p>
      </div>
    `;
    return;
  }

  filtered.forEach(g => {
    const card = document.createElement('div');
    card.className = 'game-lib-card';

    const stationsHtml = g.stations.map(st => {
      const isOccupied = !!state.activeSessions[st.id];
      return `
        <div class="game-lib-station-row">
          <span>${st.name} <strong style="color: ${isOccupied ? '#f43f5e' : '#10b981'};">(${isOccupied ? 'Busy' : 'Free'})</strong></span>
          ${!isOccupied ? `<button type="button" class="game-lib-assign-btn" onclick="selectStationFromGameLib('${st.id}', '${g.name.replace(/'/g, "\\'")}')">Assign</button>` : ''}
        </div>
      `;
    }).join('');

    card.innerHTML = `
      <div class="game-lib-name">🎮 ${g.name}</div>
      <div class="game-lib-stations">
        ${stationsHtml}
      </div>
    `;

    gamesLibraryGrid.appendChild(card);
  });
}

window.selectStationFromGameLib = function(stationId, gameName) {
  state.selectedConsoleId = stationId;
  if (gameSearchInput) gameSearchInput.value = gameName;
  state.gameSearchQuery = gameName;
  if (gamesModal) gamesModal.classList.remove('active');
  switchTab('register');
  renderConsolesSelector();
  document.getElementById('player-name')?.focus();
};

if (openGamesDirBtn && gamesModal) {
  openGamesDirBtn.onclick = () => {
    if (gamesModalFilterInput) gamesModalFilterInput.value = '';
    renderGamesLibraryGrid('');
    gamesModal.classList.add('active');
    setTimeout(() => gamesModalFilterInput?.focus(), 100);
  };
}

if (closeGamesModalBtn && gamesModal) {
  closeGamesModalBtn.onclick = () => {
    gamesModal.classList.remove('active');
  };
}

if (gamesModalFilterInput) {
  gamesModalFilterInput.oninput = (e) => {
    renderGamesLibraryGrid(e.target.value.trim());
  };
}

// =========================================================
// SHIFT CLOSING (Z-REPORT)
// =========================================================

function openShiftCloseModal() {
  let totalGross = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let accountTotal = 0;
  let sessionCount = 0;
  let snackCount = 0;

  state.sales.forEach(sale => {
    totalGross += sale.amount;
    if (sale.paymentMethod === 'cash') cashTotal += sale.amount;
    else if (sale.paymentMethod === 'card') cardTotal += sale.amount;
    else accountTotal += sale.amount;

    if (sale.type === 'session') sessionCount++;
    else snackCount++;
  });

  const now = new Date();
  const shiftStartStr = new Date(state.shiftStartTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const shiftEndStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  document.getElementById('shift-close-info').innerHTML = `
    <div class="receipt-item-row"><span>Date:</span><strong>${now.toLocaleDateString()}</strong></div>
    <div class="receipt-item-row"><span>Shift Time:</span><span>${shiftStartStr} – ${shiftEndStr}</span></div>
    <div class="receipt-item-row"><span>Total Sessions:</span><span>${sessionCount}</span></div>
    <div class="receipt-item-row"><span>Cafe Orders:</span><span>${snackCount}</span></div>
  `;

  document.getElementById('shift-close-totals').innerHTML = `
    <div class="receipt-item-row"><span>CASH IN DRAWER:</span><strong>PKR ${cashTotal}</strong></div>
    <div class="receipt-item-row"><span>CARD PAYMENTS:</span><strong>PKR ${cardTotal}</strong></div>
    <div class="receipt-item-row"><span>ACCOUNT PAYMENTS:</span><strong>PKR ${accountTotal}</strong></div>
    <div class="receipt-item-row" style="font-size: 1.05rem; font-weight: 900; margin-top: 6px; border-top: 1px dashed #cbd5e1; padding-top: 6px;">
      <span>GROSS TOTAL:</span><span>PKR ${totalGross}</span>
    </div>
  `;

  document.getElementById('shift-close-modal').classList.add('active');
}

document.getElementById('header-shift-btn').onclick = openShiftCloseModal;
document.getElementById('history-shift-btn').onclick = openShiftCloseModal;
document.getElementById('close-shift-modal-btn').onclick = () => {
  document.getElementById('shift-close-modal').classList.remove('active');
};
document.getElementById('print-shift-close-btn').onclick = () => {
  window.print();
};

// =========================================================
// ADMIN CONTROLS & AUTH
// =========================================================

function checkAdminAuth() {
  if (!state.isAdminUnlocked) {
    openAdminPinModal();
    return false;
  }
  return true;
}

function openAdminPinModal() {
  const modal = document.getElementById('admin-pin-modal');
  const input = document.getElementById('admin-pin-input');
  const err = document.getElementById('pin-error-msg');
  if (err) err.style.display = 'none';
  if (input) input.value = '';
  if (modal) modal.classList.add('active');
  setTimeout(() => input?.focus(), 100);
}

function closeAdminPinModal() {
  const modal = document.getElementById('admin-pin-modal');
  if (modal) modal.classList.remove('active');
}

document.getElementById('admin-pin-submit-btn').onclick = async () => {
  const input = document.getElementById('admin-pin-input');
  const err = document.getElementById('pin-error-msg');
  const entered = input.value.trim();
  const enteredHash = await hashPin(entered);

  // If no PIN is configured on this terminal yet, allow configuring the new master PIN
  if (!state.adminPin) {
    if (entered.length < 4) {
      if (err) {
        err.textContent = 'Please choose a master PIN of at least 4 digits.';
        err.style.display = 'block';
      }
      return;
    }
    state.adminPin = enteredHash;
    saveState();
    alert('Master Terminal PIN set successfully!');
  }

  // Support migrating legacy plaintext PINs seamlessly
  const isLegacyPlaintextMatch = state.adminPin.length < 64 && entered === state.adminPin;
  if (isLegacyPlaintextMatch) {
    state.adminPin = enteredHash;
    saveState();
  }

  if (enteredHash === state.adminPin || isLegacyPlaintextMatch) {
    state.isAdminUnlocked = true;
    closeAdminPinModal();
    document.getElementById('admin-lock-badge').textContent = '🔓';
    document.getElementById('admin-lock-btn').style.display = 'inline-flex';
    switchTab('admin');
    renderAdminView();
  } else {
    if (err) {
      err.textContent = 'Invalid Master PIN. Access denied.';
      err.style.display = 'block';
    }
    input.value = '';
    input.focus();
  }
};

document.getElementById('admin-pin-cancel-btn').onclick = () => {
  closeAdminPinModal();
  switchTab('register');
};

document.getElementById('admin-lock-btn').onclick = () => {
  state.isAdminUnlocked = false;
  document.getElementById('admin-lock-badge').textContent = '🔒';
  document.getElementById('admin-lock-btn').style.display = 'none';
  switchTab('register');
  alert('Admin controls locked.');
};

// Render Admin View
function renderAdminView() {
  if (!state.isAdminUnlocked) return;

  let totalRevenue = 0;
  let sessionsRev = 0;
  let snacksRev = 0;
  let cashTotal = 0;
  let cardTotal = 0;

  state.sales.forEach(sale => {
    totalRevenue += sale.amount;
    if (sale.paymentMethod === 'cash') cashTotal += sale.amount;
    else cardTotal += sale.amount;

    if (sale.type === 'session') sessionsRev += sale.amount;
    else snacksRev += sale.amount;
  });

  const cashRatio = totalRevenue > 0 ? Math.round((cashTotal / totalRevenue) * 100) : 0;

  document.getElementById('admin-kpi-revenue').textContent = `PKR ${totalRevenue}`;
  document.getElementById('admin-kpi-sessions-rev').textContent = `PKR ${sessionsRev}`;
  document.getElementById('admin-kpi-sessions-count').textContent = `${state.sales.filter(s => s.type === 'session').length} sessions`;
  document.getElementById('admin-kpi-snacks-rev').textContent = `PKR ${snacksRev}`;
  document.getElementById('admin-kpi-snacks-count').textContent = `${state.sales.filter(s => s.type !== 'session').length} orders`;
  document.getElementById('admin-kpi-cash-ratio').textContent = `${cashRatio}% Cash`;
  document.getElementById('admin-kpi-payment-split').textContent = `Cash: PKR ${cashTotal} | Card: PKR ${cardTotal}`;

  const auditTbody = document.getElementById('admin-audit-tbody');
  if (auditTbody) {
    auditTbody.innerHTML = '';
    state.sales.forEach(sale => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><span style="font-family: var(--font-mono); font-size: 0.8rem;">${sale.time}</span></td>
        <td><strong>${sale.summary}</strong></td>
        <td><span class="badge-tag ${sale.type === 'session' ? 'tag-busy' : 'tag-warn'}">${sale.type ? sale.type.toUpperCase() : 'ORDER'}</span></td>
        <td><span class="badge-tag tag-avail">${sale.paymentMethod.toUpperCase()}</span></td>
        <td style="font-family: var(--font-mono); font-weight: 800; color: #c1ff1c;">PKR ${sale.amount}</td>
      `;
      auditTbody.appendChild(tr);
    });
  }

  renderAdminStations();
  renderAdminSnacks();
  document.getElementById('admin-setting-base-rate').value = state.baseRate;
  document.getElementById('admin-setting-ctrl-rate').value = state.ctrlRate;
}

function renderAdminStations() {
  const tbody = document.getElementById('admin-stations-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  state.consoles.forEach((c, index) => {
    const isOccupied = !!state.activeSessions[c.id];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${c.name}</strong></td>
      <td><span class="badge-tag tag-busy">${c.type}</span></td>
      <td><span class="badge-tag ${isOccupied ? 'tag-warn' : 'tag-avail'}">${isOccupied ? 'In-Use' : 'Available'}</span></td>
      <td>
        ${isOccupied ? `<button class="btn btn-subtle btn-sm text-danger" onclick="adminForceResetStation('${c.id}')">Reset Timer</button>` : ''}
        <button class="btn btn-subtle btn-sm text-danger" onclick="adminDeleteStation(${index})">Remove</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function renderAdminSnacks() {
  const tbody = document.getElementById('admin-snacks-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  state.snacks.forEach((s, index) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${s.name}</strong></td>
      <td style="font-family: var(--font-mono); font-weight: 700;">PKR ${s.price}</td>
      <td>
        <button class="btn btn-subtle btn-sm text-danger" onclick="adminDeleteSnack(${index})">Delete</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// Admin Sub-Nav
document.querySelectorAll('.admin-nav-tab').forEach(btn => {
  btn.onclick = () => {
    const tabKey = btn.dataset.admintab;
    state.activeAdminTab = tabKey;
    document.querySelectorAll('.admin-nav-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
    const targetContent = document.getElementById(`admin-sec-${tabKey}`);
    if (targetContent) targetContent.classList.add('active');
  };
});

// Admin Add Station
document.getElementById('admin-add-station-form').onsubmit = (e) => {
  e.preventDefault();
  const name = document.getElementById('new-station-name').value.trim();
  const type = document.getElementById('new-station-type').value;
  const customRate = parseInt(document.getElementById('new-station-rate').value) || null;

  const id = `station_${Date.now()}`;
  state.consoles.push({ id, name, type, rate: customRate });
  saveState();
  renderConsolesSelector();
  renderStationsMonitor();
  renderAdminStations();
  document.getElementById('new-station-name').value = '';
  document.getElementById('new-station-rate').value = '';
  alert(`Added ${name} successfully!`);
};

window.adminDeleteStation = function(index) {
  if (confirm('Are you sure you want to remove this station?')) {
    const removed = state.consoles.splice(index, 1)[0];
    delete state.activeSessions[removed.id];
    saveState();
    renderConsolesSelector();
    renderStationsMonitor();
    renderAdminStations();
  }
};

window.adminForceResetStation = function(consoleId) {
  if (confirm('Force reset and free this station immediately?')) {
    delete state.activeSessions[consoleId];
    saveState();
    renderConsolesSelector();
    renderStationsMonitor();
    renderAdminStations();
  }
};

// Admin Add Snack
document.getElementById('admin-add-snack-form').onsubmit = (e) => {
  e.preventDefault();
  const name = document.getElementById('new-snack-name').value.trim();
  const price = parseFloat(document.getElementById('new-snack-price').value) || 0;

  const id = `snack_${Date.now()}`;
  state.snacks.push({ id, name, price });
  saveState();
  renderSnacks();
  renderAdminSnacks();
  document.getElementById('new-snack-name').value = '';
  document.getElementById('new-snack-price').value = '';
  alert(`Added ${name} to cafe menu!`);
};

window.adminDeleteSnack = function(index) {
  if (confirm('Delete this item from cafe menu?')) {
    state.snacks.splice(index, 1);
    saveState();
    renderSnacks();
    renderAdminSnacks();
  }
};

// Admin Save Rates
document.getElementById('admin-save-rates-btn').onclick = () => {
  state.baseRate = parseInt(document.getElementById('admin-setting-base-rate').value) || 1000;
  state.ctrlRate = parseInt(document.getElementById('admin-setting-ctrl-rate').value) || 200;
  saveState();
  alert('Pricing rates updated successfully!');
};

// Admin Change PIN
document.getElementById('admin-change-pin-btn').onclick = () => {
  const currentPin = document.getElementById('admin-current-pin').value.trim();
  const newPin = document.getElementById('admin-new-pin').value.trim();

  if (currentPin !== state.adminPin) return alert('Current PIN is incorrect.');
  if (!newPin || newPin.length < 4) return alert('New PIN must be at least 4 digits.');

  state.adminPin = newPin;
  saveState();
  document.getElementById('admin-current-pin').value = '';
  document.getElementById('admin-new-pin').value = '';
  alert('Admin Master PIN updated successfully!');
};

// Database Backup & Restore
document.getElementById('admin-export-backup-btn').onclick = () => {
  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", `udhyana_backup_${new Date().toISOString().split('T')[0]}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
};

document.getElementById('admin-restore-file').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      const parsed = JSON.parse(event.target.result);
      if (confirm('Restore database from this backup file? Existing data will be overwritten.')) {
        state = { ...state, ...parsed, isAdminUnlocked: true };
        saveState();
        location.reload();
      }
    } catch {
      alert('Invalid backup file.');
    }
  };
  reader.readAsText(file);
};

document.getElementById('admin-clear-all-data-btn').onclick = () => {
  if (confirm('WARNING: Are you sure you want to reset all today\'s shift financial logs and start a new shift?')) {
    state.sales = [];
    state.history = [];
    state.shiftStartTime = Date.now();
    saveState();
    renderHistory();
    renderAdminView();
    alert('Shift records reset.');
  }
};

document.getElementById('admin-print-financials-btn').onclick = () => {
  window.print();
};

function formatTime(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

// Cart Actions
function addToCart(item) {
  state.cart.push(item);
  renderCart();
}

window.removeFromCart = function(index) {
  state.cart.splice(index, 1);
  renderCart();
};

window.quickAssign = function quickAssign(consoleId) {
  state.selectedConsoleId = consoleId;
  switchTab('register');
  renderConsolesSelector();
  setTimeout(() => {
    document.getElementById('player-name')?.focus();
  }, 50);
};

// Form Submission
document.getElementById('session-form').onsubmit = (e) => {
  e.preventDefault();
  const name = document.getElementById('player-name').value.trim();
  const phone = document.getElementById('player-phone').value.trim();

  if (!state.selectedConsoleId) {
    alert('Please select an available station.');
    return;
  }

  // Update member directory
  const existingMember = state.members.find(m => m.name.toLowerCase() === name.toLowerCase());
  if (existingMember) {
    existingMember.visits = (existingMember.visits || 1) + 1;
    if (phone) existingMember.phone = phone;
  } else {
    state.members.push({ name, phone, visits: 1 });
  }

  const durationHours = state.selectedDurationHours;
  const sessionCost = Math.round(durationHours * state.baseRate);
  const ctrlCost = state.selectedControllersCount * state.ctrlRate;
  const totalCost = sessionCost + ctrlCost;

  const consoleObj = state.consoles.find(c => c.id === state.selectedConsoleId);

  addToCart({
    type: 'session',
    consoleId: state.selectedConsoleId,
    consoleName: consoleObj?.name,
    playerName: name,
    phone: phone,
    userId: state.selectedMember?.id || null,
    durationHours: durationHours,
    controllers: state.selectedControllersCount,
    name: `${consoleObj?.name} (${name})`,
    sub: `${durationHours} Hr${durationHours > 1 ? 's' : ''} ${state.selectedControllersCount > 0 ? `+${state.selectedControllersCount} Controller(s)` : ''}`,
    price: totalCost,
  });

  document.getElementById('player-name').value = '';
  document.getElementById('player-phone').value = '';
  if (gameSearchInput) gameSearchInput.value = '';
  state.gameSearchQuery = '';
  setSelectedMember(null);
  state.selectedConsoleId = null;
  renderConsolesSelector();
};

// Checkout & Slip Printing
document.getElementById('checkout-btn').onclick = () => {
  if (state.cart.length === 0) return;

  const subtotal = state.cart.reduce((sum, item) => sum + item.price, 0);
  const discountAmount = Math.round(subtotal * (state.discountPercent / 100));
  const finalTotal = Math.max(0, subtotal - discountAmount);
  const now = Date.now();

  const sessionData = [];
  const cloudSessionData = [];

  state.cart.forEach((item) => {
    if (item.type === 'session') {
      const durationMs = item.durationHours * 3600 * 1000;
      state.activeSessions[item.consoleId] = {
        playerName: item.playerName,
        phone: item.phone,
        userId: item.userId || null,
        startTime: now,
        endTime: now + durationMs,
        totalSeconds: item.durationHours * 3600,
        controllers: item.controllers,
        totalPaid: item.price,
        isPaused: false,
      };

      sessionData.push({
        stationName: item.consoleName || item.name,
        playerName: item.playerName || 'Guest',
        startTime: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        endTime: new Date(now + durationMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        duration: `${item.durationHours} Hour${item.durationHours > 1 ? 's' : ''}`,
        controllers: item.controllers || 0,
      });

      cloudSessionData.push({
        consoleId: item.consoleId,
        playerName: item.playerName,
        phone: item.phone,
        userId: item.userId || null,
        durationHours: item.durationHours,
        durationSeconds: item.durationHours * 3600,
      });
    }
  });

  const description = state.cart.map(i => i.name).join(', ');
  
  state.history.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    description: state.discountPercent > 0 ? `${description} (${state.discountPercent}% OFF)` : description,
    paymentMethod: state.paymentMethod,
    items: [...state.cart],
    type: sessionData.length > 0 ? 'session' : 'snack',
  });

  state.sales.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    summary: state.discountPercent > 0 ? `${description} (${state.discountPercent}% OFF)` : description,
    amount: finalTotal,
    paymentMethod: state.paymentMethod,
    type: sessionData.length > 0 ? 'session' : 'snack',
  });

  // Prepare Cloud Payload
  const orderPayload = {
    cartItems: state.cart.map(c => ({
      id: c.id,
      name: c.name,
      price: c.price,
      type: c.type || 'session',
      quantity: 1,
    })),
    totalAmount: finalTotal,
    discountPercent: state.discountPercent,
    paymentMethod: state.paymentMethod,
    sessionData: cloudSessionData,
    walkInName: cloudSessionData[0]?.playerName || null,
    walkInPhone: cloudSessionData[0]?.phone || null,
    userId: cloudSessionData[0]?.userId || null,
  };

  // Commit to Cloud Database in real time
  if (window.terminalAPI?.checkoutOrder) {
    window.terminalAPI.checkoutOrder(orderPayload).then((res) => {
      if (res && res.success && !res.isOffline) {
        setCloudStatus(true);
        console.log('[Cloud DB] Order synced to Supabase successfully:', res);
        if (res.updatedProfile) {
          console.log(`[Loyalty] Updated member profile: ${res.updatedProfile.loyaltyPoints} pts, Rank: ${res.updatedProfile.rank}`);
        }
      } else if (res && res.isOffline) {
        setCloudStatus(false);
        console.warn('[Cloud DB] Offline mode — order queued in local reception database.');
      } else {
        console.warn('[Cloud DB] Sync failed or offline. Queued for background sync:', res?.error);
        setCloudStatus(false);
        queueOfflineMutation('CHECKOUT', orderPayload);
      }
    }).catch((err) => {
      console.warn('[Cloud DB] Network error. Queued for background sync:', err);
      setCloudStatus(false);
      queueOfflineMutation('CHECKOUT', orderPayload);
    });
  }

  showReceiptModal({
    token: Math.floor(1000 + Math.random() * 9000),
    sessions: sessionData,
    items: [...state.cart],
    discount: state.discountPercent,
    discountAmount: discountAmount,
    total: finalTotal,
    paymentMethod: state.paymentMethod,
    time: new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
  });

  state.cart = [];
  state.discountPercent = 0;
  document.querySelectorAll('.disc-chip').forEach(b => b.classList.toggle('active', b.dataset.disc === '0'));
  saveState();
  renderCart();
  renderConsolesSelector();
  renderStationsMonitor();
  renderHistory();
};

// Receipt Modal
function showReceiptModal(receipt) {
  const infoEl = document.getElementById('receipt-info');
  const itemsEl = document.getElementById('receipt-items');
  const totalEl = document.getElementById('receipt-total');

  let sessionHtml = '';
  if (receipt.sessions && receipt.sessions.length > 0) {
    receipt.sessions.forEach(s => {
      sessionHtml += `
        <div class="receipt-station-box">
          <div class="receipt-station-hdr">${s.stationName.toUpperCase()}</div>
          <div class="receipt-item-row"><span>Player:</span><strong>${s.playerName}</strong></div>
          <div class="receipt-item-row"><span>Start Time:</span><span>${s.startTime}</span></div>
          <div class="receipt-item-row"><span>End Time:</span><span style="font-weight: 800;">${s.endTime}</span></div>
          <div class="receipt-item-row"><span>Duration:</span><span>${s.duration} ${s.controllers > 0 ? `(+${s.controllers} Ctrl)` : ''}</span></div>
        </div>
      `;
    });
  }

  infoEl.innerHTML = `
    <div class="receipt-item-row" style="font-weight: 800;">
      <span>TOKEN #:</span><span>#${receipt.token || '001'}</span>
    </div>
    <div class="receipt-item-row"><span>Date & Time:</span><span>${receipt.time}</span></div>
    <div class="receipt-item-row"><span>Payment:</span><span>${receipt.paymentMethod.toUpperCase()}</span></div>
    ${sessionHtml}
  `;

  itemsEl.innerHTML = '';
  receipt.items.forEach((item) => {
    itemsEl.innerHTML += `
      <div class="receipt-item-row">
        <span>${item.name}</span>
        <span style="font-weight: 700;">PKR ${item.price}</span>
      </div>
    `;
  });

  if (receipt.discount > 0) {
    itemsEl.innerHTML += `
      <div class="receipt-item-row receipt-discount-row">
        <span>Discount (${receipt.discount}%):</span>
        <span>- PKR ${receipt.discountAmount}</span>
      </div>
    `;
  }

  totalEl.innerHTML = `
    <div class="receipt-item-row receipt-total-row">
      <span>TOTAL PAID:</span>
      <span>PKR ${receipt.total}</span>
    </div>
  `;

  document.getElementById('receipt-modal').classList.add('active');
}

document.getElementById('close-receipt-btn').onclick = () => {
  document.getElementById('receipt-modal').classList.remove('active');
  setTimeout(() => {
    if (state.activeTab === 'register') {
      document.getElementById('player-name')?.focus();
    }
  }, 50);
};

document.getElementById('print-receipt-btn').onclick = () => {
  if (window.electronAPI?.printReceipt) {
    window.electronAPI.printReceipt({ silent: false });
  } else {
    window.print();
  }
};

// Add Time Extension
let extendingConsoleId = null;
let extendHours = 1;

window.openExtendModal = function(consoleId) {
  extendingConsoleId = consoleId;
  const session = state.activeSessions[consoleId];
  const consoleObj = state.consoles.find(c => c.id === consoleId);
  
  document.getElementById('extend-modal-title').textContent = `Extend Time: ${consoleObj?.name}`;
  document.getElementById('extend-modal-subtitle').textContent = `Active Player: ${session?.playerName}`;
  document.getElementById('extend-modal').classList.add('active');
};

document.getElementById('cancel-extend-btn').onclick = () => {
  document.getElementById('extend-modal').classList.remove('active');
};

document.querySelectorAll('.extend-time-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.extend-time-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    extendHours = parseFloat(btn.dataset.hours);
  };
});

document.getElementById('confirm-extend-btn').onclick = () => {
  if (!extendingConsoleId) return;
  const session = state.activeSessions[extendingConsoleId];
  if (!session) return;

  const consoleObj = state.consoles.find(c => c.id === extendingConsoleId);
  const addedMs = extendHours * 3600 * 1000;
  const addedPrice = Math.round(extendHours * state.baseRate);

  if (session.isPaused) {
    session.pausedRemainingMs = (session.pausedRemainingMs || 0) + addedMs;
  } else {
    if (session.endTime < Date.now()) {
      session.endTime = Date.now() + addedMs;
    } else {
      session.endTime += addedMs;
    }
  }
  session.expiredAlertFired = false;

  state.history.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    description: `Time Extension (+${extendHours}h) - ${consoleObj?.name} (${session.playerName})`,
    paymentMethod: 'cash',
    type: 'session',
  });

  state.sales.unshift({
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    summary: `Time Extension (+${extendHours}h) - ${consoleObj?.name} (${session.playerName})`,
    amount: addedPrice,
    paymentMethod: 'cash',
    type: 'session',
  });

  // Sync extension with Cloud DB
  if (window.terminalAPI?.sessionAction) {
    window.terminalAPI.sessionAction('EXTEND', {
      consoleId: extendingConsoleId,
      addedSeconds: extendHours * 3600,
      addedPrice,
      paymentMethod: 'cash',
      playerName: session.playerName,
    }).catch(err => {
      console.warn('[Extend Sync] Failed, queued locally:', err);
      queueOfflineMutation('EXTEND', {
        consoleId: extendingConsoleId,
        addedSeconds: extendHours * 3600,
        addedPrice,
        paymentMethod: 'cash',
        playerName: session.playerName,
      });
    });
  }

  document.getElementById('extend-modal').classList.remove('active');
  saveState();
  renderStationsMonitor();
  renderHistory();

  showReceiptModal({
    token: Math.floor(1000 + Math.random() * 9000),
    sessions: [
      {
        stationName: consoleObj?.name || 'Gaming Station',
        playerName: session.playerName,
        startTime: new Date(session.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        endTime: new Date(session.endTime || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        duration: `+${extendHours} Hour${extendHours > 1 ? 's' : ''}`,
        controllers: session.controllers || 0,
      }
    ],
    items: [
      {
        name: `Time Extension (+${extendHours}h) - ${consoleObj?.name}`,
        price: addedPrice,
      }
    ],
    total: addedPrice,
    paymentMethod: 'cash',
    time: new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }),
  });
};

window.endSession = function(consoleId) {
  if (confirm('End this gaming session early? Station will become free.')) {
    delete state.activeSessions[consoleId];
    if (window.terminalAPI?.sessionAction) {
      window.terminalAPI.sessionAction('END', { consoleId }).catch(err => {
        console.warn('[End Sync] Failed:', err);
        queueOfflineMutation('END', { consoleId });
      });
    }
    saveState();
    renderConsolesSelector();
    renderStationsMonitor();
    setTimeout(() => {
      if (state.activeTab === 'register') {
        document.getElementById('player-name')?.focus();
      }
    }, 50);
  }
};

// Waitlist Actions
document.getElementById('waitlist-form').onsubmit = (e) => {
  e.preventDefault();
  const name = document.getElementById('waitlist-name').value.trim();
  const station = document.getElementById('waitlist-station').value;

  state.waitlist.push({ name, station, addedAt: Date.now() });
  document.getElementById('waitlist-name').value = '';
  saveState();
  renderWaitlist();
};

document.getElementById('quick-waitlist-btn').onclick = () => {
  const name = document.getElementById('player-name').value.trim();
  if (!name) return alert('Enter player name first.');

  state.waitlist.push({ name, station: 'Any Station', addedAt: Date.now() });
  document.getElementById('player-name').value = '';
  saveState();
  renderWaitlist();
  switchTab('waitlist');
};

window.assignFromWaitlist = function(index) {
  const item = state.waitlist[index];
  document.getElementById('player-name').value = item.name;
  state.waitlist.splice(index, 1);
  saveState();
  renderWaitlist();
  switchTab('register');
};

window.removeFromWaitlist = function(index) {
  state.waitlist.splice(index, 1);
  saveState();
  renderWaitlist();
};

// Selectors
document.querySelectorAll('#duration-selector .chip-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#duration-selector .chip-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedDurationHours = parseFloat(btn.dataset.hours);
  };
});

document.querySelectorAll('.ctrl-chip').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.ctrl-chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedControllersCount = parseInt(btn.dataset.count);
  };
});

document.querySelectorAll('.disc-chip').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.disc-chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.discountPercent = parseInt(btn.dataset.disc);
    renderCart();
  };
});

document.querySelectorAll('.pay-tab').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.pay-tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.paymentMethod = btn.dataset.pay;
  };
});

document.getElementById('clear-cart-btn').onclick = () => {
  state.cart = [];
  renderCart();
};

// Tab Switcher
function switchTab(tabId) {
  if (tabId === 'admin') {
    if (!checkAdminAuth()) {
      const hasActivePanel = Boolean(document.querySelector('.view-panel.active'));
      if (!hasActivePanel) {
        switchTab('register');
      }
      return;
    }
  }

  if (!isStateLoaded) {
    requestedTabDuringStateLoad = tabId;
  }
  state.activeTab = tabId;
  if (isStateLoaded) {
    saveState();
  }
  document.querySelectorAll('.nav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.view-panel').forEach(v => {
    v.classList.toggle('active', v.id === `view-${tabId}`);
  });

  const titles = {
    register: ['New Order / POS', 'Walk-in player session registration and cafe orders'],
    monitor: ['Station Timers', 'Active gaming stations, live countdowns, and time controls'],
    waitlist: ['Waitlist Queue', 'Player queue management and station assignments'],
    history: ['Daily History', 'Today\'s player sessions and order activity log'],
    'tv-display': ['TV Entrance Screen & Standalone Timers', 'Live arena board for walk-in players and standalone staff timer monitor'],
    'tv-control': ['Smart TV Network Control & Diagnostics', 'Direct offline LAN control for LG webOS and Sony Bravia station screens'],
    'pod-simulator': ['Station Pods Simulator & Fleet Diagnostics', 'Live interactive tablet preview and remote alert triggers for NEC VersaPro pods'],
    admin: ['Admin Controls & Analytics', 'Lounge revenue, station hardware, pricing rates & security'],
  };

  if (titles[tabId]) {
    document.getElementById('page-title').textContent = titles[tabId][0];
    document.getElementById('page-subtitle').textContent = titles[tabId][1];
  }

  if (tabId === 'monitor') renderStationsMonitor();
  if (tabId === 'waitlist') renderWaitlist();
  if (tabId === 'history') renderHistory();
  if (tabId === 'admin') renderAdminView();
  if (tabId === 'tv-control') renderTvControlView();
  if (tabId === 'tv-display') {
    const frame = document.getElementById('tv-frame');
    if (frame && (!frame.src || frame.src.includes('localhost'))) {
      frame.src = 'tv.html';
    }
  }
}

document.querySelectorAll('.sidebar-nav .nav-item').forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

// TV Entrance Screen & Standalone Timers Popout Launchers
const launchTvScreen = async (mode = 'visitor') => {
  if (window.electronAPI?.openTvScreen) {
    await window.electronAPI.openTvScreen({ mode });
  } else {
    window.open('tv.html', '_blank');
  }
};

const btnPodTester = document.getElementById('btn-open-pod-tester');
if (btnPodTester) {
  btnPodTester.onclick = () => {
    const navBtn = document.getElementById('nav-pod-simulator-btn');
    if (navBtn) navBtn.click();
  };
}

const btnPopout = document.getElementById('btn-open-tv-popout');
if (btnPopout) btnPopout.onclick = () => launchTvScreen('visitor');

const btnVisitor = document.getElementById('btn-launch-tv-visitor');
if (btnVisitor) btnVisitor.onclick = () => launchTvScreen('visitor');

const btnStaff = document.getElementById('btn-launch-tv-staff');
if (btnStaff) btnStaff.onclick = () => launchTvScreen('staff');

const btnReloadFrame = document.getElementById('btn-refresh-tv-frame');
if (btnReloadFrame) {
  btnReloadFrame.onclick = () => {
    const frame = document.getElementById('tv-frame');
    if (frame) frame.src = frame.src;
  };
};

// Live timer tick
setInterval(() => {
  if (state.activeTab === 'monitor') {
    renderStationsMonitor();
  } else if (state.activeTab === 'register') {
    // Only update station chips if active element is not an input to ensure butter-smooth typing
    const activeEl = document.activeElement;
    const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
    if (!isTyping) {
      renderConsolesSelector();
    }
  }
}, 1000);

// =========================================================
// CLOUD DATABASE SYNC & OFFLINE QUEUE
// =========================================================

function queueOfflineMutation(action, payload) {
  if (!state.offlineQueue) state.offlineQueue = [];
  const mutationId = 'off_' + Date.now() + '_' + Math.random().toString(36).substr(2, 7);
  state.offlineQueue.push({
    action,
    mutationId,
    payload: { ...payload, mutationId },
    timestamp: Date.now()
  });
  saveState();
}

async function flushOfflineQueue() {
  if (!state.offlineQueue || state.offlineQueue.length === 0) return;
  if (!window.terminalAPI) return;

  const queueCopy = [...state.offlineQueue];
  const completedIds = new Set();
  for (const [index, item] of queueCopy.entries()) {
    try {
      let result;
      if (item.action === 'CHECKOUT' && window.terminalAPI.checkoutOrder) {
        result = await window.terminalAPI.checkoutOrder(item.payload);
      } else if (window.terminalAPI.sessionAction) {
        result = await window.terminalAPI.sessionAction(item.action, item.payload);
      }
      if (!result?.success && !result?.queuedInLocalDb) {
        throw new Error(result?.error || `Mutation ${item.mutationId || item.action} was not accepted.`);
      }
      completedIds.add(item.mutationId);
    } catch (err) {
      console.warn('[Offline Queue] Retrying failed item later:', err);
      state.offlineQueue = [
        ...queueCopy.slice(index),
        ...state.offlineQueue.filter((queued) => !queueCopy.some((candidate) => candidate.mutationId === queued.mutationId)),
      ];
      break;
    }
  }
  if (completedIds.size > 0) {
    state.offlineQueue = state.offlineQueue.filter((item) => !completedIds.has(item.mutationId));
    saveState();
  }
}

async function syncWithCloudDatabase() {
  if (!window.terminalAPI?.fetchLiveState) return;

  try {
    const data = await window.terminalAPI.fetchLiveState();
    if (data && data.success) {
      const isLiveOnline = !data.isOffline;
      setCloudStatus(isLiveOnline);

      // Consoles from cloud: live DB is the source of truth
      if (Array.isArray(data.consoles)) {
        state.consoles = data.consoles.map(dc => ({
          id: dc.id,
          name: dc.name,
          type: dc.type,
          rate: dc.rate,
          games: dc.games || []
        }));
        saveState();
      }

      // Snacks from cloud: live DB is the source of truth
      if (Array.isArray(data.snacks)) {
        state.snacks = data.snacks.map(s => ({ id: s.id, name: s.name, price: s.price }));
        saveState();
        renderSnacks();
        if (state.activeTab === 'admin' && state.activeAdminTab === 'menu') {
          renderAdminSnacks();
        }
      }

      // Active sessions from cloud: only overwrite when truly online and no pending offline mutations exist
      if (isLiveOnline && !data.hasPendingOfflineQueue && Array.isArray(data.activeSessions) && state.offlineQueue.length === 0) {
        const syncedSessions = {};
        data.activeSessions.forEach(s => {
          syncedSessions[s.consoleId] = {
            id: s.id,
            playerName: s.playerName,
            phone: s.phone,
            userId: s.userId,
            startTime: new Date(s.startTime).getTime(),
            endTime: new Date(s.endTime).getTime(),
            status: s.status,
            isPaused: s.status === 'PAUSED',
            pausedRemainingMs: (s.pausedRemainingSeconds || 0) * 1000,
          };
        });
        state.activeSessions = syncedSessions;
        saveState();
      }

      // Rates from cloud
      if (Number.isFinite(data.baseRate)) state.baseRate = data.baseRate;
      if (Number.isFinite(data.extraControllerRate)) state.ctrlRate = data.extraControllerRate;

      // Online bookings from website
      if (data.upcomingBookings) {
        state.upcomingBookings = data.upcomingBookings;
      }

      // Flush offline queue if pending
      await flushOfflineQueue();
      saveState();

      const activeEl = document.activeElement;
      const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');
      if (!isTyping) {
        renderConsolesSelector();
      }
      if (state.activeTab === 'monitor') {
        renderStationsMonitor();
      }
    } else {
      setCloudStatus(false);
    }
  } catch (err) {
    console.warn('[Sync] Could not reach cloud backend, running locally:', err);
    setCloudStatus(false);
  }
}

function setCloudStatus(isOnline) {
  state.isCloudConnected = isOnline;
  const indicator = document.getElementById('cloud-status-indicator');
  const text = document.getElementById('cloud-status-text');
  if (indicator && text) {
    if (isOnline) {
      indicator.classList.remove('offline');
      text.textContent = 'Cloud Synced';
    } else {
      indicator.classList.add('offline');
      text.textContent = 'Offline Mode';
    }
  }
}

// Modal Dismissal Helpers: Escape Key & Backdrop Click
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-overlay.active').forEach(modal => {
      modal.classList.remove('active');
    });
    if (state.activeTab === 'register') {
      document.getElementById('player-name')?.focus();
    }
  }
});

document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      overlay.classList.remove('active');
      if (state.activeTab === 'register') {
        document.getElementById('player-name')?.focus();
      }
    }
  });
});

// Init
async function initializeReception() {
  await loadState();
  renderConsolesSelector();
  renderSnacks();
  renderCart();
  renderStationsMonitor();
  renderWaitlist();
  renderHistory();
  switchTab(state.activeTab);
  document.documentElement.classList.remove('app-loading');

  syncWithCloudDatabase();
  setInterval(syncWithCloudDatabase, 10000);
}

initializeReception().catch((err) => {
  console.error('Failed to initialize reception:', err);
  document.documentElement.classList.remove('app-loading');
});

// =========================================================
// SMART TV TEST & CONTROLLER (OFFLINE DESKTOP)
// =========================================================
function addTvLog(type, text) {
  const container = document.getElementById('tv-console-logs');
  if (!container) return;
  const time = new Date().toLocaleTimeString();
  const line = document.createElement('div');
  line.className = `tv-log-entry tv-log-${type}`;
  line.innerHTML = `<span class="tv-log-time">[${time}]</span><span>${text}</span>`;
  container.prepend(line);
}

document.getElementById('tv-clear-log-btn')?.addEventListener('click', () => {
  const container = document.getElementById('tv-console-logs');
  if (container) container.innerHTML = '';
});

async function triggerDesktopTvAction(stationId, action, message) {
  addTvLog('info', `[${stationId}] Sending action: "${action}"...`);
  try {
    let res;
    if (window.tvAPI?.controlTv) {
      res = await window.tvAPI.controlTv({ stationId, action, message });
    } else {
      const resp = await fetch('/api/tv/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stationId, action, message })
      });
      res = await resp.json();
    }

    if (res?.success) {
      addTvLog('success', `[${stationId}] ✅ ${res.message || 'Action executed successfully!'}`);
      showNotification(res.message || 'Command sent successfully', 'success');
    } else {
      addTvLog('error', `[${stationId}] ❌ ${res?.message || 'Action failed'}`);
      showNotification(res?.message || 'Command failed', 'error');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Network error: ${err.message}`);
    showNotification(err.message, 'error');
  }
}

// Expose globally so onclick attributes work
window.triggerDesktopTvAction = triggerDesktopTvAction;

async function saveStationTvSettings(stationId) {
  const ipInput = document.getElementById(`tv-ip-${stationId}`);
  const macInput = document.getElementById(`tv-mac-${stationId}`);
  const hdmiInput = document.getElementById(`tv-hdmi-${stationId}`);
  const brandSelect = document.getElementById(`tv-brand-${stationId}`);

  const ip = ipInput ? ipInput.value.trim() : '';
  const mac = macInput ? macInput.value.trim() : '';
  const hdmi = hdmiInput ? hdmiInput.value.trim() : 'HDMI_1';
  const brand = brandSelect ? brandSelect.value : 'LG';

  addTvLog('info', `[${stationId}] Saving network setup: IP=${ip}, MAC=${mac}, Input=${hdmi}...`);

  try {
    let res;
    if (window.tvAPI?.saveStation) {
      res = await window.tvAPI.saveStation({ stationId, ip, mac, hdmiInput: hdmi, tvBrand: brand });
    } else {
      const resp = await fetch('/api/tv/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_station_tv',
          stationId,
          ip,
          mac,
          hdmiInput: hdmi,
          tvBrand: brand
        })
      });
      res = await resp.json();
    }

    if (res?.success) {
      addTvLog('success', `[${stationId}] ✅ TV settings saved to local reception data.`);
      showNotification(`Saved network settings for ${stationId}`, 'success');
      const cached = tvConfigsCache.find((c) => c.stationId === stationId);
      if (cached) {
        cached.ip = ip;
        cached.mac = mac;
        cached.hdmiInput = hdmi;
        cached.tvBrand = brand;
      }
    } else {
      addTvLog('error', `[${stationId}] ❌ Save failed: ${res?.message}`);
      showNotification(res?.message || 'Failed to save', 'error');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Network error: ${err.message}`);
    showNotification(err.message, 'error');
  }
}
window.saveStationTvSettings = saveStationTvSettings;

async function renderTvControlView() {
  const grid = document.getElementById('tv-control-grid');
  if (!grid) return;

  try {
    let configs = [];
    if (window.tvAPI?.getConfigs) {
      configs = await window.tvAPI.getConfigs();
    } else {
      const resp = await fetch('/api/tv/control');
      const data = await resp.json();
      configs = data.configs || [];
    }
    tvConfigsCache = configs;

    if (!configs.length) {
      grid.innerHTML = '<p style="color: var(--text-muted); padding: 20px;">No Smart TVs configured in local reception data.</p>';
      return;
    }

    grid.innerHTML = configs.map(tv => {
      const isLg = tv.tvBrand === 'LG';
      return `
        <div class="tv-card">
          <div class="tv-card-header">
            <div>
              <h3 class="tv-card-title">${tv.stationName}</h3>
              <span class="${isLg ? 'tv-badge-lg' : 'tv-badge-sony'}">${tv.tvBrand} Smart TV</span>
            </div>
            <span style="font-size: 0.75rem; color: ${tv.enabled ? '#10b981' : '#64748b'};">
              ${tv.enabled ? '● Active Test' : '○ Standby'}
            </span>
          </div>

          <div class="tv-specs-grid">
            <div class="tv-spec-item">
              <label class="tv-spec-label">IP Address</label>
              <input type="text" class="tv-spec-input" id="tv-ip-${tv.stationId}" value="${tv.ip || ''}" placeholder="192.168.1.30">
            </div>
            <div class="tv-spec-item">
              <label class="tv-spec-label">MAC Address</label>
              <input type="text" class="tv-spec-input" id="tv-mac-${tv.stationId}" value="${tv.mac || ''}" placeholder="20:3D:BD:99:DE:FA">
            </div>
            <div class="tv-spec-item">
              <label class="tv-spec-label">Console Input</label>
              <input type="text" class="tv-spec-input" id="tv-hdmi-${tv.stationId}" value="${tv.hdmiInput || 'HDMI_1'}" placeholder="HDMI_1">
            </div>
            <div class="tv-spec-item">
              <label class="tv-spec-label">TV Brand</label>
              <select class="tv-spec-select" id="tv-brand-${tv.stationId}">
                <option value="LG" ${isLg ? 'selected' : ''}>LG Smart TV (webOS)</option>
                <option value="SONY" ${!isLg ? 'selected' : ''}>Sony Bravia (REST)</option>
              </select>
            </div>
          </div>

          <div class="tv-save-bar">
            <button type="button" class="tv-btn-save" onclick="saveStationTvSettings('${tv.stationId}')">
              💾 Save IP & MAC Settings
            </button>
          </div>

          <div class="tv-actions-grid">
            <button type="button" class="tv-btn-action tv-btn-wake" onclick="triggerDesktopTvAction('${tv.stationId}', 'wake')">
              🟢 Wake-on-LAN (ON)
            </button>
            <button type="button" class="tv-btn-action tv-btn-hdmi" onclick="triggerDesktopTvAction('${tv.stationId}', 'switchHdmi')">
              🎮 Switch to ${tv.hdmiInput}
            </button>
            <button type="button" class="tv-btn-action tv-btn-warn" onclick="triggerDesktopTvAction('${tv.stationId}', 'warning5Min')">
              ⚠️ Test 5-Min Warning
            </button>
            <button type="button" class="tv-btn-action" onclick="triggerDesktopTvAction('${tv.stationId}', 'screenOff')">
              🕶️ Blackout Screen
            </button>
            <button type="button" class="tv-btn-action" onclick="triggerDesktopTvAction('${tv.stationId}', 'screenOn')">
              ☀️ Screen On
            </button>
            <button type="button" class="tv-btn-action" style="color: #c1ff1c; border-color: rgba(193, 255, 28, 0.35);" onclick="triggerDesktopTvAction('${tv.stationId}', 'showPhoto')">
              🖼️ Standby Poster
            </button>
            <button type="button" class="tv-btn-action" style="color: #a78bfa; border-color: rgba(167, 139, 250, 0.35);" onclick="triggerDesktopTvAction('${tv.stationId}', 'gallery')">
              🎨 Art Gallery
            </button>
            <button type="button" class="tv-btn-action tv-btn-off" onclick="triggerDesktopTvAction('${tv.stationId}', 'turnOff')">
              🔴 Power OFF
            </button>
          </div>

          ${isLg ? `
            <div>
              <label style="font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">
                Custom Toast Banner to TV Screen
              </label>
              <div class="tv-toast-row">
                <input type="text" class="tv-toast-input" id="toast-input-${tv.stationId}" value="🎮 Station 1 (PS5): Hello from Reception!" placeholder="Type custom message...">
                <button type="button" class="btn btn-primary btn-sm" onclick="triggerDesktopTvAction('${tv.stationId}', 'toast', document.getElementById('toast-input-${tv.stationId}').value)">
                  🚀 Send Toast
                </button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  } catch (err) {
    grid.innerHTML = `<p style="color: var(--accent-rose); padding: 20px;">Error loading TV configs: ${err.message}</p>`;
  }
}

// =========================================================
// REMOTE VIDEO BROADCAST FOR STATION PODS (DESKTOP)
// =========================================================
let currentDesktopVideoTitle = 'Tekken 8 — The King of Iron Fist';

function setDesktopVideoPreset(url, title) {
  const input = document.getElementById('desktop-video-url-input');
  if (input) input.value = url;
  currentDesktopVideoTitle = title || 'Lounge Video';
  showNotification(`Selected: ${title}`, 'success');
}
window.setDesktopVideoPreset = setDesktopVideoPreset;

async function playDesktopVideoOnPod() {
  const targetSelect = document.getElementById('desktop-video-target-station');
  const input = document.getElementById('desktop-video-url-input');
  const stationId = targetSelect ? targetSelect.value : 'ALL';
  const url = input ? input.value.trim() : '';

  if (!url) {
    showNotification('Please enter a video URL', 'error');
    return;
  }

  addTvLog('info', `[${stationId}] Broadcasting video to pod(s): "${currentDesktopVideoTitle}"...`);

  try {
    let res;
    if (window.podMediaAPI?.playVideo) {
      res = await window.podMediaAPI.playVideo({ stationId, url, title: currentDesktopVideoTitle, loop: true });
    } else {
      const resp = await fetch('/api/station-display', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PLAY_VIDEO', stationId, url, title: currentDesktopVideoTitle, loop: true })
      });
      res = await resp.json();
    }

    if (res?.success) {
      addTvLog('success', `[${stationId}] 🎬 Video broadcast started on pod(s).`);
      showNotification(`Video started on ${stationId === 'ALL' ? 'all 5 pods' : stationId}!`, 'success');
    } else {
      addTvLog('error', `[${stationId}] ❌ Video broadcast failed`);
      showNotification('Failed starting video', 'error');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Video error: ${err.message}`);
    showNotification(err.message, 'error');
  }
}
window.playDesktopVideoOnPod = playDesktopVideoOnPod;

async function stopDesktopVideoOnPod() {
  const targetSelect = document.getElementById('desktop-video-target-station');
  const stationId = targetSelect ? targetSelect.value : 'ALL';

  addTvLog('info', `[${stationId}] Stopping video broadcast...`);

  try {
    let res;
    if (window.podMediaAPI?.stopVideo) {
      res = await window.podMediaAPI.stopVideo({ stationId });
    } else {
      const resp = await fetch('/api/station-display', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'STOP_VIDEO', stationId })
      });
      res = await resp.json();
    }

    if (res?.success) {
      addTvLog('success', `[${stationId}] ⏹️ Video stopped. Pod returned to countdown timer.`);
      showNotification(`Video stopped on ${stationId === 'ALL' ? 'all pods' : stationId}`, 'success');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Error: ${err.message}`);
  }
}
window.stopDesktopVideoOnPod = stopDesktopVideoOnPod;

// =========================================================
// STATION PODS SIMULATOR & TESTING DECK
// =========================================================
let currentSimulatorStation = 'PS5';
let currentSimulatorMediaTitle = 'Tekken 8 — The King of Iron Fist';

function updateDesktopPodFrame() {
  const frame = document.getElementById('desktop-pod-frame');
  const title = document.getElementById('desktop-pod-preview-title');
  if (!frame) return;

  let url;
  if (currentSimulatorStation === 'diagnostics') {
    url = 'http://127.0.0.1:3000/station/test';
    if (title) title.textContent = 'Live Simulator: Tablet Hardware Diagnostics';
  } else {
    url = `http://127.0.0.1:3000/station/${encodeURIComponent(currentSimulatorStation)}`;
    if (title) title.textContent = `Live Simulator: ${currentSimulatorStation}`;
  }
  frame.src = url;
}

document.querySelectorAll('#desktop-pod-station-selector .chip-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('#desktop-pod-station-selector .chip-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentSimulatorStation = btn.dataset.station;
    updateDesktopPodFrame();
  };
});

const reloadPodBtn = document.getElementById('desktop-reload-pod-frame');
if (reloadPodBtn) {
  reloadPodBtn.onclick = () => {
    const frame = document.getElementById('desktop-pod-frame');
    if (frame) frame.src = frame.src;
  };
}

const popoutPodBtn = document.getElementById('desktop-popout-pod-frame');
if (popoutPodBtn) {
  popoutPodBtn.onclick = () => {
    const frame = document.getElementById('desktop-pod-frame');
    if (frame && frame.src) window.open(frame.src, '_blank');
  };
}

async function triggerDesktopPodAction(testType) {
  const targetSelect = document.getElementById('desktop-action-target');
  const stationId = targetSelect ? targetSelect.value : 'ALL';

  addTvLog('info', `[${stationId}] Triggering remote test: ${testType}...`);
  try {
    const resp = await fetch('http://127.0.0.1:3000/api/station-display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stationId,
        action: 'TRIGGER_TEST',
        testType,
        label: testType === 'LOCATE' ? `📍 LOCATE: ${stationId}` : undefined
      })
    });
    const res = await resp.json();
    if (res?.success) {
      addTvLog('success', `[${stationId}] ⚡ Test [${testType}] sent! Tablet & simulator will react within 2s.`);
      showNotification(`Test [${testType}] sent to ${stationId}!`, 'success');
    } else {
      addTvLog('error', `[${stationId}] ❌ Failed: ${res?.error}`);
      showNotification('Action failed', 'error');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Error: ${err.message}`);
    showNotification(err.message, 'error');
  }
}
window.triggerDesktopPodAction = triggerDesktopPodAction;

function setSimulatorMedia(url, title) {
  const input = document.getElementById('desktop-simulator-media-url');
  if (input) input.value = url;
  currentSimulatorMediaTitle = title;
  showNotification(`Selected: ${title}`, 'success');
}
window.setSimulatorMedia = setSimulatorMedia;

async function playSimulatorMedia() {
  const targetSelect = document.getElementById('desktop-action-target');
  const input = document.getElementById('desktop-simulator-media-url');
  const stationId = targetSelect ? targetSelect.value : 'ALL';
  const url = input ? input.value.trim() : '';

  if (!url) {
    showNotification('Please enter a video or photo URL', 'error');
    return;
  }

  addTvLog('info', `[${stationId}] Broadcasting media: "${currentSimulatorMediaTitle}"...`);
  try {
    const resp = await fetch('http://127.0.0.1:3000/api/station-display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'PLAY_VIDEO',
        stationId,
        url,
        title: currentSimulatorMediaTitle,
        loop: true
      })
    });
    const res = await resp.json();
    if (res?.success) {
      addTvLog('success', `[${stationId}] 🎬 Media broadcast active.`);
      showNotification(`Media playing on ${stationId}!`, 'success');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Error: ${err.message}`);
  }
}
window.playSimulatorMedia = playSimulatorMedia;

async function stopSimulatorMedia() {
  const targetSelect = document.getElementById('desktop-action-target');
  const stationId = targetSelect ? targetSelect.value : 'ALL';

  addTvLog('info', `[${stationId}] Stopping media broadcast...`);
  try {
    const resp = await fetch('http://127.0.0.1:3000/api/station-display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'STOP_VIDEO', stationId })
    });
    const res = await resp.json();
    if (res?.success) {
      addTvLog('success', `[${stationId}] ⏹️ Media stopped. Returned to timer.`);
      showNotification(`Media stopped on ${stationId}!`, 'success');
    }
  } catch (err) {
    addTvLog('error', `[${stationId}] Error: ${err.message}`);
  }
}
window.stopSimulatorMedia = stopSimulatorMedia;


