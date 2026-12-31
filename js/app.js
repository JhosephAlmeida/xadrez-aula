import { Chessground } from 'https://cdn.jsdelivr.net/npm/@lichess-org/chessground@10.5.0/+esm';
import {
  getFirebaseConfig,
  hasDefaultFirebaseConfig,
  saveLocalFirebaseConfig,
  clearLocalFirebaseConfig,
} from '../firebase-config.js';
import {
  createInitialRoomState,
  normalizeState,
  getCurrentPosition,
  getBoardDetails,
  getMaterialSummary,
  needsPromotion,
  applyMove,
  undoMainMove,
  enterExplainMode,
  returnToGame,
  navigateHistory,
  resetGame,
} from './chess-model.js';
import { createSyncAdapter } from './sync.js';
import { createDrawLayer } from './draw-layer.js';
import { getPieceSvg } from './pieces-svg.js';
import { createSoundEngine } from './sound.js';

const HOST_SESSION_KEY = 'xadrez_aula_host_rooms';

const $ = (id) => document.getElementById(id);

const els = {
  lobbyView: $('lobby-view'),
  roomView: $('room-view'),
  createRoomBtn: $('create-room-btn'),
  joinRoomForm: $('join-room-form'),
  roomCodeInput: $('room-code-input'),
  connModeBadge: $('conn-mode-badge'),
  openFirebaseBtn: $('open-firebase-btn'),
  lobbyError: $('lobby-error'),
  backHomeLink: $('back-home-link'),
  roomCodeLabel: $('room-code-label'),
  copyLinkBtn: $('copy-link-btn'),
  openStudentTabBtn: $('open-student-tab-btn'),
  roleBadge: $('role-badge'),
  presenceBadge: $('presence-badge'),
  modeBadge: $('mode-badge'),
  topTurnDot: $('top-turn-dot'),
  topPlayerName: $('top-player-name'),
  topCaptured: $('top-captured'),
  topAdvantage: $('top-advantage'),
  bottomTurnDot: $('bottom-turn-dot'),
  bottomPlayerName: $('bottom-player-name'),
  bottomCaptured: $('bottom-captured'),
  bottomAdvantage: $('bottom-advantage'),
  boardFrame: $('board-frame'),
  boardStage: $('board-stage'),
  board: $('board'),
  drawOverlay: $('draw-overlay'),
  penToggleBtn: $('pen-toggle-btn'),
  undoStrokeBtn: $('undo-stroke-btn'),
  clearMarksBtn: $('clear-marks-btn'),
  flipBoardBtn: $('flip-board-btn'),
  soundToggleBtn: $('sound-toggle-btn'),
  soundIconOn: $('sound-icon-on'),
  soundIconOff: $('sound-icon-off'),
  statusCard: $('status-card'),
  turnLabel: $('turn-label'),
  statusDetail: $('status-detail'),
  hostControls: $('host-controls'),
  studentNote: $('student-note'),
  toggleExplainBtn: $('toggle-explain-btn'),
  undoMoveBtn: $('undo-move-btn'),
  resetGameBtn: $('reset-game-btn'),
  allowStudentDrawChk: $('allow-student-draw-chk'),
  navFirstBtn: $('nav-first-btn'),
  navPrevBtn: $('nav-prev-btn'),
  navNextBtn: $('nav-next-btn'),
  navLastBtn: $('nav-last-btn'),
  movesList: $('moves-list'),
  branchBox: $('branch-box'),
  branchList: $('branch-list'),
  chatMessages: $('chat-messages'),
  chatForm: $('chat-form'),
  chatInput: $('chat-input'),
  gameoverModal: $('gameover-modal'),
  gameoverIcon: $('gameover-icon'),
  gameoverBadge: $('gameover-badge'),
  gameoverTitle: $('gameover-title'),
  gameoverReason: $('gameover-reason'),
  gameoverNewBtn: $('gameover-new-btn'),
  gameoverStayBtn: $('gameover-stay-btn'),
  promoModal: $('promo-modal'),
  firebaseModal: $('firebase-modal'),
  firebaseForm: $('firebase-form'),
  firebaseTextarea: $('firebase-config-textarea'),
  firebaseModalError: $('firebase-modal-error'),
  firebaseClearBtn: $('firebase-clear-btn'),
  firebaseCancelBtn: $('firebase-cancel-btn'),
};

const sound = createSoundEngine();

let selectedHostColor = 'white';
let syncAdapter = createSyncAdapter(getFirebaseConfig());
let currentRoomId = null;
let myRole = 'host'; // 'host' | 'guest'
let myOrientation = 'white';
let roomState = null;
let liveStroke = null;
let cg = null;
let drawLayer = null;
let unsubscribeRoom = null;
let isApplyingRemote = false;
let pendingPromotion = null;
let lastShapesJson = '[]';
let lastMoveSignature = null;
let lastMoveCount = 0;
let chatList = [];
let lastChatCount = null;
let dismissedGameOverKey = null;

function getHostRooms() {
  try {
    const raw = sessionStorage.getItem(HOST_SESSION_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function markAsHostRoom(roomId) {
  const list = getHostRooms();
  if (!list.includes(roomId)) {
    list.push(roomId);
    sessionStorage.setItem(HOST_SESSION_KEY, JSON.stringify(list));
  }
}

function isHostForRoom(roomId) {
  return getHostRooms().includes(roomId);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function getMyColor() {
  if (!roomState) return 'white';
  if (myRole === 'host') return roomState.hostColor;
  return roomState.hostColor === 'white' ? 'black' : 'white';
}

function canIDraw() {
  if (!roomState) return false;
  return myRole === 'host' || roomState.allowStudentDraw;
}

function populateStaticIcons() {
  document.querySelectorAll('[data-king]').forEach((el) => {
    el.innerHTML = getPieceSvg(el.dataset.king, 'k');
  });
  updateSoundButton();
}

function updateSoundButton() {
  const on = sound.isEnabled();
  els.soundIconOn.hidden = !on;
  els.soundIconOff.hidden = on;
  els.soundToggleBtn.title = on ? 'Som ligado (clique para silenciar)' : 'Som desligado (clique para ligar)';
}

function showLobbyError(msg) {
  if (!msg) {
    els.lobbyError.hidden = true;
    els.lobbyError.textContent = '';
    return;
  }
  els.lobbyError.hidden = false;
  els.lobbyError.textContent = msg;
}

function updateLobbyBadge() {
  if (syncAdapter.mode === 'firebase') {
    els.connModeBadge.textContent = 'Firebase ativo';
    els.connModeBadge.className = 'badge badge-online';
  } else {
    els.connModeBadge.textContent = 'Modo teste local';
    els.connModeBadge.className = 'badge badge-muted';
  }
  els.openFirebaseBtn.hidden = hasDefaultFirebaseConfig();
}

function buildShareUrl(roomId, extraParams = {}) {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('sala', roomId);
  for (const [k, v] of Object.entries(extraParams)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

function getActiveMoveSan(state) {
  const isInBranch = state.branchMoves.length > 0 && state.branchBaseIndex !== null;
  if (isInBranch && state.branchViewIndex >= 0) {
    return state.branchMoves[state.branchViewIndex]?.san || '';
  }
  const idx = isInBranch ? state.branchBaseIndex : state.viewIndex;
  if (idx >= 0 && state.mainMoves[idx]) {
    return state.mainMoves[idx].san || '';
  }
  return '';
}

function getGameOverInfo(details) {
  if (!details.isGameOver) return null;

  const myColor = getMyColor();
  if (details.isCheckmate) {
    const winner = details.turn === 'white' ? 'black' : 'white';
    const winnerPt = winner === 'white' ? 'Brancas' : 'Pretas';
    const iWon = winner === myColor;
    return {
      outcome: iWon ? 'win' : 'loss',
      badge: iWon ? 'Vitória' : 'Derrota',
      badgeClass: iWon ? 'badge badge-explain' : 'badge badge-muted',
      title: iWon ? 'Vitória!' : 'Derrota',
      reason: iWon
        ? `Xeque-mate · Você venceu de ${winnerPt}`
        : `Xeque-mate · Seu amigo venceu de ${winnerPt}`,
      winnerColor: winner,
    };
  }

  let reason = 'Empate';
  if (details.isStalemate) reason = 'Empate por rei afogado';
  else if (details.isThreefoldRepetition) reason = 'Empate por repetição tripla';
  else if (details.isInsufficientMaterial) reason = 'Empate por falta de material';
  else if (details.isFiftyMoves) reason = 'Empate pela regra dos 50 lances';

  return {
    outcome: 'draw',
    badge: 'Empate',
    badgeClass: 'badge',
    title: 'Empate',
    reason,
    winnerColor: null,
  };
}

function maybePlaySound(pos, details) {
  const totalCount = pos.isInBranch ? roomState.branchViewIndex + 1 : roomState.viewIndex + 1;
  const sig = `${pos.fen}|${pos.isInBranch ? 'b' : 'm'}|${totalCount}`;

  if (lastMoveSignature === null) {
    lastMoveSignature = sig;
    lastMoveCount = totalCount;
    return;
  }

  if (sig === lastMoveSignature) return;

  if (totalCount > lastMoveCount) {
    if (pos.isAtLivePlay && details.isGameOver) {
      const info = getGameOverInfo(details);
      sound.playGameEnd(info?.outcome || 'draw');
    } else {
      const san = getActiveMoveSan(roomState);
      if (san.includes('+') || san.includes('#')) {
        sound.playCheck();
      } else if (san.includes('=')) {
        sound.playPromote();
      } else if (san.includes('O-O')) {
        sound.playCastle();
      } else if (san.includes('x')) {
        sound.playCapture();
      } else {
        sound.playMove();
      }
    }
  } else if (totalCount < lastMoveCount) {
    sound.playUndo();
  }

  lastMoveSignature = sig;
  lastMoveCount = totalCount;
}

function maybeShowGameOver(pos, details) {
  const gameOverKey =
    pos.isAtLivePlay && details.isGameOver ? `${pos.fen}|${roomState.mainMoves.length}` : null;

  if (!gameOverKey) {
    dismissedGameOverKey = null;
    if (els.gameoverModal.open) {
      els.gameoverModal.close();
    }
    return;
  }

  if (gameOverKey === dismissedGameOverKey || els.gameoverModal.open) {
    return;
  }

  const info = getGameOverInfo(details);
  if (!info) return;

  els.gameoverModal.classList.remove('is-win', 'is-loss', 'is-draw');
  els.gameoverModal.classList.add(`is-${info.outcome}`);
  els.gameoverBadge.textContent = info.badge;
  els.gameoverBadge.className = info.badgeClass;
  els.gameoverTitle.textContent = info.title;
  els.gameoverReason.textContent = info.reason;

  if (info.winnerColor) {
    els.gameoverIcon.classList.remove('is-pair');
    els.gameoverIcon.innerHTML = getPieceSvg(info.winnerColor === 'white' ? 'w' : 'b', 'k');
  } else {
    els.gameoverIcon.classList.add('is-pair');
    els.gameoverIcon.innerHTML = getPieceSvg('w', 'k') + getPieceSvg('b', 'k');
  }

  els.gameoverModal.showModal();
}

function commitState(nextState) {
  if (!currentRoomId || !nextState) return;
  roomState = normalizeState(nextState);
  lastShapesJson = JSON.stringify(roomState.shapes);
  renderRoom();
  syncAdapter.pushState(currentRoomId, roomState).catch((err) => {
    console.error('Falha ao salvar estado:', err);
  });
}

function getBoardRect() {
  const cgBoard = els.board.querySelector('cg-board');
  if (cgBoard) return cgBoard.getBoundingClientRect();
  return els.boardStage.getBoundingClientRect();
}

function ensureBoardInitialized() {
  if (!drawLayer) {
    drawLayer = createDrawLayer(
      els.drawOverlay,
      getBoardRect,
      () => myOrientation,
      {
        onLiveStroke(stroke) {
          if (!currentRoomId) return;
          syncAdapter.pushLiveStroke(currentRoomId, stroke).catch(() => {});
        },
        onStrokeComplete(stroke) {
          if (!roomState || !canIDraw()) return;
          const next = normalizeState({
            ...roomState,
            strokes: [...roomState.strokes, stroke],
            updatedAt: Date.now(),
          });
          commitState(next);
        },
      }
    );
  }

  if (!cg) {
    cg = Chessground(els.board, {
      orientation: myOrientation,
      coordinates: true,
      highlight: { lastMove: true, check: true },
      animation: { enabled: true, duration: 180 },
      movable: {
        free: false,
        color: undefined,
        dests: new Map(),
        events: {
          after: handleBoardMove,
        },
      },
      drawable: {
        enabled: true,
        visible: true,
        eraseOnClick: false,
        onChange: handleShapesChange,
      },
    });
  }
}

function handleShapesChange(shapes) {
  if (isApplyingRemote || !roomState || !canIDraw()) return;
  const clean = (shapes || []).map((s) => {
    const out = { orig: s.orig, brush: s.brush || 'green' };
    if (s.dest) out.dest = s.dest;
    return out;
  });
  const json = JSON.stringify(clean);
  if (json === lastShapesJson) return;
  lastShapesJson = json;
  const next = normalizeState({
    ...roomState,
    shapes: clean,
    updatedAt: Date.now(),
  });
  roomState = next;
  syncAdapter.pushState(currentRoomId, next).catch(() => {});
}

function askPromotion(pieceColor) {
  document.querySelectorAll('[data-promo-icon]').forEach((el) => {
    el.innerHTML = getPieceSvg(pieceColor, el.dataset.promoIcon);
  });
  return new Promise((resolve) => {
    pendingPromotion = resolve;
    els.promoModal.showModal();
  });
}

async function handleBoardMove(orig, dest) {
  if (!roomState) return;
  const pos = getCurrentPosition(roomState);
  let promotion;

  if (needsPromotion(pos.fen, orig, dest)) {
    const details = getBoardDetails(pos.fen);
    promotion = await askPromotion(details.turn === 'white' ? 'w' : 'b');
    if (!promotion) {
      renderRoom();
      return;
    }
  }

  const next = applyMove(roomState, orig, dest, promotion);
  if (!next) {
    renderRoom();
    return;
  }
  commitState(next);
}

function computeMovableColor(pos, details) {
  if (roomState.mode === 'explain') {
    return 'both';
  }
  if (!pos.isAtLivePlay || details.isGameOver) {
    return undefined;
  }
  const myColor = getMyColor();
  return details.turn === myColor ? myColor : undefined;
}

function fillCapturedPieces(container, capturedColor, pieceTypes) {
  container.innerHTML = '';
  let prevType = null;
  for (const type of pieceTypes) {
    const span = document.createElement('span');
    let cls = 'cap-piece';
    if (prevType !== null) {
      cls += prevType === type ? ' stack' : ' new-group';
    }
    span.className = cls;
    span.innerHTML = getPieceSvg(capturedColor, type);
    container.appendChild(span);
    prevType = type;
  }
}

function renderPlayerBars(pos, details) {
  const summary = getMaterialSummary(pos.fen);
  const myColor = getMyColor();
  const bottomColor = myOrientation;
  const topColor = myOrientation === 'white' ? 'black' : 'white';

  const applyBar = (color, nameEl, dotEl, capEl, advEl) => {
    const who = color === myColor ? 'Você' : 'Amigo';
    const colorPt = color === 'white' ? 'Brancas' : 'Pretas';
    nameEl.textContent = `${who} · ${colorPt}`;
    dotEl.classList.toggle('is-turn', !details.isGameOver && details.turn === color);

    const captured = color === 'white' ? summary.capturedByWhite : summary.capturedByBlack;
    const capturedPieceColor = color === 'white' ? 'b' : 'w';
    fillCapturedPieces(capEl, capturedPieceColor, captured);

    const adv = color === 'white' ? summary.whiteAdvantage : summary.blackAdvantage;
    if (adv > 0) {
      advEl.hidden = false;
      advEl.textContent = `+${adv}`;
    } else {
      advEl.hidden = true;
    }
  };

  applyBar(topColor, els.topPlayerName, els.topTurnDot, els.topCaptured, els.topAdvantage);
  applyBar(bottomColor, els.bottomPlayerName, els.bottomTurnDot, els.bottomCaptured, els.bottomAdvantage);
}

function renderMoves() {
  const moves = roomState.mainMoves;
  const inBranch = roomState.branchMoves.length > 0 && roomState.branchBaseIndex !== null;
  els.movesList.innerHTML = '';

  if (moves.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'moves-empty';
    empty.textContent = 'Nenhum lance ainda.';
    els.movesList.appendChild(empty);
  } else {
    for (let i = 0; i < moves.length; i += 2) {
      const row = document.createElement('div');
      row.className = 'move-row';

      const num = document.createElement('span');
      num.className = 'move-num';
      num.textContent = `${Math.floor(i / 2) + 1}.`;
      row.appendChild(num);

      const whiteBtn = createMoveButton(moves[i].san, i, !inBranch && roomState.viewIndex === i, 'main');
      row.appendChild(whiteBtn);

      if (moves[i + 1]) {
        const blackBtn = createMoveButton(
          moves[i + 1].san,
          i + 1,
          !inBranch && roomState.viewIndex === i + 1,
          'main'
        );
        row.appendChild(blackBtn);
      } else {
        row.appendChild(document.createElement('span'));
      }

      els.movesList.appendChild(row);
    }
  }

  if (inBranch) {
    els.branchBox.hidden = false;
    els.branchList.innerHTML = '';
    roomState.branchMoves.forEach((m, idx) => {
      const btn = createMoveButton(m.san, idx, roomState.branchViewIndex === idx, 'branch');
      els.branchList.appendChild(btn);
    });
  } else {
    els.branchBox.hidden = true;
    els.branchList.innerHTML = '';
  }

  const active = els.movesList.querySelector('.move-btn.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function createMoveButton(label, index, isActive, target) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = isActive ? 'move-btn active' : 'move-btn';
  btn.textContent = label;
  btn.disabled = myRole !== 'host';
  btn.addEventListener('click', () => {
    if (myRole !== 'host' || !roomState) return;
    const type = target === 'branch' ? 'gotoBranch' : 'gotoMain';
    commitState(navigateHistory(roomState, { type, index }));
  });
  return btn;
}

function renderStatus(pos, details) {
  const isExplain = roomState.mode === 'explain';
  els.statusCard.classList.toggle('is-explain', isExplain);
  els.boardFrame.classList.toggle('is-explain', isExplain);

  els.modeBadge.textContent = isExplain ? 'Explicando' : 'Jogando';
  els.modeBadge.className = isExplain ? 'badge badge-explain' : 'badge badge-play';

  const turnPt = details.turn === 'white' ? 'Brancas' : 'Pretas';
  let title = `Vez das ${turnPt}`;
  let sub = '';

  if (details.isCheckmate) {
    const winner = details.turn === 'white' ? 'Pretas' : 'Brancas';
    title = `Xeque-mate · ${winner} venceram`;
    sub = isExplain ? 'No rascunho de explicação' : 'Clique em Nova partida para recomeçar';
  } else if (details.isStalemate) {
    title = 'Empate por afogamento';
  } else if (details.isThreefoldRepetition) {
    title = 'Empate por repetição';
  } else if (details.isInsufficientMaterial) {
    title = 'Empate por falta de material';
  } else if (details.isFiftyMoves) {
    title = 'Empate pela regra dos 50 lances';
  } else if (details.isDraw) {
    title = 'Empate';
  } else if (details.inCheck) {
    title = `Xeque nas ${turnPt}`;
  }

  if (!details.isGameOver) {
    if (isExplain) {
      sub = pos.isInBranch
        ? 'Rascunho aberto (a partida oficial está guardada)'
        : 'Partida pausada · os dois podem mover peças e testar variações';
    } else if (roomState.mainMoves.length === 0) {
      const myColor = getMyColor();
      sub = myColor === 'white' ? 'Você joga de Brancas' : 'Você joga de Pretas · aguarde o 1º lance';
    } else {
      const myColor = getMyColor();
      sub = details.turn === myColor ? 'Sua vez de jogar' : 'Vez do seu amigo';
    }
  }

  els.turnLabel.textContent = title;
  els.statusDetail.textContent = sub;
}

function renderRoom() {
  if (!roomState || !cg || !drawLayer) return;

  const pos = getCurrentPosition(roomState);
  const details = getBoardDetails(pos.fen);
  const movableColor = computeMovableColor(pos, details);
  const allowDraw = canIDraw();

  isApplyingRemote = true;
  try {
    cg.set({
      fen: pos.fen,
      orientation: myOrientation,
      turnColor: details.turn,
      lastMove: pos.lastMove || undefined,
      check: details.inCheck ? details.turn : false,
      movable: {
        free: false,
        color: movableColor,
        dests: movableColor ? details.dests : new Map(),
      },
      drawable: {
        enabled: allowDraw,
        visible: true,
        eraseOnClick: false,
      },
    });

    lastShapesJson = JSON.stringify(roomState.shapes);
    cg.setShapes(roomState.shapes);
  } finally {
    isApplyingRemote = false;
  }

  if (!allowDraw && drawLayer.isEnabled()) {
    drawLayer.setEnabled(false);
  }
  els.penToggleBtn.classList.toggle('is-active', drawLayer.isEnabled());
  els.penToggleBtn.disabled = !allowDraw;
  els.undoStrokeBtn.disabled = !allowDraw || roomState.strokes.length === 0;
  els.clearMarksBtn.disabled = !allowDraw || (roomState.strokes.length === 0 && roomState.shapes.length === 0);

  drawLayer.render(roomState.strokes, liveStroke);

  els.roleBadge.textContent = myRole === 'host' ? 'Professor' : 'Aluno';
  els.hostControls.hidden = myRole !== 'host';
  els.studentNote.hidden = myRole === 'host';
  els.openStudentTabBtn.hidden = !(myRole === 'host' && syncAdapter.mode === 'local');

  const isExplain = roomState.mode === 'explain';
  els.toggleExplainBtn.textContent = isExplain ? 'Voltar para a partida' : 'Pausar para explicar';
  els.toggleExplainBtn.className = isExplain ? 'btn btn-explain-active' : 'btn btn-primary';
  els.undoMoveBtn.disabled = roomState.mainMoves.length === 0 && roomState.branchMoves.length === 0;
  els.allowStudentDrawChk.checked = roomState.allowStudentDraw;

  const canNav = myRole === 'host';
  const atStart = pos.isInBranch ? roomState.branchViewIndex < 0 : roomState.viewIndex < 0;
  const atEnd = pos.isInBranch
    ? roomState.branchViewIndex >= roomState.branchMoves.length - 1
    : roomState.viewIndex >= roomState.mainMoves.length - 1;
  els.navFirstBtn.disabled = !canNav || atStart;
  els.navPrevBtn.disabled = !canNav || atStart;
  els.navNextBtn.disabled = !canNav || atEnd;
  els.navLastBtn.disabled = !canNav || atEnd;

  renderPlayerBars(pos, details);
  renderStatus(pos, details);
  renderMoves();
  maybePlaySound(pos, details);
  maybeShowGameOver(pos, details);
}

function renderChat(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const shouldPlay =
    lastChatCount !== null &&
    list.length > lastChatCount &&
    list[list.length - 1]?.role !== myRole;

  chatList = list;
  lastChatCount = list.length;

  els.chatMessages.innerHTML = '';

  if (chatList.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.textContent = 'Sem mensagens ainda.';
    els.chatMessages.appendChild(empty);
    return;
  }

  for (const m of chatList) {
    const mine = m.role === myRole;
    const bubble = document.createElement('div');
    bubble.className = mine ? 'chat-msg is-mine' : 'chat-msg is-other';

    const meta = document.createElement('div');
    meta.className = 'chat-meta';

    const author = document.createElement('span');
    author.textContent = mine ? 'Você' : m.sender || (m.role === 'host' ? 'Professor' : 'Aluno');

    const time = document.createElement('span');
    time.textContent = m.at
      ? new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : '';

    meta.appendChild(author);
    meta.appendChild(time);

    const text = document.createElement('div');
    text.className = 'chat-text';
    text.textContent = m.text;

    bubble.appendChild(meta);
    bubble.appendChild(text);
    els.chatMessages.appendChild(bubble);
  }

  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;

  if (shouldPlay) {
    sound.playMessage();
  }
}

function openRoomView(roomId, role, initialState) {
  currentRoomId = roomId;
  myRole = role;
  roomState = normalizeState(initialState);
  myOrientation = getMyColor();
  lastMoveSignature = null;
  lastMoveCount = 0;
  dismissedGameOverKey = null;
  chatList = [];
  lastChatCount = null;
  renderChat([]);

  els.lobbyView.hidden = true;
  els.roomView.hidden = false;
  els.roomCodeLabel.textContent = roomId;

  ensureBoardInitialized();
  renderRoom();

  if (unsubscribeRoom) unsubscribeRoom();
  unsubscribeRoom = syncAdapter.subscribe(roomId, role, {
    onState(next) {
      roomState = next;
      if (myRole === 'guest' && !window.__manualFlip) {
        myOrientation = getMyColor();
      }
      renderRoom();
    },
    onLiveStroke(stroke) {
      liveStroke = stroke;
      drawLayer?.render(roomState?.strokes || [], liveStroke);
    },
    onPresence(online) {
      els.presenceBadge.textContent = online ? 'Amigo conectado' : 'Aguardando amigo';
      els.presenceBadge.className = online ? 'badge badge-online' : 'badge badge-muted';
    },
    onMessages(list) {
      renderChat(list);
    },
  });
}

async function handleCreateRoom() {
  showLobbyError('');
  const roomId = generateRoomCode();
  const initial = createInitialRoomState(roomId, selectedHostColor);
  try {
    await syncAdapter.createRoom(roomId, initial);
    markAsHostRoom(roomId);
    const url = buildShareUrl(roomId);
    window.history.replaceState({}, '', url);
    openRoomView(roomId, 'host', initial);
  } catch (err) {
    console.error(err);
    showLobbyError('Não foi possível criar a sala. Confira a configuração do Firebase.');
  }
}

async function handleJoinRoom(rawCode, forcedRole = null) {
  showLobbyError('');
  const roomId = String(rawCode || '').trim().toUpperCase();
  if (!roomId) {
    showLobbyError('Digite o código da sala.');
    return;
  }

  let exists = false;
  try {
    exists = await syncAdapter.roomExists(roomId);
  } catch (err) {
    console.error(err);
    showLobbyError('Erro ao buscar a sala. Confira o Firebase ou a conexão.');
    return;
  }

  if (!exists) {
    showLobbyError(`Sala "${roomId}" não encontrada.`);
    return;
  }

  const role = forcedRole === 'aluno' ? 'guest' : isHostForRoom(roomId) ? 'host' : 'guest';
  const url = buildShareUrl(roomId, forcedRole === 'aluno' ? { papel: 'aluno' } : {});
  window.history.replaceState({}, '', url);

  const placeholder = createInitialRoomState(roomId, 'white');
  openRoomView(roomId, role, placeholder);
}

function parseFirebaseInput(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const normalized = trimmed
      .replace(/^(export\s+)?(const|let|var)\s+\w+\s*=\s*/, '')
      .replace(/;\s*$/, '')
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
      .replace(/'/g, '"')
      .replace(/,\s*}/g, '}');
    return JSON.parse(normalized);
  }
}

function bindEvents() {
  document.querySelectorAll('[data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedHostColor = btn.dataset.color === 'black' ? 'black' : 'white';
      document.querySelectorAll('[data-color]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  els.createRoomBtn.addEventListener('click', handleCreateRoom);

  els.joinRoomForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleJoinRoom(els.roomCodeInput.value);
  });

  els.backHomeLink.addEventListener('click', (e) => {
    e.preventDefault();
    if (unsubscribeRoom) {
      unsubscribeRoom();
      unsubscribeRoom = null;
    }
    const url = new URL(window.location.href);
    url.search = '';
    window.history.replaceState({}, '', url.toString());
    currentRoomId = null;
    roomState = null;
    lastMoveSignature = null;
    dismissedGameOverKey = null;
    chatList = [];
    lastChatCount = null;
    if (els.gameoverModal.open) els.gameoverModal.close();
    els.roomView.hidden = true;
    els.lobbyView.hidden = false;
  });

  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!currentRoomId) return;
    const text = els.chatInput.value.trim().slice(0, 500);
    if (!text) return;
    els.chatInput.value = '';
    els.chatInput.focus();
    syncAdapter
      .sendMessage(currentRoomId, {
        role: myRole,
        sender: myRole === 'host' ? 'Professor' : 'Aluno',
        text,
        at: Date.now(),
      })
      .catch((err) => {
        console.error('Falha ao enviar mensagem:', err);
      });
  });

  els.copyLinkBtn.addEventListener('click', async () => {
    if (!currentRoomId) return;
    const link = buildShareUrl(currentRoomId);
    try {
      await navigator.clipboard.writeText(link);
      const old = els.copyLinkBtn.textContent;
      els.copyLinkBtn.textContent = 'Copiado!';
      setTimeout(() => {
        els.copyLinkBtn.textContent = old;
      }, 1600);
    } catch {
      window.prompt('Copie o link para mandar pro seu amigo:', link);
    }
  });

  els.openStudentTabBtn.addEventListener('click', () => {
    if (!currentRoomId) return;
    window.open(buildShareUrl(currentRoomId, { papel: 'aluno' }), '_blank');
  });

  els.penToggleBtn.addEventListener('click', () => {
    if (!drawLayer || !canIDraw()) return;
    const next = !drawLayer.isEnabled();
    drawLayer.setEnabled(next);
    els.penToggleBtn.classList.toggle('is-active', next);
  });

  document.querySelectorAll('[data-draw-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-draw-color]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (drawLayer) {
        drawLayer.setColor(btn.dataset.drawColor);
        if (canIDraw() && !drawLayer.isEnabled()) {
          drawLayer.setEnabled(true);
          els.penToggleBtn.classList.add('is-active');
        }
      }
    });
  });

  els.undoStrokeBtn.addEventListener('click', () => {
    if (!roomState || !canIDraw() || roomState.strokes.length === 0) return;
    commitState(
      normalizeState({
        ...roomState,
        strokes: roomState.strokes.slice(0, -1),
        updatedAt: Date.now(),
      })
    );
  });

  els.clearMarksBtn.addEventListener('click', () => {
    if (!roomState || !canIDraw()) return;
    commitState(
      normalizeState({
        ...roomState,
        strokes: [],
        shapes: [],
        updatedAt: Date.now(),
      })
    );
  });

  els.flipBoardBtn.addEventListener('click', () => {
    window.__manualFlip = true;
    myOrientation = myOrientation === 'white' ? 'black' : 'white';
    renderRoom();
  });

  els.soundToggleBtn.addEventListener('click', () => {
    sound.setEnabled(!sound.isEnabled());
    updateSoundButton();
    if (sound.isEnabled()) sound.playMove();
  });

  els.toggleExplainBtn.addEventListener('click', () => {
    if (!roomState || myRole !== 'host') return;
    if (roomState.mode === 'play') {
      if (drawLayer?.isEnabled()) {
        drawLayer.setEnabled(false);
        els.penToggleBtn.classList.remove('is-active');
      }
      commitState(enterExplainMode(roomState));
    } else {
      commitState(returnToGame(roomState));
    }
  });

  els.undoMoveBtn.addEventListener('click', () => {
    if (!roomState || myRole !== 'host') return;
    commitState(undoMainMove(roomState));
  });

  els.resetGameBtn.addEventListener('click', () => {
    if (!roomState || myRole !== 'host') return;
    commitState(resetGame(roomState));
  });

  els.allowStudentDrawChk.addEventListener('change', () => {
    if (!roomState || myRole !== 'host') return;
    commitState(
      normalizeState({
        ...roomState,
        allowStudentDraw: els.allowStudentDrawChk.checked,
        updatedAt: Date.now(),
      })
    );
  });

  els.navFirstBtn.addEventListener('click', () => {
    if (roomState && myRole === 'host') commitState(navigateHistory(roomState, 'first'));
  });
  els.navPrevBtn.addEventListener('click', () => {
    if (roomState && myRole === 'host') commitState(navigateHistory(roomState, 'prev'));
  });
  els.navNextBtn.addEventListener('click', () => {
    if (roomState && myRole === 'host') commitState(navigateHistory(roomState, 'next'));
  });
  els.navLastBtn.addEventListener('click', () => {
    if (roomState && myRole === 'host') commitState(navigateHistory(roomState, 'last'));
  });

  els.gameoverNewBtn.addEventListener('click', () => {
    if (!roomState) return;
    dismissedGameOverKey = null;
    if (els.gameoverModal.open) els.gameoverModal.close();
    commitState(resetGame(roomState));
  });

  els.gameoverStayBtn.addEventListener('click', () => {
    if (!roomState) return;
    const pos = getCurrentPosition(roomState);
    dismissedGameOverKey = `${pos.fen}|${roomState.mainMoves.length}`;
    if (els.gameoverModal.open) els.gameoverModal.close();
    if (roomState.mode === 'play') {
      if (drawLayer?.isEnabled()) {
        drawLayer.setEnabled(false);
        els.penToggleBtn.classList.remove('is-active');
      }
      commitState(enterExplainMode(roomState));
    }
  });

  els.gameoverModal.addEventListener('cancel', () => {
    if (!roomState) return;
    const pos = getCurrentPosition(roomState);
    dismissedGameOverKey = `${pos.fen}|${roomState.mainMoves.length}`;
  });

  document.querySelectorAll('[data-promo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const piece = btn.dataset.promo;
      els.promoModal.close();
      if (pendingPromotion) {
        pendingPromotion(piece);
        pendingPromotion = null;
      }
    });
  });

  els.promoModal.addEventListener('cancel', () => {
    if (pendingPromotion) {
      pendingPromotion(null);
      pendingPromotion = null;
    }
  });

  // Configuração Firebase pelo modal
  els.openFirebaseBtn.addEventListener('click', () => {
    const current = getFirebaseConfig();
    els.firebaseTextarea.value = current ? JSON.stringify(current, null, 2) : '';
    els.firebaseModalError.hidden = true;
    els.firebaseModal.showModal();
  });

  els.firebaseCancelBtn.addEventListener('click', () => {
    els.firebaseModal.close();
  });

  els.firebaseClearBtn.addEventListener('click', () => {
    clearLocalFirebaseConfig();
    syncAdapter = createSyncAdapter(null);
    updateLobbyBadge();
    els.firebaseModal.close();
  });

  els.firebaseForm.addEventListener('submit', (e) => {
    e.preventDefault();
    els.firebaseModalError.hidden = true;
    const raw = els.firebaseTextarea.value.trim();
    if (!raw) {
      clearLocalFirebaseConfig();
      syncAdapter = createSyncAdapter(null);
      updateLobbyBadge();
      els.firebaseModal.close();
      return;
    }
    try {
      const parsed = parseFirebaseInput(raw);
      saveLocalFirebaseConfig(parsed);
      syncAdapter = createSyncAdapter(parsed);
      updateLobbyBadge();
      els.firebaseModal.close();
    } catch (err) {
      els.firebaseModalError.hidden = false;
      els.firebaseModalError.textContent = err.message || 'JSON inválido.';
    }
  });

  // Atalhos de teclado
  window.addEventListener('keydown', (e) => {
    if (!currentRoomId || !roomState) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'Escape' && drawLayer?.isEnabled()) {
      drawLayer.setEnabled(false);
      els.penToggleBtn.classList.remove('is-active');
    } else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && canIDraw()) {
      const next = !drawLayer.isEnabled();
      drawLayer.setEnabled(next);
      els.penToggleBtn.classList.toggle('is-active', next);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && canIDraw()) {
      if (roomState.strokes.length > 0) {
        e.preventDefault();
        commitState(
          normalizeState({
            ...roomState,
            strokes: roomState.strokes.slice(0, -1),
            updatedAt: Date.now(),
          })
        );
      }
    } else if (myRole === 'host' && e.key === 'ArrowLeft') {
      e.preventDefault();
      commitState(navigateHistory(roomState, 'prev'));
    } else if (myRole === 'host' && e.key === 'ArrowRight') {
      e.preventDefault();
      commitState(navigateHistory(roomState, 'next'));
    }
  });
}

function init() {
  populateStaticIcons();
  updateLobbyBadge();
  bindEvents();

  const params = new URLSearchParams(window.location.search);
  const sala = params.get('sala');
  const papel = params.get('papel');
  if (sala) {
    handleJoinRoom(sala, papel);
  }
}

init();
