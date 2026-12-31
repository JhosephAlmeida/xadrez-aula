import { normalizeState } from './chess-model.js';

const LOCAL_PREFIX = 'xadrez_aula_room_';

class LocalBroadcastSyncAdapter {
  constructor() {
    this.mode = 'local';
  }

  _key(roomId) {
    return `${LOCAL_PREFIX}${roomId}`;
  }

  _chatKey(roomId) {
    return `${LOCAL_PREFIX}chat_${roomId}`;
  }

  _channelName(roomId) {
    return `xadrez_aula_ch_${roomId}`;
  }

  _readMessages(roomId) {
    try {
      const raw = localStorage.getItem(this._chatKey(roomId));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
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

  async sendMessage(roomId, msg) {
    const list = this._readMessages(roomId);
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: msg.role === 'host' ? 'host' : 'guest',
      sender: String(msg.sender || (msg.role === 'host' ? 'Professor' : 'Aluno')),
      text: String(msg.text || '').trim().slice(0, 500),
      at: typeof msg.at === 'number' ? msg.at : Date.now(),
    };
    if (!entry.text) return;
    list.push(entry);
    const trimmed = list.slice(-150);
    localStorage.setItem(this._chatKey(roomId), JSON.stringify(trimmed));
    const ch = new BroadcastChannel(this._channelName(roomId));
    ch.postMessage({ type: 'chat', payload: trimmed });
    ch.close();
  }

  subscribe(roomId, role, { onState, onLiveStroke, onPresence, onMessages }) {
    const key = this._key(roomId);
    const chatKey = this._chatKey(roomId);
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
      onMessages?.(this._readMessages(roomId));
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
      } else if (data.type === 'chat' && Array.isArray(data.payload)) {
        onMessages?.(data.payload);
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
      } else if (event.key === chatKey && event.newValue) {
        try {
          const list = JSON.parse(event.newValue);
          if (Array.isArray(list)) onMessages?.(list);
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

  async sendMessage(roomId, msg) {
    await this._ensureReady();
    const { ref, push } = this._sdk;
    const text = String(msg.text || '').trim().slice(0, 500);
    if (!text) return;
    await push(ref(this._db, `rooms/${roomId}/messages`), {
      role: msg.role === 'host' ? 'host' : 'guest',
      sender: String(msg.sender || (msg.role === 'host' ? 'Professor' : 'Aluno')),
      text,
      at: Date.now(),
    });
  }

  subscribe(roomId, role, { onState, onLiveStroke, onPresence, onMessages }) {
    let active = true;
    const unsubs = [];

    this._ensureReady()
      .then(() => {
        if (!active) return;
        const { ref, onValue, set, onDisconnect, serverTimestamp, query, limitToLast } = this._sdk;
        const otherRole = role === 'host' ? 'guest' : 'host';

        const stateRef = ref(this._db, `rooms/${roomId}/state`);
        unsubs.push(
          onValue(stateRef, (snap) => {
            if (snap.exists()) {
              onState(normalizeState(snap.val()));
            }
          })
        );

        const messagesQuery = query(ref(this._db, `rooms/${roomId}/messages`), limitToLast(150));
        unsubs.push(
          onValue(messagesQuery, (snap) => {
            if (!snap.exists()) {
              onMessages?.([]);
              return;
            }
            const raw = snap.val() || {};
            const list = Object.entries(raw)
              .map(([id, item]) => ({
                id,
                role: item?.role === 'host' ? 'host' : 'guest',
                sender: String(item?.sender || (item?.role === 'host' ? 'Professor' : 'Aluno')),
                text: String(item?.text || ''),
                at: typeof item?.at === 'number' ? item.at : 0,
              }))
              .filter((m) => m.text.length > 0)
              .sort((a, b) => a.at - b.at);
            onMessages?.(list);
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
