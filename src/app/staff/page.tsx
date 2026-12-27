'use client';
import StationScreens from '@/components/StationScreens';

import { inSetup } from '@/lib/sessionSetup';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import styles from './staff.module.css';

// Types
interface ConsoleItem {
  id: string;
  name: string;
  type: string;
  rate?: number;
  games?: string[];
}

interface ActiveSession {
  id: string;
  consoleId: string;
  playerName: string;
  phone?: string | null;
  userId?: string | null;
  startTime: string;
  endTime: string;
  status: string; // ACTIVE, PAUSED, COMPLETED
  pausedAt?: string | null;
  pausedMs?: number;
  pausedRemainingSeconds?: number;
  billingType: string; // PREPAID, POSTPAID
  extraControllers?: number;
}

interface CompletedSession {
  id: string;
  consoleId: string;
  consoleName: string;
  playerName: string;
  billingType: string;
  startTime: string;
  endTime: string;
  checkedOutAt: string;
}

interface RecentOrder {
  id: string;
  totalAmount: number;
  paymentMethod: string;
  createdAt: string;
  customerName: string;
  items: Array<{ name: string; price: number; quantity: number }>;
}

export default function MobileStaffPortal() {
  // Navigation
  const [activeTab, setActiveTab] = useState<'timers' | 'start' | 'history' | 'settings'>('timers');
  const [filterState, setFilterState] = useState<'all' | 'active' | 'available'>('all');

  // Connection & Auth
  const [serverUrl, setServerUrl] = useState<string>('');
  const [staffPin, setStaffPin] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [connectionMsg, setConnectionMsg] = useState<string>('');

  // Hardware & Rates
  const [consoles, setConsoles] = useState<ConsoleItem[]>([]);
  const [baseRate, setBaseRate] = useState<number>(300);
  const [extraControllerRate, setExtraControllerRate] = useState<number>(100);

  // Live Data
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);
  const [historySessions, setHistorySessions] = useState<CompletedSession[]>([]);
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [todayRevenue, setTodayRevenue] = useState<number>(0);
  const [todayCompletedCount, setTodayCompletedCount] = useState<number>(0);

  // History sub-view
  const [historyView, setHistoryView] = useState<'sessions' | 'orders'>('sessions');

  // Entry Point Form State
  const [entryMode, setEntryMode] = useState<'prepaid' | 'postpaid'>('prepaid');
  const [selectedConsoleId, setSelectedConsoleId] = useState<string>('');
  const [playerName, setPlayerName] = useState<string>('');
  const [prepaidDurationMins, setPrepaidDurationMins] = useState<number>(60);
  const [customMinsInput, setCustomMinsInput] = useState<string>('');
  const [extraControllers, setExtraControllers] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card'>('cash');
  const [isSubmittingStart, setIsSubmittingStart] = useState<boolean>(false);

  // Modals
  const [customTimeModalSession, setCustomTimeModalSession] = useState<ActiveSession | null>(null);
  const [customAddMins, setCustomAddMins] = useState<string>('15');

  // Preferences
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [vibrationEnabled, setVibrationEnabled] = useState<boolean>(true);

  // Audio & Vibration refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const notifiedExpiredRef = useRef<Set<string>>(new Set());

  const [settingsReady, setSettingsReady] = useState(false);

  // Initialize stored settings on mount
  useEffect(() => {
    const restore = setTimeout(() => {
      try {
        const storedUrl = localStorage.getItem('udhyana_server_url') || window.location.origin;
        const storedPin = localStorage.getItem('udhyana_staff_pin') || '';
        const storedSound = localStorage.getItem('udhyana_staff_sound') !== 'false';
        const storedVib = localStorage.getItem('udhyana_staff_vib') !== 'false';

        setServerUrl(storedUrl);
        setStaffPin(storedPin);
        setSoundEnabled(storedSound);
        setVibrationEnabled(storedVib);
      } catch { /* Storage disabled: keep defaults. */ }
      setSettingsReady(true);
    }, 0);
    return () => clearTimeout(restore);
  }, []);

  // Beep Sound Synthesizer (Zero asset dependency)
  const playChime = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioCtx();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
      osc.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.35); // down to A4
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch (e) {
      console.warn('Audio chime error:', e);
    }
  }, [soundEnabled]);

  const triggerVibration = useCallback((pattern: number | number[] = 150) => {
    if (vibrationEnabled && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(pattern);
      } catch {
        // ignore
      }
    }
  }, [vibrationEnabled]);

  // Main Data Fetcher
  const fetchLiveStatus = useCallback(async () => {
    const baseUrl = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    if (!baseUrl) return;

    try {
      const res = await fetch(`${baseUrl}/api/terminal?action=catalog-and-live`, {
        credentials: 'include',
        cache: 'no-store',
      });

      if (!res.ok) {
        setIsOnline(false);
        return;
      }

      const data = await res.json();
      if (data.success) {
        setIsOnline(true);
        setConsoles(data.consoles || []);
        setActiveSessions(data.activeSessions || []);
        if (data.baseRate) setBaseRate(data.baseRate);
        if (data.extraControllerRate) setExtraControllerRate(data.extraControllerRate);
        setLastSyncTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

        // Check for newly expired sessions
        (data.activeSessions || []).forEach((s: ActiveSession) => {
          if (s.billingType === 'PREPAID' && s.status === 'ACTIVE') {
            const rem = Math.floor((new Date(s.endTime).getTime() - Date.now()) / 1000);
            if (rem <= 0 && !notifiedExpiredRef.current.has(s.id)) {
              notifiedExpiredRef.current.add(s.id);
              playChime();
              triggerVibration([200, 100, 200, 100, 300]);
            }
          }
        });
      } else {
        setIsOnline(false);
      }
    } catch {
      setIsOnline(false);
    }
  }, [serverUrl, playChime, triggerVibration]);

  // History Fetcher
  const fetchHistory = useCallback(async () => {
    const baseUrl = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    if (!baseUrl) return;

    try {
      const res = await fetch(`${baseUrl}/api/terminal?action=history`, {
        credentials: 'include',
        cache: 'no-store',
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setHistorySessions(data.completedSessions || []);
          setRecentOrders(data.recentOrders || []);
          setTodayRevenue(data.totalRevenue || 0);
          setTodayCompletedCount(data.completedCount || 0);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch history:', e);
    }
  }, [serverUrl]);

  // Poll loop: every 3 seconds for live timers
  useEffect(() => {
    if (!settingsReady) return;
    const first = setTimeout(fetchLiveStatus, 0);
    const interval = setInterval(fetchLiveStatus, 3000);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, [settingsReady, fetchLiveStatus]);

  // Fetch history when history tab is clicked
  useEffect(() => {
    if (activeTab === 'history') {
      const first = setTimeout(fetchHistory, 0);
      return () => clearTimeout(first);
    }
  }, [activeTab, fetchHistory]);

  // Timer Tick Update: Force re-render every 1 second so timers tick smoothly
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Calculate timer values
  const getPrepaidInfo = (session: ActiveSession) => {
    if (session.status === 'PAUSED' && session.pausedRemainingSeconds != null) {
      const rem = session.pausedRemainingSeconds;
      const m = Math.floor(rem / 60);
      const s = rem % 60;
      return {
        isOvertime: false,
        display: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
        rawSeconds: rem,
      };
    }

    const diff = Math.floor((new Date(session.endTime).getTime() - now) / 1000);
    if (diff <= 0) {
      const over = Math.abs(diff);
      const m = Math.floor(over / 60);
      const s = over % 60;
      return {
        isOvertime: true,
        display: `+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
        rawSeconds: diff,
      };
    } else {
      const h = Math.floor(diff / 3600);
      const m = Math.floor((diff % 3600) / 60);
      const s = diff % 60;
      const formatted = h > 0
        ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
        : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      return {
        isOvertime: false,
        display: formatted,
        rawSeconds: diff,
      };
    }
  };

  const getPostpaidInfo = (session: ActiveSession) => {
    const elapsed = Math.max(0, Math.floor(((session.pausedAt ? Date.parse(session.pausedAt) : now) - (session.pausedMs || 0) - new Date(session.startTime).getTime()) / 1000));
    const h = Math.floor(elapsed / 3600);
    const m = Math.floor((elapsed % 3600) / 60);
    const s = elapsed % 60;
    const formatted = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    // Estimated billing
    const hours = elapsed / 3600;
    const sessionCost = Math.max(baseRate * 0.5, Math.ceil(hours * baseRate));
    const extraCost = (session.extraControllers || 0) * extraControllerRate * hours;
    const estimatedTotal = inSetup(session) ? 0 : Math.round(sessionCost + extraCost);

    return {
      elapsedFormatted: formatted,
      elapsedSeconds: elapsed,
      estimatedTotal,
    };
  };

  // Helper to post API calls
  const sendTerminalAction = async (payload: Record<string, unknown>) => {
    const baseUrl = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
    triggerVibration(50);
    const res = await fetch(`${baseUrl}/api/terminal`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        // Staff authentication is supplied by the NextAuth session cookie.
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!json.success) {
      alert(`Action failed: ${json.error || 'Server error'}`);
    }
    await fetchLiveStatus();
    return json;
  };

  // Station Actions
  const handleAddMinutes = async (session: ActiveSession, minutes: number) => {
    const addedSeconds = minutes * 60;
    const addedPrice = Math.round((minutes / 60) * baseRate);
    await sendTerminalAction({
      action: 'EXTEND',
      sessionId: session.id,
      consoleId: session.consoleId,
      addedSeconds,
      addedPrice,
      playerName: session.playerName,
    });
  };

  const handleTogglePause = async (session: ActiveSession) => {
    if (session.status === 'PAUSED') {
      await sendTerminalAction({
        action: 'RESUME',
        sessionId: session.id,
        consoleId: session.consoleId,
      });
    } else {
      const rem = Math.max(1, Math.floor((new Date(session.endTime).getTime() - Date.now()) / 1000));
      await sendTerminalAction({
        action: 'PAUSE',
        sessionId: session.id,
        consoleId: session.consoleId,
        remainingSeconds: rem,
      });
    }
  };

  const handleEndPrepaidSession = async (session: ActiveSession) => {
    if (!confirm(`End session for ${session.playerName} on ${session.consoleId}?`)) return;
    await sendTerminalAction({
      action: 'END',
      sessionId: session.id,
      consoleId: session.consoleId,
    });
  };

  const handleSettlePostpaid = async (session: ActiveSession) => {
    const { estimatedTotal, elapsedFormatted } = getPostpaidInfo(session);
    if (!confirm(`Checkout ${session.playerName}?\nPlayed: ${elapsedFormatted}\nTotal Due: PKR ${estimatedTotal}`)) return;

    await sendTerminalAction({
      action: 'SETTLE_POSTPAID',
      sessionId: session.id,
      totalAmount: estimatedTotal,
      paymentMethod: 'cash',
      items: [
        {
          name: `Playtime (${elapsedFormatted}) - ${session.consoleId}`,
          price: estimatedTotal,
          quantity: 1,
          type: 'session',
        },
      ],
    });
  };

  // Launch New Session
  const handleLaunchSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsoleId) {
      alert('Please pick an available station.');
      return;
    }

    setIsSubmittingStart(true);
    try {
      const cleanName = playerName.trim() || 'Walk-in Guest';

      if (entryMode === 'prepaid') {
        const durationSec = prepaidDurationMins * 60;
        const totalAmount = Math.round((prepaidDurationMins / 60) * baseRate) + (extraControllers * extraControllerRate * (prepaidDurationMins / 60));

        await sendTerminalAction({
          action: 'CHECKOUT',
          walkInName: cleanName,
          paymentMethod,
          totalAmount,
          cartItems: [
            {
              name: `${selectedConsoleId} - ${prepaidDurationMins}m Session`,
              price: totalAmount,
              quantity: 1,
              type: 'session',
            },
          ],
          sessionData: [
            {
              consoleId: selectedConsoleId,
              durationSeconds: durationSec,
              playerName: cleanName,
              extraControllers,
            },
          ],
        });
      } else {
        // Postpaid Open Timer
        await sendTerminalAction({
          action: 'START_POSTPAID',
          consoleId: selectedConsoleId,
          guestName: cleanName,
          extraControllers,
        });
      }

      // Reset & go to Timers
      setPlayerName('');
      setSelectedConsoleId('');
      setExtraControllers(0);
      setActiveTab('timers');
    } finally {
      setIsSubmittingStart(false);
    }
  };

  // Save Settings
  const handleSaveSettings = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('udhyana_server_url', serverUrl.trim());
      localStorage.setItem('udhyana_staff_pin', staffPin.trim());
      localStorage.setItem('udhyana_staff_sound', String(soundEnabled));
      localStorage.setItem('udhyana_staff_vib', String(vibrationEnabled));
      setConnectionMsg('Settings saved locally!');
      setTimeout(() => setConnectionMsg(''), 3000);
      fetchLiveStatus();
    }
  };

  // Find active session for a given console
  const getSessionForConsole = (consoleId: string) => {
    return activeSessions.find((s) => s.consoleId === consoleId && s.status !== 'COMPLETED');
  };

  // Filtered consoles
  const filteredConsoles = consoles.filter((c) => {
    const session = getSessionForConsole(c.id);
    if (filterState === 'active') return !!session;
    if (filterState === 'available') return !session;
    return true;
  });

  const availableConsoles = consoles.filter((c) => !getSessionForConsole(c.id));

  return (
    <div className={styles.mobileContainer}>
      {/* Top Header */}
      <header className={styles.header}>
        <div className={styles.brandInfo}>
          <div className={styles.brandLogo}>U</div>
          <div className={styles.brandTitles}>
            <h1>UDHYANA <span>STAFF</span></h1>
            <div className={styles.connBadge}>
              <span className={`${styles.dot} ${isOnline ? styles.dotOnline : styles.dotOffline}`} />
              <span>{isOnline ? 'Local Hub Active' : 'Offline / Reconnecting'}</span>
              {lastSyncTime && <span style={{ opacity: 0.6 }}>• {lastSyncTime}</span>}
            </div>
          </div>
        </div>

        <div className={styles.headerActions}>
          <button
            className={styles.iconBtn}
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              localStorage.setItem('udhyana_staff_sound', String(next));
              if (next) playChime();
            }}
            title="Toggle Sound"
          >
            {soundEnabled ? '🔊' : '🔇'}
          </button>
          <button
            className={styles.iconBtn}
            onClick={() => fetchLiveStatus()}
            title="Refresh"
          >
            🔄
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className={styles.mainContent}>
        {/* ========================================================
            TAB 1: LIVE TIMERS
            ======================================================== */}
        {activeTab === 'timers' && (
          <div>
            {/* Filter Pills */}
            <div className={styles.filterBar}>
              <button
                className={`${styles.pillBtn} ${filterState === 'all' ? styles.pillActive : ''}`}
                onClick={() => setFilterState('all')}
              >
                All ({consoles.length})
              </button>
              <button
                className={`${styles.pillBtn} ${filterState === 'active' ? styles.pillActive : ''}`}
                onClick={() => setFilterState('active')}
              >
                Active ({activeSessions.length})
              </button>
              <button
                className={`${styles.pillBtn} ${filterState === 'available' ? styles.pillActive : ''}`}
                onClick={() => setFilterState('available')}
              >
                Available ({availableConsoles.length})
              </button>
            </div>

            {/* Station List */}
            <div className={styles.stationList}>
              {filteredConsoles.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px 10px', color: '#667788' }}>
                  No stations match this filter.
                </div>
              ) : (
                filteredConsoles.map((cons) => {
                  const session = getSessionForConsole(cons.id);
                  const isPrepaid = session?.billingType === 'PREPAID';
                  const isPostpaid = session?.billingType === 'POSTPAID';
                  const isPaused = session?.status === 'PAUSED';
                  const setup = inSetup(session);

                  const prepaidInfo = session && isPrepaid ? getPrepaidInfo(session) : null;
                  const postpaidInfo = session && isPostpaid ? getPostpaidInfo(session) : null;

                  // Card border style
                  let cardTypeClass = styles.cardAvailable;
                  if (session) {
                    if (isPaused) cardTypeClass = styles.cardPaused;
                    else if (prepaidInfo?.isOvertime) cardTypeClass = styles.cardExpired;
                    else if (isPrepaid) cardTypeClass = styles.cardOccupiedPrepaid;
                    else if (isPostpaid) cardTypeClass = styles.cardOccupiedPostpaid;
                  }

                  return (
                    <div key={cons.id} className={`${styles.stationCard} ${cardTypeClass}`}>
                      {/* Card Header */}
                      <div className={styles.cardHeader}>
                        <div className={styles.stationIdentity}>
                          <div className={styles.stationIconBox}>
                            {cons.name.toLowerCase().includes('ps5') ? '🎮' : cons.name.toLowerCase().includes('pc') ? '🖥️' : '🕹️'}
                          </div>
                          <div className={styles.stationTitles}>
                            <h3>{cons.name}</h3>
                            <p>{cons.type || 'Lounge Station'}</p>
                          </div>
                        </div>

                        {/* Status Badge */}
                        {!session ? (
                          <span className={`${styles.statusBadge} ${styles.statusAvailable}`}>Available</span>
                        ) : isPaused ? (
                          <span className={`${styles.statusBadge} ${styles.statusPaused}`}>{setup ? 'Setting up' : 'Paused'}</span>
                        ) : prepaidInfo?.isOvertime ? (
                          <span className={`${styles.statusBadge} ${styles.statusExpired}`}>Time Up!</span>
                        ) : isPrepaid ? (
                          <span className={`${styles.statusBadge} ${styles.statusPrepaid}`}>Fixed Time</span>
                        ) : (
                          <span className={`${styles.statusBadge} ${styles.statusPostpaid}`}>Open Timer</span>
                        )}
                      </div>

                      {/* Timer Display Area */}
                      {session ? (
                        <div className={styles.timerBox}>
                          <div className={styles.timerLabelGroup}>
                            <div className={styles.playerTag}>
                              <span>👤</span> {session.playerName}
                            </div>
                            <div className={styles.billingModeLabel}>
                              {isPrepaid ? 'Prepaid Countdown' : 'Pay As You Play'}
                            </div>
                          </div>

                          <div>
                            {isPrepaid && prepaidInfo && (
                              <div
                                className={`${styles.timeCountdown} ${prepaidInfo.isOvertime ? styles.timeExpiredText : ''}`}
                              >
                                {prepaidInfo.display}
                              </div>
                            )}

                            {isPostpaid && postpaidInfo && (
                              <div>
                                <div className={`${styles.timeCountdown} ${styles.timePostpaidCountup}`}>
                                  {postpaidInfo.elapsedFormatted}
                                </div>
                                <div className={styles.postpaidMoney}>
                                  Bill: PKR {postpaidInfo.estimatedTotal}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <button
                          className={styles.btnStartVacant}
                          onClick={() => {
                            setSelectedConsoleId(cons.id);
                            setActiveTab('start');
                          }}
                        >
                          <span>➕</span> Set up on {cons.name}
                        </button>
                      )}

                      {/* Quick Actions Row */}
                      {session && (
                        <div className={styles.quickActionsRow}>
                          {isPrepaid && (
                            <>
                              <button
                                className={styles.btnTimeAdd}
                                onClick={() => handleAddMinutes(session, 15)}
                              >
                                +15m
                              </button>
                              <button
                                className={styles.btnTimeAdd}
                                onClick={() => handleAddMinutes(session, 30)}
                              >
                                +30m
                              </button>
                              <button
                                className={styles.btnTimeAdd}
                                onClick={() => handleAddMinutes(session, 60)}
                              >
                                +1h
                              </button>
                              <button
                                className={styles.btnTimeAdd}
                                onClick={() => setCustomTimeModalSession(session)}
                              >
                                More...
                              </button>
                            </>
                          )}

                          <button
                            className={styles.btnControl}
                            onClick={() => handleTogglePause(session)}
                          >
                            {setup ? '▶ Start timer' : isPaused ? '▶️ Resume' : '⏸️ Pause'}
                          </button>

                          {setup ? null : isPrepaid ? (
                            <button
                              className={`${styles.btnControl} ${styles.btnEnd}`}
                              onClick={() => handleEndPrepaidSession(session)}
                            >
                              End
                            </button>
                          ) : (
                            <button
                              className={`${styles.btnControl} ${styles.btnEnd}`}
                              onClick={() => handleSettlePostpaid(session)}
                            >
                              Settle
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            TAB 2: START SESSION (ENTRY POINT: TIME OR TIMER)
            ======================================================== */}
        {activeTab === 'start' && (
          <div className={styles.startContainer}>
            {/* Mode Switcher */}
            <div className={styles.modeToggleBox}>
              <button
                type="button"
                className={`${styles.modeBtn} ${entryMode === 'prepaid' ? styles.modeBtnActivePrepaid : ''}`}
                onClick={() => setEntryMode('prepaid')}
              >
                <span>⏱️ FIXED TIME</span>
                <span className={styles.modeBtnSubtitle}>Prepaid Countdown</span>
              </button>
              <button
                type="button"
                className={`${styles.modeBtn} ${entryMode === 'postpaid' ? styles.modeBtnActivePostpaid : ''}`}
                onClick={() => setEntryMode('postpaid')}
              >
                <span>⏳ OPEN TIMER</span>
                <span className={styles.modeBtnSubtitle}>Pay on End (Count-up)</span>
              </button>
            </div>

            {/* Launch Form */}
            <form onSubmit={handleLaunchSession} className={styles.formCard}>
              {/* Select Station */}
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Select Station</label>
                <select
                  className={styles.selectField}
                  value={selectedConsoleId}
                  onChange={(e) => setSelectedConsoleId(e.target.value)}
                  required
                >
                  <option value="">-- Choose Free Station --</option>
                  {availableConsoles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type || 'Lounge'})
                    </option>
                  ))}
                </select>
                {availableConsoles.length === 0 && (
                  <p style={{ color: '#ffaa00', fontSize: '11px', margin: '4px 0 0 0' }}>
                    All stations are currently occupied!
                  </p>
                )}
              </div>

              {/* Player Name */}
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Customer / Gamer Tag</label>
                <input
                  type="text"
                  className={styles.inputField}
                  placeholder="e.g. Alex, Guest, 0300..."
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                />
              </div>

              {/* Prepaid Duration Selector */}
              {entryMode === 'prepaid' ? (
                <>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Select Play Duration</label>
                    <div className={styles.durationGrid}>
                      {[
                        { label: '30 Mins', mins: 30, price: baseRate * 0.5 },
                        { label: '1 Hour', mins: 60, price: baseRate },
                        { label: '2 Hours', mins: 120, price: baseRate * 2 },
                        { label: '3 Hours', mins: 180, price: baseRate * 3 },
                      ].map((item) => (
                        <div
                          key={item.mins}
                          className={`${styles.durTile} ${prepaidDurationMins === item.mins && !customMinsInput ? styles.durTileSelected : ''}`}
                          onClick={() => {
                            setPrepaidDurationMins(item.mins);
                            setCustomMinsInput('');
                          }}
                        >
                          <div className={styles.durTileTime}>{item.label}</div>
                          <div className={styles.durTilePrice}>PKR {item.price}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Or Custom Minutes</label>
                    <input
                      type="number"
                      min="5"
                      step="5"
                      className={styles.inputField}
                      placeholder="e.g. 45, 90 mins"
                      value={customMinsInput}
                      onChange={(e) => {
                        setCustomMinsInput(e.target.value);
                        const val = parseInt(e.target.value, 10);
                        if (!isNaN(val) && val > 0) setPrepaidDurationMins(val);
                      }}
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Payment Method</label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <button
                        type="button"
                        className={`${styles.durTile} ${paymentMethod === 'cash' ? styles.durTileSelected : ''}`}
                        onClick={() => setPaymentMethod('cash')}
                      >
                        💵 Cash
                      </button>
                      <button
                        type="button"
                        className={`${styles.durTile} ${paymentMethod === 'card' ? styles.durTileSelected : ''}`}
                        onClick={() => setPaymentMethod('card')}
                      >
                        💳 Card / QR
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                /* Postpaid Info Banner */
                <div className={styles.infoBanner}>
                  <strong>Pay-On-End Mode Active:</strong>
                  <br />
                  The timer stays at zero until staff press Start timer. The bill calculates based on the standard lounge rate (PKR {baseRate}/hr). You settle when the customer leaves.
                </div>
              )}

              {/* Extra Controllers */}
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Extra Controllers (+PKR {extraControllerRate}/hr)</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                  {[0, 1, 2].map((num) => (
                    <button
                      key={num}
                      type="button"
                      className={`${styles.durTile} ${extraControllers === num ? styles.durTileSelected : ''}`}
                      onClick={() => setExtraControllers(num)}
                    >
                      {num === 0 ? 'Standard (1-2)' : `+${num} Extra`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Submit Launch Button */}
              <button
                type="submit"
                className={`${styles.btnSubmitLaunch} ${entryMode === 'postpaid' ? styles.btnSubmitPostpaid : ''}`}
                disabled={isSubmittingStart || !selectedConsoleId}
              >
                {isSubmittingStart
                  ? 'Assigning...'
                  : entryMode === 'prepaid'
                  ? `🎮 Set up prepaid (${prepaidDurationMins}m)`
                  : '⏱️ Set up open session'}
              </button>
            </form>
          </div>
        )}

        {/* ========================================================
            TAB 3: HISTORY & SHIFT SALES
            ======================================================== */}
        {activeTab === 'history' && (
          <div className={styles.historyContainer}>
            {/* KPI Banner */}
            <div className={styles.kpiCard}>
              <div>
                <div className={styles.kpiTitle}>Today&apos;s Shift Revenue</div>
                <div className={styles.kpiValue}>PKR {todayRevenue.toLocaleString()}</div>
              </div>
              <div className={styles.kpiSessions}>
                <div>{todayCompletedCount} Sessions</div>
                <button
                  onClick={fetchHistory}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#d6ff01',
                    fontSize: '11px',
                    cursor: 'pointer',
                    marginTop: '4px',
                    textDecoration: 'underline',
                  }}
                >
                  Refresh
                </button>
              </div>
            </div>

            {/* Segment Toggle */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                className={`${styles.pillBtn} ${historyView === 'sessions' ? styles.pillActive : ''}`}
                onClick={() => setHistoryView('sessions')}
              >
                Completed Sessions ({historySessions.length})
              </button>
              <button
                className={`${styles.pillBtn} ${historyView === 'orders' ? styles.pillActive : ''}`}
                onClick={() => setHistoryView('orders')}
              >
                Recent Sales ({recentOrders.length})
              </button>
            </div>

            {/* History List */}
            {historyView === 'sessions' ? (
              <div className={styles.historyList}>
                {historySessions.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '30px', color: '#68798c' }}>
                    No completed sessions today yet.
                  </div>
                ) : (
                  historySessions.map((item) => (
                    <div key={item.id} className={styles.historyItem}>
                      <div>
                        <div className={styles.histStation}>{item.consoleName}</div>
                        <div className={styles.histPlayer}>Player: {item.playerName}</div>
                        <div className={styles.histTime}>
                          Checked out: {new Date(item.checkedOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      <span className={item.billingType === 'POSTPAID' ? styles.histBadgePostpaid : styles.histBadgePrepaid}>
                        {item.billingType}
                      </span>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className={styles.historyList}>
                {recentOrders.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '30px', color: '#68798c' }}>
                    No sales recorded today yet.
                  </div>
                ) : (
                  recentOrders.map((ord) => (
                    <div key={ord.id} className={styles.historyItem}>
                      <div>
                        <div className={styles.histStation}>PKR {ord.totalAmount} ({ord.paymentMethod.toUpperCase()})</div>
                        <div className={styles.histPlayer}>{ord.customerName}</div>
                        <div className={styles.histTime}>
                          {new Date(ord.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          {' • '}
                          {ord.items.map((it) => it.name).join(', ')}
                        </div>
                      </div>
                      <span style={{ fontSize: '11px', color: '#2ecc71', fontWeight: 700 }}>
                        PAID
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* ========================================================
            TAB 4: SETTINGS & LOCAL HUB CONNECTION
            ======================================================== */}
        {activeTab === 'settings' && (
          <div className={styles.settingsContainer}>
            <StationScreens stations={consoles} />
            <div className={styles.formCard}>
              <h2 style={{ fontSize: '15px', fontWeight: 800, margin: '0 0 4px 0' }}>
                Reception PC Connection (Offline Hub)
              </h2>
              <p style={{ fontSize: '12px', color: '#8da0b5', margin: 0, lineHeight: 1.4 }}>
                Enter your Reception PC IP address on the lounge Wi-Fi (e.g. http://192.168.1.50:3000).
              </p>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Reception PC Server URL</label>
                <input
                  type="text"
                  className={styles.inputField}
                  placeholder="http://192.168.1.X:3000"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Staff PIN / Terminal Secret</label>
                <input
                  type="password"
                  className={styles.inputField}
                  placeholder="Device PIN"
                  value={staffPin}
                  onChange={(e) => setStaffPin(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  className={styles.btnSubmitLaunch}
                  style={{ flex: 1, padding: '12px' }}
                  onClick={handleSaveSettings}
                >
                  Save Connection
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  style={{ width: '48px', height: '48px' }}
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      setServerUrl(window.location.origin);
                    }
                  }}
                  title="Reset to current host"
                >
                  🏠
                </button>
              </div>

              {connectionMsg && (
                <div style={{ color: '#2ecc71', fontSize: '12px', fontWeight: 700 }}>
                  {connectionMsg}
                </div>
              )}
            </div>

            {/* Notification & Haptics Settings */}
            <div className={styles.formCard}>
              <h2 style={{ fontSize: '15px', fontWeight: 800, margin: '0 0 10px 0' }}>
                Alert Preferences
              </h2>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                <span style={{ fontSize: '13px' }}>Audio Chime on Time Expiry</span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
              </label>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                <span style={{ fontSize: '13px' }}>Haptic Vibration Feedback</span>
                <input
                  type="checkbox"
                  checked={vibrationEnabled}
                  onChange={(e) => setVibrationEnabled(e.target.checked)}
                />
              </label>
            </div>
          </div>
        )}
      </main>

      {/* ========================================================
          CUSTOM TIME ADD MODAL
          ======================================================== */}
      {customTimeModalSession && (
        <div className={styles.modalBackdrop}>
          <div className={styles.modalSheet}>
            <div className={styles.modalHeader}>
              <h2>Extend Time: {customTimeModalSession.consoleId}</h2>
              <button
                className={styles.closeModalBtn}
                onClick={() => setCustomTimeModalSession(null)}
              >
                ✕
              </button>
            </div>

            <p style={{ fontSize: '12px', color: '#8ea0b5', margin: 0 }}>
              Add custom minutes for <strong>{customTimeModalSession.playerName}</strong>.
            </p>

            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Minutes to Add</label>
              <input
                type="number"
                min="5"
                step="5"
                className={styles.inputField}
                value={customAddMins}
                onChange={(e) => setCustomAddMins(e.target.value)}
                placeholder="e.g. 20, 45, 90"
              />
              <div style={{ fontSize: '11px', color: '#d6ff01', marginTop: '4px' }}>
                Cost: PKR {Math.round((parseInt(customAddMins || '0', 10) / 60) * baseRate)}
              </div>
            </div>

            <button
              className={styles.btnSubmitLaunch}
              onClick={async () => {
                const mins = parseInt(customAddMins, 10);
                if (!isNaN(mins) && mins > 0) {
                  await handleAddMinutes(customTimeModalSession, mins);
                  setCustomTimeModalSession(null);
                }
              }}
            >
              Add +{customAddMins} Minutes
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          BOTTOM NAVIGATION BAR
          ======================================================== */}
      <nav className={styles.bottomNav}>
        <button
          className={`${styles.navItem} ${activeTab === 'timers' ? styles.navItemActive : ''}`}
          onClick={() => {
            triggerVibration(40);
            setActiveTab('timers');
          }}
        >
          <span className={styles.navIcon}>⏱️</span>
          <span className={styles.navLabel}>Timers</span>
        </button>

        <button
          className={`${styles.navItem} ${activeTab === 'start' ? styles.navItemActive : ''}`}
          onClick={() => {
            triggerVibration(40);
            setActiveTab('start');
          }}
        >
          <span className={styles.navIcon}>➕</span>
          <span className={styles.navLabel}>Start</span>
        </button>

        <button
          className={`${styles.navItem} ${activeTab === 'history' ? styles.navItemActive : ''}`}
          onClick={() => {
            triggerVibration(40);
            setActiveTab('history');
          }}
        >
          <span className={styles.navIcon}>📜</span>
          <span className={styles.navLabel}>History</span>
        </button>

        <button
          className={`${styles.navItem} ${activeTab === 'settings' ? styles.navItemActive : ''}`}
          onClick={() => {
            triggerVibration(40);
            setActiveTab('settings');
          }}
        >
          <span className={styles.navIcon}>⚙️</span>
          <span className={styles.navLabel}>Settings</span>
        </button>
      </nav>
    </div>
  );
}
