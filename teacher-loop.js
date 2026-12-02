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
  const LEFT_X = 24;
  const BAND_W = 504;
  const RIGHT_X = LEFT_X + BAND_W;         // 528
  const TOP_PAD = 24;
  const BAND_GAP_Y = 128;
  const LAST_EXTRA_GAP = 20;               // Platz für Labels oberhalb Band 05
  const ICON_SIZE = 40;
  const TEACHER_X = LEFT_X + 58;           // 82 — durchgehende Prüf-Achse
  const SIG_X = RIGHT_X - 38;              // 490
  const END_R = 25;
  const BUS_X = RIGHT_X + 16;              // 544 — Sammelschiene 02/03/04 -> 05
  const NODE_SPACING = 24;
  const CURVE_R = 10;

  /* Fünf inhaltlich eigenständige Modi (konsistent zu vier-ki-rollen.html):
     01 Ohne KI:       Lehrkraft -> Material -> Klasse
     02 Co-Pilot:      Lehrkraft <-> Co-Pilot -> geprüftes Material (nur vor der Stunde)
     03 Tutor/Mentor:  Lehrkraft -> Auftrag -> Lernende <-> Tutor/Mentor
     04 Lehrling:      Lehrkraft <-> Lehrling (Irrtum) -> Klasse (prüft & begründet)
     05 Teacher/Loop:  Lehrkraft -> KI-Dialoge <-> Klassendiagnose -> Urteil der Lehrkraft
  */
  const BANDS_CFG = [
    {
      idxLabel: '01',
      stageLevel: 1,
      items: [
        { kind: 'teacher', x: TEACHER_X, halfW: 22, label: 'Lehrkraft' },
        { kind: 'board', x: 204, halfW: 22, label: 'Material' },
        { kind: 'class', x: 334, halfW: 24, label: 'Klasse' }
      ],
      links: [
        { from: 0, to: 1, dir: 'right', tone: 'human' },
        { from: 1, to: 2, dir: 'right', tone: 'human' },
        { from: 2, to: 'end', dir: 'right', tone: 'human' }
      ]
    },
    {
      idxLabel: '02',
      stageLevel: 2,
      items: [
        { kind: 'teacher', x: TEACHER_X, halfW: 22, label: 'Lehrkraft' },
        { kind: 'copilot', x: 204, halfW: 22, label: 'Co-Pilot' },
        { kind: 'board-checked', x: 334, halfW: 22, label: 'Material' }
      ],
      links: [
        { from: 0, to: 1, dir: 'both', tone: 'ai' },
        { from: 1, to: 2, dir: 'right', tone: 'human' },
        { from: 2, to: 'end', dir: 'right', tone: 'human' }
      ]
    },
    {
      idxLabel: '03',
      stageLevel: 3,
      items: [
        { kind: 'teacher', x: TEACHER_X, halfW: 22, label: 'Lehrkraft' },
        { kind: 'board', x: 174, halfW: 22, label: 'Auftrag' },
        { kind: 'nodes', x: 280, cols: 3, rows: 2, halfW: 34, label: 'Lernende' },
        { kind: 'tutor', x: 388, halfW: 22, label: 'Tutor/Mentor' }
      ],
      links: [
        { from: 0, to: 1, dir: 'right', tone: 'human' },
        { from: 1, to: 2, dir: 'right', tone: 'human' },
        { from: 2, to: 3, dir: 'both', tone: 'ai' },
        { from: 3, to: 'end', dir: 'right', tone: 'ai' }
      ]
    },
    {
      idxLabel: '04',
      stageLevel: 4,
      items: [
        { kind: 'teacher', x: TEACHER_X, halfW: 22, label: 'Lehrkraft' },
        { kind: 'apprentice', x: 204, halfW: 22, label: 'Lehrling' },
        { kind: 'class', x: 334, halfW: 24, label: 'Klasse' }
      ],
      links: [
        { from: 0, to: 1, dir: 'both', tone: 'ai' },
        { from: 1, to: 2, dir: 'right', tone: 'ai' },
        { from: 2, to: 'end', dir: 'right', tone: 'human' }
      ]
    },
    {
      idxLabel: '05',
      stageLevel: 5,
      labelsAbove: true,
      items: [
        { kind: 'teacher', x: TEACHER_X, halfW: 22, label: 'Lehrkraft' },
        { kind: 'tutor', x: 174, halfW: 22, label: 'KI-Dialoge' },
        { kind: 'nodes', x: 328, cols: 7, rows: 2, halfW: 82, label: 'Klassendiagnose' }
      ],
      links: [
        { from: 0, to: 1, dir: 'right', tone: 'human' },
        { from: 1, to: 2, dir: 'both', tone: 'ai' },
        { from: 2, to: 'end', dir: 'right', tone: 'ai' }
      ]
    }
  ];

  const BANDS = BANDS_CFG.map((b, i) => ({
    ...b,
    y: TOP_PAD + BAND_H / 2 + i * BAND_GAP_Y + (i === BANDS_CFG.length - 1 ? LAST_EXTRA_GAP : 0),
    leftX: LEFT_X,
    rightX: RIGHT_X
  }));

  const STAGE_X = LEFT_X - 10;
  const STAGE_W = (BUS_X - STAGE_X) + 14;  // 544
  const LAST_BAND = BANDS[BANDS.length - 1];
  const LOOP_RETURN_Y = LAST_BAND.y + BAND_H / 2 + 46;
  const STAGE_H = LAST_BAND.y + BAND_H / 2 + 86;

  /* Letztes Fenster schließt bei 0.93 ab — 0.93..1.00 bleibt ruhiges Plateau
     mit vollständig geschlossener Rückkopplung. */
  const WINDOWS = [
    [0.00, 0.16],
    [0.20, 0.36],
    [0.40, 0.56],
    [0.60, 0.76],
    [0.80, 0.93]
  ];
  const STEP_T = [1.2, 1.4, 2.8, 4.2, 5.6];
  let CLOSURE_END_T = 7.4;

  const CAMERA_HEIGHTS = [255, 320, 445, 575, STAGE_H];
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

  /* ---- Vertikale Prüf-Achse (Lehrkraft 01 -> 05) ---- */
  const SPINE_SEGMENTS = [];
  for (let i = 0; i < BANDS.length - 1; i++) {
    const src = BANDS[i];
    const dst = BANDS[i + 1];
    const y1 = src.y + BAND_H / 2 + 23;
    const y2 = dst.labelsAbove ? dst.y - BAND_H / 2 - 27 : dst.y - BAND_H / 2 - 3;
    SPINE_SEGMENTS.push({
      x: TEACHER_X,
      y1,
      y2,
      revealStart: 1.4 * i + 1.15,
      revealDuration: 0.4
    });
  }

  /* ---- Rechte Sammelschiene (Vorbereitung 02 + Dialoge 03 + Lehrling 04 -> 05) ---- */
  const BUS_PATHS = [];
  {
    const r = 8;
    const dstY = LAST_BAND.y;
    const dstTipX = SIG_X + END_R + 5; // 520, knapp rechts am Endkreis von Band 05

    // 02 -> Stamm bis 03
    BUS_PATHS.push({
      d: `M ${RIGHT_X} ${BANDS[1].y} L ${BUS_X - r} ${BANDS[1].y} A ${r} ${r} 0 0 1 ${BUS_X} ${BANDS[1].y + r} L ${BUS_X} ${BANDS[2].y + r}`,
      revealStart: 5.95,
      revealDuration: 0.35,
      tone: 'subtle'
    });
    // 03 -> Zubringer + Stamm bis 04
    BUS_PATHS.push({
      d: `M ${RIGHT_X} ${BANDS[2].y} L ${BUS_X - r} ${BANDS[2].y} A ${r} ${r} 0 0 1 ${BUS_X} ${BANDS[2].y + r} L ${BUS_X} ${BANDS[3].y + r}`,
      revealStart: 6.12,
      revealDuration: 0.35,
      tone: 'subtle'
    });
    // 04 -> Zubringer + Einmündung in Band 05
    BUS_PATHS.push({
      d: `M ${RIGHT_X} ${BANDS[3].y} L ${BUS_X - r} ${BANDS[3].y} A ${r} ${r} 0 0 1 ${BUS_X} ${BANDS[3].y + r} L ${BUS_X} ${dstY - r} A ${r} ${r} 0 0 1 ${BUS_X - r} ${dstY} L ${dstTipX} ${dstY}`,
      headX: dstTipX,
      headY: dstY,
      headAngle: Math.PI,
      revealStart: 6.28,
      revealDuration: 0.4,
      tone: 'accent'
    });
  }

  /* ---- Rückkopplungspfeil in Band 05 („Urteil der Lehrkraft") ---- */
  const LOOP_ARROWS = [];
  {
    const teacherBottomY = LAST_BAND.y + ICON_SIZE / 2 + 4;
    const sx = SIG_X;
    const sy = LAST_BAND.y + END_R + 6;
    const r = CURVE_R;
    const rightCornerX = sx - r;
    const leftCornerX = TEACHER_X + r;
    const segW = (rightCornerX - leftCornerX - 28) / 3;

    for (let k = 0; k < 3; k++) {
      const xA = rightCornerX - k * (segW + 14);
      const xB = xA - segW;
      let d;
      if (k === 0) {
        d = `M ${sx} ${sy} L ${sx} ${LOOP_RETURN_Y - r} A ${r} ${r} 0 0 1 ${rightCornerX} ${LOOP_RETURN_Y} L ${xB} ${LOOP_RETURN_Y}`;
      } else if (k === 2) {
        d = `M ${xA} ${LOOP_RETURN_Y} L ${leftCornerX} ${LOOP_RETURN_Y} A ${r} ${r} 0 0 1 ${TEACHER_X} ${LOOP_RETURN_Y - r} L ${TEACHER_X} ${teacherBottomY}`;
      } else {
        d = `M ${xA} ${LOOP_RETURN_Y} L ${xB} ${LOOP_RETURN_Y}`;
      }
      const isLast = k === 2;
      const startT = 6.55 + 0.28 * k;
      CLOSURE_END_T = Math.max(CLOSURE_END_T, startT + 0.38);
      LOOP_ARROWS.push({
        d,
        headX: isLast ? TEACHER_X : xB,
        headY: isLast ? teacherBottomY : LOOP_RETURN_Y,
        headAngle: isLast ? -Math.PI / 2 : Math.PI,
        revealStart: startT,
        revealDuration: 0.35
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

  const CLOSURE_LABEL = {
    x: (LAST_BAND.leftX + 94 + LAST_BAND.rightX - 78) / 2,
    y: (LAST_BAND.y + BAND_H / 2 + LOOP_RETURN_Y - 16) / 2
  };

  /* ---- Symbole ---- */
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

    const boardChecked = el('symbol', { id: 'totl-icon-board-checked', viewBox: '0 0 44 44' }, [
      el('rect', { x: '10', y: '8', width: '24', height: '28', rx: '2', fill: 'none', stroke: C.dia, 'stroke-width': '1.4' }),
      el('line', { x1: '15', y1: '15.5', x2: '29', y2: '15.5', stroke: C.dia, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('line', { x1: '15', y1: '21.5', x2: '25', y2: '21.5', stroke: C.diaAlt, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('circle', { cx: '30', cy: '30', r: '6.5', fill: C.raised, stroke: C.white, 'stroke-width': '1.3' }),
      el('polyline', {
        points: '27.2,30 29.2,32 33,28.2',
        fill: 'none', stroke: C.white, 'stroke-width': '1.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      })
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
      el('circle', { cx: '19.5', cy: '19.5', r: '3.6', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.1' }),
      el('circle', { cx: '24.5', cy: '19.5', r: '3.6', fill: 'none', stroke: C.white, 'stroke-width': '1.1' })
    ]);

    /* Lehrling: Monitor mit gezieltem Fehler-/Abweichungszeichen (durchkreuzter Knoten) */
    const apprentice = el('symbol', { id: 'totl-icon-apprentice', viewBox: '0 0 44 44' }, [
      el('rect', { x: '8.5', y: '10', width: '27', height: '19', rx: '2', fill: 'none', stroke: C.white, 'stroke-width': '1.4' }),
      el('line', { x1: '17', y1: '34', x2: '27', y2: '34', stroke: C.dia, 'stroke-width': '1.4', 'stroke-linecap': 'round' }),
      el('line', { x1: '22', y1: '29', x2: '22', y2: '34', stroke: C.dia, 'stroke-width': '1.4' }),
      el('path', {
        d: 'M14 23l5-5 4 3 6.5-6',
        fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '2.5 2'
      }),
      el('line', { x1: '26.5', y1: '14.5', x2: '31.5', y2: '19.5', stroke: C.white, 'stroke-width': '1.4', 'stroke-linecap': 'round' }),
      el('line', { x1: '31.5', y1: '14.5', x2: '26.5', y2: '19.5', stroke: C.white, 'stroke-width': '1.4', 'stroke-linecap': 'round' })
    ]);

    /* Klasse: drei stilisierte Personen im Plenum */
    const klass = el('symbol', { id: 'totl-icon-class', viewBox: '0 0 44 44' }, [
      el('circle', { cx: '12.5', cy: '17', r: '3.2', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.3' }),
      el('path', { d: 'M7.5 31c0-3.4 2.2-5.4 5-5.4 1.3 0 2.5.4 3.3 1.1', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('circle', { cx: '31.5', cy: '17', r: '3.2', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.3' }),
      el('path', { d: 'M36.5 31c0-3.4-2.2-5.4-5-5.4-1.3 0-2.5.4-3.3 1.1', fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.3', 'stroke-linecap': 'round' }),
      el('circle', { cx: '22', cy: '15.5', r: '4', fill: C.raised, stroke: C.white, 'stroke-width': '1.4' }),
      el('path', { d: 'M14.5 33c0-4.4 3.3-7 7.5-7s7.5 2.6 7.5 7', fill: 'none', stroke: C.white, 'stroke-width': '1.4', 'stroke-linecap': 'round' })
    ]);

    defs.append(teacher, board, boardChecked, copilot, tutor, apprentice, klass);
    return defs;
  }

  /* Eigenständiges Stufen-Endsymbol (entkoppelt vom Mathematik/Philosophie/KI-Lage-Zeichen) */
  function buildStageSeal(cx, cy, level) {
    const g = el('g', { transform: `translate(${cx}, ${cy})` });
    g.appendChild(el('circle', { cx: 0, cy: 0, r: END_R, fill: C.ink, stroke: C.rule, 'stroke-width': '1' }));

    if (level === 1) {
      // Direkte Steuerung im Raum: schlichter Kreis mit Fokus-Kern
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 9.5, fill: 'none', stroke: C.dia, 'stroke-width': '1.35' }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 2, fill: C.white }));
    } else if (level === 2) {
      // Geprüft vor der Stunde: Ring mit Prüf-Haken
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 10.5, fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.2' }));
      g.appendChild(el('polyline', {
        points: '-4.8,0.4 -1.4,3.8 5.2,-3.4',
        fill: 'none', stroke: C.white, 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));
    } else if (level === 3) {
      // Dialogische Begleitung: zwei gegenläufige Bögen im Austausch
      g.appendChild(el('path', {
        d: 'M -8 -3 A 9.5 9.5 0 0 1 8 -3',
        fill: 'none', stroke: C.white, 'stroke-width': '1.4', 'stroke-linecap': 'round'
      }));
      g.appendChild(el('polyline', {
        points: '5.5,-5.8 8.3,-2.8 5.2,-0.6',
        fill: 'none', stroke: C.white, 'stroke-width': '1.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));
      g.appendChild(el('path', {
        d: 'M 8 3 A 9.5 9.5 0 0 1 -8 3',
        fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.4', 'stroke-linecap': 'round'
      }));
      g.appendChild(el('polyline', {
        points: '-5.5,5.8 -8.3,2.8 -5.2,0.6',
        fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.25', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 1.6, fill: C.white }));
    } else if (level === 4) {
      // Arbeit am gezielten Irrtum: geöffneter Ring + korrigierende Prüfmarke
      g.appendChild(el('circle', {
        cx: 0, cy: 0, r: 10.5, fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.2', 'stroke-dasharray': '4.5 3'
      }));
      g.appendChild(el('line', { x1: -6, y1: 6, x2: 6, y2: -6, stroke: C.struct, 'stroke-width': '1.1' }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 4.2, fill: C.ink, stroke: C.white, 'stroke-width': '1.4' }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 1.4, fill: C.white }));
    } else {
      // Teacher on the Loop: geschlossener Prüfring mit Außenkreis & Kern
      g.appendChild(el('circle', {
        cx: 0, cy: 0, r: END_R - 4, fill: 'none', stroke: C.white, 'stroke-width': '1', 'stroke-dasharray': '2 3'
      }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 11, fill: 'none', stroke: C.dia, 'stroke-width': '1.35' }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 5.5, fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.1' }));
      g.appendChild(el('circle', { cx: 0, cy: 0, r: 2.2, fill: C.white }));
    }

    return g;
  }

  function arrowHead(x, y, angle, color, size = 4.2) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const nx = -sin;
    const bx = x - cos * size;
    const by = y - sin * size;
    return el('polyline', {
      points: `${bx + nx * size},${by + cos * size} ${x},${y} ${bx - nx * size},${by - cos * size}`,
      fill: 'none',
      stroke: color,
      'stroke-width': '1.35',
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

    /* Horizontale Trennlinien zwischen den Bändern */
    for (let i = 0; i < BANDS.length - 1; i++) {
      const y = (BANDS[i].y + BANDS[i + 1].y) / 2;
      const op = 0.65 * clamp01(bandReveal(i + 1) / 0.25);
      if (op > 0) {
        svgEl.appendChild(el('line', {
          x1: LEFT_X, y1: y, x2: RIGHT_X, y2: y,
          stroke: C.rule, 'stroke-width': '1', opacity: op
        }));
      }
    }

    /* Linke vertikale Prüf-Achse unter „Lehrkraft" */
    SPINE_SEGMENTS.forEach(seg => {
      const a = clamp01((m - seg.revealStart) / seg.revealDuration);
      if (a <= 0) return;
      const curY2 = seg.y1 + (seg.y2 - seg.y1) * a;
      svgEl.appendChild(el('line', {
        x1: seg.x, y1: seg.y1, x2: seg.x, y2: curY2,
        stroke: C.struct, 'stroke-width': '1.2', 'stroke-dasharray': '3 3',
        opacity: 0.9
      }));
      if (a >= 0.95) {
        svgEl.appendChild(el('circle', {
          cx: seg.x, cy: seg.y2, r: 2, fill: C.diaAlt
        }));
      }
    });

    /* Schleifenrahmen in Band 05 */
    const closureOp = easeInOutQuad(clamp01((bandReveal(4) - 0.45) / 0.35));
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

    /* Die 5 Bänder */
    BANDS.forEach((band, idx) => {
      const rev = bandReveal(idx);
      if (rev <= 0.005) return;

      const boxEase = easeInOutQuad(clamp01(rev / 0.85));
      const endEase = easeInOutQuad(clamp01((rev - 0.85) / 0.15));
      const anchorX = TEACHER_X;
      const curLeft = anchorX + (band.leftX - anchorX) * boxEase;
      const curRight = anchorX + (band.rightX - anchorX) * boxEase;
      const curTipX = anchorX + (band.rightX - anchorX) * boxEase;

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

      /* Verbindungen innerhalb des Bandes */
      const targetEndX = SIG_X - END_R - 8;
      band.links.forEach(link => {
        const srcItem = band.items[link.from];
        const x1 = srcItem.x + srcItem.halfW + 4;
        const x2 = link.to === 'end'
          ? targetEndX
          : band.items[link.to].x - band.items[link.to].halfW - 6;

        if (x2 <= x1 + 4) return;
        const len = x2 - x1;
        const prog = clamp01((curTipX - x1) / len);
        if (prog <= 0) return;

        const dashLen = len + 30;
        const isAi = link.tone === 'ai';
        const mainColor = isAi ? C.white : C.diaAlt;
        const lineColor = isAi ? C.white : C.struct;

        if (link.dir === 'both') {
          // Oberer Pfeil: links -> rechts
          const yTop = band.y - 4.5;
          gBand.appendChild(el('path', {
            d: `M ${x1} ${yTop} L ${x2} ${yTop}`,
            fill: 'none', stroke: lineColor, 'stroke-width': isAi ? '1.35' : '1.2',
            'stroke-dasharray': `${dashLen} ${dashLen}`,
            'stroke-dashoffset': (1 - prog) * dashLen
          }));
          if (prog >= 0.95) gBand.appendChild(arrowHead(x2, yTop, 0, mainColor, 3.8));

          // Unterer Pfeil: rechts -> links (Prüfung / Rückmeldung)
          const yBot = band.y + 4.5;
          const backProg = clamp01((prog - 0.15) / 0.85);
          if (backProg > 0) {
            gBand.appendChild(el('path', {
              d: `M ${x2} ${yBot} L ${x1} ${yBot}`,
              fill: 'none', stroke: C.diaAlt, 'stroke-width': '1.15',
              'stroke-dasharray': `${dashLen} ${dashLen}`,
              'stroke-dashoffset': (1 - backProg) * dashLen
            }));
            if (backProg >= 0.95) gBand.appendChild(arrowHead(x1, yBot, Math.PI, C.diaAlt, 3.8));
          }
        } else {
          gBand.appendChild(el('path', {
            d: `M ${x1} ${band.y} L ${x2} ${band.y}`,
            fill: 'none', stroke: lineColor, 'stroke-width': isAi ? '1.35' : '1.2',
            'stroke-dasharray': `${dashLen} ${dashLen}`,
            'stroke-dashoffset': (1 - prog) * dashLen
          }));
          if (prog >= 0.95) gBand.appendChild(arrowHead(x2, band.y, 0, mainColor, 4.0));
        }
      });

      /* Elemente (Icons & Knotencluster) */
      band.items.forEach(it => {
        const cov = coverageAtX(it.x);
        if (cov <= 0) return;

        if (it.kind === 'nodes') {
          const totalW = (it.cols - 1) * NODE_SPACING;
          const startX = it.x - totalW / 2;
          const spineProg = clamp01((curTipX - (startX - 8)) / Math.max(1, totalW + 16));

          if (spineProg > 0) {
            gBand.appendChild(el('line', {
              x1: startX - 6, y1: band.y,
              x2: startX - 6 + (totalW + 12) * spineProg, y2: band.y,
              stroke: C.struct, 'stroke-width': '1.1'
            }));
          }

          for (let r = 0; r < it.rows; r++) {
            const offsetY = (r === 0 ? -1 : 1) * 18;
            for (let c = 0; c < it.cols; c++) {
              const wx = startX + c * NODE_SPACING;
              const wy = band.y + offsetY;
              const nCov = coverageAtX(wx);
              const pop = clamp01((nCov - 0.3) / 0.7);
              const sc = pop <= 0 ? 0 : easeOutBack(pop);
              if (sc <= 0) continue;

              gBand.appendChild(el('line', {
                x1: wx, y1: band.y, x2: wx, y2: wy - Math.sign(offsetY) * 4.5,
                stroke: C.struct, 'stroke-width': '1', opacity: pop
              }));

              const gNode = el('g', { transform: `translate(${wx}, ${wy}) scale(${sc})` });
              gNode.appendChild(el('circle', { cx: 0, cy: 0, r: 4.4, fill: C.ink, stroke: C.diaAlt, 'stroke-width': '1.1' }));
              gNode.appendChild(el('circle', { cx: 0, cy: 0, r: 1.5, fill: C.white }));
              gBand.appendChild(gNode);
            }
          }
        } else {
          const pop = clamp01((cov - 0.3) / 0.7);
          const sc = pop <= 0 ? 0 : easeOutBack(pop);

          gBand.appendChild(el('circle', {
            cx: it.x, cy: band.y, r: ICON_SIZE * 0.56,
            fill: C.raised,
            opacity: cov,
            transform: `translate(${it.x}, ${band.y}) scale(${sc}) translate(${-it.x}, ${-band.y})`
          }));

          gBand.appendChild(el('use', {
            href: `#totl-icon-${it.kind}`,
            x: -ICON_SIZE / 2, y: -ICON_SIZE / 2,
            width: ICON_SIZE, height: ICON_SIZE,
            transform: `translate(${it.x}, ${band.y}) scale(${sc})`
          }));
        }

        if (it.label) {
          const labelY = band.labelsAbove
            ? band.y - BAND_H / 2 - 11
            : band.y + BAND_H / 2 + 16;
          gBand.appendChild(el('text', {
            x: it.x,
            y: labelY,
            'text-anchor': 'middle',
            class: 'totl-svg-label',
            opacity: cov
          }, [it.label]));
        }
      });

      /* Rechtes Stufen-Endsymbol */
      if (endEase > 0) {
        const gSig = el('g', {
          transform: `translate(${SIG_X}, ${band.y}) scale(${endEase}) translate(${-SIG_X}, ${-band.y})`,
          opacity: endEase
        });
        gSig.appendChild(buildStageSeal(SIG_X, band.y, band.stageLevel));
        gBand.appendChild(gSig);
      }

      svgEl.appendChild(gBand);
    });

    /* Rechte Sammelschiene (02, 03, 04 -> 05) */
    BUS_PATHS.forEach(bp => {
      const a = clamp01((m - bp.revealStart) / bp.revealDuration);
      if (a <= 0) return;
      svgEl.appendChild(el('path', {
        d: bp.d,
        fill: 'none',
        stroke: C.diaAlt,
        'stroke-width': '1.2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        pathLength: '1',
        'stroke-dasharray': '1 1',
        'stroke-dashoffset': 1 - a
      }));
      if (bp.headX !== undefined && a >= 0.95) {
        svgEl.appendChild(arrowHead(bp.headX, bp.headY, bp.headAngle, C.dia, 4.0));
      }
    });

    /* Rückkopplungspfeile in Band 05 */
    LOOP_ARROWS.forEach(arr => {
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

    /* Lehrkraft-Icon in Band 05 sauber über dem ankommenden Rückkopplungspfeil halten */
    if (bandReveal(4) > 0.05) {
      const rev4 = bandReveal(4);
      const pop4 = clamp01((rev4 - 0.04) / 0.12);
      const sc4 = pop4 <= 0 ? 0 : easeOutBack(clamp01((pop4 - 0.3) / 0.7));
      if (sc4 > 0) {
        const gTop = el('g', { transform: `translate(${TEACHER_X}, ${LAST_BAND.y}) scale(${sc4})` });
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
