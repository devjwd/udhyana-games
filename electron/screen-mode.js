// Serialize commands per display. A changed target supersedes an in-flight command.
function createScreenController(send) {
  const screens = new Map();
  return async function apply(tv, session, now = Date.now()) {
    if (!tv.ip || !tv.stationId || tv.enabled === false || tv.tvBrand !== 'LG') return;
    const id = tv.stationId;
    const playing = !!session && (session.setup || session.isPaused || session.status === 'PAUSED' ||
      session.billingType === 'POSTPAID' || new Date(session.endTime).getTime() > now);
    const target = [tv.ip, tv.hdmiInput, playing].join(':');
    const state = screens.get(id) || {};
    screens.set(id, state);
    if (state.target !== target) {
      state.target = target;
      state.playing = playing;
      state.retryAt = 0;
    }
    if (state.busy || state.applied === target || now < state.retryAt) return;
    state.busy = true;
    try {
      while (state.applied !== state.target) {
        const requested = state.target;
        const actions = state.playing ? ['screenOn', 'switchHdmi'] : ['screenOff'];
        state.applied = null;
        for (const action of actions) {
          const result = await send(id, action);
          if (requested !== state.target) break;
          if (!result?.success) throw new Error(result?.message || 'TV command failed');
        }
        if (requested === state.target) state.applied = requested;
      }
    } catch (error) {
      state.retryAt = Date.now() + 30000;
      console.warn('Station display update failed', id, error);
    } finally {
      state.busy = false;
    }
  };
}
module.exports = { createScreenController };
