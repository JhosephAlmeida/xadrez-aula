import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function asArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item !== null && item !== undefined);
  if (typeof value === 'object') {
    return Object.keys(value)
      .sort((a, b) => Number(a) - Number(b))
      .map((key) => value[key])
      .filter((item) => item !== null && item !== undefined);
  }
  return [];
}

function normalizeMoves(raw) {
  return asArray(raw).map((m) => {
    const clean = {
      from: String(m.from),
      to: String(m.to),
      san: String(m.san),
      fen: String(m.fen),
    };
    if (m.promotion) clean.promotion = String(m.promotion);
    return clean;
  });
}

function normalizeShapes(raw) {
  return asArray(raw)
    .filter((s) => s && typeof s.orig === 'string')
    .map((s) => {
      const clean = {
        orig: s.orig,
        brush: typeof s.brush === 'string' ? s.brush : 'green',
      };
      if (typeof s.dest === 'string' && s.dest.length === 2) {
        clean.dest = s.dest;
      }
      return clean;
    });
}

function normalizeStrokes(raw) {
  return asArray(raw)
    .filter((s) => s && Array.isArray(asArray(s.points)))
    .map((s) => ({
      id: String(s.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
      color: typeof s.color === 'string' ? s.color : '#facc15',
      width: Number(s.width) > 0 ? Number(s.width) : 6,
      points: asArray(s.points).map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]),
    }))
    .filter((s) => s.points.length > 0);
}

export function normalizeState(raw) {
  const mainMoves = normalizeMoves(raw?.mainMoves);
  const branchMoves = normalizeMoves(raw?.branchMoves);

  let viewIndex = typeof raw?.viewIndex === 'number' ? Math.trunc(raw.viewIndex) : mainMoves.length - 1;
  if (viewIndex < -1) viewIndex = -1;
  if (viewIndex >= mainMoves.length) viewIndex = mainMoves.length - 1;

  let branchBaseIndex =
    typeof raw?.branchBaseIndex === 'number' ? Math.trunc(raw.branchBaseIndex) : null;
  if (branchBaseIndex !== null) {
    if (branchBaseIndex < -1) branchBaseIndex = -1;
    if (branchBaseIndex >= mainMoves.length) branchBaseIndex = mainMoves.length - 1;
  }

  let branchViewIndex =
    typeof raw?.branchViewIndex === 'number' ? Math.trunc(raw.branchViewIndex) : branchMoves.length - 1;
  if (branchMoves.length === 0) {
    branchBaseIndex = null;
    branchViewIndex = -1;
  } else {
    if (branchViewIndex < -1) branchViewIndex = -1;
    if (branchViewIndex >= branchMoves.length) branchViewIndex = branchMoves.length - 1;
  }

  return {
    roomId: String(raw?.roomId || ''),
    hostColor: raw?.hostColor === 'black' ? 'black' : 'white',
    mode: raw?.mode === 'explain' ? 'explain' : 'play',
    allowStudentDraw: raw?.allowStudentDraw !== false,
    mainMoves,
    viewIndex,
    branchBaseIndex,
    branchMoves,
    branchViewIndex,
    shapes: normalizeShapes(raw?.shapes),
    strokes: normalizeStrokes(raw?.strokes),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

export function createInitialRoomState(roomId, hostColor = 'white') {
  return normalizeState({
    roomId,
    hostColor: hostColor === 'black' ? 'black' : 'white',
    mode: 'play',
    allowStudentDraw: true,
    mainMoves: [],
    viewIndex: -1,
    branchBaseIndex: null,
    branchMoves: [],
    branchViewIndex: -1,
    shapes: [],
    strokes: [],
    updatedAt: Date.now(),
  });
}

export function cloneState(state) {
  return normalizeState(JSON.parse(JSON.stringify(state)));
}

export function getCurrentPosition(state) {
  const s = normalizeState(state);
  const isInBranch = s.branchMoves.length > 0 && s.branchBaseIndex !== null;

  if (isInBranch && s.branchViewIndex >= 0) {
    const move = s.branchMoves[s.branchViewIndex];
    return {
      fen: move.fen,
      lastMove: [move.from, move.to],
      isAtLivePlay: false,
      isInBranch: true,
    };
  }

  const mainIdx = isInBranch ? s.branchBaseIndex : s.viewIndex;
  if (mainIdx >= 0 && s.mainMoves[mainIdx]) {
    const move = s.mainMoves[mainIdx];
    return {
      fen: move.fen,
      lastMove: [move.from, move.to],
      isAtLivePlay: s.mode === 'play' && !isInBranch && mainIdx === s.mainMoves.length - 1,
      isInBranch,
    };
  }

  return {
    fen: INITIAL_FEN,
    lastMove: null,
    isAtLivePlay: s.mode === 'play' && !isInBranch && s.mainMoves.length === 0,
    isInBranch,
  };
}

export function getBoardDetails(fen) {
  const chess = new Chess(fen);
  const dests = new Map();
  const verboseMoves = chess.moves({ verbose: true });

  for (const m of verboseMoves) {
    if (!dests.has(m.from)) {
      dests.set(m.from, []);
    }
    const list = dests.get(m.from);
    if (!list.includes(m.to)) {
      list.push(m.to);
    }
  }

  return {
    turn: chess.turn() === 'w' ? 'white' : 'black',
    inCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    isDraw: chess.isDraw(),
    isStalemate: chess.isStalemate(),
    isThreefoldRepetition: chess.isThreefoldRepetition(),
    isInsufficientMaterial: chess.isInsufficientMaterial(),
    isFiftyMoves: typeof chess.isDrawByFiftyMoves === 'function' ? chess.isDrawByFiftyMoves() : false,
    isGameOver: chess.isGameOver(),
    dests,
  };
}

export function needsPromotion(fen, from, to) {
  const chess = new Chess(fen);
  const moves = chess.moves({ square: from, verbose: true });
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const INITIAL_COUNTS = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const CAPTURE_ORDER = ['q', 'r', 'b', 'n', 'p'];

export function getMaterialSummary(fen) {
  const chess = new Chess(fen);
  const whiteCount = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  const blackCount = { q: 0, r: 0, b: 0, n: 0, p: 0 };

  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      if (sq.color === 'w') whiteCount[sq.type] += 1;
      else blackCount[sq.type] += 1;
    }
  }

  let whiteScore = 0;
  let blackScore = 0;
  const capturedByWhite = [];
  const capturedByBlack = [];

  for (const t of CAPTURE_ORDER) {
    whiteScore += whiteCount[t] * PIECE_VALUES[t];
    blackScore += blackCount[t] * PIECE_VALUES[t];

    const missingBlack = Math.max(0, INITIAL_COUNTS[t] - blackCount[t]);
    for (let i = 0; i < missingBlack; i += 1) capturedByWhite.push(t);

    const missingWhite = Math.max(0, INITIAL_COUNTS[t] - whiteCount[t]);
    for (let i = 0; i < missingWhite; i += 1) capturedByBlack.push(t);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteScore,
    blackScore,
    whiteAdvantage: Math.max(0, whiteScore - blackScore),
    blackAdvantage: Math.max(0, blackScore - whiteScore),
  };
}

export function applyMove(state, from, to, promotion) {
  const next = cloneState(state);
  const pos = getCurrentPosition(next);
  const chess = new Chess(pos.fen);

  const moveInput = { from, to };
  if (promotion) moveInput.promotion = promotion;

  let result;
  try {
    result = chess.move(moveInput);
  } catch {
    return null;
  }
  if (!result) return null;

  const moveObj = {
    from: result.from,
    to: result.to,
    san: result.san,
    fen: chess.fen(),
  };
  if (result.promotion) moveObj.promotion = result.promotion;

  if (next.mode === 'play' && !pos.isInBranch && next.viewIndex === next.mainMoves.length - 1) {
    next.mainMoves.push(moveObj);
    next.viewIndex = next.mainMoves.length - 1;
    next.shapes = [];
    next.updatedAt = Date.now();
    return next;
  }

  // Modo explicação (ou fora do último lance real)
  next.mode = 'explain';

  if (!pos.isInBranch) {
    const nextMain = next.mainMoves[next.viewIndex + 1];
    if (
      nextMain &&
      nextMain.from === moveObj.from &&
      nextMain.to === moveObj.to &&
      (nextMain.promotion || '') === (moveObj.promotion || '')
    ) {
      next.viewIndex += 1;
      next.updatedAt = Date.now();
      return next;
    }

    next.branchBaseIndex = next.viewIndex;
    next.branchMoves = [moveObj];
    next.branchViewIndex = 0;
    next.shapes = [];
    next.updatedAt = Date.now();
    return next;
  }

  // Já está dentro de um rascunho de explicação
  next.branchMoves = next.branchMoves.slice(0, next.branchViewIndex + 1);
  next.branchMoves.push(moveObj);
  next.branchViewIndex = next.branchMoves.length - 1;
  next.shapes = [];
  next.updatedAt = Date.now();
  return next;
}

export function undoMainMove(state) {
  const next = cloneState(state);
  if (next.branchMoves.length > 0) {
    // Se estiver em rascunho, volta um passo do rascunho primeiro
    if (next.branchViewIndex > 0) {
      next.branchMoves.pop();
      next.branchViewIndex = next.branchMoves.length - 1;
    } else {
      next.viewIndex = next.branchBaseIndex ?? next.mainMoves.length - 1;
      next.branchBaseIndex = null;
      next.branchMoves = [];
      next.branchViewIndex = -1;
    }
    next.shapes = [];
    next.updatedAt = Date.now();
    return next;
  }

  if (next.mainMoves.length === 0) return next;
  next.mainMoves.pop();
  next.viewIndex = next.mainMoves.length - 1;
  next.shapes = [];
  next.updatedAt = Date.now();
  return next;
}

export function enterExplainMode(state) {
  const next = cloneState(state);
  next.mode = 'explain';
  next.updatedAt = Date.now();
  return next;
}

export function returnToGame(state) {
  const next = cloneState(state);
  next.mode = 'play';
  next.branchBaseIndex = null;
  next.branchMoves = [];
  next.branchViewIndex = -1;
  next.viewIndex = next.mainMoves.length - 1;
  next.shapes = [];
  next.strokes = [];
  next.updatedAt = Date.now();
  return next;
}

export function navigateHistory(state, action) {
  const next = cloneState(state);
  const inBranch = next.branchMoves.length > 0 && next.branchBaseIndex !== null;

  if (typeof action === 'object' && action !== null) {
    if (action.type === 'gotoMain') {
      const idx = Math.max(-1, Math.min(next.mainMoves.length - 1, action.index));
      next.branchBaseIndex = null;
      next.branchMoves = [];
      next.branchViewIndex = -1;
      next.viewIndex = idx;
      if (idx < next.mainMoves.length - 1) {
        next.mode = 'explain';
      }
      next.shapes = [];
      next.updatedAt = Date.now();
      return next;
    }
    if (action.type === 'gotoBranch' && inBranch) {
      const idx = Math.max(-1, Math.min(next.branchMoves.length - 1, action.index));
      next.branchViewIndex = idx;
      next.mode = 'explain';
      next.shapes = [];
      next.updatedAt = Date.now();
      return next;
    }
  }

  if (action === 'first') {
    if (inBranch) {
      next.branchViewIndex = -1;
    } else {
      next.viewIndex = -1;
    }
    if (next.mainMoves.length > 0) next.mode = 'explain';
  } else if (action === 'prev') {
    if (inBranch) {
      if (next.branchViewIndex >= 0) {
        next.branchViewIndex -= 1;
      } else {
        // Sai do rascunho de volta para a linha principal
        const target = Math.max(-1, next.branchBaseIndex - 1);
        next.branchBaseIndex = null;
        next.branchMoves = [];
        next.branchViewIndex = -1;
        next.viewIndex = target;
      }
    } else if (next.viewIndex >= 0) {
      next.viewIndex -= 1;
    }
    next.mode = 'explain';
  } else if (action === 'next') {
    if (inBranch) {
      if (next.branchViewIndex < next.branchMoves.length - 1) {
        next.branchViewIndex += 1;
      }
    } else if (next.viewIndex < next.mainMoves.length - 1) {
      next.viewIndex += 1;
    }
  } else if (action === 'last') {
    if (inBranch) {
      next.branchViewIndex = next.branchMoves.length - 1;
    } else {
      next.viewIndex = next.mainMoves.length - 1;
    }
  }

  next.shapes = [];
  next.updatedAt = Date.now();
  return next;
}

export function resetGame(state) {
  return normalizeState({
    roomId: state.roomId,
    hostColor: state.hostColor,
    mode: 'play',
    allowStudentDraw: state.allowStudentDraw,
    mainMoves: [],
    viewIndex: -1,
    branchBaseIndex: null,
    branchMoves: [],
    branchViewIndex: -1,
    shapes: [],
    strokes: [],
    updatedAt: Date.now(),
  });
}
