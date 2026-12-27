delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow, ipcMain, Menu } = require('electron');
// Prevent Chromium GPU compositing frame-buffer flashes when switching/repainting views
app.disableHardwareAcceleration();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('node:url');

const receptionPage = path.join(__dirname, 'app', 'index.html');
const tvPage = path.join(__dirname, 'app', 'tv.html');
const receptionPageUrl = pathToFileURL(receptionPage).href;
const tvPageUrl = pathToFileURL(tvPage).href;

function generateId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}
const DEFAULT_APP_USER_DATA_DIR = app.getPath('userData');
const LEGACY_APP_USER_DATA_DIR = path.join(app.getPath('appData'), 'Udhyana Games Reception');
const PORTABLE_FOLDER_DIR = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
const PORTABLE_MARKER_PATH = path.join(PORTABLE_FOLDER_DIR, 'reception-portable.json');
const IS_PORTABLE_FOLDER = Boolean(process.env.PORTABLE_EXECUTABLE_DIR) || fs.existsSync(PORTABLE_MARKER_PATH);
const RECEPTION_USER_DATA_DIR = IS_PORTABLE_FOLDER
  ? path.join(PORTABLE_FOLDER_DIR, 'ReceptionData')
  : LEGACY_APP_USER_DATA_DIR;
if (path.resolve(LEGACY_APP_USER_DATA_DIR) !== path.resolve(RECEPTION_USER_DATA_DIR)) {
  app.setPath('userData', RECEPTION_USER_DATA_DIR);
}

// Catch any unhandled errors
process.on('uncaughtException', (err) => {
  console.error('[Electron Uncaught Exception]:', err);
});

// Single Instance Lock: Ensure only one reception desk terminal is running at a time
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
function handleReceptionIpc(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame;
    if (frame && frame === event.sender.mainFrame) {
      const fromReception = event.sender === mainWindow?.webContents && frame.url === receptionPageUrl;
      const fromTv = event.sender === tvWindow?.webContents && frame.url === tvPageUrl &&
        channel === 'terminal:load-app-state';
      if (fromReception || fromTv) return handler(event, ...args);
    }
    throw new Error('This window cannot perform the requested reception operation.');
  });
}

function loadConfig() {
  const candidatePaths = [
    path.join(app.getPath('userData'), 'reception-config.json'),
    path.join(LEGACY_APP_USER_DATA_DIR, 'reception-config.json'),
    path.join(DEFAULT_APP_USER_DATA_DIR, 'reception-config.json'),
    path.join(__dirname, '..', 'reception-config.json'),
    path.join(process.resourcesPath || '', 'reception-config.json'),
    path.join(process.cwd(), 'reception-config.json'),
  ];

  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed) return parsed;
      }
    } catch (err) {
      console.warn('[Config] Failed to read candidate config path:', p, err);
    }
  }

  return { loadRemoteUrl: false, offlineFirst: true };
}

function createWindow() {
  const iconPath = path.join(__dirname, 'app', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Udhyana Games — Reception Desk Terminal',
    icon: iconPath,
    backgroundColor: '#08090d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
    show: false,
  });

  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.webContents.on('will-redirect', event => event.preventDefault());
  mainWindow.loadFile(receptionPage);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // Block opening external popups
  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' };
  });

  // Prevent staff opening DevTools in production
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const isDev = process.env.ELECTRON_DEV === 'true' || !app.isPackaged;
    if (!isDev) {
      if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
        event.preventDefault();
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Focus existing window if second instance is launched
app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }
});

// Get installed system printers
handleReceptionIpc('get-printers', async () => {
  if (!mainWindow) return [];
  try {
    return await mainWindow.webContents.getPrintersAsync();
  } catch (err) {
    console.error('Failed to get printers:', err);
    return [];
  }
});

// Thermal receipt printing handler via IPC (with silent direct printing support)
handleReceptionIpc('print-receipt', async (event, options) => {
  if (!mainWindow) return false;
  return new Promise((resolve) => {
    mainWindow.webContents.print(
      {
        silent: options?.silent ?? false,
        printBackground: true,
        deviceName: options?.deviceName || '',
        margins: {
          marginType: 'none',
        },
        pageSize: options?.pageSize || {
          width: 80000, // 80mm thermal roll in microns
          height: options?.height || 120000, // 120mm default slip to prevent wasting paper roll
        },
      },
      (success, errorType) => {
        if (!success) console.error('Print failed:', errorType);
        resolve(success);
      }
    );
  });
});

let tvWindow = null;
handleReceptionIpc('open-tv-screen', async () => {
  if (tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.focus();
    return true;
  }

  tvWindow = new BrowserWindow({
    width: 1920,
    height: 1080,
    minWidth: 1024,
    minHeight: 600,
    title: 'Udhyana Games — Live Station Arena & Entrance Display',
    backgroundColor: '#08090d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });

  tvWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  tvWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  tvWindow.loadFile(tvPage);
  tvWindow.on('closed', () => {
    tvWindow = null;
  });
  return true;
});

// Terminal API Bridge: Communicates with Supabase / Next.js backend
async function callTerminalApi(endpoint, options = {}) {
  const config = loadConfig();
  const baseUrl = config.apiBaseUrl || 'http://localhost:3000';
  const production = baseUrl === 'https://udhyana.com';
  if (production && config.productionEnabled !== true) throw new Error('Production sync pending domain verification');
  const secretPath = path.join(app.getPath('userData'), 'terminal-secret.txt');
  let secret = '';
  try {
    if (fs.existsSync(secretPath)) {
      secret = fs.readFileSync(secretPath, 'utf8').trim();
    }
  } catch (err) {
    console.warn('[Terminal] Failed to read terminal secret:', err.message);
  }
  if (production && !secret) throw new Error('Reception terminal secret is missing');
  const url = `${baseUrl}${endpoint}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      ...options,
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-terminal-secret': secret,
        ...(options.headers || {}),
      },
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      const error = new Error(errorData.error || `HTTP ${res.status}: ${res.statusText}`);
      error.status = res.status;
      throw error;
    }

    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

let pgPool = null;
function getDirectDbPool() {
  if (pgPool) return pgPool;
  try {
    const config = loadConfig();
    if (config.apiBaseUrl === 'https://udhyana.com') return null;
    const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL || config.directDbUrl;
    if (!dbUrl) {
      return null;
    }
    const { Pool } = require('pg');
    pgPool = new Pool({
      connectionString: dbUrl,
      connectionTimeoutMillis: 5000,
    });
    return pgPool;
  } catch (err) {
    console.warn('[Direct DB] pg client initialization error:', err.message);
    return null;
  }
}

// =========================================================
// LOCAL DATABASE & OFFLINE-FIRST ENGINE
// =========================================================
const LEGACY_LOCAL_DB_DIR = path.join(__dirname, '..', 'local_database');
const LOCAL_DB_DIR = app.getPath('userData');
const LEGACY_APP_DATA_DIR = path.join(LEGACY_APP_USER_DATA_DIR, 'udhyana-local-database');
const LEGACY_DATA_DIRS = [
  LEGACY_APP_DATA_DIR,
  DEFAULT_APP_USER_DATA_DIR,
  LEGACY_APP_USER_DATA_DIR,
  LEGACY_LOCAL_DB_DIR,
];
const RECEPTION_DATA_PATH = path.join(LOCAL_DB_DIR, 'reception-data.json');
const LG_KEYS_PATH = path.join(LOCAL_DB_DIR, 'lg_tv_keys.json');

function ensureLocalDbFiles() {
  if (!fs.existsSync(LOCAL_DB_DIR)) fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  for (const fileName of ['reception-config.json', 'terminal-secret.txt']) {
    const destination = path.join(LOCAL_DB_DIR, fileName);
    if (fs.existsSync(destination)) continue;
    const sourcePaths = [
      ...LEGACY_DATA_DIRS.map((legacyDir) => path.join(legacyDir, fileName)),
      ...(fileName === 'reception-config.json'
        ? [path.join(__dirname, '..', fileName), path.join(process.resourcesPath || '', fileName)]
        : []),
    ];
    for (const source of sourcePaths) {
      if (!fs.existsSync(source)) continue;
      try {
        fs.copyFileSync(source, destination);
        break;
      } catch (err) {
        console.warn(`[Local DB] Failed to migrate ${fileName}:`, err.message);
      }
    }
  }
  if (!fs.existsSync(LG_KEYS_PATH)) {
    for (const legacyDir of LEGACY_DATA_DIRS) {
      const legacyKeysPath = path.join(legacyDir, 'lg_tv_keys.json');
      if (fs.existsSync(legacyKeysPath)) {
        try {
          fs.copyFileSync(legacyKeysPath, LG_KEYS_PATH);
          break;
        } catch (err) {
          console.warn('[Local DB] Failed to migrate LG pairing keys:', err.message);
        }
      }
    }
  }
  if (fs.existsSync(RECEPTION_DATA_PATH)) return;

  const migrated = {
    version: 1,
    appState: null,
    terminalState: null,
    offlineQueue: [],
    localMirror: null,
    tvConfigs: [],
    remoteVideoState: {},
  };
  const legacySections = [
    ['terminal_state.json', 'terminalState', (value) => value],
    ['offline_sync_queue.json', 'offlineQueue', (value) => Array.isArray(value) ? value : []],
    ['udhyana_local.json', 'localMirror', (value) => value],
    ['tv_config.json', 'tvConfigs', (value) => Array.isArray(value) ? value : []],
    ['remote_video_state.json', 'remoteVideoState', (value) => value],
  ];

  for (const [fileName, section, normalize] of legacySections) {
    for (const legacyDir of LEGACY_DATA_DIRS) {
      const legacyPath = path.join(legacyDir, fileName);
      if (!fs.existsSync(legacyPath)) continue;
      try {
        migrated[section] = normalize(JSON.parse(fs.readFileSync(legacyPath, 'utf8')));
        break;
      } catch (err) {
        console.warn(`[Local DB] Failed to migrate ${fileName}:`, err.message);
      }
    }
  }

  for (const legacyDir of [LEGACY_APP_USER_DATA_DIR, DEFAULT_APP_USER_DATA_DIR]) {
    const legacyReceptionDataPath = path.join(legacyDir, 'reception-data.json');
    if (!fs.existsSync(legacyReceptionDataPath)) continue;
    try {
      const legacyData = JSON.parse(fs.readFileSync(legacyReceptionDataPath, 'utf8'));
      if (!legacyData || typeof legacyData !== 'object' || Array.isArray(legacyData)) {
        throw new Error('Legacy reception data must be a JSON object.');
      }
      if (!writeReceptionData(legacyData)) {
        throw new Error('Failed to write migrated reception data.');
      }
      return;
    } catch (err) {
      console.warn('[Local DB] Failed to migrate existing reception-data.json:', err.message);
    }
  }

  writeReceptionData(migrated);
}

function readReceptionData() {
  ensureLocalDbFiles();
  try {
    return JSON.parse(fs.readFileSync(RECEPTION_DATA_PATH, 'utf8'));
  } catch (err) {
    console.error('[Local DB] Failed to read reception-data.json:', err);
    throw err;
  }
}

function writeReceptionData(data) {
  const tempPath = `${RECEPTION_DATA_PATH}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tempPath, RECEPTION_DATA_PATH);
    return true;
  } catch (err) {
    console.error('[Local DB] Failed to save reception-data.json:', err);
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch (cleanupError) {
      console.warn('[Local DB] Failed to remove temporary data file:', cleanupError.message);
    }
    return false;
  }
}

function getReceptionSection(section, fallback) {
  const data = readReceptionData();
  return data[section] === undefined || data[section] === null ? fallback : data[section];
}

function setReceptionSection(section, value) {
  const data = readReceptionData();
  data[section] = value;
  return writeReceptionData(data);
}

function readLocalTerminalState() {
  return getReceptionSection('terminalState', null);
}

function writeLocalTerminalState(data) {
  return setReceptionSection('terminalState', data);
}

function appendToOfflineQueue(action) {
  ensureLocalDbFiles();
  try {
    const queue = getReceptionSection('offlineQueue', []);
    const mutationId = action.mutationId || 'off_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const queuedItem = {
      id: mutationId,
      mutationId,
      ...action,
      timestamp: new Date().toISOString()
    };
    const existing = queue.find(item => item.id === mutationId);
    if (existing) return existing;
    queue.push(queuedItem);
    if (!setReceptionSection('offlineQueue', queue)) {
      throw new Error('Queue write failed.');
    }
    console.log(`[Local DB] Enqueued offline action: ${action.type}`);
    return queuedItem;
  } catch (err) {
    console.warn('[Local DB] Error appending to offline queue:', err.message);
    return null;
  }
}

async function awardDirectDbLoyaltyPoints(client, { userId, amount, sessionCount = 0, durationHours = 0, orderId, description }) {
  if (!userId) return null;
  const pts = Math.floor(Math.max(0, Number(amount) || 0) / 10);
  const curUserRes = await client.query('SELECT "lifetimeEarnedXP", "loyaltyPoints" FROM "User" WHERE id = $1', [userId]);
  const currentLifetime = curUserRes.rows[0] ? (curUserRes.rows[0].lifetimeEarnedXP || curUserRes.rows[0].loyaltyPoints || 0) : 0;
  const newLifetime = currentLifetime + pts;

  let newRank = 'Rookie';
  if (newLifetime >= 1000) newRank = 'Elite';
  else if (newLifetime >= 500) newRank = 'Pro';
  else if (newLifetime >= 100) newRank = 'Regular';

  const uRes = await client.query(
    'UPDATE "User" SET "loyaltyPoints" = COALESCE("loyaltyPoints", 0) + $1, "lifetimeEarnedXP" = $2, rank = $3, "sessionsCount" = COALESCE("sessionsCount", 0) + $4, "playtimeHours" = COALESCE("playtimeHours", 0) + $5, "lastActivityAt" = NOW() WHERE id = $6 RETURNING "loyaltyPoints", "lifetimeEarnedXP", rank, "playtimeHours"',
    [pts, newLifetime, newRank, sessionCount, durationHours, userId]
  );

  if (pts > 0) {
    await client.query(
      'INSERT INTO "LoyaltyTransaction" (id, "userId", amount, type, description, "balanceAfter", "orderId", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())',
      [generateId('lt'), userId, pts, 'EARNED_SPEND', `${description} (+${pts} XP)`, uRes.rows[0]?.loyaltyPoints || pts, orderId || null]
    );
  }
  return uRes.rows[0] || null;
}

let offlineQueueFlush;

function flushOfflineQueueIfOnline() {
  if (!offlineQueueFlush) {
    offlineQueueFlush = flushOfflineQueue().finally(() => { offlineQueueFlush = undefined; });
  }
  return offlineQueueFlush;
}

async function flushOfflineQueue() {
  try {
    const pool = getDirectDbPool();
    const queue = getReceptionSection('offlineQueue', []);
    if (queue.length === 0) return;

    console.log(`[Auto-Sync] Flushing ${queue.length} offline actions to Supabase cloud...`);
    const remaining = [];
    for (const item of queue) {
      try {
        const mutationId = item.mutationId || item.id;
        const apiAction = item.type === 'CHECKOUT'
          ? 'CHECKOUT'
          : item.type === 'session_end'
            ? 'END'
            : item.type === 'session_action'
              ? item.payload?.action
              : item.type === 'add_time'
                ? 'EXTEND'
                : item.type === 'settle_postpaid'
                  ? 'SETTLE_POSTPAID'
                  : null;

        if (apiAction) {
          try {
            const payloadToSend = { ...(item.payload || {}) };
            if (apiAction === 'CHECKOUT' && item.payload?.occurredAt) payloadToSend.queuedOffline = true;
            if (['CHECKOUT', 'START_POSTPAID', 'SETTLE_POSTPAID'].includes(apiAction)) {
              payloadToSend.occurredAt ||= item.timestamp;
            }
            if (apiAction === 'EXTEND' && !payloadToSend.addedSeconds && payloadToSend.additionalSeconds) {
              payloadToSend.addedSeconds = payloadToSend.additionalSeconds;
            }
            const apiResult = await callTerminalApi('/api/terminal', {
              method: 'POST',
              body: JSON.stringify({
                action: apiAction,
                ...payloadToSend,
                mutationId,
              }),
            });
            if (apiResult?.success) continue;
            throw new Error(apiResult?.error || `Terminal API rejected ${apiAction}.`);
          } catch (apiError) {
            if (!pool || apiError.status < 500 || apiAction === 'START_POSTPAID' || (apiAction === 'SETTLE_POSTPAID' && item.payload?.sessionRef)) throw apiError;
            console.warn(`[Auto-Sync] API sync failed for ${item.id}; trying direct database:`, apiError.message);
          }
        }

        if (!pool) throw new Error('No terminal API or direct database connection is configured.');

        if (item.type === 'CHECKOUT' || item.type === 'session_start') {
          const { cartItems, totalAmount, paymentMethod = 'cash', sessionData = [], walkInName, userId } = item.payload || {};
          const mutationId = item.mutationId || item.id;
          if (mutationId) {
            const replayed = await pool.query(
              'SELECT id FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
              [String(mutationId)]
            );
            if (replayed.rows.length > 0) continue;
          }
          const orderId = generateId('ord');
          const orderCreated = item.payload?.createdAt ? new Date(item.payload.createdAt) : new Date(item.timestamp || Date.now());
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7)',
              [orderId, mutationId ? String(mutationId) : null, userId || null, Number(totalAmount) || 0, paymentMethod, 'COMPLETED', orderCreated]
            );
            for (const it of (cartItems || [])) {
              await client.query(
                'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
                [generateId('item'), orderId, it.name || 'Order Item', Number(it.price) || 0, it.type || 'session', Number(it.quantity) || 1]
              );
            }
            for (const [sessionIndex, s] of sessionData.entries()) {
              const sessId = generateId('sess');
              const sessStart = s.startTime ? new Date(s.startTime) : orderCreated;
              const durSec = Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600;
              const sessEnd = s.endTime ? new Date(s.endTime) : new Date(sessStart.getTime() + durSec * 1000);

              await client.query(
                'INSERT INTO "GameSession" (id, "clientRef", "consoleId", "guestName", "startTime", "endTime", status, "pausedRemainingSeconds", "userId", "pausedAt") VALUES ($1, $2, $3, $4, $5, $6, $7, $9, $8, $5)',
                [sessId, mutationId ? `${mutationId}:${sessionIndex}` : null, s.consoleId, s.playerName || walkInName || 'Guest', sessStart, sessEnd, 'PAUSED', userId || null, durSec]
              );
            }
            const totalDurationHours = sessionData.length > 0
              ? Math.max(1, Math.round(sessionData.reduce((acc, s) => acc + (Number(s.durationHours) || (Number(s.durationSeconds) ? Number(s.durationSeconds) / 3600 : 1)), 0)))
              : 0;
            await awardDirectDbLoyaltyPoints(client, {
              userId,
              amount: Number(totalAmount) || 0,
              sessionCount: sessionData.length,
              durationHours: totalDurationHours,
              orderId,
              description: 'Offline Sync Checkout',
            });
            await client.query('COMMIT');
          } catch (checkoutErr) {
            await client.query('ROLLBACK');
            throw checkoutErr;
          } finally {
            client.release();
          }
        } else if (item.type === 'session_end') {
          const { consoleId, endedAt } = item.payload || {};
          const checkoutTime = new Date(endedAt || item.timestamp || Date.now());
          await pool.query(
            'UPDATE "GameSession" SET status = $1, "checkedOutAt" = $2 WHERE "consoleId" = $3 AND status IN (\'ACTIVE\', \'PAUSED\')',
            ['COMPLETED', checkoutTime, consoleId]
          );
        } else if (item.type === 'session_action') {
          const { action, consoleId, remainingSeconds } = item.payload || {};
          if (action === 'START_POSTPAID' || (action === 'SETTLE_POSTPAID' && payload.sessionRef)) throw apiErr;

      if (action === 'PAUSE') {
            await pool.query(
              'UPDATE "GameSession" SET status = $1, "pausedRemainingSeconds" = $2 WHERE "consoleId" = $3 AND status = $4',
              ['PAUSED', Number(remainingSeconds) || 60, consoleId, 'ACTIVE']
            );
          } else if (action === 'RESUME') {
            await resumeDirect(pool, item.payload);

          } else if (action === 'TRANSFER') {
            const { fromConsoleId, toConsoleId } = item.payload || {};
            if (fromConsoleId && toConsoleId) {
              const destBusy = await pool.query(
                'SELECT id FROM "GameSession" WHERE "consoleId" = $1 AND status IN ($2, $3) AND (status = $3 OR "endTime" > NOW() OR "billingType" = \'POSTPAID\') LIMIT 1',
                [toConsoleId, 'ACTIVE', 'PAUSED']
              );
              if (destBusy.rows.length === 0) {
                await pool.query(
                  'UPDATE "GameSession" SET "consoleId" = $1 WHERE "consoleId" = $2 AND status IN ($3, $4)',
                  [toConsoleId, fromConsoleId, 'ACTIVE', 'PAUSED']
                );
              }
            }
          }
        } else if (item.type === 'add_time') {
          const { consoleId, addedSeconds, additionalSeconds, mutationId, addedPrice, additionalAmount, paymentMethod = 'cash', playerName } = item.payload || {};
          if (item.mutationId) {
            const replayed = await pool.query(
              'SELECT id FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
              [String(item.mutationId)]
            );
            if (replayed.rows.length > 0) continue;
          }
          const extSec = Number(addedSeconds ?? additionalSeconds) || 0;
          const sessionResult = await pool.query(
            'SELECT id, "userId", status FROM "GameSession" WHERE "consoleId" = $1 AND status IN ($2, $3) LIMIT 1',
            [consoleId, 'ACTIVE', 'PAUSED']
          );
          if (sessionResult.rows.length > 0) {
            const targetSess = sessionResult.rows[0];
            if (targetSess.status === 'PAUSED') {
              await pool.query(
                'UPDATE "GameSession" SET "pausedRemainingSeconds" = COALESCE("pausedRemainingSeconds", 0) + $1 WHERE id = $2',
                [extSec, targetSess.id]
              );
            } else {
              await pool.query(
                'UPDATE "GameSession" SET "endTime" = GREATEST("endTime", NOW()) + make_interval(secs => $1) WHERE id = $2',
                [extSec, targetSess.id]
              );
            }
          }
          const extensionAmount = Number(addedPrice ?? additionalAmount) || 0;
          if (extensionAmount > 0) {
            const orderId = generateId('ord');
            const client = await pool.connect();
            try {
              await client.query('BEGIN');
              await client.query(
                'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
                [
                  orderId,
                  item.mutationId ? String(item.mutationId) : (mutationId ? String(mutationId) : null),
                  sessionResult.rows[0]?.userId || null,
                  extensionAmount,
                  paymentMethod,
                  'COMPLETED'
                ]
              );
              await client.query(
                'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
                [generateId('item'), orderId, `Time Extension (+${Math.round(extSec / 60)}m) - ${consoleId} (${playerName || 'Player'})`, extensionAmount, 'session', 1]
              );
              await awardDirectDbLoyaltyPoints(client, {
                userId: sessionResult.rows[0]?.userId,
                amount: extensionAmount,
                orderId,
                description: 'Offline Sync Extension',
              });
              await client.query('COMMIT');
            } catch (extErr) {
              await client.query('ROLLBACK');
              throw extErr;
            } finally {
              client.release();
            }
          }
        } else if (item.type === 'settle_postpaid') {
          const { sessionId, consoleId, totalAmount, paymentMethod = 'cash', items = [] } = item.payload || {};
          if (item.mutationId) {
            const replayed = await pool.query(
              'SELECT id FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
              [String(item.mutationId)]
            );
            if (replayed.rows.length > 0) continue;
          }
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            const sessionResult = await client.query(
              'SELECT id, "userId" FROM "GameSession" WHERE ($1::text IS NULL OR id = $1) AND ($2::text IS NULL OR "consoleId" = $2) AND status IN ($3, $4) LIMIT 1',
              [sessionId || null, consoleId || null, 'ACTIVE', 'PAUSED']
            );
            if (sessionResult.rows.length === 0) throw new Error('Postpaid session not found.');
            const session = sessionResult.rows[0];
            await client.query(
              'UPDATE "GameSession" SET status = $1, "checkedOutAt" = NOW(), "endTime" = NOW() WHERE id = $2',
              ['COMPLETED', session.id]
            );
            const orderId = 'ord_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
            await client.query(
              'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
              [orderId, item.mutationId ? String(item.mutationId) : null, session.userId || null, Number(totalAmount) || 0, paymentMethod, 'COMPLETED']
            );
            for (const it of items) {
              await client.query(
                'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
                ['item_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5), orderId, it.name || 'Session Charge', Number(it.price) || 0, it.type || 'session', Number(it.quantity) || 1]
              );
            }
            await client.query('COMMIT');
          } catch (settleErr) {
            await client.query('ROLLBACK');
            throw settleErr;
          } finally {
            client.release();
          }
        } else {
          // Keep unhandled item types in queue so they are not silently lost
          remaining.push(item);
        }
      } catch (flushErr) {
        console.warn(`[Auto-Sync] Error flushing item ${item.id}:`, flushErr.message);
        remaining.push(item);
      }
    }
      const originalIds = new Set(queue.map((item) => item.id));
      const newlyQueued = getReceptionSection('offlineQueue', []).filter((item) => !originalIds.has(item.id));
      setReceptionSection('offlineQueue', [...remaining, ...newlyQueued]);
  } catch (err) {
    console.warn('[Auto-Sync] Batch flush error:', err.message);
  }
}

// IPC Handlers for Local Database
handleReceptionIpc('terminal:get-local-db-path', () => LOCAL_DB_DIR);

handleReceptionIpc('terminal:load-local-state', () => {
  const terminalState = readLocalTerminalState() || {};
  const mirror = getReceptionSection('localMirror', {}) || {};
  return {
    ...terminalState,
    consoles: Array.isArray(terminalState.consoles) && (terminalState.success === true || terminalState.consoles.length) ? terminalState.consoles : mirror.consoles || [],
    snacks: Array.isArray(terminalState.snacks) && (terminalState.success === true || terminalState.snacks.length) ? terminalState.snacks : mirror.snacks || [],
    members: mirror.members || mirror.customers || mirror.users || [],
    baseRate: terminalState.baseRate || terminalState.pricing?.baseRate || mirror.pricing?.baseHourlyRate,
    extraControllerRate: terminalState.extraControllerRate ||
      terminalState.pricing?.extraControllerRate ||
      mirror.pricing?.extraControllerRate,
  };
});

handleReceptionIpc('terminal:save-local-state', (event, data) => {
  return writeLocalTerminalState(data);
});

handleReceptionIpc('terminal:load-app-state', () => {
  return getReceptionSection('appState', null);
});

handleReceptionIpc('terminal:save-app-state', (event, appState) => {
  if (!appState || typeof appState !== 'object' || Array.isArray(appState)) {
    throw new Error('Invalid reception app state.');
  }
  const saved = setReceptionSection('appState', appState);
  if (saved) { podSnapshot = appState; refreshScreens(appState); }
  if (saved && tvWindow && !tvWindow.isDestroyed()) {
    tvWindow.webContents.send('tv:state-updated', appState);
  }
  return saved;
});

handleReceptionIpc('terminal:get-config', async () => {
  const config = loadConfig();
  return {
    apiBaseUrl: config.apiBaseUrl || 'http://localhost:3000',
    localDbDir: LOCAL_DB_DIR,
    dataFile: RECEPTION_DATA_PATH,
  };
});

handleReceptionIpc('terminal:search-members', async (event, query) => {
  // 1. Try local or remote API
  try {
    return await callTerminalApi(`/api/terminal?action=members&q=${encodeURIComponent(query || '')}`);
  } catch (apiErr) {
    if (apiErr.status && apiErr.status < 500) return { success: false, error: apiErr.message };
    // 2. Direct Supabase DB Fallback
    try {
      const pool = getDirectDbPool();
      if (!pool) throw apiErr;
      const q = `%${(query || '').trim()}%`;
      const r = await pool.query(
        `SELECT id, username, "fullName", phone, rank, "loyaltyPoints", "playtimeHours", "sessionsCount"
         FROM "User"
         WHERE username ILIKE $1 OR "fullName" ILIKE $1 OR phone ILIKE $1
         ORDER BY "loyaltyPoints" DESC LIMIT 10`,
        [q]
      );
      return { success: true, members: r.rows };
    } catch (dbErr) {
      console.warn('[DB Error]', dbErr.message);
      return { success: false, isOffline: true, error: dbErr.message, members: [] };
    }
  }
});

handleReceptionIpc('terminal:fetch-live', async () => {
  // Check if we should flush offline queue first
  await flushOfflineQueueIfOnline();

  // 1. Try API first
  try {
    const liveData = await callTerminalApi('/api/terminal?action=catalog-and-live');
    if (liveData && liveData.success) {
      writeLocalTerminalState(liveData);
      return {
        ...liveData,
        hasPendingOfflineQueue: getReceptionSection('offlineQueue', []).length > 0,
      };
    }
  } catch (apiErr) {
    // 2. Direct Supabase DB Fallback
    try {
      const pool = getDirectDbPool();
      if (!pool) throw apiErr;
      const [consoles, snacks, activeSessions, bookings, baseRateR, extraRateR] = await Promise.all([
        pool.query(`SELECT c.id, c."hardwareTitle" AS name, c."hardwareSlug" AS type, c."hourlyRate" AS rate,
                           COALESCE(array_agg(g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS games
                    FROM "Console" c
                    LEFT JOIN "ConsoleGames" cg ON c.id = cg."consoleId"
                    LEFT JOIN "Game" g ON cg."gameId" = g.id
                    GROUP BY c.id
                    ORDER BY c.id ASC`),
        pool.query('SELECT id, name, price FROM "Snack" ORDER BY name ASC'),
        pool.query(`SELECT s.id, s."consoleId", s."guestName", s."startTime", s."endTime", s.status, s."pausedAt", s."pausedMs", s."pausedRemainingSeconds", s."billingType", s."extraControllers", s."userId", u.username, u."fullName", u.phone
                    FROM "GameSession" s LEFT JOIN "User" u ON s."userId" = u.id
                    WHERE s.status IN ('ACTIVE', 'PAUSED') ORDER BY s."endTime" ASC`),
        pool.query(`SELECT b.id, b."consoleId", c."hardwareTitle" AS "consoleName", b."startTime", b."endTime", u."fullName", u.username, u.phone
                    FROM "Booking" b JOIN "Console" c ON b."consoleId" = c.id JOIN "User" u ON b."userId" = u.id
                    WHERE b.status = 'CONFIRMED' AND b."startTime" >= CURRENT_DATE ORDER BY b."startTime" ASC`),
        pool.query(`SELECT value FROM "Settings" WHERE key = 'baseHourlyRate' LIMIT 1`),
        pool.query(`SELECT value FROM "Settings" WHERE key = 'extraControllerRate' LIMIT 1`),
      ]);

      const liveResult = {
        success: true,
        baseRate: baseRateR.rows[0]?.value ? parseInt(baseRateR.rows[0].value, 10) : 300,
        extraControllerRate: extraRateR.rows[0]?.value ? parseInt(extraRateR.rows[0].value, 10) : 100,
        consoles: consoles.rows,
        snacks: snacks.rows,
        activeSessions: activeSessions.rows.map(s => ({
          id: s.id,
          consoleId: s.consoleId,
          playerName: s.guestName || s.fullName || s.username || 'Guest',
          phone: s.phone,
          userId: s.userId,
          startTime: s.startTime?.toISOString ? s.startTime.toISOString() : s.startTime,
          endTime: s.endTime?.toISOString ? s.endTime.toISOString() : s.endTime,
          status: s.status,
          pausedAt: s.pausedAt, pausedMs: s.pausedMs,
          pausedRemainingSeconds: s.pausedRemainingSeconds || 0,
          billingType: s.billingType || 'PREPAID',
          extraControllers: s.extraControllers || 0,
        })),
        upcomingBookings: bookings.rows.map(b => ({
          id: b.id,
          consoleId: b.consoleId,
          consoleName: b.consoleName,
          playerName: b.fullName || b.username || 'Reserved Player',
          phone: b.phone,
          startTime: b.startTime?.toISOString ? b.startTime.toISOString() : b.startTime,
          endTime: b.endTime?.toISOString ? b.endTime.toISOString() : b.endTime,
        })),
      };

      writeLocalTerminalState(liveResult);
      return {
        ...liveResult,
        hasPendingOfflineQueue: getReceptionSection('offlineQueue', []).length > 0,
      };
    } catch (dbErr) {
      console.warn('[DB Error] Operating offline with the last saved terminal state.');
      const cached = readLocalTerminalState();
      if (cached) {
        return {
          ...cached,
          isOffline: true,
          fromLocalDb: true,
          hasPendingOfflineQueue: getReceptionSection('offlineQueue', []).length > 0,
        };
      }
      return { success: false, isOffline: true, error: dbErr.message };
    }
  }
});

handleReceptionIpc('terminal:checkout', async (event, orderPayload) => {
  if (!orderPayload?.mutationId) return { success: false, error: 'Missing sale reference.' };
  // Prefer the authorized terminal API for online sales.
  try {
    return await callTerminalApi('/api/terminal', {
      method: 'POST',
      body: JSON.stringify({ ...orderPayload, action: 'CHECKOUT' }),
    });
  } catch (apiErr) {
    // 2. Direct Supabase DB Fallback
    try {
      const pool = getDirectDbPool();
      if (!pool) throw apiErr;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { cartItems, totalAmount, paymentMethod = 'cash', sessionData = [], walkInName, userId: pUserId, mutationId } = orderPayload;
        let userId = pUserId;
        if (!userId && walkInName && walkInName.trim()) {
          const match = await client.query('SELECT id FROM "User" WHERE username ILIKE $1 OR "fullName" ILIKE $1 LIMIT 1', [walkInName.trim()]);
          if (match.rows.length > 0) userId = match.rows[0].id;
        }

        if (mutationId) {
          const replayed = await client.query(
            'SELECT id, "totalAmount", "paymentMethod", "createdAt" FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
            [String(mutationId)]
          );
          if (replayed.rows.length > 0) {
            await client.query('COMMIT');
            return {
              success: true,
              mutationId,
              replayed: true,
              orderId: replayed.rows[0].id,
              totalAmount: replayed.rows[0].totalAmount,
            };
          }
        }

        if (sessionData.length > 0) {
          const consoleIds = sessionData.map((s) => String(s.consoleId));
          const conflictRes = await client.query(
            'SELECT "consoleId" FROM "GameSession" WHERE "consoleId" = ANY($1::text[]) AND status IN ($2, $3) AND (status = $3 OR "endTime" > NOW() OR "billingType" = \'POSTPAID\') LIMIT 1',
            [consoleIds, 'ACTIVE', 'PAUSED']
          );
          if (conflictRes.rows.length > 0) {
            throw new Error(`Station ${conflictRes.rows[0].consoleId} is currently occupied.`);
          }
        }

        const orderId = generateId('ord');
        await client.query(
          'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
          [orderId, mutationId ? String(mutationId) : null, userId || null, totalAmount, paymentMethod, 'COMPLETED']
        );

        for (const it of (cartItems || [])) {
          await client.query(
            'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
            [generateId('item'), orderId, it.name, it.price, it.type || 'session', it.quantity || 1]
          );
        }

        for (const [sessionIndex, s] of sessionData.entries()) {
          const sessId = generateId('sess');
          const durSec = Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600;
          await client.query(
            'INSERT INTO "GameSession" (id, "clientRef", "consoleId", "guestName", "startTime", "endTime", status, "pausedRemainingSeconds", "userId", "pausedAt") VALUES ($1, $2, $3, $4, NOW(), NOW() + make_interval(secs => $5), $6, $5, $7, NOW())',
            [sessId, mutationId ? `${mutationId}:${sessionIndex}` : null, s.consoleId, s.playerName || walkInName || 'Guest', durSec, 'PAUSED', userId || null]
          );
        }

        let updatedProfile = null;
        if (userId) {
          const totalDurationHours = sessionData.length > 0
            ? Math.max(1, Math.round(sessionData.reduce((acc, s) => acc + (Number(s.durationHours) || (Number(s.durationSeconds) ? Number(s.durationSeconds) / 3600 : 1)), 0)))
            : 0;
          updatedProfile = await awardDirectDbLoyaltyPoints(client, {
            userId,
            amount: totalAmount,
            sessionCount: sessionData.length,
            durationHours: totalDurationHours,
            orderId,
            description: 'Desk Terminal Checkout',
          });
        }

        await client.query('COMMIT');
        return { success: true, orderId, totalAmount, updatedProfile };
      } catch (dbErr) {
        await client.query('ROLLBACK');
        throw dbErr;
      } finally {
        client.release();
      }
    } catch {
      console.warn('[DB Checkout Offline] Appending to the local reception queue...');
      const orderId = 'off_ord_' + Date.now();
      const queued = appendToOfflineQueue({
        type: 'CHECKOUT',
        mutationId: orderPayload.mutationId || orderId,
        payload: orderPayload
      });
      if (!queued) return { success: false, error: 'Could not save the sale to ReceptionData. Check disk access before retrying.' };
      return { success: true, isOffline: true, queuedInLocalDb: true, orderId: queued.id, totalAmount: orderPayload.totalAmount };
    }
  }
});

handleReceptionIpc('terminal:issue-pod-code', (_event, stationId) => callTerminalApi('/api/pod-enrollment', {
  method: 'POST',
  body: JSON.stringify({ action: 'issue', stationId }),
}));

handleReceptionIpc('terminal:booking-action', (_event, payload) => callTerminalApi('/api/terminal', {
  method: 'POST',
  body: JSON.stringify({ ...payload, action: 'BOOKING' }),
}));

async function resumeDirect(pool, payload) {
  const at = payload.occurredAt ? new Date(payload.occurredAt) : new Date();
  const result = await pool.query(`
    UPDATE "GameSession" SET
      status = 'ACTIVE',
      "startTime" = CASE WHEN "pausedAt" = "startTime" AND "pausedMs" = 0 THEN $1 ELSE "startTime" END,
      "endTime" = $1::timestamp + make_interval(secs => COALESCE(NULLIF("pausedRemainingSeconds",0),60)),
      "pausedAt" = NULL, "pausedRemainingSeconds" = 0
    WHERE "consoleId" = $2 AND status = 'PAUSED'
      AND ($3::text IS NULL OR id = $3)
      AND ($3::text IS NOT NULL OR $4::text IS NULL OR "clientRef" = $4)
    RETURNING id`, [at, payload.consoleId, payload.sessionId || null, payload.sessionRef || null]);
  return result.rowCount > 0;
}

handleReceptionIpc('terminal:session-action', async (event, { action, payload }) => {
  if (['WAITLIST_ADD','WAITLIST_CANCEL','WAITLIST_START','TAB_ITEMS','TAB_SETTLE'].includes(action)) {
    return callTerminalApi('/api/terminal',{method:'POST',body:JSON.stringify({...payload,action})});
  }
  // 1. Try API first
  try {
    return await callTerminalApi('/api/terminal', {
      method: 'POST',
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (apiErr) {
    if (apiErr.status && apiErr.status < 500) return { success: false, error: apiErr.message };
    try {
      const pool = getDirectDbPool();
      if (!pool) throw apiErr;

      if (action === 'PAUSE') {
        const { consoleId, remainingSeconds } = payload;
        await pool.query('UPDATE "GameSession" SET status = $1, "pausedRemainingSeconds" = $2 WHERE "consoleId" = $3 AND status = $4', ['PAUSED', remainingSeconds || 60, consoleId, 'ACTIVE']);
        return { success: true };
      } else if (action === 'RESUME') {
        const started = await resumeDirect(pool, payload);
        return started ? { success: true } : { success: false, error: 'Session changed. Refresh the station.' };

      } else if (action === 'END') {
        const { consoleId } = payload;
        await pool.query('UPDATE "GameSession" SET status = $1, "checkedOutAt" = NOW() WHERE "consoleId" = $2 AND status IN ($3, $4)', ['COMPLETED', consoleId, 'ACTIVE', 'PAUSED']);
        return { success: true };
      } else if (action === 'EXTEND') {
        const { consoleId, addedSeconds, addedPrice, paymentMethod = 'cash', playerName, mutationId } = payload;
        if (mutationId) {
          const replayedOrder = await pool.query(
            'SELECT id FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
            [String(mutationId)]
          );
          if (replayedOrder.rows.length > 0) return { success: true, replayed: true };
        }
        const sessionResult = await pool.query(
          'SELECT id, "userId", "endTime", status, "pausedRemainingSeconds" FROM "GameSession" WHERE "consoleId" = $1 AND status IN ($2, $3) LIMIT 1',
          [consoleId, 'ACTIVE', 'PAUSED']
        );
        if (sessionResult.rows.length === 0) throw new Error('Active session not found to extend.');

        const session = sessionResult.rows[0];
        const seconds = Math.max(1, Number(addedSeconds) || 3600);
        if (session.status === 'PAUSED') {
          await pool.query(
            'UPDATE "GameSession" SET "pausedRemainingSeconds" = COALESCE("pausedRemainingSeconds", 0) + $1 WHERE id = $2',
            [seconds, session.id]
          );
        } else {
          await pool.query(
            'UPDATE "GameSession" SET "endTime" = GREATEST("endTime", NOW()) + make_interval(secs => $1) WHERE id = $2',
            [seconds, session.id]
          );
        }

        if (Number(addedPrice) > 0) {
          const orderId = generateId('ord');
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
              [orderId, mutationId ? String(mutationId) : null, session.userId || null, Number(addedPrice), paymentMethod, 'COMPLETED']
            );
            await client.query(
              'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
              [generateId('item'), orderId, `Time Extension (+${Math.round(seconds / 60)}m) - ${consoleId} (${playerName || 'Player'})`, Number(addedPrice), 'session', 1]
            );
            await awardDirectDbLoyaltyPoints(client, {
              userId: session.userId,
              amount: Number(addedPrice),
              orderId,
              description: 'Terminal Extension',
            });
            await client.query('COMMIT');
          } catch (extErr) {
            await client.query('ROLLBACK');
            throw extErr;
          } finally {
            client.release();
          }
        }
        return { success: true };
      } else if (action === 'TRANSFER') {
        const { fromConsoleId, toConsoleId } = payload;
        if (!fromConsoleId || !toConsoleId) throw new Error('Source and destination consoleIds are required.');
        const destOccupied = await pool.query(
          'SELECT id FROM "GameSession" WHERE "consoleId" = $1 AND status IN ($2, $3) AND (status = $3 OR "endTime" > NOW() OR "billingType" = \'POSTPAID\') LIMIT 1',
          [toConsoleId, 'ACTIVE', 'PAUSED']
        );
        if (destOccupied.rows.length > 0) throw new Error('Destination station is already occupied.');
        const transferRes = await pool.query(
          'UPDATE "GameSession" SET "consoleId" = $1 WHERE "consoleId" = $2 AND status IN ($3, $4) RETURNING id',
          [toConsoleId, fromConsoleId, 'ACTIVE', 'PAUSED']
        );
        if (transferRes.rows.length === 0) throw new Error('Active session not found to transfer.');
        return { success: true, sessionId: transferRes.rows[0].id };
      } else if (action === 'START_POSTPAID') {
        const { consoleId, guestName, userId, extraControllers } = payload;
        const occupied = await pool.query(
          'SELECT id FROM "GameSession" WHERE "consoleId" = $1 AND status IN ($2, $3) AND (status = $3 OR "endTime" > NOW() OR "billingType" = \'POSTPAID\') LIMIT 1',
          [consoleId, 'ACTIVE', 'PAUSED']
        );
        if (occupied.rows.length > 0) throw new Error(`Station ${consoleId} is currently occupied.`);
        const sId = generateId('sess');
        await pool.query(
          'INSERT INTO "GameSession" (id, "consoleId", "guestName", "startTime", "endTime", status, "pausedRemainingSeconds", "billingType", "extraControllers", "userId", "pausedAt", "clientRef") VALUES ($1, $2, $3, NOW(), NOW() + interval \'24 hours\', \'PAUSED\', 86400, \'POSTPAID\', $4, $5, NOW(), $6)',
          [sId, consoleId, guestName || 'Guest', Number(extraControllers) || 0, userId || null, payload.mutationId || null]
        );
        return { success: true, sessionId: sId };
      } else if (action === 'SETTLE_POSTPAID') {
        const { sessionId, consoleId, totalAmount, paymentMethod = 'cash', items = [], mutationId } = payload;
        if (mutationId) {
          const replayedOrder = await pool.query(
            'SELECT id, "totalAmount" FROM "Order" WHERE "clientRef" = $1 LIMIT 1',
            [String(mutationId)]
          );
          if (replayedOrder.rows.length > 0) {
            return { success: true, replayed: true, orderId: replayedOrder.rows[0].id };
          }
        }

        const sessionResult = await pool.query(
          'SELECT id, "userId", "consoleId" FROM "GameSession" WHERE ($1::text IS NULL OR id = $1) AND ($2::text IS NULL OR "consoleId" = $2) AND status IN ($3, $4) LIMIT 1',
          [sessionId || null, consoleId || null, 'ACTIVE', 'PAUSED']
        );
        if (sessionResult.rows.length === 0) throw new Error('Postpaid session not found.');

        const session = sessionResult.rows[0];
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            'UPDATE "GameSession" SET status = $1, "checkedOutAt" = NOW(), "endTime" = NOW() WHERE id = $2',
            ['COMPLETED', session.id]
          );
          const orderId = generateId('ord');
          await client.query(
            'INSERT INTO "Order" (id, "clientRef", "userId", "totalAmount", "paymentMethod", status, "createdAt") VALUES ($1, $2, $3, $4, $5, $6, NOW())',
            [orderId, mutationId ? String(mutationId) : null, session.userId || null, Number(totalAmount) || 0, paymentMethod, 'COMPLETED']
          );
          for (const item of items) {
            await client.query(
              'INSERT INTO "OrderItem" (id, "orderId", name, price, type, quantity) VALUES ($1, $2, $3, $4, $5, $6)',
              [generateId('item'), orderId, item.name || 'Session Charge', Number(item.price) || 0, item.type || 'session', Number(item.quantity) || 1]
            );
          }
          await client.query('COMMIT');
          return { success: true, orderId };
        } catch (dbErr) {
          await client.query('ROLLBACK');
          throw dbErr;
        } finally {
          client.release();
        }
      }
      return { success: true };
    } catch {
      console.warn('[Session Action Offline] Queued in the local reception data file.');
      const queued = appendToOfflineQueue({
        type: action === 'END' ? 'session_end' : action === 'EXTEND' ? 'add_time' : action === 'SETTLE_POSTPAID' ? 'settle_postpaid' : 'session_action',
        mutationId: payload.mutationId,
        payload: action === 'END'
          ? { consoleId: payload.consoleId, endedAt: new Date().toISOString() }
          : action === 'EXTEND'
            ? { consoleId: payload.consoleId, additionalSeconds: payload.addedSeconds, ...payload }
            : action === 'SETTLE_POSTPAID'
              ? payload
              : { ...payload, action }
      });
      return queued
        ? { success: true, isOffline: true, queuedInLocalDb: true }
        : { success: false, error: 'Could not save the operation to ReceptionData.' };
    }
  }
});

// =========================================================
// SMART TV CONTROLLER (OFFLINE LAN / WI-FI)
// =========================================================
function getLocalTvConfigs() {
  ensureLocalDbFiles();
  try {
    return getReceptionSection('tvConfigs', []);
  } catch (err) {
    console.warn('[TV Controller] Failed to read local TV configuration:', err.message);
  }
  return [];
}

function wakeTvDevice(mac) {
  return new Promise((resolve) => {
    if (!mac || !mac.trim()) return resolve({ success: false, message: 'Missing MAC address.' });
    try {
      const wol = require('wake_on_lan');
      wol.wake(mac.trim(), (err) => {
        if (err) resolve({ success: false, message: `WoL failed: ${err.message}` });
        else resolve({ success: true, message: `Wake-on-LAN magic packet sent to ${mac}` });
      });
    } catch (e) {
      resolve({ success: false, message: `WoL error: ${e.message}` });
    }
  });
}

function sendLocalLgCommand(ip, uri, payload = {}, timeoutMs = 7000) {
  return new Promise((resolve) => {
    try {
      const LGTV = require('lgtv2');
      let finished = false;
      let pairingPrompted = false;

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          try { lgtv.disconnect(); } catch {}
          resolve({
            success: false,
            message: pairingPrompted
              ? `Pairing prompt sent to LG TV (${ip}). Timed out waiting for [Accept].`
              : `Connection timed out after ${timeoutMs / 1000}s. Ensure TV is ON and on same Wi-Fi (${ip}).`
          });
        }
      }, timeoutMs);

      const lgtv = LGTV({
        host: ip,
        timeout: timeoutMs,
        reconnect: false,
        keyFile: path.join(LOCAL_DB_DIR, 'tv-pairing', ip + '.key')
      });

      lgtv.on('error', (err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          try { lgtv.disconnect(); } catch {}
          resolve({ success: false, message: `LG TV error: ${err?.message || err}` });
        }
      });

      lgtv.on('prompt', () => {
        pairingPrompted = true;
      });

      lgtv.on('connect', () => {
        lgtv.request(uri, payload, (err, res) => {
          if (!finished) {
            finished = true;
            clearTimeout(timer);
            try { lgtv.disconnect(); } catch {}
            if (err) {
              resolve({ success: false, message: `Command failed: ${err?.message || err}` });
            } else {
              resolve({ success: true, message: `Command [${uri.replace('ssap://', '')}] executed!`, data: res });
            }
          }
        });
      });
    } catch (e) {
      resolve({ success: false, message: `LGTV error: ${e.message}` });
    }
  });
}

const { safeStorage } = require('electron');
const { configure, localAddress, sonyControl } = require('./tv-network');
function prepareTv(input, configs) {
  const stations = getReceptionSection('appState', {})?.consoles || readLocalTerminalState()?.consoles || [];
  return configure(input, configs, stations, key => safeStorage.encryptString(key).toString('base64'));
}
function sonyKey(tv) {
  return tv.protectedKey ? safeStorage.decryptString(Buffer.from(tv.protectedKey, 'base64')) : tv.psk;
}
const publicScreens = () => getLocalTvConfigs().map(tv => ({
  stationId:tv.stationId, stationName:tv.stationName, ip:tv.ip, mac:tv.mac,
  tvBrand:tv.tvBrand, enabled:tv.enabled, hdmiInput:tv.hdmiInput
}));
handleReceptionIpc('tv:get-configs', publicScreens);
handleReceptionIpc('tv:test-station', async (_event, input) => {
  try {
    const tv = prepareTv(input, getLocalTvConfigs());
    if (tv.tvBrand === 'SONY') return await sonyControl(tv, 'test', sonyKey(tv));
    return await sendLocalLgCommand(tv.ip, 'ssap://audio/getVolume', {}, 35000);
  } catch (error) { return { success:false, message:error.message }; }
});
function storeTv(input) {
  try {
    const all = getLocalTvConfigs();
    const tv = prepareTv(input, all);
    const updated = all.filter(t => t.stationId !== tv.stationId).concat(tv);
    if (!setReceptionSection('tvConfigs',updated)) throw Error('Unable to save TV settings.');
    return {success:true};
  } catch (error) { return {success:false,message:error.message}; }
}
handleReceptionIpc('tv:save-station', (_event,input) => storeTv(input));
function unlinkTv(id) {
  const updated = getLocalTvConfigs().filter(t => t.stationId !== id);
  return {success:!!setReceptionSection('tvConfigs',updated)};
}
handleReceptionIpc('tv:remove-station', (_event,id) => unlinkTv(id));

let lastTvContact = 0;
let exchanging = false;
const receipts = new Map();
const tvEvents = new Map();
handleReceptionIpc('tv:status', () => ({
  online:Date.now()-lastTvContact<24000,
  events:Array.from(tvEvents.values())
}));
async function executeTvJob(job) {
  const {id,stationId,action,expectedIp} = job;
  const current=getLocalTvConfigs().find(tv=>tv.stationId===stationId);
  let result;
  try {
    if ((current?.ip || '')!==expectedIp) throw Error('Mapping changed');
    if (action==='configure') {
      if (job.config?.tvBrand!=='LG' || current?.tvBrand==='SONY') throw Error('Local pairing required');
      result=storeTv({...job.config,stationId,editing:!!current});
    } else if (action==='remove') result=unlinkTv(stationId);
    else if (current && ['test','wake','switchHdmi','screenOff','screenOn','warning5Min','gallery','showPhoto','toast','turnOff'].includes(action)) {
      result=await controlStationTv({stationId,action,message:action==='toast'?job.message:undefined});
    }
  } catch(error) { console.warn('TV action failed',stationId,error.message); }
  const success=!!result?.success;
  const message=success ? (action==='configure'?'Settings saved':action==='remove'?'TV unlinked':action==='test'?'TV connected':'Command accepted by TV') :
    (action==='configure'?'Check station, IP and duplicate assignments.':'Check TV power, Wi-Fi and pairing at reception.');
  receipts.set(id,{id,success,message});
  tvEvents.set(stationId,{id,stationId,action,success,message});
}
async function syncScreens() {
  if (exchanging) return;
  exchanging=true;
  try {
    const results=Array.from(receipts.values());
    const response=await callTerminalApi('/api/tv/control',{method:'POST',body:JSON.stringify({action:'sync',configs:publicScreens(),results})});
    if (!response.success || !Array.isArray(response.jobs)) return;
    lastTvContact=Date.now();
    for (const r of results) receipts.delete(r.id);
    for (const job of response.jobs) void executeTvJob(job);
  } catch { /* Local controls remain available without the server. */ }
  finally { exchanging=false; }
}

async function controlStationTv({ stationId, action, message, hdmiPort }) {
  const tv = getLocalTvConfigs().find(c => c.stationId === stationId);
  if (!tv || !localAddress(tv.ip)) return {success:false,message:'Check the TV network address.'};
  if (tv.tvBrand === 'SONY') return sonyControl(tv, action, sonyKey(tv));
  if (action === 'test') return sendLocalLgCommand(tv.ip, 'ssap://audio/getVolume', {}, 35000);
  if (action === 'wake') {
    return await wakeTvDevice(tv.mac);
  }
  if (action === 'toast') {
    const msg = message || `🎮 Station ${tv.stationName}: Lounge Alert`;
    return await sendLocalLgCommand(tv.ip, 'ssap://system.notifications/createToast', { message: msg });
  }
  if (action === 'warning5Min') {
    const msg = message || `⚠️ 5 Minutes remaining on ${tv.stationName}! Please extend at reception.`;
    return await sendLocalLgCommand(tv.ip, 'ssap://system.notifications/createToast', { message: msg });
  }
  if (action === 'turnOff') {
    return await sendLocalLgCommand(tv.ip, 'ssap://system/turnOff');
  }
  if (action === 'screenOff') {
    const res1 = await sendLocalLgCommand(tv.ip, 'ssap://com.webos.service.tvpower/power/turnOffScreen', {
      standbyMode: 'active'
    });
    if (res1.success) return res1;
    return await sendLocalLgCommand(tv.ip, 'ssap://settings/setSystemSettings', {
      category: 'picture',
      settings: { energySaving: 'screen_off', energySavingModified: 'true' }
    });
  }
  if (action === 'screenOn') {
    const res1 = await sendLocalLgCommand(tv.ip, 'ssap://com.webos.service.tvpower/power/turnOnScreen', {});
    if (res1.success) return res1;
    return await sendLocalLgCommand(tv.ip, 'ssap://settings/setSystemSettings', {
      category: 'picture',
      settings: { energySaving: 'off', energySavingModified: 'true' }
    });
  }
  if (action === 'switchHdmi') {
    const port = (hdmiPort || tv.hdmiInput || '1').replace(/[^0-9]/g, '') || '1';
    return await sendLocalLgCommand(tv.ip, 'ssap://com.webos.applicationManager/launch', {
      id: `com.webos.app.hdmi${port}`
    });
  }
  if (action === 'showPhoto') {
    const url = message || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=1920';
    return await sendLocalLgCommand(tv.ip, 'ssap://system.launcher/open', { target: url });
  }
  if (action === 'gallery') {
    const res = await sendLocalLgCommand(tv.ip, 'ssap://com.webos.applicationManager/launch', { id: 'com.webos.app.igallery' });
    if (res.success) return res;
    return await sendLocalLgCommand(tv.ip, 'ssap://com.webos.applicationManager/launch', { id: 'com.webos.app.photovideo' });
  }
  return { success: false, message: `Action "${action}" unknown.` };
}
handleReceptionIpc('tv:control', (_event, payload) => controlStationTv(payload));
const applyScreen = require('./screen-mode').createScreenController(
  (stationId, action) => controlStationTv({ stationId, action })
);
function refreshScreens(snapshot) {
  if (!snapshot?.activeSessions || !snapshot?.consoles?.length) return;
  for (const tv of getLocalTvConfigs()) {
    if (snapshot.consoles.some(c => c.id === tv.stationId)) {
      void applyScreen(tv, snapshot.activeSessions[tv.stationId]);
    }
  }
}

// The portable LAN service uses its own credentials, never the cloud terminal secret.
let podService;
let podSnapshot;
function startPodService(){
  if(!IS_PORTABLE_FOLDER)return;
  const cert=path.join(RECEPTION_USER_DATA_DIR,'Pods','server.crt');
  if(!fs.existsSync(cert))return;
  podSnapshot=getReceptionSection('appState',null);
  podService=require('./pod-host').start(PORTABLE_FOLDER_DIR,()=>podSnapshot)
    .catch(error=>({error:error.message}));
}
handleReceptionIpc('pods:manage',async (_event, action, arg)=>{
  const service=await podService;
  if(!service||service.error)throw Error(service?.error||'Use the portable Reception folder with its pod certificate.');
  if(action==='folder')await require('electron').shell.openPath(path.join(PORTABLE_FOLDER_DIR,'Promotions'));
  return service.manage(action,arg);
});

// App Lifecycle
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  ensureLocalDbFiles();
  startPodService();
  void syncScreens();
  setInterval(syncScreens,4000).unref();
  setInterval(() => refreshScreens(podSnapshot), 5000).unref();
  createWindow();

  // Periodically check and flush offline queue every 30 seconds
  setInterval(flushOfflineQueueIfOnline, 30000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

