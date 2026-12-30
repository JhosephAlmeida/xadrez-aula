/**
 * Configuração opcional do Firebase Realtime Database (plano gratuito Spark).
 *
 * Para deixar o jogo online para todo mundo (por exemplo no GitHub Pages):
 * cole o objeto firebaseConfig do seu projeto abaixo em DEFAULT_FIREBASE_CONFIG.
 *
 * Enquanto ficar como null, o app usa automaticamente o "Modo teste local"
 * (sincroniza entre duas abas do mesmo navegador usando BroadcastChannel).
 */
export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDrUBHOsHpJA5KZIv_qxd93Jn7Szy1diCs',
  authDomain: 'xadrez-aula.firebaseapp.com',
  databaseURL: 'https://xadrez-aula-default-rtdb.firebaseio.com',
  projectId: 'xadrez-aula',
  storageBucket: 'xadrez-aula.firebasestorage.app',
  messagingSenderId: '734030695499',
  appId: '1:734030695499:web:f3326524011bbe77dc11ce',
};

/*
Exemplo de preenchimento:
export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "SUA_API_KEY",
  authDomain: "SEU_PROJETO.firebaseapp.com",
  databaseURL: "https://SEU_PROJETO-default-rtdb.firebaseio.com",
  projectId: "SEU_PROJETO",
  storageBucket: "SEU_PROJETO.firebasestorage.app",
  messagingSenderId: "000000000000",
  appId: "1:000000000000:web:0000000000000000000000"
};
*/

const STORAGE_KEY = 'xadrez_aula_firebase_config';

export function isValidFirebaseConfig(cfg) {
  return Boolean(
    cfg &&
      typeof cfg === 'object' &&
      typeof cfg.databaseURL === 'string' &&
      cfg.databaseURL.startsWith('https://') &&
      typeof cfg.projectId === 'string' &&
      cfg.projectId.trim().length > 0
  );
}

export function getFirebaseConfig() {
  if (isValidFirebaseConfig(DEFAULT_FIREBASE_CONFIG)) {
    return DEFAULT_FIREBASE_CONFIG;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidFirebaseConfig(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function hasDefaultFirebaseConfig() {
  return isValidFirebaseConfig(DEFAULT_FIREBASE_CONFIG);
}

export function saveLocalFirebaseConfig(cfg) {
  if (!isValidFirebaseConfig(cfg)) {
    throw new Error('Configuração inválida. Inclua pelo menos databaseURL e projectId.');
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

export function clearLocalFirebaseConfig() {
  localStorage.removeItem(STORAGE_KEY);
}
