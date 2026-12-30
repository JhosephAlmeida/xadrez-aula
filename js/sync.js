import { normalizeState } from './chess-model.js';

const LOCAL_PREFIX = 'xadrez_aula_room_';

class LocalBroadcastSyncAdapter {
  constructor() {
    this.mode = 'local';
  }

  _key(roomId) {
    return `${LOCAL_PREFIX}${roomId}`;
  }

  _channelName(roomId) {
    return `xadrez_aula_ch_${roomId}`;
  }

  async roomExists(roomId) {
    return Boolean(localStorage.getItem(this._key(roomId)));
  }

  async createRoom(roomId, initialState) {
    const clean = normalizeState(initialState);
    localStorage.setItem(this._key(roomId), JSON.stringify(clean));
    const ch = new BroadcastChannel(this._channelName(roomId));
    ch.postMessage({ type: 'state', payload: clean });
    ch.close();
  }

  async pushState(roomId, state) {
    const clean = normalizeState(state);
    localStorage.setItem(this._key(roomId), JSON.stringify(clean));
    const ch = new BroadcastChannel(this._channelName(roomId));
    ch.postMessage({ type: 'state', payload: clean });
    ch.close();
  }

  async pushLiveStroke(roomId, strokeOrNull) {
    const ch = new BroadcastChannel(this._channelName(roomId));
    ch.postMessage({ type: 'liveStroke', payload: strokeOrNull });
    ch.close();
  }

  subscribe(roomId, role, { onState, onLiveStroke, onPresence }) {
    const key = this._key(roomId);
    const ch = new BroadcastChannel(this._channelName(roomId));
    const otherRole = role === 'host' ? 'guest' : 'host';
    let lastOtherSeen = 0;

    const readCurrent = () => {
      try {
        const raw = localStorage.getItem(key);
        if (raw) onState(normalizeState(JSON.parse(raw)));
      } catch {
        // Ignora erro de JSON inválido
      }
    };

    const emitPresence = () => {
      const online = Date.now() - lastOtherSeen < 5500;
      onPresence?.(online);
    };

    const sendHeartbeat = () => {
      ch.postMessage({ type: 'presence', role, at: Date.now() });
    };

    ch.onmessage = (event) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'state' && data.payload) {
        onState(normalizeState(data.payload));
      } else if (data.type === 'liveStroke') {
        onLiveStroke?.(data.payload || null);
      } else if (data.type === 'presence' && data.role === otherRole) {
        lastOtherSeen = Date.now();
        emitPresence();
      } else if (data.type === 'presence_leave' && data.role === otherRole) {
        lastOtherSeen = 0;
        emitPresence();
      }
    };

    const onStorage = (event) => {
      if (event.key === key && event.newValue) {
        try {
          onState(normalizeState(JSON.parse(event.newValue)));
        } catch {
          // Ignora
        }
      }
    };
    window.addEventListener('storage', onStorage);

    readCurrent();
    sendHeartbeat();
    emitPresence();

    const heartbeatTimer = window.setInterval(() => {
      sendHeartbeat();
      emitPresence();
    }, 2000);

    const onBeforeUnload = () => {
      ch.postMessage({ type: 'presence_leave', role });
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.clearInterval(heartbeatTimer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeunload', onBeforeUnload);
      try {
        ch.postMessage({ type: 'presence_leave', role });
      } catch {
        // Ignora
      }
      ch.close();
    };
  }
}

class FirebaseSyncAdapter {
  constructor(config) {
    this.mode = 'firebase';
    this.config = config;
    this._readyPromise = null;
    this._sdk = null;
    this._db = null;
  }

  async _ensureReady() {
    if (!this._readyPromise) {
      this._readyPromise = (async () => {
        const [{ initializeApp, getApps, getApp }, dbMod] = await Promise.all([
          import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js'),
        ]);
        const appName = `xadrez-aula-${this.config.projectId}`;
        const existing = getApps().find((a) => a.name === appName);
        const app = existing ? getApp(appName) : initializeApp(this.config, appName);
        this._db = dbMod.getDatabase(app);
        this._sdk = dbMod;
      })();
    }
    return this._readyPromise;
  }

  async roomExists(roomId) {
    await this._ensureReady();
    const { ref, get } = this._sdk;
    const snap = await get(ref(this._db, `rooms/${roomId}/state`));
    return snap.exists();
  }

  async createRoom(roomId, initialState) {
    await this._ensureReady();
    const { ref, set } = this._sdk;
    const clean = normalizeState(initialState);
    await set(ref(this._db, `rooms/${roomId}/state`), clean);
  }

  async pushState(roomId, state) {
    await this._ensureReady();
    const { ref, set } = this._sdk;
    const clean = normalizeState(state);
    await set(ref(this._db, `rooms/${roomId}/state`), clean);
  }

  async pushLiveStroke(roomId, strokeOrNull) {
    await this._ensureReady();
    const { ref, set } = this._sdk;
    await set(ref(this._db, `rooms/${roomId}/liveStroke`), strokeOrNull || null);
  }

  subscribe(roomId, role, { onState, onLiveStroke, onPresence }) {
    let active = true;
    const unsubs = [];

    this._ensureReady()
      .then(() => {
        if (!active) return;
        const { ref, onValue, set, onDisconnect, serverTimestamp } = this._sdk;
        const otherRole = role === 'host' ? 'guest' : 'host';

        const stateRef = ref(this._db, `rooms/${roomId}/state`);
        unsubs.push(
          onValue(stateRef, (snap) => {
            if (snap.exists()) {
              onState(normalizeState(snap.val()));
            }
          })
        );

        const strokeRef = ref(this._db, `rooms/${roomId}/liveStroke`);
        unsubs.push(
          onValue(strokeRef, (snap) => {
            onLiveStroke?.(snap.exists() ? snap.val() : null);
          })
        );

        const myPresenceRef = ref(this._db, `rooms/${roomId}/presence/${role}`);
        set(myPresenceRef, { online: true, at: serverTimestamp() }).catch(() => {});
        onDisconnect(myPresenceRef).remove().catch(() => {});

        const otherPresenceRef = ref(this._db, `rooms/${roomId}/presence/${otherRole}`);
        unsubs.push(
          onValue(otherPresenceRef, (snap) => {
            onPresence?.(snap.exists());
          })
        );

        unsubs.push(() => {
          set(myPresenceRef, null).catch(() => {});
        });
      })
      .catch((err) => {
        console.error('Erro ao conectar no Firebase:', err);
      });

    return () => {
      active = false;
      for (const fn of unsubs) {
        try {
          fn();
        } catch {
          // Ignora
        }
      }
    };
  }
}

export function createSyncAdapter(firebaseConfig) {
  if (firebaseConfig && firebaseConfig.databaseURL && firebaseConfig.projectId) {
    return new FirebaseSyncAdapter(firebaseConfig);
  }
  return new LocalBroadcastSyncAdapter();
}
