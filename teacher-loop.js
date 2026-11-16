/* ==========================================================================
   teacher-loop.js — Scroll-geführtes Instrument („Teacher on the Loop")
   Wird nur auf perspektiven.html geladen. Progressive Enhancement: Die fünf
   Textschritte stehen bereits statisch im HTML; dieses Skript zeichnet die
   SVG-Bühne, steuert Kamera-viewBox und Pfadfluss per Lerp.
   ========================================================================== */
(() => {
  'use strict';

  const sectionEl = document.getElementById('totlSection');
  const svgEl = document.getElementById('totlSvg');
  const stepEls = Array.from(document.querySelectorAll('#totlSteps .totl-step'));
  if (!sectionEl || !svgEl || stepEls.length === 0) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';

  const C = {
    ink: '#09090A',
    raised: '#101113',
    rule: '#26272B',
    struct: '#484B51',
    diaAlt: '#94969C',
    dia: '#D8D7D2',
    white: '#FAFAF8'
  };

  /* ---- Geometrie ---- */
  const BAND_H = 72;
  const BAND_RX = 5;
  const CENTER_X = 276;
  const BAND_W = 504;
  const LEFT_X = CENTER_X - BAND_W / 2;   // 24
  const RIGHT_X = CENTER_X + BAND_W / 2;  // 528
  const TOP_PAD = 24;
  const BAND_GAP_Y = 128;
  const ICON_SIZE = 40;
  const ICON_START_PX = 58;
  const ICON_SPACING_PX = 82;
  const AI_GAP = 10;
  const LAGE_R = 25;
  const NODE_SPACING = 24;
  const CURVE_R = 10;

  const BANDS_CFG = [
    { idxLabel: '01', stageLevel: 1, items: [{ kind: 'teacher', label: 'Lehrkraft' }, { kind: 'board', label: 'Material' }] },
    { idxLabel: '02', stageLevel: 2, items: [{ kind: 'teacher', label: 'Lehrkraft' }, { kind: 'board', label: 'Material' }, { kind: 'copilot', label: 'Co-Pilot' }] },
    { idxLabel: '03', stageLevel: 3, items: [{ kind: 'teacher', label: 'Lehrkraft' }, { kind: 'board', label: 'Auftrag' }, { kind: 'copilot', label: 'Co-Pilot' }, { kind: 'tutor', label: 'Tutor/Mentor' }] },
    { idxLabel: '04', stageLevel: 4, items: [{ kind: 'teacher', label: 'Lehrkraft' }, { kind: 'board', label: 'Auftrag' }, { kind: 'copilot', label: 'Co-Pilot' }, { kind: 'tutor', label: 'Lehrling' }], nodes: { rows: 2, fill: false } },
    { idxLabel: '05', stageLevel: 5, items: [{ kind: 'teacher', label: 'Lehrkraft' }, { kind: 'tutor', label: 'KI-System' }], nodes: { rows: 2, fill: true }, hideLabels: true }
  ];

  const BANDS = BANDS_CFG.map((b, i) => ({
    ...b,
    y: TOP_PAD + BAND_H / 2 + i * BAND_GAP_Y,
    leftX: LEFT_X,
    rightX: RIGHT_X
  }));

  const STAGE_X = LEFT_X - 10;
  const STAGE_W = BAND_W + 20;
  const LAST_BAND = BANDS[BANDS.length - 1];
  const LOOP_RETURN_Y = LAST_BAND.y + BAND_H / 2 + 46;
  const STAGE_H = LAST_BAND.y + BAND_H / 2 + 86;

  const WINDOWS = [
    [0.00, 0.16],
    [0.20, 0.36],
    [0.40, 0.56],
    [0.60, 0.76],
    [0.80, 1.00]
  ];
  const STEP_T = [1.2, 1.4, 2.8, 4.2, 5.6];
  let CLOSURE_END_T = 6.8;

  const CAMERA_HEIGHTS = [260, 320, 440, 565, STAGE_H];
  const CAMERA_TARGETS = CAMERA_HEIGHTS.map(h => ({
    x: STAGE_X,
    y: 0,
    w: STAGE_W,
    h
  }));

  /* ---- Easing & SVG-Helfer ---- */
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const linRange = (v, a, b) => clamp01((v - a) / (b - a));
  const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
  const easeInOutQuad = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const easeOutBack = t => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);

  function el(tag, attrs = {}, children = []) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    for (const c of children) {
      if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function itemXPositions(band) {
    const firstAi = band.items.findIndex(it => it.kind === 'copilot' || it.kind === 'tutor');
    return band.items.map((_, idx) => {
      const gap = (firstAi > 0 && idx >= firstAi) ? AI_GAP : 0;
      return band.leftX + ICON_START_PX + idx * ICON_SPACING_PX + gap;
    });
  }

  function curvedConnector(x1, y1, x2, y2, midY, r) {
    const dir = x2 < x1 ? -1 : 1;
    const sweep1 = dir < 0 ? 1 : 0;
    const sweep2 = dir < 0 ? 0 : 1;
    return {
      d: `M ${x1} ${y1} L ${x1} ${midY - r} A ${r} ${r} 0 0 ${sweep1} ${x1 + dir * r} ${midY} L ${x2 - dir * r} ${midY} A ${r} ${r} 0 0 ${sweep2} ${x2} ${midY + r} L ${x2} ${y2}`,
      headX: x2,
      headY: y2,
      headAngle: Math.PI / 2
    };
  }

  /* ---- Verbindungspfeile & Rückkopplung vorberechnen ---- */
  const ARROWS = [];
  for (let i = 0; i < BANDS.length - 1; i++) {
    const src = BANDS[i];
    const dst = BANDS[i + 1];
    const sx = src.rightX - 38;
    const sy = src.y + LAGE_R + 6;
    const dstTop = dst.y - BAND_H / 2;
    const midY = dstTop + ((src.y + BAND_H / 2) - dstTop) * 0.36;
    const dstXs = itemXPositions(dst);

    dst.items.forEach((it, idx) => {
      if (it.kind !== 'copilot' && it.kind !== 'tutor') return;
      const dx = dstXs[idx];
      const dy = dst.y - ICON_SIZE / 2 - 4;
      ARROWS.push({
        ...curvedConnector(sx, sy, dx, dy, midY, CURVE_R),
        revealStart: 1.4 * i + 1.25,
        revealDuration: 0.45
      });
    });
  }

  {
    const xs = itemXPositions(LAST_BAND);
    const teacherX = xs[0];
    const teacherBottomY = LAST_BAND.y + ICON_SIZE / 2 + 4;
    const sx = LAST_BAND.rightX - 38;
    const sy = LAST_BAND.y + LAGE_R + 6;
    const r = CURVE_R;
    const rightCornerX = sx - r;
    const leftCornerX = teacherX + r;
    const segW = (rightCornerX - leftCornerX - 28) / 3;

    for (let k = 0; k < 3; k++) {
      const xA = rightCornerX - k * (segW + 14);
      const xB = xA - segW;
      let d;
      if (k === 0) {
        d = `M ${sx} ${sy} L ${sx} ${LOOP_RETURN_Y - r} A ${r} ${r} 0 0 1 ${rightCornerX} ${LOOP_RETURN_Y} L ${xB} ${LOOP_RETURN_Y}`;
      } else if (k === 2) {
        d = `M ${xA} ${LOOP_RETURN_Y} L ${leftCornerX} ${LOOP_RETURN_Y} A ${r} ${r} 0 0 1 ${teacherX} ${LOOP_RETURN_Y - r} L ${teacherX} ${teacherBottomY}`;
      } else {
        d = `M ${xA} ${LOOP_RETURN_Y} L ${xB} ${LOOP_RETURN_Y}`;
      }
      const isLast = k === 2;
      const startT = 6.75 + 0.3 * k;
      CLOSURE_END_T = Math.max(CLOSURE_END_T, startT + 0.42);
      ARROWS.push({
        d,
        headX: isLast ? teacherX : xB,
        headY: isLast ? teacherBottomY : LOOP_RETURN_Y,
        headAngle: isLast ? -Math.PI / 2 : Math.PI,
        revealStart: startT,
        revealDuration: 0.38
      });
    }
  }
  STEP_T.push(CLOSURE_END_T);

  const CLOSURE_FRAME = (() => {
    const ox1 = LAST_BAND.leftX;
    const ox2 = LAST_BAND.rightX;
    const oy1 = LAST_BAND.y - BAND_H / 2;
    const oy2 = LOOP_RETURN_Y + 20;
    const r = BAND_RX;
    const outer = `M ${ox1 + r} ${oy1} L ${ox2 - r} ${oy1} A ${r} ${r} 0 0 1 ${ox2} ${oy1 + r} L ${ox2} ${oy2 - r} A ${r} ${r} 0 0 1 ${ox2 - r} ${oy2} L ${ox1 + r} ${oy2} A ${r} ${r} 0 0 1 ${ox1} ${oy2 - r} L ${ox1} ${oy1 + r} A ${r} ${r} 0 0 1 ${ox1 + r} ${oy1} Z`;

    const ix1 = LAST_BAND.leftX + 94;
    const ix2 = LAST_BAND.rightX - 78;
    const iy1 = LAST_BAND.y + BAND_H / 2;
    const iy2 = LOOP_RETURN_Y - 16;
    const ir = 4;
    const inner = `M ${ix1 + ir} ${iy1} L ${ix2 - ir} ${iy1} A ${ir} ${ir} 0 0 1 ${ix2} ${iy1 + ir} L ${ix2} ${iy2 - ir} A ${ir} ${ir} 0 0 1 ${ix2 - ir} ${iy2} L ${ix1 + ir} ${iy2} A ${ir} ${ir} 0 0 1 ${ix1} ${iy2 - ir} L ${ix1} ${iy1 + ir} A ${ir} ${ir} 0 0 1 ${ix1 + ir} ${iy1} Z`;
    return `${outer} ${inner}`;
  })();

  // Mitte der Aussparung im Schleifenrahmen: dort steht, was die Schleife schließt.
  const CLOSURE_LABEL = {
    x: (LAST_BAND.leftX + 94 + LAST_BAND.rightX - 78) / 2,
    y: (LAST_BAND.y + BAND_H / 2 + LOOP_RETURN_Y - 16) / 2
  };

  /* ---- Symbole & Drei-Kreise-Signatur ---- */
  function createDefs() {
    const defs = el('defs');

    const teacher = el('symbol', { id: 'totl-icon-teacher', viewBox: '0 0 44 44' }, [
      el('path', {
        d: 'M13 35c0-5 2.5-7.6 5.2-9.6-2.4-2-3.7-4.8-3.7-8.2 0-5.8 4.4-10.2 10-10.2 5.4 0 9.4 4.1 9.4 9.7 0 2.1-.5 4-1.3 5.6l2 2.8-2.2 1c-.3 2.9-1.8 4.5-4.4 4.9-.8.1-1.4.6-1.7 1.4l-.6 2.6',
        fill: 'none', stroke: C.white, 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }),
      el('circle', { cx: '26.5', cy: '16.5', r: '1.4', fill: C.white })
    ]);

    const board = el('symbol', { id: 'totl-icon-board', viewBox: '0 0 44 44' }, [
      el('rect', { x: '10', y: '8', width: '24', height: '28', rx: '2', fill: 'none', stroke: C.dia, 'stroke-width': '1.4' }),
      el('line', { x1: '15', y1: '16', x2: '29', y2: '16', stroke: C.dia, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('line', { x1: '15', y1: '22', x2: '26', y2: '22', stroke: C.diaAlt, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('line', { x1: '15', y1: '28', x2: '22', y2: '28', stroke: C.diaAlt, 'stroke-width': '1.3', 'stroke-linecap': 'round' })
    ]);

    const copilot = el('symbol', { id: 'totl-icon-copilot', viewBox: '0 0 44 44' }, [
      el('path', {
        d: 'M9.5 11.5h25v17h-14l-6 5.5v-5.5h-5z',
        fill: 'none', stroke: C.white, 'stroke-width': '1.4', 'stroke-linejoin': 'round'
      }),
      el('circle', { cx: '22', cy: '20', r: '3.2', fill: 'none', stroke: C.dia, 'stroke-width': '1.2' }),
      el('circle', { cx: '22', cy: '20', r: '1.1', fill: C.white })
    ]);

    const tutor = el('symbol', { id: 'totl-icon-tutor', viewBox: '0 0 44 44' }, [
      el('rect', { x: '8.5', y: '10', width: '27', height: '19', rx: '2', fill: 'none', stroke: C.white, 'stroke-width': '1.4' }),
      el('line', { x1: '17', y1: '34', x2: '27', y2: '34', stroke: C.dia, 'stroke-width': '1.4', 'stroke-linecap': 'round' }),
      el('line', { x1: '22', y1: '29', x2: '22', y2: '34', stroke: C.dia, 'stroke-width': '1.4' }),
      el('circle', { cx: '19.5', cy: '19.5', r: '3.8', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.1' }),
      el('circle', { cx: '24.5', cy: '19.5', r: '3.8', fill: 'none', stroke: C.white, 'stroke-width': '1.1' })
    ]);

    defs.append(teacher, board, copilot, tutor);
    return defs;
  }

  function buildLageSignature(cx, cy, level) {
    const g = el('g', { transform: `translate(${cx}, ${cy})` });
    g.appendChild(el('circle', { cx: 0, cy: 0, r: LAGE_R, fill: C.ink, stroke: C.rule, 'stroke-width': '1' }));

    const r = 8.5;
    const c1 = { x: -4.2, y: -2.4 };
    const c2 = { x: 4.2, y: -2.4 };
    const c3 = { x: 0.0, y: 4.9 };

    if (level >= 1) {
      g.appendChild(el('circle', { cx: c1.x, cy: c1.y, r, fill: 'none', stroke: level === 1 ? C.white : C.diaAlt, 'stroke-width': level === 1 ? '1.6' : '1' }));
    }
    if (level >= 2) {
      g.appendChild(el('circle', { cx: c2.x, cy: c2.y, r, fill: 'none', stroke: level === 2 ? C.white : C.diaAlt, 'stroke-width': level === 2 ? '1.6' : '1' }));
    }
    if (level >= 3) {
      g.appendChild(el('circle', { cx: c3.x, cy: c3.y, r, fill: 'none', stroke: C.white, 'stroke-width': '1.35' }));
    }
    if (level >= 4) {
      g.appendChild(el('path', {
        d: 'M0 4.9 A8.5 8.5 0 0 1 -4.2 -2.4 A8.5 8.5 0 0 1 4.2 -2.4 A8.5 8.5 0 0 1 0 4.9 Z',
        fill: C.dia,
        opacity: level === 4 ? '0.65' : '0.92'
      }));
    }
    if (level >= 5) {
      g.appendChild(el('circle', { cx: 0, cy: 0, r: LAGE_R - 3.5, fill: 'none', stroke: C.white, 'stroke-width': '1', 'stroke-dasharray': '2 3' }));
      g.appendChild(el('circle', { cx: 0, cy: 0.2, r: 2.2, fill: C.white }));
    } else {
      g.appendChild(el('circle', { cx: 0, cy: 0.2, r: 1.6, fill: C.white }));
    }

    return g;
  }

  function arrowHead(x, y, angle, color, size = 4.4) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const nx = -sin;
    const bx = x - cos * size;
    const by = y - sin * size;
    return el('polyline', {
      points: `${bx + nx * size},${by + cos * size} ${x},${y} ${bx - nx * size},${by - cos * size}`,
      fill: 'none',
      stroke: color,
      'stroke-width': '1.4',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    });
  }

  /* ---- Klick & Tastatur auf der rechten Schrittliste ---- */
  function jumpToStep(idx) {
    if (sectionEl.dataset.static === 'true') return;
    const rect = sectionEl.getBoundingClientRect();
    const scrollSpan = rect.height - window.innerHeight;
    if (scrollSpan <= 0) return;
    const targetProgress = idx === 4 ? 0.96 : (WINDOWS[idx][0] + WINDOWS[idx][1]) * 0.52;
    window.scrollTo({ top: window.scrollY + rect.top + targetProgress * scrollSpan, behavior: 'smooth' });
  }

  stepEls.forEach((step, idx) => {
    step.addEventListener('click', () => jumpToStep(idx));
    step.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        jumpToStep(idx);
      }
    });
  });

  /* ---- Render-Schleife ---- */
  function render(m, isAnimated) {
    svgEl.replaceChildren();
    svgEl.appendChild(createDefs());

    const bandReveal = i => clamp01((m - 1.4 * i) / 1.2);

    if (isAnimated) {
      let camProgress = 0;
      for (let i = 1; i < WINDOWS.length; i++) {
        const f = clamp01((m - STEP_T[i]) / (STEP_T[i + 1] - STEP_T[i]));
        camProgress += easeOutCubic(linRange(f, 0, 0.35));
      }
      const idx = Math.min(CAMERA_TARGETS.length - 2, Math.floor(camProgress));
      const frac = camProgress - idx;
      const a = CAMERA_TARGETS[idx];
      const b = CAMERA_TARGETS[idx + 1];
      svgEl.setAttribute('preserveAspectRatio', 'xMidYMin meet');
      svgEl.setAttribute('viewBox', `${a.x + (b.x - a.x) * frac} ${a.y + (b.y - a.y) * frac} ${a.w + (b.w - a.w) * frac} ${a.h + (b.h - a.h) * frac}`);
    } else {
      svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svgEl.setAttribute('viewBox', `${STAGE_X} 0 ${STAGE_W} ${STAGE_H}`);
    }

    for (let i = 0; i < BANDS.length - 1; i++) {
      const y = (BANDS[i].y + BANDS[i + 1].y) / 2;
      const op = 0.7 * clamp01(bandReveal(i + 1) / 0.25);
      if (op > 0) {
        svgEl.appendChild(el('line', {
          x1: LEFT_X, y1: y, x2: RIGHT_X, y2: y,
          stroke: C.rule, 'stroke-width': '1', opacity: op
        }));
      }
    }

    const closureOp = easeInOutQuad(clamp01((bandReveal(4) - 0.5) / 0.35));
    if (closureOp > 0) {
      svgEl.appendChild(el('path', {
        d: CLOSURE_FRAME,
        fill: C.raised,
        stroke: C.rule,
        'stroke-width': '1',
        'fill-rule': 'evenodd',
        opacity: closureOp
      }));
      svgEl.appendChild(el('text', {
        x: CLOSURE_LABEL.x,
        y: CLOSURE_LABEL.y,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        class: 'totl-svg-label totl-svg-closure',
        opacity: closureOp
      }, ['Urteil der Lehrkraft']));
    }

    BANDS.forEach((band, idx) => {
      const rev = bandReveal(idx);
      if (rev <= 0.005) return;

      const boxEase = easeInOutQuad(clamp01(rev / 0.85));
      const endEase = easeInOutQuad(clamp01((rev - 0.85) / 0.15));
      const anchorX = band.leftX + ICON_START_PX;
      const curLeft = anchorX + (band.leftX - anchorX) * boxEase;
      const curRight = anchorX + (band.rightX - anchorX) * boxEase;

      const gBand = el('g');

      gBand.appendChild(el('rect', {
        x: curLeft,
        y: band.y - BAND_H / 2,
        width: Math.max(24, curRight - curLeft),
        height: BAND_H,
        rx: BAND_RX,
        ry: BAND_RX,
        fill: C.raised,
        stroke: C.rule,
        'stroke-width': '1'
      }));

      if (boxEase > 0.2) {
        gBand.appendChild(el('text', {
          x: curLeft + 10,
          y: band.y - BAND_H / 2 + 15,
          class: 'totl-svg-idx',
          opacity: clamp01((boxEase - 0.2) / 0.4)
        }, [band.idxLabel]));
      }

      const coverageAtX = x => {
        if (rev < 0.02) return 0;
        if (Math.abs(x - anchorX) < 0.5) return clamp01((rev - 0.04) / 0.12);
        if (x > anchorX) return band.rightX <= anchorX ? 1 : clamp01((boxEase - (x - anchorX) / (band.rightX - anchorX)) / 0.06 + 0.5);
        return band.leftX >= anchorX ? 1 : clamp01((boxEase - (anchorX - x) / (anchorX - band.leftX)) / 0.06 + 0.5);
      };

      const itemXs = itemXPositions(band);
      const targetX = (band.rightX - 38) - LAGE_R - 12;
      const firstAiIdx = band.items.findIndex(it => it.kind === 'copilot' || it.kind === 'tutor');
      const curTipX = anchorX + (band.rightX - anchorX) * boxEase;

      const splitX = firstAiIdx > 0 ? itemXs[firstAiIdx] - 0.5 * ICON_SPACING_PX + 8 : targetX;
      const humanEndX = firstAiIdx > 0 ? splitX : targetX;

      if (firstAiIdx !== 0) {
        const lenH = Math.max(1, humanEndX - anchorX);
        const progH = clamp01((curTipX - anchorX) / lenH);
        const dashLen = lenH + 40;
        gBand.appendChild(el('path', {
          d: `M ${anchorX} ${band.y} L ${humanEndX} ${band.y}`,
          fill: 'none', stroke: C.struct, 'stroke-width': '1.2',
          'stroke-dasharray': `${dashLen} ${dashLen}`,
          'stroke-dashoffset': (1 - progH) * dashLen
        }));
        if (progH >= 0.95) gBand.appendChild(arrowHead(humanEndX, band.y, 0, C.diaAlt, 4.2));
      }

      if (firstAiIdx !== -1) {
        const aiStartX = itemXs[firstAiIdx];
        const lenAI = Math.max(1, targetX - aiStartX);
        const progAI = clamp01((curTipX - aiStartX) / lenAI);
        const dashAI = lenAI + 40;
        if (progAI > 0) {
          gBand.appendChild(el('path', {
            d: `M ${aiStartX} ${band.y + 2.5} L ${targetX} ${band.y + 2.5}`,
            fill: 'none', stroke: C.struct, 'stroke-width': '1.1',
            'stroke-dasharray': `${dashAI} ${dashAI}`, 'stroke-dashoffset': (1 - progAI) * dashAI
          }));
          gBand.appendChild(el('path', {
            d: `M ${aiStartX} ${band.y - 2} L ${targetX} ${band.y - 2}`,
            fill: 'none', stroke: C.white, 'stroke-width': '1.4',
            'stroke-dasharray': `${dashAI} ${dashAI}`, 'stroke-dashoffset': (1 - progAI) * dashAI
          }));
          if (progAI >= 0.95) gBand.appendChild(arrowHead(targetX, band.y - 2, 0, C.white, 4.2));
        }
      }

      if (band.nodes) {
        const wStart = itemXs[itemXs.length - 1] + 44;
        const wEnd = targetX - 18;
        const count = band.nodes.fill
          ? Math.max(1, Math.floor((wEnd - wStart) / NODE_SPACING) + 1)
          : Math.min(3, Math.max(1, Math.floor((wEnd - wStart) / NODE_SPACING) + 1));

        for (let r = 0; r < band.nodes.rows; r++) {
          const offsetY = (r === 0 ? -1 : 1) * 18;
          for (let c = 0; c < count; c++) {
            const wx = wStart + c * NODE_SPACING;
            if (wx > wEnd) break;
            const wy = band.y + offsetY;
            const cov = coverageAtX(wx);
            const pop = clamp01((cov - 0.3) / 0.7);
            const sc = pop <= 0 ? 0 : easeOutBack(pop);
            if (sc <= 0) continue;

            if (endEase > 0) {
              gBand.appendChild(el('line', {
                x1: wx, y1: band.y, x2: wx, y2: wy - Math.sign(offsetY) * 4,
                stroke: C.struct, 'stroke-width': '1', opacity: endEase
              }));
            }
            const gNode = el('g', { transform: `translate(${wx}, ${wy}) scale(${sc})` });
            gNode.appendChild(el('circle', { cx: 0, cy: 0, r: 4.5, fill: C.ink, stroke: C.diaAlt, 'stroke-width': '1.1' }));
            gNode.appendChild(el('circle', { cx: 0, cy: 0, r: 1.5, fill: C.white }));
            gBand.appendChild(gNode);
          }
        }
      }

      band.items.forEach((it, itemIdx) => {
        const ix = itemXs[itemIdx];
        const cov = coverageAtX(ix);
        if (cov <= 0) return;
        const pop = clamp01((cov - 0.3) / 0.7);
        const sc = pop <= 0 ? 0 : easeOutBack(pop);

        gBand.appendChild(el('circle', {
          cx: ix, cy: band.y, r: ICON_SIZE * 0.56,
          fill: C.raised,
          opacity: cov,
          transform: `translate(${ix}, ${band.y}) scale(${sc}) translate(${-ix}, ${-band.y})`
        }));

        gBand.appendChild(el('use', {
          href: `#totl-icon-${it.kind}`,
          x: -ICON_SIZE / 2, y: -ICON_SIZE / 2,
          width: ICON_SIZE, height: ICON_SIZE,
          transform: `translate(${ix}, ${band.y}) scale(${sc})`
        }));

        if (it.label && !band.hideLabels) {
          gBand.appendChild(el('text', {
            x: ix,
            y: band.y + BAND_H / 2 + 16,
            'text-anchor': 'middle',
            class: 'totl-svg-label',
            opacity: cov
          }, [it.label]));
        }
      });

      if (endEase > 0) {
        const sigX = band.rightX - 38;
        const gSig = el('g', {
          transform: `translate(${sigX}, ${band.y}) scale(${endEase}) translate(${-sigX}, ${-band.y})`,
          opacity: endEase
        });
        gSig.appendChild(buildLageSignature(sigX, band.y, band.stageLevel));
        gBand.appendChild(gSig);
      }

      svgEl.appendChild(gBand);
    });

    ARROWS.forEach(arr => {
      const a = clamp01((m - arr.revealStart) / arr.revealDuration);
      if (a <= 0) return;
      const gArr = el('g');
      gArr.appendChild(el('path', {
        d: arr.d,
        fill: 'none',
        stroke: C.white,
        'stroke-width': '1.35',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        pathLength: '1',
        'stroke-dasharray': '1 1',
        'stroke-dashoffset': 1 - a
      }));
      if (a >= 0.96) gArr.appendChild(arrowHead(arr.headX, arr.headY, arr.headAngle, C.white, 4.4));
      svgEl.appendChild(gArr);
    });

    if (bandReveal(4) > 0.05) {
      const rev4 = bandReveal(4);
      const pop4 = clamp01((rev4 - 0.04) / 0.12);
      const sc4 = pop4 <= 0 ? 0 : easeOutBack(clamp01((pop4 - 0.3) / 0.7));
      if (sc4 > 0) {
        const lastXs = itemXPositions(LAST_BAND);
        const lx = lastXs[0];
        const ly = LAST_BAND.y;
        const gTop = el('g', { transform: `translate(${lx}, ${ly}) scale(${sc4})` });
        gTop.appendChild(el('circle', { cx: 0, cy: 0, r: ICON_SIZE * 0.56, fill: C.raised }));
        gTop.appendChild(el('use', { href: '#totl-icon-teacher', x: -ICON_SIZE / 2, y: -ICON_SIZE / 2, width: ICON_SIZE, height: ICON_SIZE }));
        svgEl.appendChild(gTop);
      }
    }
  }

  /* ---- Scroll- & Resize-Logik ---- */
  let targetScroll = 0;
  let smoothScroll = 0;
  let lastRenderedM = -1;
  let lastAnimated = null;
  let rafPending = false;

  const mqWide = window.matchMedia('(min-width: 992px)');
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let isAnimated = mqWide.matches && !mqReduce.matches;

  function scheduleTick() {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(tick);
    }
  }

  function updateMode() {
    isAnimated = mqWide.matches && !mqReduce.matches;
    sectionEl.dataset.static = isAnimated ? 'false' : 'true';
    stepEls.forEach(s => {
      if (isAnimated) {
        s.setAttribute('role', 'button');
        s.setAttribute('tabindex', '0');
      } else {
        s.removeAttribute('role');
        s.removeAttribute('tabindex');
        s.dataset.state = 'active';
      }
    });
    if (!isAnimated) {
      render(CLOSURE_END_T, false);
      lastRenderedM = CLOSURE_END_T;
      lastAnimated = false;
    } else {
      updateTargetScroll();
      scheduleTick();
    }
  }

  function updateTargetScroll() {
    const rect = sectionEl.getBoundingClientRect();
    const span = rect.height - window.innerHeight;
    if (span <= 0) return;
    targetScroll = clamp01(-rect.top / span);
    scheduleTick();
  }

  function tick() {
    rafPending = false;
    if (!isAnimated) return;

    const diff = targetScroll - smoothScroll;
    const settling = Math.abs(diff) >= 4e-4;
    smoothScroll = settling ? smoothScroll + diff * 0.15 : targetScroll;

    let activeIdx = 0;
    for (let i = WINDOWS.length - 1; i >= 0; i--) {
      if (smoothScroll >= WINDOWS[i][0]) { activeIdx = i; break; }
    }
    stepEls.forEach((step, idx) => {
      step.dataset.state = idx === activeIdx ? 'active' : idx < activeIdx ? 'done' : 'upcoming';
    });

    let m = STEP_T[0];
    for (let i = 0; i < WINDOWS.length; i++) {
      m += linRange(smoothScroll, WINDOWS[i][0], WINDOWS[i][1]) * (STEP_T[i + 1] - STEP_T[i]);
    }

    if (Math.abs(m - lastRenderedM) > 1e-4 || lastAnimated !== true) {
      render(m, true);
      lastRenderedM = m;
      lastAnimated = true;
    }

    if (settling) scheduleTick();
  }

  window.addEventListener('scroll', updateTargetScroll, { passive: true });
  window.addEventListener('resize', updateTargetScroll);
  mqWide.addEventListener('change', updateMode);
  mqReduce.addEventListener('change', updateMode);

  updateMode();
})();
