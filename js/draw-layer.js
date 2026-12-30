const SVG_NS = 'http://www.w3.org/2000/svg';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function buildSmoothPath(points, orientation) {
  if (!points || points.length === 0) return '';

  const toSvg = ([wx, wy]) => {
    const x = orientation === 'black' ? 1 - wx : wx;
    const y = orientation === 'black' ? 1 - wy : wy;
    return [x * 1000, y * 1000];
  };

  if (points.length === 1) {
    const [x, y] = toSvg(points[0]);
    return `M ${x.toFixed(1)} ${y.toFixed(1)} L ${(x + 0.1).toFixed(1)} ${(y + 0.1).toFixed(1)}`;
  }

  const pts = points.map(toSvg);
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;

  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2;
    const midY = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  d += ` L ${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

export function createDrawLayer(svgEl, getBoardRect, getOrientation, callbacks = {}) {
  let enabled = false;
  let currentColor = '#facc15';
  let currentWidth = 9;
  let activeStroke = null;
  let activePointerId = null;
  let lastLiveSentAt = 0;

  let cachedStrokes = [];
  let cachedLiveStroke = null;

  const paintStroke = (stroke) => {
    if (!stroke || !stroke.points || stroke.points.length === 0) return;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', buildSmoothPath(stroke.points, getOrientation()));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', stroke.color || '#facc15');
    path.setAttribute('stroke-width', String(stroke.width || 9));
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-opacity', '0.9');
    svgEl.appendChild(path);
  };

  const render = (strokes = cachedStrokes, liveStroke = cachedLiveStroke) => {
    cachedStrokes = strokes || [];
    cachedLiveStroke = liveStroke || null;
    while (svgEl.firstChild) {
      svgEl.removeChild(svgEl.firstChild);
    }
    for (const s of cachedStrokes) {
      paintStroke(s);
    }
    if (cachedLiveStroke) {
      paintStroke(cachedLiveStroke);
    }
    if (activeStroke) {
      paintStroke(activeStroke);
    }
  };

  const clientToWhiteNorm = (clientX, clientY) => {
    const rect = getBoardRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
    if (getOrientation() === 'black') {
      return [Number((1 - nx).toFixed(4)), Number((1 - ny).toFixed(4))];
    }
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  };

  const emitLive = (force = false) => {
    if (!callbacks.onLiveStroke) return;
    const now = Date.now();
    if (!force && now - lastLiveSentAt < 45) return;
    lastLiveSentAt = now;
    callbacks.onLiveStroke(activeStroke ? { ...activeStroke, points: [...activeStroke.points] } : null);
  };

  const finishStroke = () => {
    if (!activeStroke) return;
    const done = { ...activeStroke, points: [...activeStroke.points] };
    activeStroke = null;
    activePointerId = null;
    lastLiveSentAt = 0;
    callbacks.onLiveStroke?.(null);
    callbacks.onStrokeComplete?.(done);
    render(cachedStrokes, cachedLiveStroke);
  };

  svgEl.addEventListener('pointerdown', (e) => {
    if (!enabled || e.button !== 0) return;
    const pt = clientToWhiteNorm(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();
    e.stopPropagation();

    activePointerId = e.pointerId;
    svgEl.setPointerCapture?.(e.pointerId);
    activeStroke = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      color: currentColor,
      width: currentWidth,
      points: [pt],
    };
    render(cachedStrokes, cachedLiveStroke);
    emitLive(true);
  });

  svgEl.addEventListener('pointermove', (e) => {
    if (!enabled || !activeStroke || e.pointerId !== activePointerId) return;
    const pt = clientToWhiteNorm(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();

    const prev = activeStroke.points[activeStroke.points.length - 1];
    const dist = Math.hypot(pt[0] - prev[0], pt[1] - prev[1]);
    if (dist < 0.006) return;

    activeStroke.points.push(pt);
    render(cachedStrokes, cachedLiveStroke);
    emitLive(false);
  });

  svgEl.addEventListener('pointerup', (e) => {
    if (e.pointerId !== activePointerId) return;
    e.preventDefault();
    finishStroke();
  });

  svgEl.addEventListener('pointercancel', (e) => {
    if (e.pointerId !== activePointerId) return;
    finishStroke();
  });

  return {
    setEnabled(value) {
      enabled = Boolean(value);
      svgEl.classList.toggle('active', enabled);
      if (!enabled && activeStroke) {
        finishStroke();
      }
    },
    isEnabled() {
      return enabled;
    },
    setColor(color) {
      currentColor = color;
    },
    setWidth(width) {
      currentWidth = Number(width) || 9;
    },
    render,
  };
}
