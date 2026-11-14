/* ==========================================================================
   Grafik-Werkstatt — Stufe 1 (michaelschippers.de)
   Reines Client-side SVG/JS ohne externe Abhängigkeiten, funktioniert auch
   offline via file://. Alle SVGs nutzen physische mm-Einheiten, explizite
   Inline-Attribute, keine <pattern>/<clipPath>/<marker>/<foreignObject> und
   kein dominant-baseline, damit Word, LibreOffice, Inkscape und Browser-Druck
   identisch und maßstabstreu rendern.
   ========================================================================== */
(() => {
  "use strict";

  const XMLNS = "http://www.w3.org/2000/svg";
  const FONT_STACK = "Arial, Helvetica, sans-serif";

  /* ========================================================================
     1. Mathematik- & Formatierungs-Helfer (Dezimalkomma, Brüche, Parser)
     ======================================================================== */
  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b !== 0) { const t = b; b = a % b; a = t; }
    return a || 1;
  }

  function formatNumberDE(v, maxDecimals = 4) {
    if (!Number.isFinite(v)) return "";
    if (Math.abs(v) < 1e-10) return "0";
    const rounded = Number(v.toFixed(maxDecimals));
    if (Object.is(rounded, -0) || rounded === 0) return "0";
    const neg = rounded < 0 ? "\u2212" : "";
    const absStr = Math.abs(rounded).toString().replace(".", ",");
    return neg + absStr;
  }

  function parseNumberDE(raw) {
    if (typeof raw === "number") return raw;
    if (raw == null) return NaN;
    let s = String(raw).trim()
      .replace(/\u2212/g, "-")
      .replace(/\s+/g, "")
      .replace(/,/g, ".");
    if (!s) return NaN;
    if (s.endsWith("%")) {
      const n = parseFloat(s.slice(0, -1));
      return Number.isFinite(n) ? n / 100 : NaN;
    }
    const fracMatch = s.match(/^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/);
    if (fracMatch) {
      const n = parseFloat(fracMatch[1]);
      const d = parseFloat(fracMatch[2]);
      return d !== 0 ? n / d : NaN;
    }
    if (/^[+-]?(\d+)?pi$/i.test(s)) {
      const k = s.replace(/pi$/i, "");
      const factor = (k === "" || k === "+") ? 1 : (k === "-" ? -1 : parseFloat(k));
      return factor * Math.PI;
    }
    const piDiv = s.match(/^([+-]?\d*)pi\/(\d+)$/i);
    if (piDiv) {
      const k = piDiv[1];
      const factor = (k === "" || k === "+") ? 1 : (k === "-" ? -1 : parseFloat(k));
      return (factor * Math.PI) / parseFloat(piDiv[2]);
    }
    const val = Number(s);
    return Number.isFinite(val) ? val : NaN;
  }

  function parseRational(raw) {
    const s = String(raw == null ? "" : raw).trim().replace(/\u2212/g, "-").replace(/\s+/g, "");
    if (!s) return { valid: false, value: NaN, isFraction: false, isPercent: false };
    const frac = s.match(/^([+-]?\d+)\/([+-]?\d+)$/);
    if (frac) {
      let num = parseInt(frac[1], 10);
      let den = parseInt(frac[2], 10);
      if (den === 0) return { valid: false, value: NaN, isFraction: false, isPercent: false };
      if (den < 0) { num = -num; den = -den; }
      const g = gcd(num, den);
      return { valid: true, num: num / g, den: den / g, value: num / den, isFraction: true, isPercent: false };
    }
    const isPercent = s.endsWith("%");
    const val = parseNumberDE(s);
    if (!Number.isFinite(val)) return { valid: false, value: NaN, isFraction: false, isPercent: false };
    // Versuche exakten Bruch für gängige Dezimalwerte bei Brüchen
    const approx = toCleanRational(val, 1000);
    return { valid: true, num: approx.num, den: approx.den, value: val, isFraction: false, isPercent };
  }

  function toCleanRational(x, maxDen = 64) {
    if (!Number.isFinite(x)) return { num: 0, den: 1 };
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    let bestN = Math.round(ax), bestD = 1, bestErr = Math.abs(ax - bestN);
    for (let d = 1; d <= maxDen; d++) {
      const n = Math.round(ax * d);
      const err = Math.abs(ax - n / d);
      if (err < bestErr - 1e-12) {
        bestN = n; bestD = d; bestErr = err;
        if (err < 1e-9) break;
      }
    }
    const g = gcd(bestN, bestD);
    return { num: sign * (bestN / g), den: bestD / g, exact: bestErr < 1e-6 };
  }

  function formatRationalText(r, asPercent = false) {
    if (!r || !r.valid) return "";
    if (r.isFraction) {
      if (r.den === 1) return formatNumberDE(r.num, 4);
      return `${r.num < 0 ? "\u2212" : ""}${Math.abs(r.num)}/${r.den}`;
    }
    if (asPercent || r.isPercent) {
      return formatNumberDE(r.value * 100, 2) + " %";
    }
    return formatNumberDE(r.value, 4);
  }

  /* ---------- Sicherer Recursive-Descent-Formelparser (ohne eval) ---------- */
  function compileMathExpr(rawExpr) {
    const src = String(rawExpr || "")
      .trim()
      .replace(/\u2212/g, "-")
      .replace(/·/g, "*")
      .replace(/,/g, ".");
    if (!src) return { ok: false, error: "Leerer Term" };

    // Tokenizer
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        let numStr = "";
        let dots = 0;
        while (i < src.length && /[0-9.]/.test(src[i])) {
          if (src[i] === ".") dots++;
          numStr += src[i++];
        }
        if (dots > 1 || numStr === ".") return { ok: false, error: `Ungültige Zahl: ${numStr}` };
        tokens.push({ type: "num", value: parseFloat(numStr) });
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        let id = "";
        while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) id += src[i++];
        const low = id.toLowerCase();
        if (low === "x" || low === "t") {
          tokens.push({ type: "var" });
        } else if (low === "pi") {
          tokens.push({ type: "num", value: Math.PI });
        } else if (low === "e") {
          tokens.push({ type: "num", value: Math.E });
        } else if (["sin", "cos", "tan", "sqrt", "abs", "ln", "log", "exp"].includes(low)) {
          tokens.push({ type: "fn", value: low });
        } else {
          // Z.B. "2x" war bereits Zahl+id, aber "ax" ist unbekannt
          return { ok: false, error: `Unbekannt: ${id}` };
        }
        continue;
      }
      if ("+-*/^()".includes(ch)) {
        tokens.push({ type: "op", value: ch });
        i++;
        continue;
      }
      return { ok: false, error: `Ungültiges Zeichen: ${ch}` };
    }

    // Implizite Multiplikation einfügen: Zahl/Var/`)` gefolgt von `(`/Var/Fn/Zahl(nach `)`)
    const expanded = [];
    for (let k = 0; k < tokens.length; k++) {
      const cur = tokens[k];
      if (k > 0) {
        const prev = tokens[k - 1];
        const prevEndsValue = prev.type === "num" || prev.type === "var" || (prev.type === "op" && prev.value === ")");
        const curStartsValue = cur.type === "var" || cur.type === "fn" || cur.type === "num" || (cur.type === "op" && cur.value === "(");
        if (prevEndsValue && curStartsValue) {
          expanded.push({ type: "op", value: "*" });
        }
      }
      expanded.push(cur);
    }

    let pos = 0;
    const peek = () => expanded[pos];
    const consume = () => expanded[pos++];

    function parseExpr() {
      let left = parseTerm();
      while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
        const op = consume().value;
        const right = parseTerm();
        const l = left, r = right;
        left = op === "+" ? (x => l(x) + r(x)) : (x => l(x) - r(x));
      }
      return left;
    }

    function parseTerm() {
      let left = parseUnary();
      while (peek() && peek().type === "op" && (peek().value === "*" || peek().value === "/")) {
        const op = consume().value;
        const right = parseUnary();
        const l = left, r = right;
        left = op === "*" ? (x => l(x) * r(x)) : (x => l(x) / r(x));
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
        const op = consume().value;
        const inner = parseUnary();
        return op === "-" ? (x => -inner(x)) : inner;
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (peek() && peek().type === "op" && peek().value === "^") {
        consume();
        const exp = parseUnary(); // rechtsassoziativ: -x^2 = -(x^2), x^-2 = x^(-2)
        return (x => Math.pow(base(x), exp(x)));
      }
      return base;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error("Unerwartetes Term-Ende");
      if (tok.type === "num") {
        consume();
        const v = tok.value;
        return () => v;
      }
      if (tok.type === "var") {
        consume();
        return (x) => x;
      }
      if (tok.type === "fn") {
        consume();
        if (!peek() || peek().type !== "op" || peek().value !== "(") {
          throw new Error(`Klammer nach ${tok.value} fehlt`);
        }
        consume();
        const arg = parseExpr();
        if (!peek() || peek().type !== "op" || peek().value !== ")") {
          throw new Error(`Schließende Klammer für ${tok.value} fehlt`);
        }
        consume();
        const fnMap = {
          sin: Math.sin,
          cos: Math.cos,
          tan: Math.tan,
          sqrt: Math.sqrt,
          abs: Math.abs,
          ln: Math.log,
          log: Math.log10,
          exp: Math.exp
        };
        const f = fnMap[tok.value];
        return (x) => f(arg(x));
      }
      if (tok.type === "op" && tok.value === "(") {
        consume();
        const inner = parseExpr();
        if (!peek() || peek().type !== "op" || peek().value !== ")") {
          throw new Error("Schließende Klammer fehlt");
        }
        consume();
        return inner;
      }
      throw new Error("Syntaxfehler");
    }

    try {
      const fn = parseExpr();
      if (pos < expanded.length) {
        return { ok: false, error: "Unerwartetes Zeichen am Ende" };
      }
      return { ok: true, fn };
    } catch (err) {
      return { ok: false, error: err.message || "Ungültiger Term" };
    }
  }

  /* ========================================================================
     2. Office-feste SVG-Grundbausteine (mm-Einheiten, kein dominant-baseline)
     ======================================================================== */
  function escXml(s) {
    return String(s == null ? "" : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function svgWrap(wMm, hMm, inner, { bg = "#ffffff", title = "" } = {}) {
    const w = Number(wMm.toFixed(2));
    const h = Number(hMm.toFixed(2));
    const titleTag = title ? `<title>${escXml(title)}</title>` : "";
    const bgRect = bg ? `<rect x="0" y="0" width="${w}" height="${h}" fill="${bg}"/>` : "";
    return `<svg xmlns="${XMLNS}" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${titleTag}${bgRect}${inner}</svg>`;
  }

  function arrowHead(x, y, angleRad, sizeMm = 2.4, color = "#1b1c1e") {
    const back = sizeMm;
    const halfW = sizeMm * 0.42;
    const cos = Math.cos(angleRad), sin = Math.sin(angleRad);
    const bx = x - cos * back, by = y - sin * back;
    const lx = bx - sin * halfW, ly = by + cos * halfW;
    const rx = bx + sin * halfW, ry = by - cos * halfW;
    return `<polygon points="${x.toFixed(2)},${y.toFixed(2)} ${lx.toFixed(2)},${ly.toFixed(2)} ${rx.toFixed(2)},${ry.toFixed(2)}" fill="${color}"/>`;
  }

  function svgText(x, yCenter, text, {
    size = 3.2,
    anchor = "middle",
    weight = "400",
    style = "normal",
    color = "#1b1c1e",
    pill = false,
    pillPadX = 0.8,
    pillPadY = 0.5,
    pillFill = "#ffffff"
  } = {}) {
    const str = String(text == null ? "" : text);
    if (!str) return "";
    const yBase = yCenter + size * 0.35;
    let bg = "";
    if (pill) {
      const estW = Math.max(size * 0.7, str.length * size * 0.56) + pillPadX * 2;
      const estH = size + pillPadY * 2;
      let rx = x - estW / 2;
      if (anchor === "start") rx = x - pillPadX;
      else if (anchor === "end") rx = x - estW + pillPadX;
      const ry = yCenter - estH / 2;
      bg = `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${estW.toFixed(2)}" height="${estH.toFixed(2)}" fill="${pillFill}"/>`;
    }
    const styleAttr = style !== "normal" ? ` font-style="${style}"` : "";
    const weightAttr = weight !== "400" ? ` font-weight="${weight}"` : "";
    return `${bg}<text x="${x.toFixed(2)}" y="${yBase.toFixed(2)}" font-family="${FONT_STACK}" font-size="${size.toFixed(2)}"${weightAttr}${styleAttr} text-anchor="${anchor}" fill="${color}">${escXml(str)}</text>`;
  }

  function svgFraction(x, yCenter, num, den, {
    size = 3.1,
    color = "#1b1c1e",
    unit = "",
    pill = true,
    pillFill = "#ffffff"
  } = {}) {
    if (num === 0) {
      return svgText(x, yCenter, "0", { size, color, pill, pillFill });
    }
    const sign = num < 0 ? "\u2212" : "";
    let a = Math.abs(Math.round(num));
    let b = Math.abs(Math.round(den));
    const g = gcd(a, b);
    a /= g; b /= g;
    const numText = unit ? (a === 1 ? unit : `${a}${unit}`) : String(a);
    if (b === 1) {
      return svgText(x, yCenter, `${sign}${numText}`, { size, color, pill, pillFill });
    }
    const fs = size * 0.82;
    const denText = String(b);
    const barW = Math.max(numText.length, denText.length) * fs * 0.58 + 1.4;
    const signW = sign ? fs * 0.65 : 0;
    const totalW = barW + signW + 1.2;
    const totalH = fs * 2.45 + 1.2;
    let out = "";
    if (pill) {
      out += `<rect x="${(x - totalW / 2 - signW * 0.3).toFixed(2)}" y="${(yCenter - totalH / 2).toFixed(2)}" width="${totalW.toFixed(2)}" height="${totalH.toFixed(2)}" fill="${pillFill}"/>`;
    }
    const cx = sign ? x + signW * 0.35 : x;
    if (sign) {
      out += `<text x="${(cx - barW / 2 - 0.5).toFixed(2)}" y="${(yCenter + fs * 0.35).toFixed(2)}" font-family="${FONT_STACK}" font-size="${fs.toFixed(2)}" text-anchor="end" fill="${color}">${sign}</text>`;
    }
    out += `<text x="${cx.toFixed(2)}" y="${(yCenter - 0.55).toFixed(2)}" font-family="${FONT_STACK}" font-size="${fs.toFixed(2)}" text-anchor="middle" fill="${color}">${escXml(numText)}</text>`;
    out += `<line x1="${(cx - barW / 2).toFixed(2)}" y1="${yCenter.toFixed(2)}" x2="${(cx + barW / 2).toFixed(2)}" y2="${yCenter.toFixed(2)}" stroke="${color}" stroke-width="${(size * 0.08).toFixed(2)}"/>`;
    out += `<text x="${cx.toFixed(2)}" y="${(yCenter + fs * 0.96 + 0.3).toFixed(2)}" font-family="${FONT_STACK}" font-size="${fs.toFixed(2)}" text-anchor="middle" fill="${color}">${escXml(denText)}</text>`;
    return `<g>${out}</g>`;
  }

  function svgBlankBox(x, yCenter, w = 8.5, h = 4.8, stroke = "#4b4d52") {
    return `<rect x="${(x - w / 2).toFixed(2)}" y="${(yCenter - h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#ffffff" stroke="${stroke}" stroke-width="0.28" stroke-dasharray="1.1 0.8"/>`;
  }

  function buildGridPaths(x0, y0, wMm, hMm, stepMm = 5, majorEvery = 2) {
    let minorD = "", majorD = "";
    const cols = Math.round(wMm / stepMm);
    const rows = Math.round(hMm / stepMm);
    for (let i = 0; i <= cols; i++) {
      const x = x0 + i * stepMm;
      const cmd = `M${x.toFixed(2)} ${y0.toFixed(2)}V${(y0 + hMm).toFixed(2)}`;
      if (majorEvery > 0 && i % majorEvery === 0) majorD += cmd;
      else minorD += cmd;
    }
    for (let j = 0; j <= rows; j++) {
      const y = y0 + j * stepMm;
      const cmd = `M${x0.toFixed(2)} ${y.toFixed(2)}H${(x0 + wMm).toFixed(2)}`;
      if (majorEvery > 0 && j % majorEvery === 0) majorD += cmd;
      else minorD += cmd;
    }
    return [
      minorD ? `<path d="${minorD}" fill="none" stroke="#c8ccd2" stroke-width="0.18" shape-rendering="crispEdges"/>` : "",
      majorD ? `<path d="${majorD}" fill="none" stroke="#969ca6" stroke-width="0.28" shape-rendering="crispEdges"/>` : ""
    ].join("");
  }

  function buildDotGrid(x0, y0, wMm, hMm, stepMm = 5) {
    let d = "";
    const cols = Math.round(wMm / stepMm);
    const rows = Math.round(hMm / stepMm);
    const r = 0.24;
    for (let i = 1; i < cols; i++) {
      const x = x0 + i * stepMm;
      for (let j = 1; j < rows; j++) {
        const y = y0 + j * stepMm;
        d += `M${(x - r).toFixed(2)} ${(y - r).toFixed(2)}h${(2 * r).toFixed(2)}v${(2 * r).toFixed(2)}h-${(2 * r).toFixed(2)}z`;
      }
    }
    return d ? `<path d="${d}" fill="#8e949e"/>` : "";
  }

  /* ========================================================================
     3. Paletten & Linienstile (Kopiererfest S/W vs. gedämpfte Druckfarben)
     ======================================================================== */
  const SERIES_STYLES = {
    sw: [
      { stroke: "#1b1c1e", dash: "" },
      { stroke: "#1b1c1e", dash: "2.6 1.4" },
      { stroke: "#3c3e44", dash: "0.65 1.2" },
      { stroke: "#1b1c1e", dash: "3.4 1.2 0.7 1.2" }
    ],
    farbe: [
      { stroke: "#1b1c1e", dash: "" },
      { stroke: "#1c4b82", dash: "2.6 1.4" },
      { stroke: "#8f271e", dash: "0.65 1.2" },
      { stroke: "#236446", dash: "3.4 1.2 0.7 1.2" }
    ]
  };

  function getSeriesStyle(palette, index, override = "auto") {
    const list = SERIES_STYLES[palette === "farbe" ? "farbe" : "sw"];
    const base = list[index % list.length];
    const dashMap = {
      solid: "",
      dashed: "2.6 1.4",
      dotted: "0.65 1.2",
      dashdot: "3.4 1.2 0.7 1.2"
    };
    if (override && override !== "auto" && Object.prototype.hasOwnProperty.call(dashMap, override)) {
      return { stroke: base.stroke, dash: dashMap[override] };
    }
    return base;
  }

  /* ========================================================================
     4. Renderer 1: Koordinatensystem & Funktionsplotter
     ======================================================================== */
  function clipSegment(x0, y0, x1, y1, xMin, xMax, yMin, yMax) {
    const dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1;
    const checks = [[-dx, x0 - xMin], [dx, xMax - x0], [-dy, y0 - yMin], [dy, yMax - y0]];
    for (const [p, q] of checks) {
      if (p === 0) { if (q < 0) return null; }
      else {
        const r = q / p;
        if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else       { if (r < t0) return null; if (r < t1) t1 = r; }
      }
    }
    return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
  }

  function plotFunctionPath(fn, { xMin, xMax, yMin, yMax, mapX, mapY, samples = 480 }) {
    const ySpan = yMax - yMin;
    const dx = (xMax - xMin) / samples;
    const segments = [];
    let current = [];

    const evalSafe = (x) => {
      try {
        const y = fn(x);
        return Number.isFinite(y) ? y : NaN;
      } catch {
        return NaN;
      }
    };

    function refine(xa, ya, xb, yb, depth = 0) {
      if (Number.isNaN(ya) || Number.isNaN(yb)) {
        if (current.length > 1) segments.push(current);
        current = [];
        return;
      }
      const bothOutSame = (ya > yMax && yb > yMax) || (ya < yMin && yb < yMin);
      const jump = Math.abs(yb - ya);
      if (!bothOutSame && jump > ySpan * 0.65) {
        if (depth < 8) {
          const xm = (xa + xb) / 2;
          const ym = evalSafe(xm);
          refine(xa, ya, xm, ym, depth + 1);
          refine(xm, ym, xb, yb, depth + 1);
          return;
        }
        // Polstelle: bis an Rand zeichnen und hart trennen
        const xm = (xa + xb) / 2;
        const edgeA = ya >= 0 ? yMax : yMin;
        const edgeB = yb >= 0 ? yMax : yMin;
        const cA = clipSegment(xa, ya, xm, edgeA, xMin, xMax, yMin, yMax);
        if (cA) current.push([cA[2], cA[3]]);
        if (current.length > 1) segments.push(current);
        current = [];
        const cB = clipSegment(xm, edgeB, xb, yb, xMin, xMax, yMin, yMax);
        if (cB) current.push([cB[0], cB[1]]);
        return;
      }
      const c = clipSegment(xa, ya, xb, yb, xMin, xMax, yMin, yMax);
      if (!c) {
        if (current.length > 1) segments.push(current);
        current = [];
        return;
      }
      const [cx0, cy0, cx1, cy1] = c;
      if (current.length === 0) {
        current.push([cx0, cy0], [cx1, cy1]);
      } else {
        const last = current[current.length - 1];
        if (Math.hypot(last[0] - cx0, last[1] - cy0) > 1e-6) {
          if (current.length > 1) segments.push(current);
          current = [[cx0, cy0], [cx1, cy1]];
        } else {
          current.push([cx1, cy1]);
        }
      }
    }

    let prevX = xMin, prevY = evalSafe(prevX);
    for (let i = 1; i <= samples; i++) {
      const x = xMin + i * dx;
      const y = evalSafe(x);
      refine(prevX, prevY, x, y);
      prevX = x; prevY = y;
    }
    if (current.length > 1) segments.push(current);

    return segments.map(poly =>
      "M" + poly.map(([x, y]) => `${mapX(x).toFixed(2)} ${mapY(y).toFixed(2)}`).join("L")
    ).join("");
  }

  function niceStep(span, maxTicks = 10) {
    const raw = span / Math.max(2, maxTicks);
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / pow;
    let nice = 1;
    if (norm > 5) nice = 10;
    else if (norm > 2) nice = 5;
    else if (norm > 1) nice = 2;
    return nice * pow;
  }

  function parsePointsList(raw) {
    if (!raw || !raw.trim()) return [];
    const items = raw.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
    const pts = [];
    for (const item of items) {
      const m = item.match(/^(?:([A-Za-zÄÖÜäöü][A-Za-z0-9_']*)\s*)?\(\s*([^|;]+?)\s*[|;]\s*([^)]+?)\s*\)$/);
      if (!m) continue;
      const x = parseNumberDE(m[2]);
      const y = parseNumberDE(m[3]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push({ label: m[1] || "", x, y });
      }
    }
    return pts;
  }

  function renderCoord(c, mode, palette) {
    let xMin = parseNumberDE(c.xMin); if (!Number.isFinite(xMin)) xMin = -5;
    let xMax = parseNumberDE(c.xMax); if (!Number.isFinite(xMax)) xMax = 5;
    let yMin = parseNumberDE(c.yMin); if (!Number.isFinite(yMin)) yMin = -4;
    let yMax = parseNumberDE(c.yMax); if (!Number.isFinite(yMax)) yMax = 4;
    if (xMax <= xMin) xMax = xMin + 4;
    if (yMax <= yMin) yMax = yMin + 4;

    const scaleMmPerUnit = Number(c.scale) || 10; // 10 = 1cm (2 Kästchen), 5 = 5mm (1 Kästchen)
    // Physische Karogröße auf 5-mm-Raster aufrunden, falls nötig
    const rawGridW = (xMax - xMin) * scaleMmPerUnit;
    const rawGridH = (yMax - yMin) * scaleMmPerUnit;
    const gridW = Math.min(180, Math.max(30, rawGridW));
    const gridH = Math.min(180, Math.max(30, rawGridH));

    // Effektiv genutzter Maßstab (bei zu großen Bereichen sanft begrenzt)
    const sx = gridW / (xMax - xMin);
    const sy = gridH / (yMax - yMin);

    const padL = 8.5, padR = 9, padT = 8, padB = 8.5;
    const wMm = gridW + padL + padR;
    const hMm = gridH + padT + padB;

    const mapX = (x) => padL + (x - xMin) * sx;
    const mapY = (y) => padT + (yMax - y) * sy;

    let inner = "";

    // 1. Gitter (5-mm-Karo oder 1-cm-Raster)
    if (c.grid === "karo") {
      inner += buildGridPaths(padL, padT, gridW, gridH, 5, 2);
    } else if (c.grid === "cm") {
      inner += buildGridPaths(padL, padT, gridW, gridH, 10, 1);
    }

    // 2. Achsenpositionen (klemmen am Rand, falls 0 außerhalb liegt)
    const xAxisVisible = yMin <= 0 && yMax >= 0;
    const yAxisVisible = xMin <= 0 && xMax >= 0;
    const yZero = xAxisVisible ? mapY(0) : mapY(yMin);
    const xZero = yAxisVisible ? mapX(0) : mapX(xMin);
    const axisColor = "#1b1c1e";

    // X-Achse & Y-Achse
    inner += `<line x1="${(padL - 1.5).toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${(padL + gridW + 3.2).toFixed(2)}" y2="${yZero.toFixed(2)}" stroke="${axisColor}" stroke-width="0.45"/>`;
    inner += arrowHead(padL + gridW + 3.8, yZero, 0, 2.3, axisColor);

    inner += `<line x1="${xZero.toFixed(2)}" y1="${(padT + gridH + 1.5).toFixed(2)}" x2="${xZero.toFixed(2)}" y2="${(padT - 3.2).toFixed(2)}" stroke="${axisColor}" stroke-width="0.45"/>`;
    inner += arrowHead(xZero, padT - 3.8, -Math.PI / 2, 2.3, axisColor);

    // Achsen-Namen
    inner += svgText(padL + gridW + 5.0, yZero + 0.2, c.xLabel || "x", { size: 3.3, anchor: "start", style: "italic", color: axisColor });
    inner += svgText(xZero + 3.2, padT - 3.4, c.yLabel || "y", { size: 3.3, anchor: "start", style: "italic", color: axisColor });

    // 3. Ticks & Zahlen
    const tickStepX = c.piTicks ? Math.PI / 2 : (c.tickStep === "auto" ? niceStep(xMax - xMin, Math.floor(gridW / 12)) : (parseNumberDE(c.tickStep) || 1));
    const tickStepY = c.tickStep === "auto" ? niceStep(yMax - yMin, Math.floor(gridH / 11)) : (parseNumberDE(c.tickStep) || 1);

    const xLabelBelow = yZero + 3.6;
    const startIdxX = Math.ceil(xMin / tickStepX - 1e-9);
    const endIdxX = Math.floor(xMax / tickStepX + 1e-9);
    for (let k = startIdxX; k <= endIdxX; k++) {
      const vx = Number((k * tickStepX).toFixed(10));
      if (Math.abs(vx) < 1e-9 && yAxisVisible) continue;
      if (vx > xMax - tickStepX * 0.12 && xMax > 0) continue; // Kollision mit Pfeil vermeiden
      const px = mapX(vx);
      inner += `<line x1="${px.toFixed(2)}" y1="${(yZero - 1.1).toFixed(2)}" x2="${px.toFixed(2)}" y2="${(yZero + 1.1).toFixed(2)}" stroke="${axisColor}" stroke-width="0.32"/>`;
      if (c.piTicks) {
        inner += svgFraction(px, xLabelBelow + 0.8, k, 2, { size: 2.8, unit: "\u03C0", color: axisColor, pill: c.grid !== "none" });
      } else {
        inner += svgText(px, xLabelBelow, formatNumberDE(vx, 3), { size: 2.8, color: axisColor, pill: c.grid !== "none", pillPadX: 0.45, pillPadY: 0.25 });
      }
    }

    const startIdxY = Math.ceil(yMin / tickStepY - 1e-9);
    const endIdxY = Math.floor(yMax / tickStepY + 1e-9);
    for (let k = startIdxY; k <= endIdxY; k++) {
      const vy = Number((k * tickStepY).toFixed(10));
      if (Math.abs(vy) < 1e-9 && xAxisVisible) continue;
      if (vy > yMax - tickStepY * 0.12 && yMax > 0) continue;
      const py = mapY(vy);
      inner += `<line x1="${(xZero - 1.1).toFixed(2)}" y1="${py.toFixed(2)}" x2="${(xZero + 1.1).toFixed(2)}" y2="${py.toFixed(2)}" stroke="${axisColor}" stroke-width="0.32"/>`;
      inner += svgText(xZero - 2.0, py, formatNumberDE(vy, 3), { size: 2.8, anchor: "end", color: axisColor, pill: c.grid !== "none", pillPadX: 0.45, pillPadY: 0.25 });
    }

    if (xAxisVisible && yAxisVisible) {
      inner += svgText(xZero - 1.8, yZero + 3.2, "0", { size: 2.7, anchor: "end", color: axisColor, pill: c.grid !== "none", pillPadX: 0.35, pillPadY: 0.2 });
    }

    // 4. Funktionen zeichnen (im Aufgabenblatt optional ausgeblendet)
    const errors = [];
    if (rawGridW > 180 || rawGridH > 180) {
      errors.push("Karofeld auf 180 mm begrenzt – für exakte Kästchen-Einheiten kleineren Maßstab wählen.");
    }
    const fnList = Array.isArray(c.functions) ? c.functions : [];
    const drawGraphs = !(mode === "aufgabe" && c.emptyGridInTask);

    if (drawGraphs) {
      fnList.forEach((item, idx) => {
        if (!item.expr || !item.expr.trim()) return;
        const compiled = compileMathExpr(item.expr);
        if (!compiled.ok) {
          errors.push(`${item.name || `f${idx + 1}`}: ${compiled.error}`);
          return;
        }
        if (mode === "aufgabe" && item.solutionOnly) return;

        const st = getSeriesStyle(palette, idx, item.style || "auto");
        const pathD = plotFunctionPath(compiled.fn, {
          xMin, xMax, yMin, yMax, mapX, mapY, samples: 480
        });
        if (!pathD) return;
        const dashAttr = st.dash ? ` stroke-dasharray="${st.dash}"` : "";
        inner += `<path d="${pathD}" fill="none" stroke="${st.stroke}" stroke-width="0.6" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`;

        // Funktionsname unauffällig am rechten oder oberen Kurvenaustritt platzieren
        if (item.name && item.name.trim()) {
          let lx = xMax - (xMax - xMin) * 0.08;
          let ly = NaN;
          for (let probe = xMax - (xMax - xMin) * 0.05; probe >= xMin + (xMax - xMin) * 0.1; probe -= (xMax - xMin) * 0.05) {
            try {
              const yv = compiled.fn(probe);
              if (Number.isFinite(yv) && yv > yMin + (yMax - yMin) * 0.08 && yv < yMax - (yMax - yMin) * 0.08) {
                lx = probe; ly = yv; break;
              }
            } catch { /* ignore */ }
          }
          if (Number.isFinite(ly)) {
            inner += svgText(mapX(lx), mapY(ly) - 3.2, item.name.trim(), {
              size: 3.1, style: "italic", weight: "700", color: st.stroke, pill: true, pillPadX: 0.6, pillPadY: 0.2
            });
          }
        }
      });
    }

    // 5. Punkte
    const showPoints = !(mode === "aufgabe" && (c.pointsSolutionOnly || c.emptyGridInTask));
    if (showPoints) {
      const pts = parsePointsList(c.pointsText);
      pts.forEach((pt) => {
        if (pt.x < xMin || pt.x > xMax || pt.y < yMin || pt.y > yMax) return;
        const px = mapX(pt.x), py = mapY(pt.y);
        const col = palette === "farbe" ? "#8f271e" : "#1b1c1e";
        inner += `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="1.05" fill="${col}" stroke="#ffffff" stroke-width="0.35"/>`;
        if (pt.label) {
          inner += svgText(px + 1.8, py - 2.3, pt.label, {
            size: 3.0, anchor: "start", weight: "700", color: col, pill: true, pillPadX: 0.5, pillPadY: 0.2
          });
        }
      });
    }

    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · Karofeld ${Math.round(gridW)} × ${Math.round(gridH)} mm (1 LE = ${formatNumberDE(scaleMmPerUnit / 10, 2)} cm)`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Koordinatensystem" }), wMm, hMm, meta, warnings: errors };
  }

  /* ========================================================================
     5. Renderer 2: Baumdiagramm (Reingold-Tilford-Blattzuweisung)
     ======================================================================== */
  function buildTreeStructure(t) {
    const branches1 = t.branches1 || [];
    const branches2 = t.branches2 || [];
    const levels = Number(t.levels) || 2;
    const sym2 = Boolean(t.sym2);
    const sym3 = Boolean(t.sym3);

    function makeNode(label, probRaw, depth, key) {
      const r = parseRational(probRaw);
      const node = { label: label || "", probRaw: probRaw || "", r, depth, key, children: [] };
      if (depth < levels) {
        let childDefs = [];
        if (depth === 1) {
          const parentIdx = branches1.findIndex((b, idx) => `1-${idx}` === key);
          if (sym2 || parentIdx < 0) {
            childDefs = branches1;
          } else {
            childDefs = branches2[parentIdx] || branches1;
          }
        } else if (depth === 2) {
          childDefs = sym3 ? branches1 : (t.branches3 || branches1);
        }
        childDefs.forEach((cb, cIdx) => {
          node.children.push(makeNode(cb.label, cb.prob, depth + 1, `${key}-${cIdx}`));
        });
      }
      return node;
    }

    const root = { label: "", depth: 0, key: "root", children: [] };
    branches1.forEach((b, idx) => {
      root.children.push(makeNode(b.label, b.prob, 1, `1-${idx}`));
    });
    return root;
  }

  function renderTree(t, mode, palette) {
    const root = buildTreeStructure(t);
    const leaves = [];
    function collectLeaves(node, pathLabels, pathProbs) {
      if (!node.children.length) {
        leaves.push({ node, pathLabels, pathProbs });
        return;
      }
      node.children.forEach((ch) => {
        collectLeaves(ch, [...pathLabels, ch.label], [...pathProbs, ch.r]);
      });
    }
    collectLeaves(root, [], []);
    if (!leaves.length) {
      return { svg: svgWrap(120, 60, svgText(60, 30, "Keine Äste definiert")), wMm: 120, hMm: 60, meta: "120 × 60 mm", warnings: [] };
    }

    const levels = Number(t.levels) || 2;
    const leafGap = leaves.length > 6 ? 11.5 : 14.5;
    const levelGap = levels === 3 ? 32 : 38;
    const padL = 8, padT = 8, padB = 8;
    const showOutcome = t.showOutcome !== false;
    const showPathProb = t.pathProbMode === "immer" || (t.pathProbMode !== "aus" && mode === "loesung");
    const rightColW = (showOutcome ? 16 : 0) + (showPathProb ? 38 : 0) + 8;

    const wMm = padL + levels * levelGap + rightColW;
    const hMm = padT + padB + Math.max(1, leaves.length - 1) * leafGap;

    // Reingold-Tilford Y-Positionen
    leaves.forEach((lf, idx) => { lf.node.y = padT + idx * leafGap; });
    function assignPos(node) {
      node.x = padL + node.depth * levelGap;
      if (node.children.length) {
        node.children.forEach(assignPos);
        node.y = (node.children[0].y + node.children[node.children.length - 1].y) / 2;
      }
    }
    assignPos(root);

    let inner = "";
    const lineColor = "#1b1c1e";
    const accent = palette === "farbe" ? "#1c4b82" : "#1b1c1e";
    const warnings = [];

    // 1. Kanten & Knoten
    function drawEdges(node, parentIdx = 0) {
      // Prüfe Zeilensumme der Kinder
      const sum = node.children.reduce((acc, ch) => acc + (ch.r.valid ? ch.r.value : 0), 0);
      if (node.children.length > 0 && node.children.every(ch => ch.r.valid) && Math.abs(sum - 1) > 0.015) {
        warnings.push(`Stufe ${node.depth + 1}${node.label ? " (" + node.label + ")" : ""}: Summe ist ${formatNumberDE(sum, 3)} statt 1`);
      }

      node.children.forEach((ch, cIdx) => {
        inner += `<line x1="${node.x.toFixed(2)}" y1="${node.y.toFixed(2)}" x2="${ch.x.toFixed(2)}" y2="${ch.y.toFixed(2)}" stroke="${lineColor}" stroke-width="0.45"/>`;

        // Wahrscheinlichkeit entlang der Kante
        const mx = node.x + (ch.x - node.x) * 0.52;
        const my = node.y + (ch.y - node.y) * 0.52;
        const hideThisProb =
          mode === "aufgabe" &&
          (t.taskHideMode === "all" || (t.taskHideMode === "complements" && cIdx > 0));

        if (hideThisProb) {
          inner += svgBlankBox(mx, my, 9.0, 5.2, "#4b4d52");
        } else if (ch.r.valid) {
          if (ch.r.isFraction) {
            inner += svgFraction(mx, my, ch.r.num, ch.r.den, { size: 2.9, color: accent, pill: true });
          } else {
            inner += svgText(mx, my, formatRationalText(ch.r), { size: 2.9, color: accent, pill: true, pillPadX: 0.7, pillPadY: 0.35 });
          }
        }

        drawEdges(ch, cIdx);
      });

      // Knotenpunkt + Buchstabe
      if (node.depth === 0) {
        inner += `<circle cx="${node.x.toFixed(2)}" cy="${node.y.toFixed(2)}" r="1.15" fill="${lineColor}"/>`;
      } else {
        inner += `<circle cx="${node.x.toFixed(2)}" cy="${node.y.toFixed(2)}" r="3.1" fill="#ffffff" stroke="${lineColor}" stroke-width="0.4"/>`;
        inner += svgText(node.x, node.y, node.label, { size: 3.0, weight: "700", color: lineColor });
      }
    }
    drawEdges(root);

    // 2. Rechte Ergebnis- & Pfad-Spalten
    const colOutcomeX = padL + levels * levelGap + 9;
    const colProbX = colOutcomeX + (showOutcome ? 15 : 0);

    leaves.forEach((lf) => {
      const y = lf.node.y;
      if (showOutcome) {
        inner += svgText(colOutcomeX, y, lf.pathLabels.join(""), { size: 3.0, anchor: "start", weight: "700", color: lineColor });
      }
      if (t.pathProbMode !== "aus") {
        if (mode === "aufgabe" && !showPathProb) {
          inner += svgBlankBox(colProbX + 7, y, 13, 5.0, "#686a70");
        } else if (showPathProb && lf.pathProbs.every(r => r.valid)) {
          const allFracs = lf.pathProbs.every(r => r.isFraction);
          if (allFracs) {
            let pNum = 1, pDen = 1;
            const factors = lf.pathProbs.map(r => {
              pNum *= r.num; pDen *= r.den;
              return r.den === 1 ? String(r.num) : `${r.num}/${r.den}`;
            });
            const g = gcd(pNum, pDen);
            const resNum = pNum / g, resDen = pDen / g;
            const prodText = `${factors.join(" \u00B7 ")} = ${resDen === 1 ? resNum : `${resNum}/${resDen}`}`;
            inner += svgText(colProbX, y, prodText, { size: 2.8, anchor: "start", color: accent });
          } else {
            const prod = lf.pathProbs.reduce((a, r) => a * r.value, 1);
            const factors = lf.pathProbs.map(r => formatNumberDE(r.value, 3));
            const prodText = `${factors.join(" \u00B7 ")} = ${formatNumberDE(prod, 4)}`;
            inner += svgText(colProbX, y, prodText, { size: 2.8, anchor: "start", color: accent });
          }
        }
      }
    });

    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · ${levels}-stufig · ${leaves.length} Pfade`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Baumdiagramm" }), wMm, hMm, meta, warnings };
  }

  /* ========================================================================
     6. Renderer 3: Vierfeldertafel + Auto-Solver
     ======================================================================== */
  // Zellen: a=00, b=01, r1=0r, c=10, d=11, r2=1r, c1=c0, c2=c1, tot=tot
  function solveVierfeldertafel(cellsRaw, formatMode) {
    const keys = ["c00", "c01", "c0r", "c10", "c11", "c1r", "cc0", "cc1", "tot"];
    const vals = {};
    keys.forEach((k) => {
      const r = parseRational(cellsRaw[k]);
      vals[k] = r.valid ? r.value : null;
    });

    // Iteratives lineares Gleichungslösen über die 6 Summengleichungen:
    // r1: c00 + c01 = c0r | r2: c10 + c11 = c1r | r3: cc0 + cc1 = tot
    // k1: c00 + c10 = cc0 | k2: c01 + c11 = cc1 | k3: c0r + c1r = tot
    const eqs = [
      ["c00", "c01", "c0r"],
      ["c10", "c11", "c1r"],
      ["cc0", "cc1", "tot"],
      ["c00", "c10", "cc0"],
      ["c01", "c11", "cc1"],
      ["c0r", "c1r", "tot"]
    ];

    for (let iter = 0; iter < 8; iter++) {
      let changed = false;
      for (const [x, y, s] of eqs) {
        if (vals[x] != null && vals[y] != null && vals[s] == null) {
          vals[s] = vals[x] + vals[y]; changed = true;
        } else if (vals[x] != null && vals[s] != null && vals[y] == null) {
          vals[y] = vals[s] - vals[x]; changed = true;
        } else if (vals[y] != null && vals[s] != null && vals[x] == null) {
          vals[x] = vals[s] - vals[y]; changed = true;
        }
      }
      if (!changed) break;
    }

    const warnings = [];
    for (const [x, y, s] of eqs) {
      if (vals[x] != null && vals[y] != null && vals[s] != null) {
        if (Math.abs((vals[x] + vals[y]) - vals[s]) > 1e-4) {
          warnings.push(`Widerspruch in Tafel (${x} + ${y} ≠ ${s})`);
          break;
        }
      }
    }
    keys.forEach((k) => {
      if (vals[k] != null && vals[k] < -1e-6) {
        warnings.push("Negativer Wert berechnet – bitte Eingaben prüfen.");
      }
    });

    if (formatMode === "dec" && vals.tot != null && Math.abs(vals.tot - 1) > 1e-3) {
      warnings.push(`Gesamtsumme ist ${formatNumberDE(vals.tot, 3)} (bei Wahrscheinlichkeiten meist 1).`);
    }

    return { vals, warnings };
  }

  function renderTable(tbl, mode, palette) {
    const keys = ["c00", "c01", "c0r", "c10", "c11", "c1r", "cc0", "cc1", "tot"];
    const { vals, warnings } = solveVierfeldertafel(tbl.cells, tbl.format);

    const colW = 24, headW = 26, rowH = 11.5, pad = 5;
    const wMm = pad * 2 + headW + colW * 3;
    const hMm = pad * 2 + rowH * 4;
    const x0 = pad, y0 = pad;
    const xs = [x0, x0 + headW, x0 + headW + colW, x0 + headW + colW * 2, x0 + headW + colW * 3];
    const ys = [y0, y0 + rowH, y0 + rowH * 2, y0 + rowH * 3, y0 + rowH * 4];

    const lineCol = "#1b1c1e";
    const accent = palette === "farbe" ? "#1c4b82" : "#1b1c1e";
    let inner = "";

    // Äußerer Rahmen & reguläre Linien
    inner += `<rect x="${xs[0]}" y="${ys[0]}" width="${(xs[4] - xs[0]).toFixed(2)}" height="${(ys[4] - ys[0]).toFixed(2)}" fill="#ffffff" stroke="${lineCol}" stroke-width="0.45"/>`;
    // Spalten
    inner += `<line x1="${xs[1]}" y1="${ys[0]}" x2="${xs[1]}" y2="${ys[4]}" stroke="${lineCol}" stroke-width="0.55"/>`;
    inner += `<line x1="${xs[2]}" y1="${ys[0]}" x2="${xs[2]}" y2="${ys[4]}" stroke="${lineCol}" stroke-width="0.28"/>`;
    // Doppelte / kräftige Trennlinie vor Summe
    inner += `<line x1="${(xs[3] - 0.5).toFixed(2)}" y1="${ys[0]}" x2="${(xs[3] - 0.5).toFixed(2)}" y2="${ys[4]}" stroke="${lineCol}" stroke-width="0.28"/>`;
    inner += `<line x1="${(xs[3] + 0.5).toFixed(2)}" y1="${ys[0]}" x2="${(xs[3] + 0.5).toFixed(2)}" y2="${ys[4]}" stroke="${lineCol}" stroke-width="0.28"/>`;

    // Zeilen
    inner += `<line x1="${xs[0]}" y1="${ys[1]}" x2="${xs[4]}" y2="${ys[1]}" stroke="${lineCol}" stroke-width="0.55"/>`;
    inner += `<line x1="${xs[0]}" y1="${ys[2]}" x2="${xs[4]}" y2="${ys[2]}" stroke="${lineCol}" stroke-width="0.28"/>`;
    inner += `<line x1="${xs[0]}" y1="${(ys[3] - 0.5).toFixed(2)}" x2="${xs[4]}" y2="${(ys[3] - 0.5).toFixed(2)}" stroke="${lineCol}" stroke-width="0.28"/>`;
    inner += `<line x1="${xs[0]}" y1="${(ys[3] + 0.5).toFixed(2)}" x2="${xs[4]}" y2="${(ys[3] + 0.5).toFixed(2)}" stroke="${lineCol}" stroke-width="0.28"/>`;

    // Kopfzeilen & -spalten
    const colHeads = [tbl.colB || "B", tbl.colNotB || "nicht B", "\u03A3"];
    const rowHeads = [tbl.rowA || "A", tbl.rowNotA || "nicht A", "\u03A3"];
    colHeads.forEach((h, i) => {
      inner += svgText((xs[i + 1] + xs[i + 2]) / 2, (ys[0] + ys[1]) / 2, h, { size: 3.1, weight: "700", color: lineCol });
    });
    rowHeads.forEach((h, j) => {
      inner += svgText((xs[0] + xs[1]) / 2, (ys[j + 1] + ys[j + 2]) / 2, h, { size: 3.1, weight: "700", color: lineCol });
    });

    // 9 Datenfelder
    const posMap = [
      ["c00", 1, 1], ["c01", 2, 1], ["c0r", 3, 1],
      ["c10", 1, 2], ["c11", 2, 2], ["c1r", 3, 2],
      ["cc0", 1, 3], ["cc1", 2, 3], ["tot", 3, 3]
    ];

    posMap.forEach(([k, cxIdx, cyIdx]) => {
      const isGiven = Boolean(tbl.given && tbl.given[k]);
      const cx = (xs[cxIdx] + xs[cxIdx + 1]) / 2;
      const cy = (ys[cyIdx] + ys[cyIdx + 1]) / 2;
      if (mode === "aufgabe" && !isGiven) return;

      const rawText = tbl.cells[k];
      const rawR = parseRational(rawText);
      const val = vals[k];
      if (val == null) return;

      const col = isGiven ? lineCol : accent;
      const wt = (cxIdx === 3 && cyIdx === 3) ? "700" : (isGiven ? "400" : "400");

      if (tbl.format === "frac") {
        if (rawR.valid && rawR.isFraction) {
          inner += svgFraction(cx, cy, rawR.num, rawR.den, { size: 3.0, color: col, pill: false });
        } else {
          const rat = toCleanRational(val, 200);
          inner += svgFraction(cx, cy, rat.num, rat.den, { size: 3.0, color: col, pill: false });
        }
      } else if (tbl.format === "pct") {
        inner += svgText(cx, cy, `${formatNumberDE(val * 100, 1)} %`, { size: 3.0, weight: wt, color: col });
      } else if (tbl.format === "abs") {
        inner += svgText(cx, cy, formatNumberDE(val, 2), { size: 3.1, weight: wt, color: col });
      } else {
        inner += svgText(cx, cy, formatNumberDE(val, 4), { size: 3.0, weight: wt, color: col });
      }
    });

    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · Vierfeldertafel`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Vierfeldertafel" }), wMm, hMm, meta, warnings };
  }

  /* ========================================================================
     7. Renderer 4: Zahlenstrahl
     ======================================================================== */
  function parseMarkers(raw) {
    if (!raw || !raw.trim()) return [];
    const items = raw.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
    const out = [];
    for (const item of items) {
      let open = false;
      let clean = item;
      if (/^o\s*:/i.test(clean)) { open = true; clean = clean.replace(/^o\s*:/i, "").trim(); }
      const colon = clean.match(/^([^:]+):\s*(.+)$/);
      let label = "", valStr = clean;
      if (colon) {
        label = colon[1].trim();
        valStr = colon[2].trim();
      }
      if (valStr.startsWith("(") && valStr.endsWith(")")) {
        open = true;
        valStr = valStr.slice(1, -1).trim();
      }
      const r = parseRational(valStr);
      if (r.valid) out.push({ label, r, valStr, open });
    }
    return out;
  }

  function parseArcs(raw) {
    if (!raw || !raw.trim()) return [];
    const items = raw.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
    const out = [];
    for (const item of items) {
      const m = item.match(/^(.+?)\s*->\s*([^(]+?)(?:\s*\(([^)]+)\))?$/);
      if (!m) continue;
      const from = parseNumberDE(m[1]);
      const to = parseNumberDE(m[2]);
      if (Number.isFinite(from) && Number.isFinite(to)) {
        out.push({ from, to, label: m[3] ? m[3].trim() : "" });
      }
    }
    return out;
  }

  function renderNumberLine(nl, mode, palette) {
    let min = parseNumberDE(nl.min); if (!Number.isFinite(min)) min = 0;
    let max = parseNumberDE(nl.max); if (!Number.isFinite(max)) max = 1;
    if (max <= min) max = min + 1;

    let step = parseNumberDE(nl.step);
    if (!Number.isFinite(step) || step <= 0) step = niceStep(max - min, 8);
    const subdiv = Math.max(1, Math.min(20, Math.round(Number(nl.subdiv) || 1)));

    const markers = parseMarkers(nl.markersText);
    const arcs = parseArcs(nl.arcsText);
    const hasMarkers = markers.length > 0 && !(mode === "aufgabe" && nl.taskHideMode === "markers");
    const hasArcs = arcs.length > 0 && !(mode === "aufgabe" && nl.taskHideMode !== "none");

    const wMm = 148;
    const padL = 12, padR = 12;
    const lineW = wMm - padL - padR;
    const mapX = (v) => padL + ((v - min) / (max - min)) * lineW;

    const topSpace = hasArcs ? 18 : (hasMarkers ? 13 : 7);
    const botSpace = nl.labelMode === "frac" ? 16 : 12;
    const hMm = topSpace + botSpace;
    const yAxis = topSpace;

    const lineCol = "#1b1c1e";
    const accent = palette === "farbe" ? "#1c4b82" : "#1b1c1e";
    let inner = "";

    // Strahl / Gerade
    const leftExt = nl.arrows === "both" ? 5 : 0;
    const rightExt = 5;
    inner += `<line x1="${(padL - leftExt).toFixed(2)}" y1="${yAxis.toFixed(2)}" x2="${(padL + lineW + rightExt).toFixed(2)}" y2="${yAxis.toFixed(2)}" stroke="${lineCol}" stroke-width="0.48"/>`;
    inner += arrowHead(padL + lineW + rightExt + 0.6, yAxis, 0, 2.3, lineCol);
    if (nl.arrows === "both") {
      inner += arrowHead(padL - leftExt - 0.6, yAxis, Math.PI, 2.3, lineCol);
    }

    // Ticks & Unterteilungen
    const majorCount = Math.floor((max - min) / step + 1e-9);
    const minorStep = step / subdiv;
    const totalMinor = Math.round((max - min) / minorStep);
    for (let i = 0; i <= totalMinor; i++) {
      const v = min + i * minorStep;
      if (v > max + 1e-9) break;
      const px = mapX(v);
      const isMajor = i % subdiv === 0;
      const tickH = isMajor ? 2.2 : 1.25;
      const sw = isMajor ? 0.36 : 0.22;
      inner += `<line x1="${px.toFixed(2)}" y1="${(yAxis - tickH).toFixed(2)}" x2="${px.toFixed(2)}" y2="${(yAxis + tickH).toFixed(2)}" stroke="${lineCol}" stroke-width="${sw}"/>`;
    }

    // Tick-Beschriftungen mit automatischer Ausdünnung
    const minPxDist = nl.labelMode === "frac" ? 11 : 10;
    const pxPerMajor = lineW / Math.max(1, majorCount);
    const labelEvery = Math.max(1, Math.ceil(minPxDist / pxPerMajor));

    for (let j = 0; j <= majorCount; j++) {
      if (j % labelEvery !== 0 && j !== majorCount) continue;
      const v = Number((min + j * step).toFixed(10));
      const px = mapX(v);
      if (nl.labelMode === "frac") {
        const rat = toCleanRational(v, 48);
        inner += svgFraction(px, yAxis + 6.5, rat.num, rat.den, { size: 2.9, color: lineCol, pill: false });
      } else {
        inner += svgText(px, yAxis + 5.6, formatNumberDE(v, 4), { size: 2.9, color: lineCol });
      }
    }

    // Rechenbögen
    if (hasArcs) {
      arcs.forEach((arc) => {
        const x1 = mapX(arc.from), x2 = mapX(arc.to);
        if (Math.abs(x2 - x1) < 1) return;
        const midX = (x1 + x2) / 2;
        const arcH = Math.min(12, Math.max(6, Math.abs(x2 - x1) * 0.25));
        const ctrlY = yAxis - arcH * 1.8;
        inner += `<path d="M${x1.toFixed(2)} ${(yAxis - 1.5).toFixed(2)} Q${midX.toFixed(2)} ${ctrlY.toFixed(2)} ${x2.toFixed(2)} ${(yAxis - 2.0).toFixed(2)}" fill="none" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.8 1.0"/>`;
        inner += arrowHead(x2, yAxis - 1.6, Math.PI / 2, 1.8, accent);
        if (arc.label) {
          inner += svgText(midX, yAxis - arcH - 1.5, arc.label, { size: 2.8, color: accent, pill: true, pillPadX: 0.5, pillPadY: 0.2 });
        }
      });
    }

    // Markierte Punkte
    if (hasMarkers) {
      markers.forEach((m) => {
        const v = m.r.value;
        if (v < min - 1e-9 || v > max + 1e-9) return;
        const px = mapX(v);
        const fill = m.open ? "#ffffff" : accent;
        inner += `<circle cx="${px.toFixed(2)}" cy="${yAxis.toFixed(2)}" r="1.25" fill="${fill}" stroke="${accent}" stroke-width="0.45"/>`;
        if (mode === "aufgabe" && nl.taskHideMode === "labels") {
          inner += svgBlankBox(px, yAxis - 6.2, 8.5, 4.8, "#4b4d52");
          if (m.label) {
            inner += svgText(px, yAxis - 10.6, m.label, { size: 2.8, weight: "700", color: lineCol });
          }
        } else {
          const valLabel = m.r.isFraction
            ? (m.label ? `${m.label}` : "")
            : formatNumberDE(v, 4);
          if (m.r.isFraction) {
            inner += svgFraction(px, yAxis - 6.6, m.r.num, m.r.den, { size: 2.9, color: accent, pill: true });
            if (m.label) {
              inner += svgText(px, yAxis - 11.4, m.label, { size: 2.7, weight: "700", color: lineCol });
            }
          } else {
            const text = m.label ? `${m.label} (${valLabel})` : valLabel;
            inner += svgText(px, yAxis - 5.2, text, { size: 2.9, weight: "700", color: accent, pill: true });
          }
        }
      });
    }

    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · Bereich ${formatNumberDE(min, 2)} bis ${formatNumberDE(max, 2)}`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Zahlenstrahl" }), wMm, hMm, meta, warnings: [] };
  }

  /* ========================================================================
     8. Renderer 5: Boxplot (Rohdaten ODER 5-Punkte-Zusammenfassung)
     ======================================================================== */
  function medianOfSorted(arr) {
    const n = arr.length;
    if (!n) return NaN;
    const mid = Math.floor(n / 2);
    return n % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }

  function computeBoxplotStats(group, outlierMode) {
    if (group.inputMode === "stats") {
      const nums = String(group.values || "")
        .split(/[;\n]+|\s+/)
        .map(parseNumberDE)
        .filter(Number.isFinite);
      if (nums.length < 5) return { ok: false, error: "5 Werte benötigt (Min; Q1; Med; Q3; Max)" };
      const [min, q1, med, q3, max] = nums;
      if (!(min <= q1 && q1 <= med && med <= q3 && q3 <= max)) {
        return { ok: false, error: "Reihenfolge muss Min ≤ Q1 ≤ Med ≤ Q3 ≤ Max sein" };
      }
      return { ok: true, min, q1, med, q3, max, outliers: [] };
    }

    // Rohdatenliste (Komma als Dezimalzeichen oder Trenner? Semikolon/Leerzeichen sicher, Komma wenn nicht Ziffer,Ziffer!)
    const rawTokens = String(group.values || "")
      .replace(/(\d),(\d)/g, "$1.$2")
      .split(/[;,\s]+/)
      .map(s => Number(s.trim()))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    if (rawTokens.length < 5) return { ok: false, error: "Mindestens 5 Rohwerte eingeben (mit Leerzeichen oder ; trennen)" };

    const n = rawTokens.length;
    const med = medianOfSorted(rawTokens);
    const lowerHalf = rawTokens.slice(0, Math.floor(n / 2));
    const upperHalf = rawTokens.slice(Math.ceil(n / 2));
    const q1 = medianOfSorted(lowerHalf);
    const q3 = medianOfSorted(upperHalf);

    if (outlierMode === "iqr") {
      const iqr = q3 - q1;
      const lowFence = q1 - 1.5 * iqr;
      const highFence = q3 + 1.5 * iqr;
      const inside = rawTokens.filter(v => v >= lowFence && v <= highFence);
      const outliers = rawTokens.filter(v => v < lowFence || v > highFence);
      const min = inside.length ? inside[0] : rawTokens[0];
      const max = inside.length ? inside[inside.length - 1] : rawTokens[n - 1];
      return { ok: true, min, q1, med, q3, max, outliers };
    }

    return { ok: true, min: rawTokens[0], q1, med, q3, max: rawTokens[n - 1], outliers: [] };
  }

  function renderBoxplot(bp, mode, palette) {
    const groups = (bp.groups || []).filter(g => (g.values || "").trim() !== "");
    const computed = [];
    const warnings = [];

    groups.forEach((g, idx) => {
      const res = computeBoxplotStats(g, bp.outlierMode);
      if (!res.ok) {
        warnings.push(`${g.name || `Reihe ${idx + 1}`}: ${res.error}`);
      } else {
        computed.push({ name: g.name || "", ...res });
      }
    });

    if (!computed.length) {
      return { svg: svgWrap(130, 50, svgText(65, 25, "Bitte Boxplot-Daten eingeben")), wMm: 130, hMm: 50, meta: "130 × 50 mm", warnings };
    }

    let minVal = parseNumberDE(bp.axisMin);
    let maxVal = parseNumberDE(bp.axisMax);
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || maxVal <= minVal) {
      const allV = computed.flatMap(c => [c.min, c.max, ...c.outliers]);
      const rawMin = Math.min(...allV);
      const rawMax = Math.max(...allV);
      const padSpan = Math.max(1, (rawMax - rawMin) * 0.12);
      minVal = Math.floor(rawMin - padSpan);
      maxVal = Math.ceil(rawMax + padSpan);
    }

    const rowH = 19;
    const hasNames = computed.some(c => c.name.trim() !== "");
    const padL = hasNames ? 28 : 10;
    const padR = 10, padT = 8, axisH = 12;
    const plotW = 115; // festes sauberes Rastermaß (23 * 5mm)
    const wMm = padL + plotW + padR;
    const plotH = computed.length * rowH;
    const hMm = padT + plotH + axisH;

    const mapX = (v) => padL + ((v - minVal) / (maxVal - minVal)) * plotW;
    const lineCol = "#1b1c1e";
    let inner = "";

    // Optionales 5-mm-Ableseraster hinter den Boxplots
    if (bp.showGrid !== false) {
      inner += buildGridPaths(padL, padT, plotW, plotH, 5, 2);
    }

    // Horizontale Achse
    const yAxis = padT + plotH;
    inner += `<line x1="${padL.toFixed(2)}" y1="${yAxis.toFixed(2)}" x2="${(padL + plotW + 3).toFixed(2)}" y2="${yAxis.toFixed(2)}" stroke="${lineCol}" stroke-width="0.45"/>`;
    inner += arrowHead(padL + plotW + 3.6, yAxis, 0, 2.2, lineCol);

    const step = parseNumberDE(bp.axisStep) > 0 ? parseNumberDE(bp.axisStep) : niceStep(maxVal - minVal, 8);
    const startTick = Math.ceil(minVal / step - 1e-9);
    const endTick = Math.floor(maxVal / step + 1e-9);
    for (let k = startTick; k <= endTick; k++) {
      const v = Number((k * step).toFixed(10));
      const px = mapX(v);
      inner += `<line x1="${px.toFixed(2)}" y1="${(yAxis - 1.2).toFixed(2)}" x2="${px.toFixed(2)}" y2="${(yAxis + 1.4).toFixed(2)}" stroke="${lineCol}" stroke-width="0.32"/>`;
      inner += svgText(px, yAxis + 4.8, formatNumberDE(v, 3), { size: 2.8, color: lineCol });
    }
    if (bp.axisLabel) {
      inner += svgText(padL + plotW / 2, yAxis + 9.2, bp.axisLabel, { size: 2.9, color: lineCol });
    }

    // Boxplots zeichnen
    computed.forEach((item, idx) => {
      const cy = padT + idx * rowH + rowH * 0.5;
      const col = palette === "farbe" ? getSeriesStyle("farbe", idx).stroke : "#1b1c1e";
      const boxFill = palette === "farbe" && idx > 0 ? "#eef3f8" : "#f0f1f3";
      const boxH = 7.4;

      if (item.name) {
        inner += svgText(padL - 3, cy, item.name, { size: 3.0, anchor: "end", weight: "700", color: lineCol });
      }

      const xMin = mapX(item.min);
      const xQ1 = mapX(item.q1);
      const xMed = mapX(item.med);
      const xQ3 = mapX(item.q3);
      const xMax = mapX(item.max);

      // Antennen
      inner += `<line x1="${xMin.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${xQ1.toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${col}" stroke-width="0.45"/>`;
      inner += `<line x1="${xQ3.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${xMax.toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${col}" stroke-width="0.45"/>`;
      inner += `<line x1="${xMin.toFixed(2)}" y1="${(cy - 2.3).toFixed(2)}" x2="${xMin.toFixed(2)}" y2="${(cy + 2.3).toFixed(2)}" stroke="${col}" stroke-width="0.45"/>`;
      inner += `<line x1="${xMax.toFixed(2)}" y1="${(cy - 2.3).toFixed(2)}" x2="${xMax.toFixed(2)}" y2="${(cy + 2.3).toFixed(2)}" stroke="${col}" stroke-width="0.45"/>`;

      // Box (Q1 bis Q3)
      inner += `<rect x="${xQ1.toFixed(2)}" y="${(cy - boxH / 2).toFixed(2)}" width="${Math.max(0.5, xQ3 - xQ1).toFixed(2)}" height="${boxH.toFixed(2)}" fill="${boxFill}" stroke="${col}" stroke-width="0.5"/>`;
      // Median-Linie
      inner += `<line x1="${xMed.toFixed(2)}" y1="${(cy - boxH / 2).toFixed(2)}" x2="${xMed.toFixed(2)}" y2="${(cy + boxH / 2).toFixed(2)}" stroke="${col}" stroke-width="0.85"/>`;

      // Ausreißer
      item.outliers.forEach((ov) => {
        const ox = mapX(ov);
        inner += `<circle cx="${ox.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.05" fill="#ffffff" stroke="${col}" stroke-width="0.42"/>`;
      });

      // Kennwerte im Lösungsblatt-Modus (kollisionsfrei oben/unten versetzt)
      if (mode === "loesung") {
        const marks = [
          { x: xMin, v: item.min },
          { x: xQ1, v: item.q1 },
          { x: xMed, v: item.med },
          { x: xQ3, v: item.q3 },
          { x: xMax, v: item.max }
        ];
        let lastTopX = -999, lastBotX = -999;
        marks.forEach((mk, mIdx) => {
          const preferTop = mIdx % 2 === 0;
          let onTop = preferTop;
          if (onTop && mk.x - lastTopX < 9.5) onTop = false;
          else if (!onTop && mk.x - lastBotX < 9.5) onTop = true;
          const ly = onTop ? cy - boxH / 2 - 2.3 : cy + boxH / 2 + 2.5;
          if (onTop) lastTopX = mk.x; else lastBotX = mk.x;
          inner += svgText(mk.x, ly, formatNumberDE(mk.v, 2), { size: 2.5, color: col, pill: true, pillPadX: 0.4, pillPadY: 0.15 });
        });
      }
    });

    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · ${computed.length} Boxplot${computed.length > 1 ? "s" : ""}`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Boxplot" }), wMm, hMm, meta, warnings };
  }

  /* ========================================================================
     8b. Geometrie & Schrägbilder (Ebene Geometrie + Kavalier-Riss 45°)
     ======================================================================== */
  function buildGeometryTriangle(g) {
    const warnings = [];
    const mode = g.triMode || "sss";
    let a = parseNumberDE(g.a);
    let b = parseNumberDE(g.b);
    let c = parseNumberDE(g.c);
    let alpha = parseNumberDE(g.alpha);
    let beta = parseNumberDE(g.beta);
    let gamma = parseNumberDE(g.gamma);
    const DEG = Math.PI / 180;
    const RAD = 180 / Math.PI;

    if (mode === "sss") {
      if (!(a > 0 && b > 0 && c > 0)) {
        return { ok: false, error: "Alle drei Seitenlängen müssen positiv sein." };
      }
      if (a + b <= c + 1e-9 || a + c <= b + 1e-9 || b + c <= a + 1e-9) {
        return { ok: false, error: "Dreiecksungleichung verletzt (Summe zweier Seiten muss größer als die dritte sein)." };
      }
      const cosA = Math.max(-1, Math.min(1, (b * b + c * c - a * a) / (2 * b * c)));
      const cosB = Math.max(-1, Math.min(1, (a * a + c * c - b * b) / (2 * a * c)));
      alpha = Math.acos(cosA) * RAD;
      beta = Math.acos(cosB) * RAD;
      gamma = 180 - alpha - beta;
    } else if (mode === "sws") {
      // Gegeben: b, c und eingeschlossener Winkel alpha bei A
      if (!(b > 0 && c > 0 && alpha > 0 && alpha < 180)) {
        return { ok: false, error: "SWS benötigt positive Seiten b, c und 0° < α < 180°." };
      }
      const a2 = b * b + c * c - 2 * b * c * Math.cos(alpha * DEG);
      a = Math.sqrt(Math.max(1e-12, a2));
      const cosB = Math.max(-1, Math.min(1, (a * a + c * c - b * b) / (2 * a * c)));
      beta = Math.acos(cosB) * RAD;
      gamma = 180 - alpha - beta;
    } else {
      // WSW: Gegeben c und anliegende Winkel alpha, beta
      if (!(c > 0 && alpha > 0 && beta > 0 && alpha + beta < 180)) {
        return { ok: false, error: "WSW benötigt c > 0 und α + β < 180°." };
      }
      gamma = 180 - alpha - beta;
      const sinG = Math.sin(gamma * DEG);
      b = (c * Math.sin(beta * DEG)) / sinG;
      a = (c * Math.sin(alpha * DEG)) / sinG;
    }

    const cx = b * Math.cos(alpha * DEG);
    const cy = b * Math.sin(alpha * DEG);
    return {
      ok: true,
      warnings,
      triMode: mode,
      a, b, c,
      alpha, beta, gamma,
      hc: cy,
      pts: {
        A: { x: 0, y: 0 },
        B: { x: c, y: 0 },
        C: { x: cx, y: cy }
      }
    };
  }

  function computeSolidProjection(verts3d, faces, edges, { kx, ky }) {
    const faceVisible = faces.map((f) => {
      const p0 = verts3d[f[0]];
      const p1 = verts3d[f[1]];
      const p2 = verts3d[f[2]];
      const e1x = p1.x - p0.x, e1y = p1.y - p0.y, e1z = p1.z - p0.z;
      const e2x = p2.x - p0.x, e2y = p2.y - p0.y, e2z = p2.z - p0.z;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      return (nx * kx + ny * (-1) + nz * ky) > 1e-9;
    });

    const edgeVis = new Map();
    const keyOf = (i, j) => (i < j ? `${i}-${j}` : `${j}-${i}`);
    faces.forEach((f, fi) => {
      for (let k = 0; k < f.length; k++) {
        const i = f[k];
        const j = f[(k + 1) % f.length];
        const key = keyOf(i, j);
        edgeVis.set(key, Boolean(edgeVis.get(key)) || faceVisible[fi]);
      }
    });

    const proj2d = verts3d.map((v) => ({
      u: v.x + kx * v.y,
      v: v.z + ky * v.y
    }));

    const outEdges = edges.map(([i, j]) => ({
      i,
      j,
      visible: Boolean(edgeVis.get(keyOf(i, j)))
    }));

    return { proj2d, faceVisible, outEdges };
  }

  function formatGeomValue(val, unit, maxDec = 2) {
    const s = formatNumberDE(val, maxDec);
    if (!unit || unit === "ohne") return s;
    return `${s} ${unit}`;
  }

  function drawGeomAngleSvg(vx, vy, p1, p2, col, { radius = 6.2, label = "", isRight = false } = {}) {
    let ang1 = Math.atan2(p1.y - vy, p1.x - vx);
    let ang2 = Math.atan2(p2.y - vy, p2.x - vx);
    let diff = ang2 - ang1;
    while (diff <= -Math.PI) diff += 2 * Math.PI;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    const midAng = ang1 + diff / 2;
    const sweep = diff >= 0 ? 1 : 0;
    const ax1 = vx + radius * Math.cos(ang1);
    const ay1 = vy + radius * Math.sin(ang1);
    const ax2 = vx + radius * Math.cos(ang1 + diff);
    const ay2 = vy + radius * Math.sin(ang1 + diff);

    let out = `<path d="M ${ax1.toFixed(2)} ${ay1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 0 ${sweep} ${ax2.toFixed(2)} ${ay2.toFixed(2)}" fill="none" stroke="${col}" stroke-width="0.34"/>`;
    if (isRight) {
      const dr = radius * 0.52;
      out += `<circle cx="${(vx + dr * Math.cos(midAng)).toFixed(2)}" cy="${(vy + dr * Math.sin(midAng)).toFixed(2)}" r="0.58" fill="${col}"/>`;
    }
    if (label) {
      const lr = Math.abs(diff) >= 0.72 ? radius * 0.62 : radius + 2.7;
      out += svgText(vx + lr * Math.cos(midAng), vy + lr * Math.sin(midAng), label, {
        size: 2.6, color: col, pill: true, pillPadX: 0.3, pillPadY: 0.12
      });
    }
    return { svg: out, midAng };
  }

  function drawGeomSegmentLabel(p1, p2, cx, cy, text, col, offsetMm = 3.2) {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return "";
    let nx = -dy / len;
    let ny = dx / len;
    if ((mx - cx) * nx + (my - cy) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return svgText(mx + nx * offsetMm, my + ny * offsetMm, text, {
      size: 2.85, color: col, pill: true, pillPadX: 0.45, pillPadY: 0.18
    });
  }

  function parseGeomPolygon(rawText) {
    const tokens = String(rawText || "").split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
    const pts = [];
    const defaultLetters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (let i = 0; i < tokens.length; i++) {
      const m = tokens[i].match(/^([A-Za-zÄÖÜäöüß]\w{0,3})?\s*\(?\s*([^|()]+)\s*\|\s*([^|()]+)\s*\)?$/);
      if (!m) return { ok: false, error: `Punkt „${tokens[i]}“ nicht erkannt (z. B. A(0|0); B(5|0)).` };
      const x = parseNumberDE(m[2]);
      const y = parseNumberDE(m[3]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return { ok: false, error: `Ungültige Koordinaten bei „${tokens[i]}“.` };
      }
      pts.push({ label: m[1] || defaultLetters[i % defaultLetters.length], x, y });
    }
    if (pts.length < 3) {
      return { ok: false, error: "Mindestens 3 Eckpunkte für ein Vieleck angeben." };
    }
    let signed2 = 0;
    let perimeter = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      signed2 += a.x * b.y - b.x * a.y;
      perimeter += Math.hypot(b.x - a.x, b.y - a.y);
    }
    const area = Math.abs(signed2) / 2;
    if (area < 1e-6) {
      return { ok: false, error: "Die Eckpunkte dürfen nicht auf einer Geraden liegen." };
    }
    const ordered = signed2 < 0 ? [...pts].reverse() : pts;
    return { ok: true, pts: ordered, area, perimeter };
  }

  function pointInPoly2D(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const onSeg = Math.abs((px - xj) * (yi - yj) - (py - yj) * (xi - xj)) < 1e-7 &&
        px >= Math.min(xi, xj) - 1e-7 && px <= Math.max(xi, xj) + 1e-7 &&
        py >= Math.min(yi, yj) - 1e-7 && py <= Math.max(yi, yj) + 1e-7;
      if (onSeg) return false;
      const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function renderGeometry(g, mode, palette) {
    const warnings = [];
    const kind = g.kind || "dreieck";
    const unit = g.unit || "cm";
    const gridStyle = g.gridStyle || (g.showGrid === false ? "none" : "karo");
    const showGrid = gridStyle !== "none";
    const labelMode = g.showLabels === false ? "none" : (g.labelMode || "wert");
    const showLabels = labelMode !== "none";
    const surface = g.surface || "durchsichtig";
    const accent = palette === "farbe" ? getSeriesStyle("farbe", 1).stroke : "#1b1c1e";
    const lineCol = "#1b1c1e";
    const hiddenCol = "#6b7078";

    const fillAttr = (shade = "light") => {
      if (surface === "durchsichtig") return `fill="none"`;
      if (surface === "getoent") return `fill="${shade === "top" ? "#f4f5f7" : "#e6e9ee"}" fill-opacity="0.42"`;
      return `fill="${shade === "top" ? "#ffffff" : "#f6f6f8"}"`;
    };
    const geomLbl = (name, val, dec = 2) => {
      if (labelMode === "none") return "";
      if (labelMode === "name") return name;
      return `${name} = ${formatGeomValue(val, unit, dec)}`;
    };

    // Kavalier-Faktoren: "0,5" streng oder "Karo-Diagonalen" (1 cm Tiefe = +0,5 cm rechts & hoch)
    const isKaroCav = g.cavalierMode === "karo";
    const kx = isKaroCav ? 0.5 : 0.5 * Math.SQRT1_2;
    const ky = kx;

    let mathGeom = null;
    const geomErr = (msg) => ({ svg: svgWrap(130, 50, svgText(65, 25, msg)), wMm: 130, hMm: 50, meta: "130 × 50 mm · Eingabe prüfen", warnings: [msg] });
    const parsePosDim = (raw, label, fallback, min = 0.05) => {
      if (raw == null || String(raw).trim() === "") return { ok: true, v: fallback };
      const n = parseNumberDE(raw);
      if (!Number.isFinite(n) || n <= 0) return { ok: false, error: `${label} muss größer als 0 sein.` };
      if (n < min) return { ok: false, error: `${label} ist zu klein (min. ${formatNumberDE(min)}).` };
      return { ok: true, v: n };
    };

    if (kind === "dreieck") {
      const tri = buildGeometryTriangle(g);
      if (!tri.ok) {
        return geomErr(tri.error);
      }
      mathGeom = { kind: "dreieck", tri };
    } else if (kind === "viereck") {
      const sub = g.quadType || "rechteck";
      const ra = parsePosDim(g.qa, "Seite a", 7);
      const rb = parsePosDim(g.qb, sub === "trapez" ? "Höhe h" : "Seite b", 4);
      const rc = parsePosDim(g.qc, "Seite c", 4);
      if (!ra.ok) return geomErr(ra.error);
      if (!rb.ok) return geomErr(rb.error);
      if (sub === "trapez" && !rc.ok) return geomErr(rc.error);
      const a = ra.v;
      const b = rb.v;
      const cTop = rc.v;
      let alpha = 65;
      if (sub === "parallelogramm") {
        const rawAlpha = g.qAlpha == null || String(g.qAlpha).trim() === "" ? 65 : parseNumberDE(g.qAlpha);
        if (!Number.isFinite(rawAlpha) || rawAlpha < 15 || rawAlpha > 165) {
          return geomErr("Winkel α muss zwischen 15° und 165° liegen.");
        }
        alpha = rawAlpha;
      }
      const RAD = Math.PI / 180;
      let pts;
      if (sub === "rechteck") {
        pts = { A: { x: 0, y: 0 }, B: { x: a, y: 0 }, C: { x: a, y: b }, D: { x: 0, y: b } };
        mathGeom = { kind: "viereck", sub, a, b, diag: Math.hypot(a, b), pts };
      } else if (sub === "parallelogramm") {
        const dx = b * Math.cos(alpha * RAD);
        const h = b * Math.sin(alpha * RAD);
        pts = { A: { x: 0, y: 0 }, B: { x: a, y: 0 }, C: { x: a + dx, y: h }, D: { x: dx, y: h } };
        mathGeom = { kind: "viereck", sub, a, b, alpha, beta: 180 - alpha, h, dx, pts };
      } else {
        const h = b;
        const dx = (a - cTop) / 2;
        pts = { A: { x: 0, y: 0 }, B: { x: a, y: 0 }, C: { x: dx + cTop, y: h }, D: { x: dx, y: h } };
        const slant = Math.hypot(dx, h);
        mathGeom = { kind: "viereck", sub: "trapez", a, c: cTop, h, dx, slant, pts };
      }
    } else if (kind === "polygon") {
      const poly = parseGeomPolygon(g.polyPoints || "A(0|0); B(6|0); C(6|2); D(3|4); E(0|2)");
      if (!poly.ok) {
        return geomErr(poly.error);
      }
      mathGeom = { kind: "polygon", poly };
    } else if (kind === "prisma_frei") {
      const poly = parseGeomPolygon(g.polyPoints || "0|0; 5|0; 5|2; 2|2; 2|4; 0|4");
      if (!poly.ok) {
        return geomErr(poly.error);
      }
      const rl = parsePosDim(g.sb, "Tiefe l", 4);
      if (!rl.ok) return geomErr(rl.error);
      const l = rl.v;
      const n = poly.pts.length;
      const verts = [
        ...poly.pts.map(p => ({ x: p.x, y: 0, z: p.y })),
        ...poly.pts.map(p => ({ x: p.x, y: l, z: p.y }))
      ];
      // Seitenflächen (CCW nach außen: [j, i, i+n, j+n]), Front immer sichtbar, Rück immer verdeckt
      const sideFaces = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        sideFaces.push([j, i, i + n, j + n]);
      }
      const proj = computeSolidProjection(verts, sideFaces, [], { kx, ky });
      const front2d = poly.pts.map(p => ({ x: p.x, y: p.y }));
      const edgeVisible = new Map();
      const keyOf = (i, j) => (i < j ? `${i}-${j}` : `${j}-${i}`);
      const markEdge = (i, j, vis) => {
        const k = keyOf(i, j);
        edgeVisible.set(k, Boolean(edgeVisible.get(k)) || vis);
      };
      // Vordere Kanten immer sichtbar
      for (let i = 0; i < n; i++) markEdge(i, (i + 1) % n, true);
      // Seiten- & Rückkanten: über Seitenflächen + Verdeckungsprüfung durch Frontpolygon
      sideFaces.forEach((f, fi) => {
        const sideVis = proj.faceVisible[fi];
        for (let k = 0; k < 4; k++) {
          const i = f[k], j = f[(k + 1) % 4];
          let vis = sideVis;
          if (vis && (i >= n || j >= n)) {
            const mp = {
              x: (proj.proj2d[i].u + proj.proj2d[j].u) / 2,
              y: (proj.proj2d[i].v + proj.proj2d[j].v) / 2
            };
            if (pointInPoly2D(mp.x, mp.y, front2d)) vis = false;
          }
          markEdge(i, j, vis);
        }
      });
      const outEdges = [];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        outEdges.push({ i, j, visible: Boolean(edgeVisible.get(keyOf(i, j))) });
        outEdges.push({ i: i + n, j: j + n, visible: Boolean(edgeVisible.get(keyOf(i + n, j + n))) });
        outEdges.push({ i, j: i + n, visible: Boolean(edgeVisible.get(keyOf(i, i + n))) });
      }
      mathGeom = {
        kind: "prisma_frei",
        poly,
        l,
        verts,
        proj: { proj2d: proj.proj2d, outEdges }
      };
    } else if (kind === "quader") {
      const ra = parsePosDim(g.sa, "Länge a", 5);
      const rb = parsePosDim(g.sb, "Tiefe b", 4);
      const rh = parsePosDim(g.sh, "Höhe h", 3);
      if (!ra.ok) return geomErr(ra.error);
      if (!rb.ok) return geomErr(rb.error);
      if (!rh.ok) return geomErr(rh.error);
      const a = ra.v, b = rb.v, h = rh.v;
      const verts = [
        { x: 0, y: 0, z: 0 }, { x: a, y: 0, z: 0 }, { x: a, y: b, z: 0 }, { x: 0, y: b, z: 0 },
        { x: 0, y: 0, z: h }, { x: a, y: 0, z: h }, { x: a, y: b, z: h }, { x: 0, y: b, z: h }
      ];
      const faces = [
        [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [3, 0, 4, 7], [4, 5, 6, 7], [3, 2, 1, 0]
      ];
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
      ];
      mathGeom = { kind, a, b, h, verts, proj: computeSolidProjection(verts, faces, edges, { kx, ky }) };
    } else if (kind === "pyramide") {
      const ra = parsePosDim(g.sa, "Grundseite a", 5);
      const rb = parsePosDim(g.sb, "Grundseite b", 5);
      const rh = parsePosDim(g.sh, "Höhe h", 4.5);
      if (!ra.ok) return geomErr(ra.error);
      if (!rb.ok) return geomErr(rb.error);
      if (!rh.ok) return geomErr(rh.error);
      const a = ra.v, b = rb.v, h = rh.v;
      const verts = [
        { x: 0, y: 0, z: 0 }, { x: a, y: 0, z: 0 }, { x: a, y: b, z: 0 }, { x: 0, y: b, z: 0 },
        { x: a / 2, y: b / 2, z: h },
        { x: a / 2, y: b / 2, z: 0 },
        { x: a / 2, y: 0, z: 0 }
      ];
      const faces = [
        [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [3, 2, 1, 0]
      ];
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [0, 4], [1, 4], [2, 4], [3, 4]
      ];
      mathGeom = { kind, a, b, h, verts, proj: computeSolidProjection(verts, faces, edges, { kx, ky }) };
    } else if (kind === "prisma") {
      const ra = parsePosDim(g.sa, "Grundseite a", 5);
      const rh = parsePosDim(g.sh, "Dreieckshöhe h", 3.5);
      const rl = parsePosDim(g.sb, "Tiefe l", 6);
      if (!ra.ok) return geomErr(ra.error);
      if (!rh.ok) return geomErr(rh.error);
      if (!rl.ok) return geomErr(rl.error);
      const a = ra.v, hD = rh.v, l = rl.v;
      const topOff = 0.5;
      const verts = [
        { x: 0, y: 0, z: 0 }, { x: a, y: 0, z: 0 }, { x: a * topOff, y: 0, z: hD },
        { x: 0, y: l, z: 0 }, { x: a, y: l, z: 0 }, { x: a * topOff, y: l, z: hD },
        { x: a * topOff, y: 0, z: 0 }
      ];
      const faces = [
        [0, 1, 2], [4, 3, 5], [1, 4, 5, 2], [3, 0, 2, 5], [3, 4, 1, 0]
      ];
      const edges = [
        [0, 1], [1, 2], [2, 0],
        [3, 4], [4, 5], [5, 3],
        [0, 3], [1, 4], [2, 5]
      ];
      mathGeom = { kind, a, l, hD, verts, proj: computeSolidProjection(verts, faces, edges, { kx, ky }) };
    } else if (kind === "kegel") {
      const rr = parsePosDim(g.sr, "Radius r", 2.5);
      const rh = parsePosDim(g.sh, "Höhe h", 5);
      if (!rr.ok) return geomErr(rr.error);
      if (!rh.ok) return geomErr(rh.error);
      const r = rr.v, h = rh.v;
      const ryU = r * 0.36;
      mathGeom = { kind: "kegel", r, h, ryU };
    } else if (kind === "kugel") {
      const rr = parsePosDim(g.sr, "Radius r", 3);
      if (!rr.ok) return geomErr(rr.error);
      const r = rr.v;
      mathGeom = { kind: "kugel", r };
    } else if (kind === "netz_quader") {
      const ra = parsePosDim(g.sa, "Länge a", 4);
      const rb = parsePosDim(g.sb, "Breite b", 3);
      const rh = parsePosDim(g.sh, "Höhe h", 2);
      if (!ra.ok) return geomErr(ra.error);
      if (!rb.ok) return geomErr(rb.error);
      if (!rh.ok) return geomErr(rh.error);
      const a = ra.v, b = rb.v, h = rh.v;
      mathGeom = { kind: "netz_quader", a, b, h };
    } else if (kind === "netz_pyramide") {
      const ra = parsePosDim(g.sa, "Grundseite a", 4);
      const rb = parsePosDim(g.sb, "Grundseite b", 4);
      const rh = parsePosDim(g.sh, "Höhe h", 3);
      if (!ra.ok) return geomErr(ra.error);
      if (!rb.ok) return geomErr(rb.error);
      if (!rh.ok) return geomErr(rh.error);
      const a = ra.v, b = rb.v, h = rh.v;
      const ha = Math.hypot(h, b / 2);
      const hb = Math.hypot(h, a / 2);
      mathGeom = { kind: "netz_pyramide", a, b, h, ha, hb };
    } else {
      const rr = parsePosDim(g.sr, "Radius r", 2.5);
      const rh = parsePosDim(g.sh, "Höhe h", 5);
      if (!rr.ok) return geomErr(rr.error);
      if (!rh.ok) return geomErr(rh.error);
      const r = rr.v, h = rh.v;
      const ryU = r * 0.36;
      mathGeom = { kind: "zylinder", r, h, ryU };
    }

    // Bounding-Box im abstrakten Zeichenraum ermitteln (y_math nach oben)
    let rawPts = [];
    if (mathGeom.kind === "dreieck" || mathGeom.kind === "viereck") {
      rawPts = Object.values(mathGeom.pts || mathGeom.tri.pts).map(p => ({ u: p.x, v: p.y }));
    } else if (mathGeom.kind === "polygon") {
      rawPts = mathGeom.poly.pts.map(p => ({ u: p.x, v: p.y }));
    } else if (mathGeom.kind === "netz_quader") {
      rawPts = [
        { u: -mathGeom.h, v: 0 },
        { u: mathGeom.a + mathGeom.h, v: 2 * mathGeom.b + 2 * mathGeom.h }
      ];
    } else if (mathGeom.kind === "netz_pyramide") {
      rawPts = [
        { u: -mathGeom.hb, v: -mathGeom.ha },
        { u: mathGeom.a + mathGeom.hb, v: mathGeom.b + mathGeom.ha }
      ];
    } else if (mathGeom.kind === "zylinder") {
      rawPts = [
        { u: -mathGeom.r, v: -mathGeom.ryU },
        { u: mathGeom.r, v: mathGeom.h + mathGeom.ryU }
      ];
    } else if (mathGeom.kind === "kegel") {
      rawPts = [
        { u: -mathGeom.r, v: -mathGeom.ryU },
        { u: mathGeom.r, v: mathGeom.h }
      ];
    } else if (mathGeom.kind === "kugel") {
      rawPts = [
        { u: -mathGeom.r, v: -mathGeom.r },
        { u: mathGeom.r, v: mathGeom.r }
      ];
    } else {
      rawPts = mathGeom.proj.proj2d;
    }
    const minU = Math.min(...rawPts.map(p => p.u));
    const maxU = Math.max(...rawPts.map(p => p.u));
    const minV = Math.min(...rawPts.map(p => p.v));
    const maxV = Math.max(...rawPts.map(p => p.v));
    const spanU = Math.max(0.5, maxU - minU);
    const spanV = Math.max(0.5, maxV - minV);

    // Maßstab bestimmen (1:1 = 10 mm pro cm, falls sinnvoll passend)
    let mmPerUnit;
    let isTrueScale = false;
    if (g.scaleMode === "1zu1" && unit === "cm") {
      if (spanU * 10 <= 165 && spanV * 10 <= 125) {
        mmPerUnit = 10;
        isTrueScale = true;
      } else {
        mmPerUnit = Math.min(125 / spanU, 90 / spanV);
        warnings.push("Für Maßstab 1:1 zu groß – Darstellung proportional verkleinert.");
      }
    } else {
      mmPerUnit = Math.min(88 / spanU, 58 / spanV);
      mmPerUnit = Math.max(4, Math.min(24, mmPerUnit));
    }

    const padL = 14;
    const padR = 24;
    const padT = 14;
    const padB = 18;
    const rawW = spanU * mmPerUnit + padL + padR;
    const rawH = spanV * mmPerUnit + padT + padB;
    const wMm = showGrid ? Math.ceil(rawW / 5) * 5 : Math.ceil(rawW);
    const hMm = showGrid ? Math.ceil(rawH / 5) * 5 : Math.ceil(rawH);

    // Ankerpunkt auf 5-mm-Schnittpunkt legen und links/unten/rechts genug Raum für Maße lassen
    const baseOffX = padL + (wMm - padL - padR - spanU * mmPerUnit) / 2 - minU * mmPerUnit;
    const baseOffY = padT + (hMm - padT - padB + spanV * mmPerUnit) / 2 + minV * mmPerUnit;
    const ox = showGrid ? Math.round(baseOffX / 5) * 5 : baseOffX;
    const oy = showGrid ? Math.round(baseOffY / 5) * 5 : baseOffY;

    const toSvg = (u, v) => ({ x: ox + u * mmPerUnit, y: oy - v * mmPerUnit });

    let inner = "";
    if (gridStyle === "karo") {
      inner += buildGridPaths(0, 0, wMm, hMm, 5, 2);
    } else if (gridStyle === "cm") {
      inner += buildGridPaths(0, 0, wMm, hMm, 10, 1);
    } else if (gridStyle === "dots") {
      inner += buildDotGrid(0, 0, wMm, hMm, 5);
    }

    if (mathGeom.kind === "dreieck") {
      const t = mathGeom.tri;
      const A = toSvg(t.pts.A.x, t.pts.A.y);
      const B = toSvg(t.pts.B.x, t.pts.B.y);
      const C = toSvg(t.pts.C.x, t.pts.C.y);
      const cx = (A.x + B.x + C.x) / 3;
      const cy = (A.y + B.y + C.y) / 3;

      inner += `<polygon points="${A.x.toFixed(2)},${A.y.toFixed(2)} ${B.x.toFixed(2)},${B.y.toFixed(2)} ${C.x.toFixed(2)},${C.y.toFixed(2)}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.52" stroke-linejoin="round"/>`;

      const Hc = toSvg(t.pts.C.x, 0);
      if (g.showCompass && t.triMode === "sss") {
        const drawCompassArc = (center, radiusMm, targetPt, halfSpan = 0.42) => {
          const ang = Math.atan2(targetPt.y - center.y, targetPt.x - center.x);
          const a1 = ang - halfSpan;
          const a2 = ang + halfSpan;
          const x1 = center.x + radiusMm * Math.cos(a1);
          const y1 = center.y + radiusMm * Math.sin(a1);
          const x2 = center.x + radiusMm * Math.cos(a2);
          const y2 = center.y + radiusMm * Math.sin(a2);
          return `<path d="M${x1.toFixed(2)} ${y1.toFixed(2)} A${radiusMm.toFixed(2)} ${radiusMm.toFixed(2)} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke="${accent}" stroke-width="0.34" stroke-dasharray="1.3 0.9"/>`;
        };
        inner += drawCompassArc(A, t.b * mmPerUnit, C);
        inner += drawCompassArc(B, t.a * mmPerUnit, C);
      }
      const showHeightLine = g.showAltitude && (mode === "loesung" || g.triMode === "sss");
      if (showHeightLine) {
        const footInside = t.pts.C.x >= -1e-6 && t.pts.C.x <= t.c + 1e-6;
        if (!footInside) {
          const nearEnd = t.pts.C.x < 0 ? A : B;
          inner += `<line x1="${nearEnd.x.toFixed(2)}" y1="${nearEnd.y.toFixed(2)}" x2="${Hc.x.toFixed(2)}" y2="${Hc.y.toFixed(2)}" stroke="${hiddenCol}" stroke-width="0.32" stroke-dasharray="1.2 1.0"/>`;
        }
        inner += `<line x1="${C.x.toFixed(2)}" y1="${C.y.toFixed(2)}" x2="${Hc.x.toFixed(2)}" y2="${Hc.y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.5 1.1"/>`;
        const refFoot = Math.abs(A.x - Hc.x) > 4 ? A : B;
        inner += drawGeomAngleSvg(Hc.x, Hc.y, C, refFoot, accent, { radius: 3.6, isRight: true }).svg;
        const hText = mode === "loesung" ? geomLbl("h_c", t.hc, 2) || "h_c" : "h_c";
        inner += svgText(Hc.x + 2.2, (C.y + Hc.y) / 2, hText, {
          size: 2.55, anchor: "start", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.15
        });
      }

      const angLabelFor = (name, val, given) => {
        if (labelMode === "none") return "";
        if (labelMode === "name") return name;
        if (mode === "loesung" || given) return `${name} = ${formatNumberDE(val, 1)}°`;
        return name;
      };
      const aGiven = t.triMode === "sws" || t.triMode === "wsw";
      const bGiven = t.triMode === "wsw";
      const gGiven = false;

      const radA = drawGeomAngleSvg(A.x, A.y, B, C, accent, {
        radius: 6.2,
        isRight: (mode === "loesung" || aGiven) && Math.abs(t.alpha - 90) < 0.08,
        label: g.showAngles !== false ? (Math.abs(t.alpha - 90) < 0.08 && (mode === "loesung" || aGiven) ? "" : angLabelFor("α", t.alpha, aGiven)) : ""
      });
      const radB = drawGeomAngleSvg(B.x, B.y, C, A, accent, {
        radius: 6.2,
        isRight: (mode === "loesung" || bGiven) && Math.abs(t.beta - 90) < 0.08,
        label: g.showAngles !== false ? (Math.abs(t.beta - 90) < 0.08 && (mode === "loesung" || bGiven) ? "" : angLabelFor("β", t.beta, bGiven)) : ""
      });
      const radC = drawGeomAngleSvg(C.x, C.y, A, B, accent, {
        radius: 6.2,
        isRight: mode === "loesung" && Math.abs(t.gamma - 90) < 0.08,
        label: g.showAngles !== false ? (Math.abs(t.gamma - 90) < 0.08 && mode === "loesung" ? "" : angLabelFor("γ", t.gamma, gGiven)) : ""
      });
      if (g.showAngles !== false) {
        inner += radA.svg + radB.svg + radC.svg;
      }

      if (g.showVertices !== false) {
        [
          { p: A, ang: radA.midAng + Math.PI, name: "A" },
          { p: B, ang: radB.midAng + Math.PI, name: "B" },
          { p: C, ang: radC.midAng + Math.PI, name: "C" }
        ].forEach(({ p, ang, name }) => {
          inner += svgText(p.x + 3.8 * Math.cos(ang), p.y + 3.8 * Math.sin(ang), name, {
            size: 3.1, weight: "700", color: lineCol
          });
        });
      }

      if (showLabels) {
        const aShowVal = mode === "loesung" || t.triMode === "sss";
        const bShowVal = mode === "loesung" || t.triMode === "sss" || t.triMode === "sws";
        inner += drawGeomSegmentLabel(A, B, cx, cy, geomLbl("c", t.c), lineCol, 3.6);
        inner += drawGeomSegmentLabel(B, C, cx, cy, aShowVal ? geomLbl("a", t.a) : "a", lineCol, 3.6);
        inner += drawGeomSegmentLabel(C, A, cx, cy, bShowVal ? geomLbl("b", t.b) : "b", lineCol, 3.6);
      }
    } else if (mathGeom.kind === "viereck") {
      const m = mathGeom;
      const A = toSvg(m.pts.A.x, m.pts.A.y);
      const B = toSvg(m.pts.B.x, m.pts.B.y);
      const C = toSvg(m.pts.C.x, m.pts.C.y);
      const D = toSvg(m.pts.D.x, m.pts.D.y);
      const cx = (A.x + B.x + C.x + D.x) / 4;
      const cy = (A.y + B.y + C.y + D.y) / 4;

      inner += `<polygon points="${A.x.toFixed(2)},${A.y.toFixed(2)} ${B.x.toFixed(2)},${B.y.toFixed(2)} ${C.x.toFixed(2)},${C.y.toFixed(2)} ${D.x.toFixed(2)},${D.y.toFixed(2)}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.52" stroke-linejoin="round"/>`;

      if (m.sub === "rechteck") {
        if (g.showAngles !== false) {
          inner += drawGeomAngleSvg(A.x, A.y, B, D, accent, { radius: 4.4, isRight: true }).svg;
          inner += drawGeomAngleSvg(B.x, B.y, C, A, accent, { radius: 4.4, isRight: true }).svg;
        }
        if (mode === "loesung") {
          inner += `<line x1="${A.x.toFixed(2)}" y1="${A.y.toFixed(2)}" x2="${C.x.toFixed(2)}" y2="${C.y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.5 1.1"/>`;
          inner += svgText((A.x + C.x) / 2, (A.y + C.y) / 2 - 2.3, geomLbl("e", m.diag, 2) || "e", {
            size: 2.6, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.15
          });
        }
        if (showLabels) {
          inner += drawGeomSegmentLabel(A, B, cx, cy, geomLbl("a", m.a), lineCol, 3.6);
          inner += drawGeomSegmentLabel(B, C, cx, cy, geomLbl("b", m.b), lineCol, 4.2);
        }
      } else if (m.sub === "parallelogramm") {
        const H = toSvg(m.pts.D.x, 0);
        if (g.showAltitude || mode === "loesung") {
          inner += `<line x1="${D.x.toFixed(2)}" y1="${D.y.toFixed(2)}" x2="${H.x.toFixed(2)}" y2="${H.y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.5 1.1"/>`;
          inner += drawGeomAngleSvg(H.x, H.y, D, B, accent, { radius: 3.4, isRight: true }).svg;
          const hTxt = mode === "loesung" ? (geomLbl("h_a", m.h, 2) || "h_a") : "h_a";
          inner += svgText(H.x + 2, (D.y + H.y) / 2, hTxt, { size: 2.55, anchor: "start", color: accent, pill: true, pillPadX: 0.3, pillPadY: 0.14 });
        }
        if (g.showAngles !== false) {
          const alLbl = labelMode === "name" ? "α" : labelMode === "none" ? "" : `α = ${formatNumberDE(m.alpha, 1)}°`;
          const beLbl = labelMode === "name" ? "β" : labelMode === "none" ? "" : `β = ${formatNumberDE(m.beta, 1)}°`;
          inner += drawGeomAngleSvg(A.x, A.y, B, D, accent, { radius: 5.8, label: alLbl }).svg;
          if (mode === "loesung") {
            inner += drawGeomAngleSvg(B.x, B.y, C, A, accent, { radius: 5.8, label: beLbl }).svg;
          }
        }
        if (showLabels) {
          inner += drawGeomSegmentLabel(A, B, cx, cy, geomLbl("a", m.a), lineCol, 3.6);
          inner += drawGeomSegmentLabel(A, D, cx, cy, geomLbl("b", m.b), lineCol, 4.2);
        }
      } else {
        const H = toSvg(m.pts.D.x, 0);
        inner += `<line x1="${D.x.toFixed(2)}" y1="${D.y.toFixed(2)}" x2="${H.x.toFixed(2)}" y2="${H.y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.5 1.1"/>`;
        inner += drawGeomAngleSvg(H.x, H.y, D, B, accent, { radius: 3.4, isRight: true }).svg;
        if (showLabels) {
          inner += svgText(H.x + 2, (D.y + H.y) / 2, geomLbl("h", m.h), { size: 2.55, anchor: "start", color: accent, pill: true, pillPadX: 0.3, pillPadY: 0.14 });
          inner += drawGeomSegmentLabel(A, B, cx, cy, geomLbl("a", m.a), lineCol, 3.6);
          inner += drawGeomSegmentLabel(C, D, cx, cy, geomLbl("c", m.c), lineCol, 3.6);
          if (mode === "loesung") {
            inner += drawGeomSegmentLabel(B, C, cx, cy, geomLbl("b", m.slant, 2), accent, 4.2);
          }
        }
      }

      if (g.showVertices !== false) {
        inner += svgText(A.x - 2.6, A.y + 2.4, "A", { size: 3.0, weight: "700", color: lineCol });
        inner += svgText(B.x + 2.6, B.y + 2.4, "B", { size: 3.0, weight: "700", color: lineCol });
        inner += svgText(C.x + 2.6, C.y - 2.4, "C", { size: 3.0, weight: "700", color: lineCol });
        inner += svgText(D.x - 2.6, D.y - 2.4, "D", { size: 3.0, weight: "700", color: lineCol });
      }
    } else if (mathGeom.kind === "polygon") {
      const poly = mathGeom.poly;
      const sPts = poly.pts.map(p => toSvg(p.x, p.y));
      const cx = sPts.reduce((acc, p) => acc + p.x, 0) / sPts.length;
      const cy = sPts.reduce((acc, p) => acc + p.y, 0) / sPts.length;
      inner += `<polygon points="${sPts.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.54" stroke-linejoin="round"/>`;

      const sideNames = "abcdefghijklmnopqrstuvwxyz";
      for (let i = 0; i < sPts.length; i++) {
        const p1 = sPts[i], p2 = sPts[(i + 1) % sPts.length];
        const m1 = poly.pts[i], m2 = poly.pts[(i + 1) % poly.pts.length];
        const len = Math.hypot(m2.x - m1.x, m2.y - m1.y);
        if (g.showAngles !== false && i < 8) {
          const prev = sPts[(i - 1 + sPts.length) % sPts.length];
          inner += drawGeomAngleSvg(p1.x, p1.y, p2, prev, accent, { radius: 4.2 }).svg;
        }
        if (g.showVertices !== false) {
          const prev = sPts[(i - 1 + sPts.length) % sPts.length];
          const midAng = drawGeomAngleSvg(p1.x, p1.y, p2, prev, accent, { radius: 0.1 }).midAng;
          inner += `<circle cx="${p1.x.toFixed(2)}" cy="${p1.y.toFixed(2)}" r="0.6" fill="${lineCol}"/>`;
          inner += svgText(p1.x - 3.6 * Math.cos(midAng), p1.y - 3.6 * Math.sin(midAng), poly.pts[i].label, {
            size: 2.95, weight: "700", color: lineCol, pill: true, pillPadX: 0.25, pillPadY: 0.1
          });
        }
        if (showLabels) {
          const lbl = labelMode === "name" ? sideNames[i % sideNames.length] : formatGeomValue(len, unit, 1);
          inner += drawGeomSegmentLabel(p1, p2, cx, cy, lbl, lineCol, 3.4);
        }
      }
      if (mode === "loesung") {
        const unitSq = unit && unit !== "ohne" ? ` ${unit}²` : "";
        inner += svgText(wMm / 2, hMm - 5.2, `A = ${formatNumberDE(poly.area, 2)}${unitSq} · u = ${formatGeomValue(poly.perimeter, unit, 2)}`, {
          size: 2.7, color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.18
        });
      }
    } else if (mathGeom.kind === "zylinder") {
      const m = mathGeom;
      const topC = toSvg(0, m.h);
      const botC = toSvg(0, 0);
      const rx = m.r * mmPerUnit;
      const ry = m.ryU * mmPerUnit;

      if (surface !== "durchsichtig") {
        inner += `<rect x="${(topC.x - rx).toFixed(2)}" y="${topC.y.toFixed(2)}" width="${(2 * rx).toFixed(2)}" height="${(botC.y - topC.y).toFixed(2)}" ${fillAttr("light")}/>`;
      }
      inner += `<path d="M ${(botC.x - rx).toFixed(2)} ${botC.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 0 1 ${(botC.x + rx).toFixed(2)} ${botC.y.toFixed(2)}" fill="none" stroke="${hiddenCol}" stroke-width="0.4" stroke-dasharray="1.4 1.1"/>`;
      inner += `<path d="M ${(botC.x - rx).toFixed(2)} ${botC.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 0 0 ${(botC.x + rx).toFixed(2)} ${botC.y.toFixed(2)}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<line x1="${(topC.x - rx).toFixed(2)}" y1="${topC.y.toFixed(2)}" x2="${(botC.x - rx).toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<line x1="${(topC.x + rx).toFixed(2)}" y1="${topC.y.toFixed(2)}" x2="${(botC.x + rx).toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<ellipse cx="${topC.x.toFixed(2)}" cy="${topC.y.toFixed(2)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" ${fillAttr("top")} stroke="${lineCol}" stroke-width="0.52"/>`;

      inner += `<circle cx="${topC.x.toFixed(2)}" cy="${topC.y.toFixed(2)}" r="0.55" fill="${lineCol}"/>`;
      inner += `<line x1="${topC.x.toFixed(2)}" y1="${topC.y.toFixed(2)}" x2="${(topC.x + rx).toFixed(2)}" y2="${topC.y.toFixed(2)}" stroke="${accent}" stroke-width="0.42"/>`;
      if (showLabels) {
        inner += svgText(topC.x + rx * 0.5, topC.y - 2.2, geomLbl("r", m.r), { size: 2.7, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        inner += svgText(topC.x + rx + 2.4, (topC.y + botC.y) / 2, geomLbl("h", m.h), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
      if (mode === "loesung") {
        inner += `<line x1="${topC.x.toFixed(2)}" y1="${topC.y.toFixed(2)}" x2="${botC.x.toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${accent}" stroke-width="0.38" stroke-dasharray="1.5 1.1"/>`;
        inner += `<line x1="${(botC.x - rx).toFixed(2)}" y1="${botC.y.toFixed(2)}" x2="${(botC.x + rx).toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${accent}" stroke-width="0.36" stroke-dasharray="1.2 1.0"/>`;
        inner += svgText(botC.x, botC.y - 2.0, geomLbl("d", 2 * m.r) || "d", { size: 2.55, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
    } else if (mathGeom.kind === "kegel") {
      const m = mathGeom;
      const apex = toSvg(0, m.h);
      const botC = toSvg(0, 0);
      const rx = m.r * mmPerUnit;
      const ry = m.ryU * mmPerUnit;
      if (surface !== "durchsichtig") {
        inner += `<polygon points="${(botC.x - rx).toFixed(2)},${botC.y.toFixed(2)} ${apex.x.toFixed(2)},${apex.y.toFixed(2)} ${(botC.x + rx).toFixed(2)},${botC.y.toFixed(2)}" ${fillAttr("light")}/>`;
      }
      inner += `<path d="M ${(botC.x - rx).toFixed(2)} ${botC.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 0 1 ${(botC.x + rx).toFixed(2)} ${botC.y.toFixed(2)}" fill="none" stroke="${hiddenCol}" stroke-width="0.4" stroke-dasharray="1.4 1.1"/>`;
      inner += `<path d="M ${(botC.x - rx).toFixed(2)} ${botC.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 0 0 ${(botC.x + rx).toFixed(2)} ${botC.y.toFixed(2)}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<line x1="${(botC.x - rx).toFixed(2)}" y1="${botC.y.toFixed(2)}" x2="${apex.x.toFixed(2)}" y2="${apex.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<line x1="${(botC.x + rx).toFixed(2)}" y1="${botC.y.toFixed(2)}" x2="${apex.x.toFixed(2)}" y2="${apex.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52"/>`;
      inner += `<line x1="${apex.x.toFixed(2)}" y1="${apex.y.toFixed(2)}" x2="${botC.x.toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.5 1.1"/>`;
      inner += `<line x1="${botC.x.toFixed(2)}" y1="${botC.y.toFixed(2)}" x2="${(botC.x + rx).toFixed(2)}" y2="${botC.y.toFixed(2)}" stroke="${accent}" stroke-width="0.42"/>`;
      inner += `<circle cx="${botC.x.toFixed(2)}" cy="${botC.y.toFixed(2)}" r="0.55" fill="${accent}"/>`;
      inner += drawGeomAngleSvg(botC.x, botC.y, apex, { x: botC.x + rx, y: botC.y }, accent, { radius: 3.4, isRight: true }).svg;
      if (showLabels) {
        inner += svgText(botC.x - 1.8, (apex.y + botC.y) / 2, geomLbl("h", m.h), { size: 2.65, anchor: "end", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        inner += svgText(botC.x + rx * 0.5, botC.y + 2.4, geomLbl("r", m.r), { size: 2.65, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
      if (mode === "loesung") {
        const sLen = Math.hypot(m.r, m.h);
        inner += svgText((apex.x + botC.x + rx) / 2 + 2.2, (apex.y + botC.y) / 2 - 1.0, geomLbl("s", sLen, 2) || "s", {
          size: 2.6, anchor: "start", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14
        });
      }
    } else if (mathGeom.kind === "kugel") {
      const m = mathGeom;
      const center = toSvg(0, 0);
      const R = m.r * mmPerUnit;
      const ry = R * 0.32;
      inner += `<circle cx="${center.x.toFixed(2)}" cy="${center.y.toFixed(2)}" r="${R.toFixed(2)}" ${fillAttr("light")} stroke="${lineCol}" stroke-width="0.54"/>`;
      inner += `<path d="M ${(center.x - R).toFixed(2)} ${center.y.toFixed(2)} A ${R.toFixed(2)} ${ry.toFixed(2)} 0 0 1 ${(center.x + R).toFixed(2)} ${center.y.toFixed(2)}" fill="none" stroke="${hiddenCol}" stroke-width="0.4" stroke-dasharray="1.4 1.1"/>`;
      inner += `<path d="M ${(center.x - R).toFixed(2)} ${center.y.toFixed(2)} A ${R.toFixed(2)} ${ry.toFixed(2)} 0 0 0 ${(center.x + R).toFixed(2)} ${center.y.toFixed(2)}" fill="none" stroke="${lineCol}" stroke-width="0.45"/>`;
      inner += `<circle cx="${center.x.toFixed(2)}" cy="${center.y.toFixed(2)}" r="0.65" fill="${accent}"/>`;
      inner += `<line x1="${center.x.toFixed(2)}" y1="${center.y.toFixed(2)}" x2="${(center.x + R).toFixed(2)}" y2="${center.y.toFixed(2)}" stroke="${accent}" stroke-width="0.44"/>`;
      if (showLabels) {
        inner += svgText(center.x + R * 0.5, center.y - 2.1, geomLbl("r", m.r), { size: 2.75, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
      if (mode === "loesung") {
        inner += `<line x1="${(center.x - R).toFixed(2)}" y1="${center.y.toFixed(2)}" x2="${center.x.toFixed(2)}" y2="${center.y.toFixed(2)}" stroke="${accent}" stroke-width="0.36" stroke-dasharray="1.2 1.0"/>`;
        inner += svgText(center.x, center.y + ry + 3.2, geomLbl("d", 2 * m.r) || "d", { size: 2.65, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
    } else if (mathGeom.kind === "prisma_frei") {
      const m = mathGeom;
      const pts2 = m.proj.proj2d.map(p => toSvg(p.u, p.v));
      const n = m.poly.pts.length;
      if (surface !== "durchsichtig") {
        const frontPtsAttr = pts2.slice(0, n).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
        inner += `<polygon points="${frontPtsAttr}" ${fillAttr("light")}/>`;
      }
      m.proj.outEdges.filter(e => !e.visible).forEach((e) => {
        const p1 = pts2[e.i], p2 = pts2[e.j];
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${hiddenCol}" stroke-width="0.4" stroke-dasharray="1.4 1.1"/>`;
      });
      m.proj.outEdges.filter(e => e.visible).forEach((e) => {
        const p1 = pts2[e.i], p2 = pts2[e.j];
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52" stroke-linecap="round"/>`;
      });
      if (showLabels) {
        // Unterste Frontkante + größte rechte Tiefenkante beschriften
        let bestDepthEdge = { idx: 0, score: -Infinity };
        for (let i = 0; i < n; i++) {
          const p = pts2[i];
          if (p.x > bestDepthEdge.score) bestDepthEdge = { idx: i, score: p.x };
        }
        const df = pts2[bestDepthEdge.idx], db = pts2[bestDepthEdge.idx + n];
        inner += svgText((df.x + db.x) / 2 + 2.6, (df.y + db.y) / 2 + 1.8, geomLbl("k", m.l), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        const frontC = pts2.slice(0, n);
        const fcx = frontC.reduce((a, p) => a + p.x, 0) / n;
        const fcy = frontC.reduce((a, p) => a + p.y, 0) / n;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const m1 = m.poly.pts[i], m2 = m.poly.pts[j];
          const len = Math.hypot(m2.x - m1.x, m2.y - m1.y);
          inner += drawGeomSegmentLabel(frontC[i], frontC[j], fcx, fcy, labelMode === "name" ? `s${i + 1}` : formatGeomValue(len, unit, 1), lineCol, 3.3);
        }
      }
      if (mode === "loesung") {
        const vol = m.poly.area * m.l;
        const u2 = unit && unit !== "ohne" ? ` ${unit}²` : "";
        const u3 = unit && unit !== "ohne" ? ` ${unit}³` : "";
        inner += svgText(wMm / 2, hMm - 5.2, `G = ${formatNumberDE(m.poly.area, 2)}${u2} · V = ${formatNumberDE(vol, 2)}${u3}`, {
          size: 2.65, color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.18
        });
      }
    } else if (kind === "quader" || kind === "pyramide" || kind === "prisma") {
      // Quader, Pyramide, Prisma
      const m = mathGeom;
      const pts2 = m.proj.proj2d.map(p => toSvg(p.u, p.v));

      if (surface !== "durchsichtig") {
        if (kind === "quader") {
          inner += `<polygon points="${pts2[0].x.toFixed(2)},${pts2[0].y.toFixed(2)} ${pts2[1].x.toFixed(2)},${pts2[1].y.toFixed(2)} ${pts2[5].x.toFixed(2)},${pts2[5].y.toFixed(2)} ${pts2[4].x.toFixed(2)},${pts2[4].y.toFixed(2)}" ${fillAttr("light")}/>`;
          inner += `<polygon points="${pts2[4].x.toFixed(2)},${pts2[4].y.toFixed(2)} ${pts2[5].x.toFixed(2)},${pts2[5].y.toFixed(2)} ${pts2[6].x.toFixed(2)},${pts2[6].y.toFixed(2)} ${pts2[7].x.toFixed(2)},${pts2[7].y.toFixed(2)}" ${fillAttr("top")}/>`;
        } else if (kind === "prisma") {
          inner += `<polygon points="${pts2[0].x.toFixed(2)},${pts2[0].y.toFixed(2)} ${pts2[1].x.toFixed(2)},${pts2[1].y.toFixed(2)} ${pts2[2].x.toFixed(2)},${pts2[2].y.toFixed(2)}" ${fillAttr("light")}/>`;
        }
      }

      m.proj.outEdges.filter(e => !e.visible).forEach((e) => {
        const p1 = pts2[e.i], p2 = pts2[e.j];
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${hiddenCol}" stroke-width="0.4" stroke-dasharray="1.4 1.1"/>`;
      });
      m.proj.outEdges.filter(e => e.visible).forEach((e) => {
        const p1 = pts2[e.i], p2 = pts2[e.j];
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${lineCol}" stroke-width="0.52" stroke-linecap="round"/>`;
      });

      if (kind === "quader") {
        if (showLabels) {
          inner += svgText((pts2[0].x + pts2[1].x) / 2, pts2[0].y + 3.4, geomLbl("a", m.a), { size: 2.75, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText((pts2[1].x + pts2[2].x) / 2 + 2.8, (pts2[1].y + pts2[2].y) / 2 + 1.8, geomLbl("b", m.b), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText(pts2[2].x + 2.2, (pts2[2].y + pts2[6].y) / 2, geomLbl("h", m.h), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        }
        if (mode === "loesung") {
          const dSpace = Math.hypot(m.a, m.b, m.h);
          inner += `<line x1="${pts2[0].x.toFixed(2)}" y1="${pts2[0].y.toFixed(2)}" x2="${pts2[6].x.toFixed(2)}" y2="${pts2[6].y.toFixed(2)}" stroke="${accent}" stroke-width="0.42" stroke-dasharray="1.8 1.0 0.4 1.0"/>`;
          inner += svgText((pts2[0].x + pts2[6].x) / 2 - 1.5, (pts2[0].y + pts2[6].y) / 2 - 2.3, geomLbl("d", dSpace, 2) || "d", { size: 2.6, color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        }
      } else if (kind === "pyramide") {
        inner += `<line x1="${pts2[4].x.toFixed(2)}" y1="${pts2[4].y.toFixed(2)}" x2="${pts2[5].x.toFixed(2)}" y2="${pts2[5].y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.4 1.0"/>`;
        inner += `<circle cx="${pts2[5].x.toFixed(2)}" cy="${pts2[5].y.toFixed(2)}" r="0.55" fill="${accent}"/>`;
        if (showLabels) {
          inner += svgText((pts2[0].x + pts2[1].x) / 2, pts2[0].y + 3.4, geomLbl("a", m.a), { size: 2.75, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText((pts2[1].x + pts2[2].x) / 2 + 2.8, (pts2[1].y + pts2[2].y) / 2 + 1.8, geomLbl("b", m.b), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText(pts2[5].x - 1.8, (pts2[4].y + pts2[5].y) / 2, geomLbl("h", m.h), { size: 2.65, anchor: "end", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        }
        if (mode === "loesung") {
          const ha = Math.hypot(m.h, m.b / 2);
          inner += `<line x1="${pts2[4].x.toFixed(2)}" y1="${pts2[4].y.toFixed(2)}" x2="${pts2[6].x.toFixed(2)}" y2="${pts2[6].y.toFixed(2)}" stroke="${accent}" stroke-width="0.38" stroke-dasharray="1.2 0.9"/>`;
          inner += `<line x1="${pts2[5].x.toFixed(2)}" y1="${pts2[5].y.toFixed(2)}" x2="${pts2[6].x.toFixed(2)}" y2="${pts2[6].y.toFixed(2)}" stroke="${accent}" stroke-width="0.34" stroke-dasharray="1.0 0.9"/>`;
          inner += svgText((pts2[4].x + pts2[6].x) / 2 + 1.6, (pts2[4].y + pts2[6].y) / 2 + 0.5, geomLbl("h_a", ha, 2) || "h_a", { size: 2.5, anchor: "start", color: accent, pill: true, pillPadX: 0.3, pillPadY: 0.12 });
        }
      } else if (kind === "prisma") {
        inner += `<line x1="${pts2[2].x.toFixed(2)}" y1="${pts2[2].y.toFixed(2)}" x2="${pts2[6].x.toFixed(2)}" y2="${pts2[6].y.toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.4 1.0"/>`;
        inner += drawGeomAngleSvg(pts2[6].x, pts2[6].y, pts2[2], pts2[1], accent, { radius: 3.2, isRight: true }).svg;
        if (showLabels) {
          inner += svgText((pts2[0].x + pts2[1].x) / 2, pts2[0].y + 3.4, geomLbl("g", m.a), { size: 2.75, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText((pts2[1].x + pts2[4].x) / 2 + 2.6, (pts2[1].y + pts2[4].y) / 2 + 1.6, geomLbl("k", m.l), { size: 2.75, anchor: "start", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
          inner += svgText(pts2[6].x + 1.6, (pts2[2].y + pts2[6].y) / 2, geomLbl("h_D", m.hD), { size: 2.6, anchor: "start", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        }
        if (mode === "loesung") {
          const s = Math.hypot(m.a / 2, m.hD);
          inner += svgText((pts2[1].x + pts2[2].x) / 2 + 2.2, (pts2[1].y + pts2[2].y) / 2 - 1.2, geomLbl("s", s, 2) || "s", { size: 2.55, anchor: "start", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        }
      }
    } else if (mathGeom.kind === "netz_quader") {
      const m = mathGeom;
      const rectPoly = (u, v, rw, rh, shade) => {
        if (surface === "durchsichtig") return "";
        const p1 = toSvg(u, v), p2 = toSvg(u + rw, v + rh);
        const rx = Math.min(p1.x, p2.x), ry = Math.min(p1.y, p2.y);
        return `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${Math.abs(p2.x - p1.x).toFixed(2)}" height="${Math.abs(p2.y - p1.y).toFixed(2)}" ${fillAttr(shade)} stroke="none"/>`;
      };
      inner += rectPoly(0, 0, m.a, m.b, "top");
      inner += rectPoly(0, m.b, m.a, m.h, "light");
      inner += rectPoly(0, m.b + m.h, m.a, m.b, "top");
      inner += rectPoly(0, 2 * m.b + m.h, m.a, m.h, "light");
      inner += rectPoly(-m.h, m.b + m.h, m.h, m.b, "light");
      inner += rectPoly(m.a, m.b + m.h, m.h, m.b, "light");

      const foldLines = [
        [toSvg(0, m.b), toSvg(m.a, m.b)],
        [toSvg(0, m.b + m.h), toSvg(m.a, m.b + m.h)],
        [toSvg(0, 2 * m.b + m.h), toSvg(m.a, 2 * m.b + m.h)],
        [toSvg(0, m.b + m.h), toSvg(0, 2 * m.b + m.h)],
        [toSvg(m.a, m.b + m.h), toSvg(m.a, 2 * m.b + m.h)]
      ];
      foldLines.forEach(([p1, p2]) => {
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${hiddenCol}" stroke-width="0.38" stroke-dasharray="1.4 1.0"/>`;
      });

      const outline = [
        [-m.h, m.b + m.h], [0, m.b + m.h], [0, 0], [m.a, 0], [m.a, m.b + m.h],
        [m.a + m.h, m.b + m.h], [m.a + m.h, 2 * m.b + m.h], [m.a, 2 * m.b + m.h],
        [m.a, 2 * m.b + 2 * m.h], [0, 2 * m.b + 2 * m.h], [0, 2 * m.b + m.h], [-m.h, 2 * m.b + m.h]
      ].map(([u, v]) => toSvg(u, v));
      inner += `<polygon points="${outline.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")}" fill="none" stroke="${lineCol}" stroke-width="0.52" stroke-linejoin="round"/>`;

      if (showLabels) {
        const pA = toSvg(m.a / 2, 0);
        const pB = toSvg(-m.h, m.b + m.h + m.b / 2);
        const pH = toSvg(-m.h / 2, m.b + m.h);
        inner += svgText(pA.x, pA.y + 3.4, geomLbl("a", m.a), { size: 2.75, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        inner += svgText(pB.x - 2.2, pB.y, geomLbl("b", m.b), { size: 2.75, anchor: "end", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        inner += svgText(pH.x, pH.y + 3.4, geomLbl("h", m.h), { size: 2.7, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
      if (mode === "loesung") {
        const gc = toSvg(m.a / 2, m.b + m.h + m.b / 2);
        inner += svgText(gc.x, gc.y, "G", { size: 2.9, weight: "700", color: accent, pill: true, pillPadX: 0.4, pillPadY: 0.16 });
        const surfArea = 2 * (m.a * m.b + m.a * m.h + m.b * m.h);
        const vol = m.a * m.b * m.h;
        const unitSq = unit === "ohne" ? "" : ` ${unit}²`;
        const unitCub = unit === "ohne" ? "" : ` ${unit}³`;
        inner += svgText(wMm / 2, 6.2, `O = ${formatNumberDE(surfArea, 2)}${unitSq} · V = ${formatNumberDE(vol, 2)}${unitCub}`, {
          size: 2.6, color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.18
        });
      }
    } else if (mathGeom.kind === "netz_pyramide") {
      const m = mathGeom;
      const B0 = toSvg(0, 0), B1 = toSvg(m.a, 0), B2 = toSvg(m.a, m.b), B3 = toSvg(0, m.b);
      const S0 = toSvg(m.a / 2, -m.ha);
      const S1 = toSvg(m.a + m.hb, m.b / 2);
      const S2 = toSvg(m.a / 2, m.b + m.ha);
      const S3 = toSvg(-m.hb, m.b / 2);
      if (surface !== "durchsichtig") {
        inner += `<polygon points="${B0.x.toFixed(2)},${B0.y.toFixed(2)} ${B1.x.toFixed(2)},${B1.y.toFixed(2)} ${B2.x.toFixed(2)},${B2.y.toFixed(2)} ${B3.x.toFixed(2)},${B3.y.toFixed(2)}" ${fillAttr("top")} stroke="none"/>`;
        [[B0, B1, S0], [B1, B2, S1], [B2, B3, S2], [B3, B0, S3]].forEach(([p1, p2, p3]) => {
          inner += `<polygon points="${p1.x.toFixed(2)},${p1.y.toFixed(2)} ${p2.x.toFixed(2)},${p2.y.toFixed(2)} ${p3.x.toFixed(2)},${p3.y.toFixed(2)}" ${fillAttr("light")} stroke="none"/>`;
        });
      }
      [[B0, B1], [B1, B2], [B2, B3], [B3, B0]].forEach(([p1, p2]) => {
        inner += `<line x1="${p1.x.toFixed(2)}" y1="${p1.y.toFixed(2)}" x2="${p2.x.toFixed(2)}" y2="${p2.y.toFixed(2)}" stroke="${hiddenCol}" stroke-width="0.38" stroke-dasharray="1.4 1.0"/>`;
      });
      const starPts = [B0, S0, B1, S1, B2, S2, B3, S3].map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
      inner += `<polygon points="${starPts}" fill="none" stroke="${lineCol}" stroke-width="0.52" stroke-linejoin="round"/>`;

      if (showLabels) {
        inner += svgText((B0.x + B1.x) / 2, B0.y - 2.3, geomLbl("a", m.a), { size: 2.7, color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        inner += svgText(B1.x - 2.2, (B1.y + B2.y) / 2, geomLbl("b", m.b), { size: 2.7, anchor: "end", color: lineCol, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
      if (mode === "loesung") {
        const foot = toSvg(m.a / 2, m.b);
        inner += `<line x1="${S2.x.toFixed(2)}" y1="${S2.y.toFixed(2)}" x2="${foot.x.toFixed(2)}" y2="${foot.y.toFixed(2)}" stroke="${accent}" stroke-width="0.38" stroke-dasharray="1.3 0.9"/>`;
        inner += drawGeomAngleSvg(foot.x, foot.y, S2, B2, accent, { radius: 3.0, isRight: true }).svg;
        inner += svgText(foot.x + 1.8, (S2.y + foot.y) / 2, geomLbl("h_a", m.ha, 2) || "h_a", { size: 2.5, anchor: "start", color: accent, pill: true, pillPadX: 0.3, pillPadY: 0.12 });
        const gc = toSvg(m.a / 2, m.b / 2);
        inner += svgText(gc.x, gc.y, "G", { size: 2.8, weight: "700", color: accent, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
        const surfArea = m.a * m.b + m.a * m.ha + m.b * m.hb;
        const vol = (m.a * m.b * m.h) / 3;
        const unitSq = unit === "ohne" ? "" : ` ${unit}²`;
        const unitCub = unit === "ohne" ? "" : ` ${unit}³`;
        inner += svgText(wMm / 2, 6.2, `O = ${formatNumberDE(surfArea, 2)}${unitSq} · V = ${formatNumberDE(vol, 2)}${unitCub}`, {
          size: 2.55, color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.18
        });
      }
    }

    const kindNames = {
      dreieck: "Dreieck",
      viereck: "Viereck",
      polygon: "Freies Vieleck",
      quader: "Quader (Schrägbild)",
      pyramide: "Pyramide (Schrägbild)",
      prisma: "Dreiecksprisma (Schrägbild)",
      prisma_frei: "Freies Prisma (Schrägbild)",
      zylinder: "Zylinder (Schrägbild)",
      kegel: "Kegel (Schrägbild)",
      kugel: "Kugel",
      netz_quader: "Quadernetz",
      netz_pyramide: "Pyramidennetz"
    };
    const scaleLabel = isTrueScale ? " · Maßstab 1:1" : (showGrid ? " · 5-mm-Karo" : "");
    const meta = `${Math.round(wMm)} × ${Math.round(hMm)} mm · ${kindNames[kind] || "Geometrie"}${scaleLabel}`;
    return { svg: svgWrap(wMm, hMm, inner, { title: kindNames[kind] || "Geometrie" }), wMm, hMm, meta, warnings };
  }

  /* ========================================================================
     8c. Verteilungen & Säulendiagramme (Normal, Binomial, Kategorien)
     ======================================================================== */
  function erfApprox(x) {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
    return sign * y;
  }

  function normalCdf(x, mu = 0, sigma = 1) {
    return 0.5 * (1 + erfApprox((x - mu) / (sigma * Math.SQRT2)));
  }

  function normalPdf(x, mu = 0, sigma = 1) {
    const z = (x - mu) / sigma;
    return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
  }

  function binomialPmfAll(n, p) {
    const logFact = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) logFact[i] = logFact[i - 1] + Math.log(i);
    const out = new Array(n + 1);
    if (p <= 0) {
      out.fill(0); out[0] = 1; return out;
    }
    if (p >= 1) {
      out.fill(0); out[n] = 1; return out;
    }
    const lp = Math.log(p);
    const lq = Math.log(1 - p);
    for (let k = 0; k <= n; k++) {
      const logP = logFact[n] - logFact[k] - logFact[n - k] + k * lp + (n - k) * lq;
      out[k] = Math.exp(logP);
    }
    return out;
  }

  function renderDist(d, mode, palette) {
    const warnings = [];
    const kind = d.kind || "normal";
    const showGrid = d.showGrid !== false;
    const lineCol = "#1b1c1e";
    const accent = palette === "farbe" ? getSeriesStyle("farbe", 1).stroke : "#1b1c1e";
    const shadeFill = palette === "farbe" ? "#cfe0f4" : "#d9dde3";
    const barBaseFill = "#f0f1f3";
    const barHiFill = palette === "farbe" ? "#b7cee9" : "#aeb4bd";

    const padL = 14, padR = 10, padT = 10, padB = 15;
    const plotW = 115; // 23 * 5 mm
    const plotH = 55;  // 11 * 5 mm
    const wMm = padL + plotW + padR;
    const hMm = padT + plotH + padB;
    const yZero = padT + plotH;

    let inner = "";
    if (showGrid) {
      inner += buildGridPaths(padL, padT, plotW, plotH, 5, 2);
    }

    if (kind === "normal") {
      const mu = parseNumberDE(d.mu);
      const sigma = parseNumberDE(d.sigma);
      if (!Number.isFinite(mu) || !(sigma > 0)) {
        return { svg: svgWrap(130, 50, svgText(65, 25, "Bitte μ und σ > 0 eingeben")), wMm: 130, hMm: 50, meta: "130 × 50 mm", warnings: ["Ungültiges μ oder σ > 0 erforderlich."] };
      }
      const xMin = mu - 3.6 * sigma;
      const xMax = mu + 3.6 * sigma;
      const maxY = normalPdf(mu, mu, sigma) * 1.15;
      const mapX = (x) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
      const mapY = (y) => yZero - (y / maxY) * plotH;

      const areaMode = d.areaMode || "between";
      const aRaw = parseNumberDE(d.a);
      const bRaw = parseNumberDE(d.b);
      let lo = xMin, hi = xMax, prob = null, probFormula = "";
      if (areaMode === "between" && Number.isFinite(aRaw) && Number.isFinite(bRaw)) {
        lo = Math.min(aRaw, bRaw);
        hi = Math.max(aRaw, bRaw);
        prob = Math.max(0, normalCdf(hi, mu, sigma) - normalCdf(lo, mu, sigma));
        probFormula = `P(${formatNumberDE(lo, 2)} ≤ X ≤ ${formatNumberDE(hi, 2)})`;
      } else if (areaMode === "left" && Number.isFinite(bRaw)) {
        lo = xMin; hi = bRaw;
        prob = normalCdf(hi, mu, sigma);
        probFormula = `P(X ≤ ${formatNumberDE(hi, 2)})`;
      } else if (areaMode === "right" && Number.isFinite(aRaw)) {
        lo = aRaw; hi = xMax;
        prob = 1 - normalCdf(lo, mu, sigma);
        probFormula = `P(X ≥ ${formatNumberDE(lo, 2)})`;
      }

      // Schattierte Fläche
      if (areaMode !== "none" && prob != null) {
        const cLo = Math.max(xMin, lo), cHi = Math.min(xMax, hi);
        if (cHi > cLo) {
          const steps = 90;
          const pts = [`${mapX(cLo).toFixed(2)},${yZero.toFixed(2)}`];
          for (let i = 0; i <= steps; i++) {
            const x = cLo + (i / steps) * (cHi - cLo);
            pts.push(`${mapX(x).toFixed(2)},${mapY(normalPdf(x, mu, sigma)).toFixed(2)}`);
          }
          pts.push(`${mapX(cHi).toFixed(2)},${yZero.toFixed(2)}`);
          inner += `<polygon points="${pts.join(" ")}" fill="${shadeFill}" stroke="none"/>`;
          if (areaMode !== "left" && lo >= xMin && lo <= xMax) {
            inner += `<line x1="${mapX(lo).toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${mapX(lo).toFixed(2)}" y2="${mapY(normalPdf(lo, mu, sigma)).toFixed(2)}" stroke="${accent}" stroke-width="0.4"/>`;
          }
          if (areaMode !== "right" && hi >= xMin && hi <= xMax) {
            inner += `<line x1="${mapX(hi).toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${mapX(hi).toFixed(2)}" y2="${mapY(normalPdf(hi, mu, sigma)).toFixed(2)}" stroke="${accent}" stroke-width="0.4"/>`;
          }
        }
      }

      // Glockenkurve
      const curvePts = [];
      for (let i = 0; i <= 150; i++) {
        const x = xMin + (i / 150) * (xMax - xMin);
        curvePts.push(`${i === 0 ? "M" : "L"}${mapX(x).toFixed(2)} ${mapY(normalPdf(x, mu, sigma)).toFixed(2)}`);
      }
      inner += `<path d="${curvePts.join(" ")}" fill="none" stroke="${lineCol}" stroke-width="0.58" stroke-linecap="round"/>`;

      // X-Achse & Ticks
      inner += `<line x1="${(padL - 1.5).toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${(padL + plotW + 3.5).toFixed(2)}" y2="${yZero.toFixed(2)}" stroke="${lineCol}" stroke-width="0.45"/>`;
      inner += arrowHead(padL + plotW + 4.1, yZero, 0, 2.2, lineCol);
      for (let k = -3; k <= 3; k++) {
        const xv = mu + k * sigma;
        const px = mapX(xv);
        inner += `<line x1="${px.toFixed(2)}" y1="${(yZero - 1.1).toFixed(2)}" x2="${px.toFixed(2)}" y2="${(yZero + 1.3).toFixed(2)}" stroke="${lineCol}" stroke-width="0.32"/>`;
        inner += svgText(px, yZero + 4.4, formatNumberDE(xv, 2), { size: 2.65, color: lineCol });
        if (d.showSigmaTicks && k !== 0) {
          inner += svgText(px, yZero + 8.3, `${k > 0 ? "μ+" : "μ−"}${Math.abs(k) > 1 ? Math.abs(k) : ""}σ`, { size: 2.35, color: "#686c74" });
        } else if (d.showSigmaTicks && k === 0) {
          inner += svgText(px, yZero + 8.3, "μ", { size: 2.5, weight: "700", color: accent });
        }
      }

      if (mode === "loesung") {
        const mx = mapX(mu);
        inner += `<line x1="${mx.toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${mx.toFixed(2)}" y2="${mapY(normalPdf(mu, mu, sigma)).toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.4 1.0"/>`;
        const info = prob != null
          ? `${probFormula} ≈ ${formatNumberDE(prob, 4)} (${formatNumberDE(prob * 100, 1)} %)`
          : `N(${formatNumberDE(mu, 2)}; ${formatNumberDE(sigma, 2)}²)`;
        inner += svgText(padL + plotW - 1, padT + 4.2, info, { size: 2.7, anchor: "end", weight: "700", color: accent, pill: true, pillPadX: 0.5, pillPadY: 0.22 });
      } else if (probFormula) {
        inner += svgText(padL + plotW - 1, padT + 4.2, `${probFormula} = ___`, { size: 2.7, anchor: "end", color: lineCol, pill: true, pillPadX: 0.5, pillPadY: 0.22 });
      }

      const meta = `${wMm} × ${hMm} mm · Normalverteilung N(${formatNumberDE(mu, 2)}; ${formatNumberDE(sigma, 2)}²)`;
      return { svg: svgWrap(wMm, hMm, inner, { title: "Normalverteilung" }), wMm, hMm, meta, warnings };
    }

    if (kind === "binomial") {
      const nRaw = Math.round(parseNumberDE(d.n));
      const pRaw = parseNumberDE(d.p);
      const n = Math.max(1, Math.min(120, Number.isFinite(nRaw) ? nRaw : 20));
      if (n !== nRaw && Number.isFinite(nRaw)) warnings.push("n wurde auf 1…120 begrenzt.");
      if (!(pRaw >= 0 && pRaw <= 1)) {
        return { svg: svgWrap(130, 50, svgText(65, 25, "Bitte 0 ≤ p ≤ 1 eingeben")), wMm: 130, hMm: 50, meta: "130 × 50 mm", warnings: ["p muss zwischen 0 und 1 liegen."] };
      }
      const probs = binomialPmfAll(n, pRaw);
      let kMin = 0, kMax = n;
      if (n > 25) {
        const expMean = n * pRaw;
        const expSd = Math.sqrt(n * pRaw * (1 - pRaw));
        kMin = Math.max(0, Math.floor(expMean - 3.6 * Math.max(1, expSd)));
        kMax = Math.min(n, Math.ceil(expMean + 3.6 * Math.max(1, expSd)));
      }
      const count = kMax - kMin + 1;
      let maxP = 0;
      for (let k = kMin; k <= kMax; k++) maxP = Math.max(maxP, probs[k]);
      const yTopVal = Math.max(0.05, maxP * 1.15);

      const areaMode = d.areaMode || "between";
      const ka = Math.round(parseNumberDE(d.ka));
      const kb = Math.round(parseNumberDE(d.kb));
      const inHighlight = (k) => {
        if (areaMode === "between" && Number.isFinite(ka) && Number.isFinite(kb)) return k >= Math.min(ka, kb) && k <= Math.max(ka, kb);
        if (areaMode === "left" && Number.isFinite(kb)) return k <= kb;
        if (areaMode === "right" && Number.isFinite(ka)) return k >= ka;
        return false;
      };

      // Y-Achse
      inner += `<line x1="${padL.toFixed(2)}" y1="${(yZero + 1).toFixed(2)}" x2="${padL.toFixed(2)}" y2="${(padT - 2).toFixed(2)}" stroke="${lineCol}" stroke-width="0.42"/>`;
      inner += arrowHead(padL, padT - 2.6, -Math.PI / 2, 2.1, lineCol);
      const yStep = niceStep(yTopVal, 5);
      for (let yv = yStep; yv <= yTopVal * 0.99; yv += yStep) {
        const py = yZero - (yv / yTopVal) * plotH;
        inner += `<line x1="${(padL - 1.2).toFixed(2)}" y1="${py.toFixed(2)}" x2="${padL.toFixed(2)}" y2="${py.toFixed(2)}" stroke="${lineCol}" stroke-width="0.3"/>`;
        inner += svgText(padL - 2.2, py, formatNumberDE(yv, 2), { size: 2.5, anchor: "end", color: lineCol });
      }

      // Säulen
      const slotW = plotW / count;
      const barW = Math.min(8.5, slotW * 0.82);
      const tickStep = count <= 16 ? 1 : Math.ceil(count / 12);
      let hiProbSum = 0;
      for (let k = kMin; k <= kMax; k++) {
        const hi = inHighlight(k);
        if (hi) hiProbSum += probs[k];
        const cx = padL + (k - kMin + 0.5) * slotW;
        const bh = (probs[k] / yTopVal) * plotH;
        if (bh > 0.15) {
          inner += `<rect x="${(cx - barW / 2).toFixed(2)}" y="${(yZero - bh).toFixed(2)}" width="${barW.toFixed(2)}" height="${bh.toFixed(2)}" fill="${hi ? barHiFill : barBaseFill}" stroke="${hi ? accent : lineCol}" stroke-width="${hi ? "0.45" : "0.32"}"/>`;
        }
        if ((k - kMin) % tickStep === 0) {
          inner += svgText(cx, yZero + 4.3, String(k), { size: 2.55, color: lineCol });
        }
      }

      // X-Achse
      inner += `<line x1="${padL.toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${(padL + plotW + 3).toFixed(2)}" y2="${yZero.toFixed(2)}" stroke="${lineCol}" stroke-width="0.45"/>`;
      inner += arrowHead(padL + plotW + 3.6, yZero, 0, 2.1, lineCol);
      inner += svgText(padL + plotW / 2, yZero + 9.2, `B(${n}; ${formatNumberDE(pRaw, 3)})`, { size: 2.7, color: "#52555c" });

      if (mode === "loesung") {
        const ex = n * pRaw;
        const sx = Math.sqrt(n * pRaw * (1 - pRaw));
        if (ex >= kMin && ex <= kMax) {
          const exPx = padL + (ex - kMin + 0.5) * slotW;
          inner += `<line x1="${exPx.toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${exPx.toFixed(2)}" y2="${(padT + 2).toFixed(2)}" stroke="${accent}" stroke-width="0.4" stroke-dasharray="1.4 1.0"/>`;
        }
        const sumText = areaMode !== "none"
          ? `P ≈ ${formatNumberDE(hiProbSum, 4)} · μ = ${formatNumberDE(ex, 2)}, σ = ${formatNumberDE(sx, 2)}`
          : `μ = ${formatNumberDE(ex, 2)} · σ = ${formatNumberDE(sx, 2)}`;
        inner += svgText(padL + plotW - 1, padT + 4.0, sumText, { size: 2.6, anchor: "end", weight: "700", color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.2 });
      }

      const meta = `${wMm} × ${hMm} mm · Binomialverteilung B(${n}; ${formatNumberDE(pRaw, 3)})`;
      return { svg: svgWrap(wMm, hMm, inner, { title: "Binomialverteilung" }), wMm, hMm, meta, warnings };
    }

    // Säulendiagramm / Häufigkeiten
    const items = String(d.barsText || "").split(/[;\n]/).map(s => s.trim()).filter(Boolean).map((entry) => {
      const idx = entry.indexOf(":");
      if (idx === -1) return null;
      const label = entry.slice(0, idx).trim();
      const val = parseNumberDE(entry.slice(idx + 1).trim());
      if (!label || !Number.isFinite(val) || val < 0) return null;
      return { label, val };
    }).filter(Boolean);

    if (!items.length) {
      return { svg: svgWrap(130, 50, svgText(65, 25, "Format: Kategorie: Wert; …")), wMm: 130, hMm: 50, meta: "130 × 50 mm", warnings: ["Bitte Paare als „Kategorie: Wert; …“ eingeben."] };
    }
    const maxV = Math.max(1, ...items.map(i => i.val)) * 1.15;
    inner += `<line x1="${padL.toFixed(2)}" y1="${(yZero + 1).toFixed(2)}" x2="${padL.toFixed(2)}" y2="${(padT - 2).toFixed(2)}" stroke="${lineCol}" stroke-width="0.42"/>`;
    inner += arrowHead(padL, padT - 2.6, -Math.PI / 2, 2.1, lineCol);
    const yStep = niceStep(maxV, 5);
    for (let yv = yStep; yv <= maxV * 0.99; yv += yStep) {
      const py = yZero - (yv / maxV) * plotH;
      inner += `<line x1="${(padL - 1.2).toFixed(2)}" y1="${py.toFixed(2)}" x2="${padL.toFixed(2)}" y2="${py.toFixed(2)}" stroke="${lineCol}" stroke-width="0.3"/>`;
      inner += svgText(padL - 2.2, py, formatNumberDE(yv, 2), { size: 2.6, anchor: "end", color: lineCol });
    }
    if (d.yLabel) {
      inner += svgText(padL + 2, padT - 3.6, d.yLabel, { size: 2.7, anchor: "start", color: lineCol });
    }

    const slotW = plotW / items.length;
    const barW = Math.min(13, slotW * 0.68);
    items.forEach((it, idx) => {
      const cx = padL + (idx + 0.5) * slotW;
      const bh = (it.val / maxV) * plotH;
      const col = palette === "farbe" ? getSeriesStyle("farbe", idx % 4).stroke : lineCol;
      const fill = palette === "farbe" ? "#dce8f6" : barBaseFill;
      inner += `<rect x="${(cx - barW / 2).toFixed(2)}" y="${(yZero - bh).toFixed(2)}" width="${barW.toFixed(2)}" height="${bh.toFixed(2)}" fill="${fill}" stroke="${col}" stroke-width="0.42"/>`;
      inner += svgText(cx, yZero + 4.4, it.label, { size: 2.75, color: lineCol });
      if (mode === "loesung") {
        inner += svgText(cx, yZero - bh - 2.6, formatNumberDE(it.val, 2), { size: 2.65, weight: "700", color: col, pill: true, pillPadX: 0.35, pillPadY: 0.14 });
      }
    });
    inner += `<line x1="${padL.toFixed(2)}" y1="${yZero.toFixed(2)}" x2="${(padL + plotW + 3).toFixed(2)}" y2="${yZero.toFixed(2)}" stroke="${lineCol}" stroke-width="0.45"/>`;
    if (mode === "loesung") {
      const sum = items.reduce((s, it) => s + it.val, 0);
      inner += svgText(padL + plotW - 1, padT + 4.0, `Σ = ${formatNumberDE(sum, 2)}`, { size: 2.65, anchor: "end", weight: "700", color: accent, pill: true, pillPadX: 0.45, pillPadY: 0.2 });
    }
    const meta = `${wMm} × ${hMm} mm · Säulendiagramm (${items.length} Kategorien)`;
    return { svg: svgWrap(wMm, hMm, inner, { title: "Säulendiagramm" }), wMm, hMm, meta, warnings };
  }

  /* ========================================================================
     9. PNG-300-DPI-Export mit injiziertem pHYs-Chunk + Zwischenablage
     ======================================================================== */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function injectPngPhysChunk(pngBytes, dpi = 300) {
    const ppm = Math.round(dpi / 0.0254); // 300 DPI -> 11811 px/m
    const chunk = new Uint8Array(21);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9, false);
    chunk.set([112, 72, 89, 115], 4); // "pHYs"
    dv.setUint32(8, ppm, false);
    dv.setUint32(12, ppm, false);
    chunk.set([1], 16); // Meter
    dv.setUint32(17, crc32(chunk.subarray(4, 17)), false);

    const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    let pos = 8;
    let insertPos = 33;
    while (pos + 8 <= pngBytes.length) {
      const len = view.getUint32(pos, false);
      const type = String.fromCharCode(pngBytes[pos + 4], pngBytes[pos + 5], pngBytes[pos + 6], pngBytes[pos + 7]);
      const total = 12 + len;
      if (type === "pHYs") {
        const out = new Uint8Array(pngBytes.length - total + 21);
        out.set(pngBytes.subarray(0, pos), 0);
        out.set(chunk, pos);
        out.set(pngBytes.subarray(pos + total), pos + 21);
        return out;
      }
      if (type === "IHDR") insertPos = pos + total;
      if (type === "IDAT") break;
      pos += total;
    }
    const out = new Uint8Array(pngBytes.length + 21);
    out.set(pngBytes.subarray(0, insertPos), 0);
    out.set(chunk, insertPos);
    out.set(pngBytes.subarray(insertPos), insertPos + 21);
    return out;
  }

  async function svgStringTo300DpiPngBlob(svgString, wMm, hMm, dpi = 300) {
    const pxW = Math.max(1, Math.round((wMm * dpi) / 25.4));
    const pxH = Math.max(1, Math.round((hMm * dpi) / 25.4));

    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, "image/svg+xml");
    const svgEl = doc.documentElement;
    svgEl.setAttribute("width", String(pxW));
    svgEl.setAttribute("height", String(pxH));
    const xml = new XMLSerializer().serializeToString(svgEl);

    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = new Image();
      img.decoding = "async";
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = () => rej(new Error("SVG-Rasterisierung fehlgeschlagen"));
        img.src = url;
      });
      if (img.decode) await img.decode().catch(() => {});

      const canvas = document.createElement("canvas");
      canvas.width = pxW;
      canvas.height = pxH;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pxW, pxH);
      ctx.drawImage(img, 0, 0, pxW, pxH);

      const rawBlob = await new Promise((res, rej) =>
        canvas.toBlob(b => (b ? res(b) : rej(new Error("PNG-Erzeugung fehlgeschlagen"))), "image/png")
      );
      const bytes = new Uint8Array(await rawBlob.arrayBuffer());
      const withPhys = injectPngPhysChunk(bytes, dpi);
      return new Blob([withPhys], { type: "image/png" });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(str);
    const s = unescape(encodeURIComponent(str));
    const arr = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
    return arr;
  }

  function buildStoreZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const { name, data } of entries) {
      const nameBytes = utf8Bytes(name);
      const bytes = data instanceof Uint8Array ? data : utf8Bytes(data);
      const crc = crc32(bytes);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, bytes.length, true);
      lv.setUint32(22, bytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      locals.push(lh, bytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, bytes.length, true);
      cv.setUint32(24, bytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centrals.push(ch);

      offset += lh.length + bytes.length;
    }

    const cdSize = centrals.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const totalLen = offset + cdSize + 22;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of locals) { out.set(part, pos); pos += part.length; }
    for (const part of centrals) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
  }

  function buildDocxFromPngBytes(pngBytes, wMm, hMm, title = "Grafik") {
    const cx = Math.max(1, Math.round(wMm * 36000));
    const cy = Math.max(1, Math.round(hMm * 36000));
    const safeTitle = escXml(title);

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    <w:p>
      <w:r>
        <w:drawing>
          <wp:inline distT="0" distB="0" distL="0" distR="0">
            <wp:extent cx="${cx}" cy="${cy}"/>
            <wp:docPr id="1" name="${safeTitle}"/>
            <a:graphic>
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic>
                  <pic:nvPicPr>
                    <pic:cNvPr id="1" name="grafik.png"/>
                    <pic:cNvPicPr/>
                  </pic:nvPicPr>
                  <pic:blipFill>
                    <a:blip r:embed="rId1"/>
                    <a:stretch><a:fillRect/></a:stretch>
                  </pic:blipFill>
                  <pic:spPr>
                    <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                    <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                  </pic:spPr>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="850"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    return buildStoreZip([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rootRels },
      { name: "word/_rels/document.xml.rels", data: docRels },
      { name: "word/document.xml", data: documentXml },
      { name: "word/media/image1.png", data: pngBytes }
    ]);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ========================================================================
     10. Presets & Initialzustand
     ======================================================================== */
  const PRESETS = {
    coord: {
      standard: {
        label: "Standard (−5 bis 5)",
        data: {
          xMin: "-5", xMax: "5", yMin: "-4", yMax: "4", scale: "10", grid: "karo",
          tickStep: "auto", piTicks: false, xLabel: "x", yLabel: "y",
          emptyGridInTask: false, pointsText: "S(0|-2); N1(-2|0); N2(2|0)", pointsSolutionOnly: true,
          functions: [
            { name: "f", expr: "0,5x^2 - 2", solutionOnly: false, style: "auto" },
            { name: "g", expr: "x - 2", solutionOnly: true, style: "auto" }
          ]
        }
      },
      parabel: {
        label: "Parabel & Tangente",
        data: {
          xMin: "-3", xMax: "5", yMin: "-2", yMax: "6", scale: "10", grid: "karo",
          tickStep: "1", piTicks: false, xLabel: "x", yLabel: "y",
          emptyGridInTask: false, pointsText: "P(2|2)", pointsSolutionOnly: false,
          functions: [
            { name: "f", expr: "0,5x^2", solutionOnly: false, style: "auto" },
            { name: "t", expr: "2x - 2", solutionOnly: true, style: "auto" }
          ]
        }
      },
      trig: {
        label: "Trigonometrie (π)",
        data: {
          xMin: "0", xMax: "2pi", yMin: "-2", yMax: "2", scale: "10", grid: "karo",
          tickStep: "1", piTicks: true, xLabel: "x", yLabel: "y",
          emptyGridInTask: false, pointsText: "", pointsSolutionOnly: true,
          functions: [
            { name: "f", expr: "sin(x)", solutionOnly: false, style: "auto" },
            { name: "g", expr: "cos(x)", solutionOnly: true, style: "auto" }
          ]
        }
      },
      pol: {
        label: "Polstelle (1/x)",
        data: {
          xMin: "-4", xMax: "4", yMin: "-4", yMax: "4", scale: "10", grid: "karo",
          tickStep: "1", piTicks: false, xLabel: "x", yLabel: "y",
          emptyGridInTask: false, pointsText: "A(1|1); B(-1|-1)", pointsSolutionOnly: true,
          functions: [
            { name: "f", expr: "1/x", solutionOnly: false, style: "auto" }
          ]
        }
      },
      q1: {
        label: "1. Quadrant (Sachaufgabe)",
        data: {
          xMin: "0", xMax: "8", yMin: "0", yMax: "6", scale: "10", grid: "karo",
          tickStep: "1", piTicks: false, xLabel: "t", yLabel: "h",
          emptyGridInTask: true, pointsText: "A(0|1); B(6|4)", pointsSolutionOnly: true,
          functions: [
            { name: "h", expr: "0,5x + 1", solutionOnly: true, style: "auto" }
          ]
        }
      }
    },
    tree: {
      urne: {
        label: "Urne ohne Zurücklegen",
        data: {
          levels: 2, sym2: false, sym3: true, showOutcome: true,
          pathProbMode: "loesung", taskHideMode: "complements",
          branches1: [{ label: "R", prob: "3/8" }, { label: "B", prob: "5/8" }],
          branches2: [
            [{ label: "R", prob: "2/7" }, { label: "B", prob: "5/7" }],
            [{ label: "R", prob: "3/7" }, { label: "B", prob: "4/7" }]
          ],
          branches3: [{ label: "R", prob: "1/6" }, { label: "B", prob: "5/6" }]
        }
      },
      muenze: {
        label: "Gleichmäßig (2-stufig)",
        data: {
          levels: 2, sym2: true, sym3: true, showOutcome: true,
          pathProbMode: "loesung", taskHideMode: "complements",
          branches1: [{ label: "T", prob: "0,6" }, { label: "N", prob: "0,4" }],
          branches2: [[{ label: "T", prob: "0,6" }, { label: "N", prob: "0,4" }], [{ label: "T", prob: "0,6" }, { label: "N", prob: "0,4" }]],
          branches3: [{ label: "T", prob: "0,6" }, { label: "N", prob: "0,4" }]
        }
      },
      test: {
        label: "Bedingt (Test)",
        data: {
          levels: 2, sym2: false, sym3: true, showOutcome: true,
          pathProbMode: "loesung", taskHideMode: "complements",
          branches1: [{ label: "K", prob: "0,02" }, { label: "G", prob: "0,98" }],
          branches2: [
            [{ label: "+", prob: "0,95" }, { label: "\u2212", prob: "0,05" }],
            [{ label: "+", prob: "0,03" }, { label: "\u2212", prob: "0,97" }]
          ],
          branches3: [{ label: "+", prob: "0,5" }, { label: "\u2212", prob: "0,5" }]
        }
      },
      bernoulli3: {
        label: "3-stufig (Bernoulli)",
        data: {
          levels: 3, sym2: true, sym3: true, showOutcome: true,
          pathProbMode: "loesung", taskHideMode: "complements",
          branches1: [{ label: "1", prob: "1/3" }, { label: "0", prob: "2/3" }],
          branches2: [[{ label: "1", prob: "1/3" }, { label: "0", prob: "2/3" }], [{ label: "1", prob: "1/3" }, { label: "0", prob: "2/3" }]],
          branches3: [{ label: "1", prob: "1/3" }, { label: "0", prob: "2/3" }]
        }
      }
    },
    table: {
      umfrage: {
        label: "Umfrage (absolut)",
        data: {
          rowA: "Sport", rowNotA: "kein Sport", colB: "Fahrrad", colNotB: "Bus", format: "abs",
          cells: { c00: "42", c01: "", c0r: "60", c10: "", c11: "28", c1r: "", cc0: "", cc1: "", tot: "120" },
          given: { c00: true, c0r: true, c11: true, tot: true }
        }
      },
      wsk: {
        label: "Wahrscheinlichkeit",
        data: {
          rowA: "A", rowNotA: "nicht A", colB: "B", colNotB: "nicht B", format: "dec",
          cells: { c00: "0,18", c01: "", c0r: "0,30", c10: "", c11: "0,55", c1r: "", cc0: "", cc1: "", tot: "1" },
          given: { c00: true, c0r: true, c11: true, tot: true }
        }
      },
      prozent: {
        label: "Prozentwerte",
        data: {
          rowA: "M", rowNotA: "W", colB: "best.", colNotB: "n. best.", format: "pct",
          cells: { c00: "36%", c01: "", c0r: "45%", c10: "44%", c11: "", c1r: "", cc0: "", cc1: "", tot: "100%" },
          given: { c00: true, c0r: true, c10: true, tot: true }
        }
      }
    },
    numberline: {
      brueche: {
        label: "Brüche (0 bis 1)",
        data: {
          min: "0", max: "1", step: "1/4", subdiv: 2, labelMode: "frac", arrows: "right",
          markersText: "A: 1/4; B: 5/8", arcsText: "0 -> 1/4 (+1/4)", taskHideMode: "labels"
        }
      },
      negativ: {
        label: "Ganze Zahlen (−6 bis 6)",
        data: {
          min: "-6", max: "6", step: "1", subdiv: 2, labelMode: "dec", arrows: "both",
          markersText: "A: -4; B: 1,5; o: 4", arcsText: "-4 -> 1,5 (+5,5)", taskHideMode: "labels"
        }
      },
      dezimal: {
        label: "Dezimalzahlen (0 bis 2)",
        data: {
          min: "0", max: "2", step: "0,5", subdiv: 5, labelMode: "dec", arrows: "right",
          markersText: "P: 0,3; Q: 1,4", arcsText: "", taskHideMode: "labels"
        }
      },
      gross: {
        label: "Große Zahlen (0 bis 1000)",
        data: {
          min: "0", max: "1000", step: "200", subdiv: 2, labelMode: "dec", arrows: "right",
          markersText: "A: 300; B: 850", arcsText: "", taskHideMode: "labels"
        }
      }
    },
    boxplot: {
      klasse: {
        label: "Klassenarbeit (Punkte)",
        data: {
          axisMin: "0", axisMax: "30", axisStep: "5", axisLabel: "Erreichte Punkte",
          showGrid: true, outlierMode: "minmax",
          groups: [
            { name: "8a", inputMode: "raw", values: "7; 11; 13; 14; 16; 17; 19; 20; 22; 25; 28" },
            { name: "8b", inputMode: "stats", values: "5; 12; 15; 21; 27" }
          ]
        }
      },
      einzeln: {
        label: "Einzel-Boxplot (Kennwerte)",
        data: {
          axisMin: "0", axisMax: "20", axisStep: "2", axisLabel: "Wurfweite in m",
          showGrid: true, outlierMode: "minmax",
          groups: [
            { name: "", inputMode: "stats", values: "4; 8; 11; 14; 18" }
          ]
        }
      },
      ausreisser: {
        label: "Mit Ausreißer (1,5·IQR)",
        data: {
          axisMin: "0", axisMax: "40", axisStep: "5", axisLabel: "Dauer in min",
          showGrid: true, outlierMode: "iqr",
          groups: [
            { name: "Gruppe", inputMode: "raw", values: "8; 10; 11; 12; 12; 13; 14; 15; 16; 34" }
          ]
        }
      }
    },
    geometry: {
      dreieck_sss: {
        label: "Dreieck (SSS)",
        data: {
          kind: "dreieck", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      dreieck_recht: {
        label: "Rechtwinklig (SWS)",
        data: {
          kind: "dreieck", triMode: "sws",
          a: "5", b: "4", c: "6", alpha: "90", beta: "50", gamma: "40",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showLabels: true
        }
      },
      parallelogramm: {
        label: "Parallelogramm",
        data: {
          kind: "viereck", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "parallelogramm", qa: "6", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      polygon_haus: {
        label: "Freies Vieleck (Haus/L)",
        data: {
          kind: "polygon", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(4|0); C(4|3); D(2|5); E(0|3)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showLabels: true
        }
      },
      quader: {
        label: "Quader (Schrägbild)",
        data: {
          kind: "quader", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      pyramide: {
        label: "Pyramide (Schrägbild)",
        data: {
          kind: "pyramide", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "5", sh: "4,5", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      prisma: {
        label: "Dreiecksprisma",
        data: {
          kind: "prisma", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "6", sh: "3,5", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "karo",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      prisma_l: {
        label: "L-Prisma (Freies Prisma)",
        data: {
          kind: "prisma_frei", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "karo",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showLabels: true
        }
      },
      zylinder: {
        label: "Zylinder (Schrägbild)",
        data: {
          kind: "zylinder", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "5", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      kegel: {
        label: "Kegel (Schrägbild)",
        data: {
          kind: "kegel", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "5", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: true, showLabels: true
        }
      },
      kugel: {
        label: "Kugel (Schrägbild)",
        data: {
          kind: "kugel", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "5", sb: "4", sh: "5", sr: "3",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showCompass: false, showLabels: true
        }
      },
      netz_quader: {
        label: "Quadernetz (1:1)",
        data: {
          kind: "netz_quader", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "4", sb: "3", sh: "2", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showCompass: false, showLabels: true
        }
      },
      netz_pyramide: {
        label: "Pyramidennetz (1:1)",
        data: {
          kind: "netz_pyramide", triMode: "sss",
          a: "6", b: "5", c: "8", alpha: "50", beta: "65", gamma: "65",
          quadType: "rechteck", qa: "7", qb: "4", qc: "4", qAlpha: "65",
          polyPoints: "A(0|0); B(5|0); C(5|2); D(2|2); E(2|4); F(0|4)",
          sa: "4", sb: "4", sh: "3", sr: "2,5",
          unit: "cm", scaleMode: "1zu1", cavalierMode: "streng",
          gridStyle: "karo", surface: "durchsichtig", labelMode: "wert",
          showGrid: true, showVertices: true, showAngles: true, showAltitude: false, showCompass: false, showLabels: true
        }
      }
    },
    dist: {
      normal_sigma: {
        label: "Normalverteilung (σ-Regel)",
        data: {
          kind: "normal", mu: "100", sigma: "15",
          areaMode: "between", a: "85", b: "115",
          n: "20", p: "0,3", ka: "4", kb: "8",
          barsText: "1: 3; 2: 8; 3: 11; 4: 5; 5: 2; 6: 1", yLabel: "Anzahl",
          showSigmaTicks: true, showGrid: true
        }
      },
      binomial_wuerfel: {
        label: "Binomialverteilung B(20; 0,3)",
        data: {
          kind: "binomial", mu: "100", sigma: "15",
          areaMode: "between", a: "85", b: "115",
          n: "20", p: "0,3", ka: "4", kb: "8",
          barsText: "1: 3; 2: 8; 3: 11; 4: 5; 5: 2; 6: 1", yLabel: "Anzahl",
          showSigmaTicks: false, showGrid: true
        }
      },
      notenspiegel: {
        label: "Säulendiagramm (Notenspiegel)",
        data: {
          kind: "bars", mu: "100", sigma: "15",
          areaMode: "between", a: "85", b: "115",
          n: "20", p: "0,3", ka: "4", kb: "8",
          barsText: "Note 1: 3; Note 2: 8; Note 3: 11; Note 4: 5; Note 5: 2; Note 6: 1", yLabel: "Schülerinnen/Schüler",
          showSigmaTicks: false, showGrid: true
        }
      }
    }
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createInitialState() {
    const s = {
      tab: "coord",
      mode: "aufgabe",     // "aufgabe" | "loesung"
      palette: "sw",       // "sw" | "farbe"
      coord: clone(PRESETS.coord.standard.data),
      tree: clone(PRESETS.tree.urne.data),
      table: clone(PRESETS.table.umfrage.data),
      numberline: clone(PRESETS.numberline.brueche.data),
      boxplot: clone(PRESETS.boxplot.klasse.data),
      geometry: clone(PRESETS.geometry.quader.data),
      dist: clone(PRESETS.dist.normal_sigma.data)
    };
    let loadedFromHash = false;
    if (typeof location !== "undefined" && location.hash && location.hash.startsWith("#s=") && location.hash.length <= 120000) {
      try {
        const json = decodeURIComponent(escape(atob(location.hash.slice(3))));
        const parsed = JSON.parse(json);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          if (["coord", "tree", "table", "numberline", "boxplot", "geometry", "dist"].includes(parsed.tab)) s.tab = parsed.tab;
          if (parsed.mode === "aufgabe" || parsed.mode === "loesung") s.mode = parsed.mode;
          if (parsed.palette === "sw" || parsed.palette === "farbe") s.palette = parsed.palette;
          ["coord", "tree", "table", "numberline", "boxplot", "geometry", "dist"].forEach((k) => {
            if (parsed[k] && typeof parsed[k] === "object" && !Array.isArray(parsed[k])) {
              Object.assign(s[k], parsed[k]);
            }
          });
          loadedFromHash = true;
        }
      } catch { /* ungültigen Hash ignorieren */ }
    }
    if (!loadedFromHash && typeof location !== "undefined") {
      const qTab = new URLSearchParams(location.search).get("tab");
      if (qTab && ["coord", "tree", "table", "numberline", "boxplot", "geometry", "dist"].includes(qTab)) {
        s.tab = qTab;
      }
    }
    return s;
  }

  /* ========================================================================
     11. UI-Rendering & Event-Bindung (Browser)
     ======================================================================== */
  function renderGraphic(state, overrideMode = null) {
    const m = overrideMode || state.mode;
    switch (state.tab) {
      case "coord": return renderCoord(state.coord, m, state.palette);
      case "tree": return renderTree(state.tree, m, state.palette);
      case "table": return renderTable(state.table, m, state.palette);
      case "numberline": return renderNumberLine(state.numberline, m, state.palette);
      case "boxplot": return renderBoxplot(state.boxplot, m, state.palette);
      case "geometry": return renderGeometry(state.geometry, m, state.palette);
      case "dist": return renderDist(state.dist, m, state.palette);
      default: return renderCoord(state.coord, m, state.palette);
    }
  }

  function buildCoordToWtableState(coord, mode = "aufgabe") {
    const active = (coord.functions || []).filter(f => f && String(f.expr || "").trim());
    const f1 = active[0] || { name: "f", expr: "0,5x^2 - 2" };
    const f2 = active[1] || null;
    const rawStep = String(coord.tickStep || "1").trim();
    const step = rawStep === "auto" || !rawStep ? "1" : rawStep;
    const fmtName = (n, fallback) => {
      const s = String(n || fallback).trim();
      return s.includes("(") ? s : `${s}(x)`;
    };
    return {
      tab: "wtable",
      mode,
      wtable: {
        expr1: String(f1.expr || "").trim(),
        name1: fmtName(f1.name, "f"),
        expr2: f2 ? String(f2.expr || "").trim() : "",
        name2: f2 ? fmtName(f2.name, "g") : "g(x)",
        xMin: String(coord.xMin ?? "-3"),
        xMax: String(coord.xMax ?? "3"),
        step,
        decimals: 1,
        taskHide: "values",
        borders: true
      }
    };
  }

  function mountApp() {
    const root = document.getElementById("gw-app");
    if (!root) return;

    const state = createInitialState();
    const isPicker = typeof location !== "undefined" && new URLSearchParams(location.search).get("picker") === "1" && !!(typeof window !== "undefined" && window.opener);
    const activePresets = {
      coord: "standard", tree: "urne", table: "umfrage",
      numberline: "brueche", boxplot: "klasse", geometry: "quader", dist: "normal_sigma"
    };

    const els = {
      tabs: [...root.querySelectorAll("[data-tab]")],
      modeBtns: [...root.querySelectorAll("[data-mode]")],
      paletteBtns: [...root.querySelectorAll("[data-palette]")],
      panel: root.querySelector("#gw-panel"),
      paper: root.querySelector("#gw-paper"),
      dims: root.querySelector("#gw-dims"),
      modeNote: root.querySelector("#gw-mode-note"),
      status: root.querySelector("#gw-status"),
      btnPrimary: root.querySelector("#gw-copy-png"),
      exportSelect: root.querySelector("#gw-export-select"),
      btnPrint: root.querySelector("#gw-print")
    };

    let lastRender = null;
    let statusTimer = null;
    function setStatus(msg) {
      els.status.textContent = msg;
      clearTimeout(statusTimer);
      if (msg) {
        statusTimer = setTimeout(() => { els.status.textContent = ""; }, 4500);
      }
    }

    function canClipboardPng() {
      return Boolean(window.isSecureContext && navigator.clipboard?.write && typeof ClipboardItem !== "undefined");
    }

    function updateTopBar() {
      els.tabs.forEach(b => b.setAttribute("aria-selected", b.dataset.tab === state.tab ? "true" : "false"));
      els.modeBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === state.mode ? "true" : "false"));
      els.paletteBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.palette === state.palette ? "true" : "false"));
      els.modeNote.textContent = state.mode === "aufgabe"
        ? "Ansicht: Aufgabenblatt (Lösungen/Lücken ausgeblendet)"
        : "Ansicht: Lösungsblatt (vollständig für Erwartungshorizont)";
      if (els.btnPrimary) {
        if (isPicker) els.btnPrimary.textContent = "An Material-Werkstatt übergeben";
        else if (!canClipboardPng()) els.btnPrimary.textContent = "300-DPI-PNG laden (cm-genau)";
        else els.btnPrimary.textContent = "PNG kopieren (300 DPI)";
      }
      if (els.exportSelect) {
        els.exportSelect.querySelectorAll("[data-only-tab]").forEach((opt) => {
          const ok = opt.dataset.onlyTab === state.tab;
          opt.hidden = !ok;
          opt.disabled = !ok;
        });
      }
    }

    function updatePreview() {
      lastRender = renderGraphic(state);
      els.paper.innerHTML = lastRender.svg;
      els.dims.textContent = lastRender.meta;
      const warnBox = els.panel.querySelector("#gw-panel-warnings");
      if (warnBox) {
        if (lastRender.warnings && lastRender.warnings.length) {
          warnBox.hidden = false;
          warnBox.textContent = lastRender.warnings.join(" · ");
        } else {
          warnBox.hidden = true;
          warnBox.textContent = "";
        }
      }
    }

    function makePresetButtons(tabKey) {
      const entries = Object.entries(PRESETS[tabKey]);
      const cur = activePresets[tabKey] || "";
      return `
        <div class="gw-field">
          <label for="gw-preset-select" class="gw-label-mono">Vorlage</label>
          <select id="gw-preset-select" class="gw-select">
            <option value="">Vorlage wählen …</option>
            ${entries.map(([k, p]) =>
              `<option value="${k}" ${cur === k ? "selected" : ""}>${escXml(p.label)}</option>`
            ).join("")}
          </select>
        </div>`;
    }

    /* ---------- Steuer-Panels je Grafiktyp ---------- */
    function buildPanelHtml() {
      const warnDiv = `<div id="gw-panel-warnings" class="gw-warn" hidden></div>`;
      if (state.tab === "coord") {
        const c = state.coord;
        return `
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
            ${makePresetButtons("coord")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Karo &amp; Bereich</span></div>
            <div class="gw-fields">
              <div class="gw-row-2">
                <div class="gw-field"><label for="c-xmin">x von</label><input id="c-xmin" class="gw-input" value="${escXml(c.xMin)}"></div>
                <div class="gw-field"><label for="c-xmax">x bis</label><input id="c-xmax" class="gw-input" value="${escXml(c.xMax)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field"><label for="c-ymin">y von</label><input id="c-ymin" class="gw-input" value="${escXml(c.yMin)}"></div>
                <div class="gw-field"><label for="c-ymax">y bis</label><input id="c-ymax" class="gw-input" value="${escXml(c.yMax)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field">
                  <label for="c-scale">Maßstab</label>
                  <select id="c-scale" class="gw-select">
                    <option value="10" ${c.scale === "10" ? "selected" : ""}>1 LE = 1 cm (2 Kästchen)</option>
                    <option value="5" ${c.scale === "5" ? "selected" : ""}>1 LE = 5 mm (1 Kästchen)</option>
                    <option value="20" ${c.scale === "20" ? "selected" : ""}>1 LE = 2 cm (4 Kästchen)</option>
                  </select>
                </div>
                <div class="gw-field">
                  <label for="c-grid">Gitter</label>
                  <select id="c-grid" class="gw-select">
                    <option value="karo" ${c.grid === "karo" ? "selected" : ""}>5-mm-Schulkaro</option>
                    <option value="cm" ${c.grid === "cm" ? "selected" : ""}>Nur 1-cm-Linien</option>
                    <option value="none" ${c.grid === "none" ? "selected" : ""}>Ohne Gitter</option>
                  </select>
                </div>
              </div>
              <div class="gw-row-3">
                <div class="gw-field"><label for="c-xlabel">x-Achse</label><input id="c-xlabel" class="gw-input" value="${escXml(c.xLabel)}"></div>
                <div class="gw-field"><label for="c-ylabel">y-Achse</label><input id="c-ylabel" class="gw-input" value="${escXml(c.yLabel)}"></div>
                <div class="gw-field">
                  <label for="c-tick">Schritt</label>
                  <select id="c-tick" class="gw-select">
                    <option value="auto" ${c.tickStep === "auto" ? "selected" : ""}>Auto</option>
                    <option value="0.5" ${c.tickStep === "0.5" ? "selected" : ""}>0,5</option>
                    <option value="1" ${c.tickStep === "1" ? "selected" : ""}>1</option>
                    <option value="2" ${c.tickStep === "2" ? "selected" : ""}>2</option>
                    <option value="5" ${c.tickStep === "5" ? "selected" : ""}>5</option>
                  </select>
                </div>
              </div>
              <label class="gw-check"><input id="c-pi" type="checkbox" ${c.piTicks ? "checked" : ""}> x-Achse in Vielfachen von π beschriften</label>
            </div>
          </div>
          <div class="gw-group">
            <div class="gw-group-head">
              <span class="gw-label-mono">Funktionen</span>
              <button type="button" id="c-add-fn" class="gw-mini-btn" ${c.functions.length >= 4 ? "disabled" : ""}>+ Funktion</button>
            </div>
            <div class="gw-fn-list">
              ${c.functions.map((f, idx) => `
                <div class="gw-fn-item" data-fn-idx="${idx}">
                  <div class="gw-fn-top">
                    <input class="gw-input" data-fn-field="name" aria-label="Funktionsname" value="${escXml(f.name)}" placeholder="f">
                    <input class="gw-input" data-fn-field="expr" aria-label="Funktionsterm" value="${escXml(f.expr)}" placeholder="z. B. 0,5x^2 - 2">
                    <button type="button" class="gw-icon-btn" data-fn-del="${idx}" aria-label="Funktion entfernen">×</button>
                  </div>
                  <div class="gw-fn-bottom">
                    <label class="gw-check"><input type="checkbox" data-fn-field="solutionOnly" ${f.solutionOnly ? "checked" : ""}> Nur im Lösungsblatt</label>
                    <select class="gw-select" style="width:auto;min-height:34px;padding:0.2rem 0.5rem;" data-fn-field="style" aria-label="Linienstil">
                      <option value="auto" ${f.style === "auto" ? "selected" : ""}>Stil: Auto</option>
                      <option value="solid" ${f.style === "solid" ? "selected" : ""}>Durchgezogen</option>
                      <option value="dashed" ${f.style === "dashed" ? "selected" : ""}>Gestrichelt</option>
                      <option value="dotted" ${f.style === "dotted" ? "selected" : ""}>Gepunktet</option>
                      <option value="dashdot" ${f.style === "dashdot" ? "selected" : ""}>Strich-Punkt</option>
                    </select>
                  </div>
                </div>
              `).join("")}
            </div>
            <p class="gw-hint" style="margin-top:0.55rem;">Terme wie <code>0,5x^2 - 2</code>, <code>1/x</code>, <code>sin(x)</code>, <code>sqrt(x)</code>, <code>exp(-x)</code>.</p>
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Punkte &amp; Aufgaben-Modus</span></div>
            <div class="gw-fields">
              <div class="gw-field">
                <label for="c-pts">Punkte (z. B. <code>S(0|-2); P(2|0)</code>)</label>
                <input id="c-pts" class="gw-input" value="${escXml(c.pointsText)}">
              </div>
              <label class="gw-check"><input id="c-pts-sol" type="checkbox" ${c.pointsSolutionOnly ? "checked" : ""}> Punkte nur im Lösungsblatt zeigen</label>
              <label class="gw-check"><input id="c-empty-task" type="checkbox" ${c.emptyGridInTask ? "checked" : ""}> Im Aufgabenblatt komplett leeres Koordinatensystem</label>
              ${warnDiv}
            </div>
          </div>`;
      }

      if (state.tab === "tree") {
        const t = state.tree;
        return `
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
            ${makePresetButtons("tree")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Aufbau</span></div>
            <div class="gw-fields">
              <div class="gw-row-2">
                <div class="gw-field">
                  <label for="t-levels">Stufen</label>
                  <select id="t-levels" class="gw-select">
                    <option value="2" ${Number(t.levels) === 2 ? "selected" : ""}>2 Stufen</option>
                    <option value="3" ${Number(t.levels) === 3 ? "selected" : ""}>3 Stufen</option>
                  </select>
                </div>
                <div class="gw-field">
                  <label for="t-count1">Äste je Knoten</label>
                  <select id="t-count1" class="gw-select">
                    <option value="2" ${t.branches1.length === 2 ? "selected" : ""}>2 Äste</option>
                    <option value="3" ${t.branches1.length === 3 ? "selected" : ""}>3 Äste</option>
                  </select>
                </div>
              </div>
              <label class="gw-check"><input id="t-sym2" type="checkbox" ${t.sym2 ? "checked" : ""}> Stufe 2 identisch zu Stufe 1 (wie Bernoulli/mit Zurücklegen)</label>
            </div>
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Stufe 1</span></div>
            <div class="gw-branch-list">
              ${t.branches1.map((b, i) => `
                <div class="gw-branch-row">
                  <span class="gw-branch-tag">Ast ${i + 1}</span>
                  <input class="gw-input" data-b1="${i}" data-bf="label" value="${escXml(b.label)}" aria-label="Ereignis">
                  <input class="gw-input" data-b1="${i}" data-bf="prob" value="${escXml(b.prob)}" aria-label="Wahrscheinlichkeit" placeholder="3/8 oder 0,4">
                  <span></span>
                </div>
              `).join("")}
            </div>
          </div>
          ${!t.sym2 ? `
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Stufe 2 (je Oberast)</span></div>
            <div class="gw-branch-list">
              ${t.branches1.map((p, pi) => (t.branches2[pi] || []).map((b, ci) => `
                <div class="gw-branch-row">
                  <span class="gw-branch-tag">${escXml(p.label || pi + 1)}→${ci + 1}</span>
                  <input class="gw-input" data-b2p="${pi}" data-b2c="${ci}" data-bf="label" value="${escXml(b.label)}" aria-label="Ereignis">
                  <input class="gw-input" data-b2p="${pi}" data-b2c="${ci}" data-bf="prob" value="${escXml(b.prob)}" aria-label="Wahrscheinlichkeit">
                  <span></span>
                </div>
              `).join("")).join("")}
            </div>
          </div>` : ""}
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Darstellung &amp; Aufgabenblatt</span></div>
            <div class="gw-fields">
              <div class="gw-field">
                <label for="t-hide">Im Aufgabenblatt ausblenden</label>
                <select id="t-hide" class="gw-select">
                  <option value="complements" ${t.taskHideMode === "complements" ? "selected" : ""}>Gegenwahrscheinlichkeiten &amp; Pfade als Kästchen</option>
                  <option value="all" ${t.taskHideMode === "all" ? "selected" : ""}>Alle Wahrscheinlichkeiten als Kästchen</option>
                  <option value="none" ${t.taskHideMode === "none" ? "selected" : ""}>Nichts ausblenden</option>
                </select>
              </div>
              <div class="gw-field">
                <label for="t-pathprob">Pfadwahrscheinlichkeiten rechts</label>
                <select id="t-pathprob" class="gw-select">
                  <option value="loesung" ${t.pathProbMode === "loesung" ? "selected" : ""}>Nur im Lösungsblatt</option>
                  <option value="immer" ${t.pathProbMode === "immer" ? "selected" : ""}>Immer anzeigen</option>
                  <option value="aus" ${t.pathProbMode === "aus" ? "selected" : ""}>Ausblenden</option>
                </select>
              </div>
              <label class="gw-check"><input id="t-outcome" type="checkbox" ${t.showOutcome ? "checked" : ""}> Ergebnis-Spalte rechts anzeigen (z. B. RR)</label>
              <p class="gw-hint">Brüche wie <code>3/8</code> werden als echte gestapelte Brüche gesetzt.</p>
              ${warnDiv}
            </div>
          </div>`;
      }

      if (state.tab === "table") {
        const tbl = state.table;
        const cellInputs = [
          { label: tbl.rowA || "A", keys: ["c00", "c01", "c0r"] },
          { label: tbl.rowNotA || "nicht A", keys: ["c10", "c11", "c1r"] },
          { label: "Σ", keys: ["cc0", "cc1", "tot"] }
        ];
        return `
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
            ${makePresetButtons("table")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Merkmale &amp; Format</span></div>
            <div class="gw-fields">
              <div class="gw-row-2">
                <div class="gw-field"><label for="tb-ra">Zeile 1 (A)</label><input id="tb-ra" class="gw-input" value="${escXml(tbl.rowA)}"></div>
                <div class="gw-field"><label for="tb-rna">Zeile 2 (Ā)</label><input id="tb-rna" class="gw-input" value="${escXml(tbl.rowNotA)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field"><label for="tb-cb">Spalte 1 (B)</label><input id="tb-cb" class="gw-input" value="${escXml(tbl.colB)}"></div>
                <div class="gw-field"><label for="tb-cnb">Spalte 2 (B̄)</label><input id="tb-cnb" class="gw-input" value="${escXml(tbl.colNotB)}"></div>
              </div>
              <div class="gw-field">
                <label for="tb-fmt">Zahlenformat</label>
                <select id="tb-fmt" class="gw-select">
                  <option value="abs" ${tbl.format === "abs" ? "selected" : ""}>Absolute Häufigkeiten</option>
                  <option value="dec" ${tbl.format === "dec" ? "selected" : ""}>Dezimalzahlen (Wahrscheinlichkeit)</option>
                  <option value="pct" ${tbl.format === "pct" ? "selected" : ""}>Prozentwerte</option>
                  <option value="frac" ${tbl.format === "frac" ? "selected" : ""}>Brüche (gestapelt)</option>
                </select>
              </div>
            </div>
          </div>
          <div class="gw-group">
            <div class="gw-group-head">
              <span class="gw-label-mono">Werte &amp; Gegeben-Schalter</span>
              <button type="button" id="tb-solve" class="gw-mini-btn">Fehlende füllen</button>
            </div>
            <div class="gw-matrix">
              <div class="gw-matrix-head"></div>
              <div class="gw-matrix-head">${escXml(tbl.colB || "B")}</div>
              <div class="gw-matrix-head">${escXml(tbl.colNotB || "B̄")}</div>
              <div class="gw-matrix-head">Σ</div>
              ${cellInputs.map(row => `
                <div class="gw-matrix-head gw-matrix-rowhead">${escXml(row.label)}</div>
                ${row.keys.map(k => `
                  <div class="gw-cell-box">
                    <input class="gw-input" data-tcell="${k}" value="${escXml(tbl.cells[k] || "")}" placeholder="–" aria-label="Feld ${k}">
                    <button type="button" class="gw-cell-pin" data-tpin="${k}" aria-pressed="${tbl.given[k] ? "true" : "false"}">${tbl.given[k] ? "Gegeben" : "Lücke"}</button>
                  </div>
                `).join("")}
              `).join("")}
            </div>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.75rem;">
              <button type="button" id="tb-to-tree" class="gw-mini-btn">Als Baumdiagramm übernehmen →</button>
            </div>
            <p class="gw-hint" style="margin-top:0.5rem;">4 unabhängige Felder genügen. Mit „Gegeben / Lücke“ steuerst du, was im Aufgabenblatt sichtbar bleibt.</p>
            ${warnDiv}
          </div>`;
      }

      if (state.tab === "numberline") {
        const nl = state.numberline;
        return `
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
            ${makePresetButtons("numberline")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Skala &amp; Teilung</span></div>
            <div class="gw-fields">
              <div class="gw-row-2">
                <div class="gw-field"><label for="n-min">Von</label><input id="n-min" class="gw-input" value="${escXml(nl.min)}"></div>
                <div class="gw-field"><label for="n-max">Bis</label><input id="n-max" class="gw-input" value="${escXml(nl.max)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field"><label for="n-step">Hauptschritt</label><input id="n-step" class="gw-input" value="${escXml(nl.step)}"></div>
                <div class="gw-field"><label for="n-sub">Unterteilungen</label><input id="n-sub" class="gw-input" type="number" min="1" max="20" value="${Number(nl.subdiv)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field">
                  <label for="n-lbl">Beschriftung</label>
                  <select id="n-lbl" class="gw-select">
                    <option value="dec" ${nl.labelMode === "dec" ? "selected" : ""}>Dezimalzahlen</option>
                    <option value="frac" ${nl.labelMode === "frac" ? "selected" : ""}>Echte Brüche</option>
                  </select>
                </div>
                <div class="gw-field">
                  <label for="n-arr">Pfeile</label>
                  <select id="n-arr" class="gw-select">
                    <option value="right" ${nl.arrows === "right" ? "selected" : ""}>Strahl (rechts)</option>
                    <option value="both" ${nl.arrows === "both" ? "selected" : ""}>Gerade (beidseitig)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Markierungen &amp; Bögen</span></div>
            <div class="gw-fields">
              <div class="gw-field">
                <label for="n-mark">Punkte (<code>A: 1/4; B: 3/4</code>, offen mit <code>o:</code>)</label>
                <input id="n-mark" class="gw-input" value="${escXml(nl.markersText)}">
              </div>
              <div class="gw-field">
                <label for="n-arcs">Rechenbögen (z. B. <code>0 -> 1/4 (+1/4)</code>)</label>
                <input id="n-arcs" class="gw-input" value="${escXml(nl.arcsText)}">
              </div>
              <div class="gw-field">
                <label for="n-hide">Im Aufgabenblatt</label>
                <select id="n-hide" class="gw-select">
                  <option value="labels" ${nl.taskHideMode === "labels" ? "selected" : ""}>Werte als Schreibkästchen (Ablesen)</option>
                  <option value="markers" ${nl.taskHideMode === "markers" ? "selected" : ""}>Punkte ausblenden (Eintragen)</option>
                  <option value="none" ${nl.taskHideMode === "none" ? "selected" : ""}>Alles zeigen</option>
                </select>
              </div>
              ${warnDiv}
            </div>
          </div>`;
      }

      if (state.tab === "boxplot") {
        const bp = state.boxplot;
        return `
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
          ${makePresetButtons("boxplot")}
        </div>
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Achse &amp; Ausreißer</span></div>
          <div class="gw-fields">
            <div class="gw-row-3">
              <div class="gw-field"><label for="b-min">Von</label><input id="b-min" class="gw-input" value="${escXml(bp.axisMin)}"></div>
              <div class="gw-field"><label for="b-max">Bis</label><input id="b-max" class="gw-input" value="${escXml(bp.axisMax)}"></div>
              <div class="gw-field"><label for="b-step">Schritt</label><input id="b-step" class="gw-input" value="${escXml(bp.axisStep)}"></div>
            </div>
            <div class="gw-field"><label for="b-lbl">Achsenbeschriftung</label><input id="b-lbl" class="gw-input" value="${escXml(bp.axisLabel)}"></div>
            <div class="gw-field">
              <label for="b-out">Ausreißer-Regel (bei Rohdaten)</label>
              <select id="b-out" class="gw-select">
                <option value="minmax" ${bp.outlierMode === "minmax" ? "selected" : ""}>Schulbuch-Standard (Antennen bis Min/Max)</option>
                <option value="iqr" ${bp.outlierMode === "iqr" ? "selected" : ""}>1,5·IQR-Regel (Ausreißer als Kreise)</option>
              </select>
            </div>
            <label class="gw-check"><input id="b-grid" type="checkbox" ${bp.showGrid !== false ? "checked" : ""}> 5-mm-Ableseraster hinter Boxplots</label>
          </div>
        </div>
        <div class="gw-group">
          <div class="gw-group-head">
            <span class="gw-label-mono">Datenreihen</span>
            <button type="button" id="b-add-grp" class="gw-mini-btn" ${bp.groups.length >= 3 ? "disabled" : ""}>+ Reihe</button>
          </div>
          <div class="gw-fn-list">
            ${bp.groups.map((g, idx) => `
              <div class="gw-fn-item" data-bp-idx="${idx}">
                <div class="gw-fn-top" style="grid-template-columns:5.5rem minmax(0,1fr) auto;">
                  <input class="gw-input" data-bp-field="name" value="${escXml(g.name)}" placeholder="Name">
                  <select class="gw-select" data-bp-field="inputMode" aria-label="Eingabeart">
                    <option value="raw" ${g.inputMode === "raw" ? "selected" : ""}>Rohdatenliste</option>
                    <option value="stats" ${g.inputMode === "stats" ? "selected" : ""}>5 Kennwerte</option>
                  </select>
                  <button type="button" class="gw-icon-btn" data-bp-del="${idx}" aria-label="Reihe entfernen">×</button>
                </div>
                <input class="gw-input" data-bp-field="values" value="${escXml(g.values)}" placeholder="${g.inputMode === "stats" ? "Min; Q1; Med; Q3; Max" : "z. B. 7; 11; 14; 16; 22"}">
              </div>
            `).join("")}
          </div>
          <p class="gw-hint" style="margin-top:0.5rem;">Im Aufgabenblatt-Modus werden Kennwert-Zahlen automatisch ausgeblendet.</p>
          ${warnDiv}
        </div>`;
      }

      if (state.tab === "geometry") {
        const g = state.geometry;
        const isPlane = g.kind === "dreieck" || g.kind === "viereck" || g.kind === "polygon";
        const isSolidCav = g.kind === "quader" || g.kind === "pyramide" || g.kind === "prisma" || g.kind === "prisma_frei";
        const gridStyle = g.gridStyle || (g.showGrid === false ? "none" : "karo");
        const surface = g.surface || "durchsichtig";
        const labelMode = g.showLabels === false ? "none" : (g.labelMode || "wert");
        return `
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
          ${makePresetButtons("geometry")}
        </div>
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Figur / Körper</span></div>
          <div class="gw-fields">
            <div class="gw-field">
              <label for="g-kind">Typ</label>
              <select id="g-kind" class="gw-select">
                <optgroup label="Ebene Geometrie">
                  <option value="dreieck" ${g.kind === "dreieck" ? "selected" : ""}>Dreieck (SSS / SWS / WSW)</option>
                  <option value="viereck" ${g.kind === "viereck" ? "selected" : ""}>Viereck (Rechteck / Parallelogramm / Trapez)</option>
                  <option value="polygon" ${g.kind === "polygon" ? "selected" : ""}>Freies Vieleck (Koordinaten)</option>
                </optgroup>
                <optgroup label="Schrägbilder (Kavalier 45°) &amp; Körper">
                  <option value="quader" ${g.kind === "quader" ? "selected" : ""}>Quader</option>
                  <option value="pyramide" ${g.kind === "pyramide" ? "selected" : ""}>Pyramide</option>
                  <option value="prisma" ${g.kind === "prisma" ? "selected" : ""}>Dreiecksprisma</option>
                  <option value="prisma_frei" ${g.kind === "prisma_frei" ? "selected" : ""}>Freies Prisma (L- / Haus-Körper)</option>
                  <option value="zylinder" ${g.kind === "zylinder" ? "selected" : ""}>Zylinder</option>
                  <option value="kegel" ${g.kind === "kegel" ? "selected" : ""}>Kegel</option>
                  <option value="kugel" ${g.kind === "kugel" ? "selected" : ""}>Kugel</option>
                </optgroup>
                <optgroup label="Körpernetze (1:1 Zeichenvorlage)">
                  <option value="netz_quader" ${g.kind === "netz_quader" ? "selected" : ""}>Quadernetz</option>
                  <option value="netz_pyramide" ${g.kind === "netz_pyramide" ? "selected" : ""}>Pyramidennetz</option>
                </optgroup>
              </select>
            </div>
            ${g.kind === "dreieck" ? `
              <div class="gw-field">
                <label for="g-trimode">Kongruenzsatz</label>
                <select id="g-trimode" class="gw-select">
                  <option value="sss" ${g.triMode === "sss" ? "selected" : ""}>SSS (a, b, c)</option>
                  <option value="sws" ${g.triMode === "sws" ? "selected" : ""}>SWS (b, c, α)</option>
                  <option value="wsw" ${g.triMode === "wsw" ? "selected" : ""}>WSW (c, α, β)</option>
                </select>
              </div>
              <div class="gw-row-3">
                ${g.triMode === "sss" ? `
                  <div class="gw-field"><label for="g-a">Seite a</label><input id="g-a" class="gw-input" value="${escXml(g.a)}"></div>
                  <div class="gw-field"><label for="g-b">Seite b</label><input id="g-b" class="gw-input" value="${escXml(g.b)}"></div>
                  <div class="gw-field"><label for="g-c">Basis c</label><input id="g-c" class="gw-input" value="${escXml(g.c)}"></div>
                ` : g.triMode === "sws" ? `
                  <div class="gw-field"><label for="g-b">Seite b</label><input id="g-b" class="gw-input" value="${escXml(g.b)}"></div>
                  <div class="gw-field"><label for="g-c">Basis c</label><input id="g-c" class="gw-input" value="${escXml(g.c)}"></div>
                  <div class="gw-field"><label for="g-alpha">Winkel α (°)</label><input id="g-alpha" class="gw-input" value="${escXml(g.alpha)}"></div>
                ` : `
                  <div class="gw-field"><label for="g-c">Basis c</label><input id="g-c" class="gw-input" value="${escXml(g.c)}"></div>
                  <div class="gw-field"><label for="g-alpha">Winkel α (°)</label><input id="g-alpha" class="gw-input" value="${escXml(g.alpha)}"></div>
                  <div class="gw-field"><label for="g-beta">Winkel β (°)</label><input id="g-beta" class="gw-input" value="${escXml(g.beta)}"></div>
                `}
              </div>
            ` : g.kind === "viereck" ? `
              <div class="gw-field">
                <label for="g-quadtype">Form</label>
                <select id="g-quadtype" class="gw-select">
                  <option value="rechteck" ${g.quadType === "rechteck" ? "selected" : ""}>Rechteck</option>
                  <option value="parallelogramm" ${g.quadType === "parallelogramm" ? "selected" : ""}>Parallelogramm</option>
                  <option value="trapez" ${g.quadType === "trapez" ? "selected" : ""}>Trapez (symmetrisch)</option>
                </select>
              </div>
              <div class="gw-row-2">
                <div class="gw-field"><label for="g-qa">Grundseite a</label><input id="g-qa" class="gw-input" value="${escXml(g.qa)}"></div>
                <div class="gw-field"><label for="g-qb">${g.quadType === "trapez" ? "Höhe h" : "Seite b"}</label><input id="g-qb" class="gw-input" value="${escXml(g.qb)}"></div>
              </div>
              ${g.quadType === "parallelogramm" ? `
                <div class="gw-field"><label for="g-qalpha">Winkel α (°)</label><input id="g-qalpha" class="gw-input" value="${escXml(g.qAlpha)}"></div>
              ` : g.quadType === "trapez" ? `
                <div class="gw-field"><label for="g-qc">Oberseite c</label><input id="g-qc" class="gw-input" value="${escXml(g.qc)}"></div>
              ` : ""}
            ` : g.kind === "polygon" ? `
              <div class="gw-field">
                <label for="g-poly">Eckpunkte (z. B. A(0|0); B(4|0); C(4|3); D(2|5))</label>
                <textarea id="g-poly" class="gw-textarea" rows="2">${escXml(g.polyPoints || "")}</textarea>
              </div>
            ` : g.kind === "prisma_frei" ? `
              <div class="gw-field">
                <label for="g-poly">Grundfläche (Punkte z. B. A(0|0); B(5|0); C(5|2)…)</label>
                <textarea id="g-poly" class="gw-textarea" rows="2">${escXml(g.polyPoints || "")}</textarea>
              </div>
              <div class="gw-field"><label for="g-sb">Tiefe k</label><input id="g-sb" class="gw-input" value="${escXml(g.sb)}"></div>
            ` : (g.kind === "zylinder" || g.kind === "kegel") ? `
              <div class="gw-row-2">
                <div class="gw-field"><label for="g-sr">Radius r</label><input id="g-sr" class="gw-input" value="${escXml(g.sr)}"></div>
                <div class="gw-field"><label for="g-sh">Höhe h</label><input id="g-sh" class="gw-input" value="${escXml(g.sh)}"></div>
              </div>
            ` : g.kind === "kugel" ? `
              <div class="gw-field"><label for="g-sr">Radius r</label><input id="g-sr" class="gw-input" value="${escXml(g.sr)}"></div>
            ` : `
              <div class="gw-row-3">
                <div class="gw-field"><label for="g-sa">${g.kind === "prisma" ? "Grundkante g" : "Breite a"}</label><input id="g-sa" class="gw-input" value="${escXml(g.sa)}"></div>
                <div class="gw-field"><label for="g-sb">${g.kind === "prisma" ? "Tiefe k" : "Tiefe b"}</label><input id="g-sb" class="gw-input" value="${escXml(g.sb)}"></div>
                <div class="gw-field"><label for="g-sh">${g.kind === "prisma" ? "Höhe h_D" : "Höhe h"}</label><input id="g-sh" class="gw-input" value="${escXml(g.sh)}"></div>
              </div>
            `}
          </div>
        </div>
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Maßstab &amp; Darstellung</span></div>
          <div class="gw-fields">
            <div class="gw-row-2">
              <div class="gw-field">
                <label for="g-unit">Einheit</label>
                <select id="g-unit" class="gw-select">
                  <option value="cm" ${g.unit === "cm" ? "selected" : ""}>cm</option>
                  <option value="m" ${g.unit === "m" ? "selected" : ""}>m</option>
                  <option value="ohne" ${g.unit === "ohne" ? "selected" : ""}>ohne Einheit</option>
                </select>
              </div>
              <div class="gw-field">
                <label for="g-scalemode">Größe</label>
                <select id="g-scalemode" class="gw-select">
                  <option value="1zu1" ${g.scaleMode === "1zu1" ? "selected" : ""}>1:1 (1 cm = 10 mm)</option>
                  <option value="auto" ${g.scaleMode === "auto" ? "selected" : ""}>Auto-Anpassen</option>
                </select>
              </div>
            </div>
            <div class="gw-row-2">
              <div class="gw-field">
                <label for="g-gridstyle">Hintergrund</label>
                <select id="g-gridstyle" class="gw-select">
                  <option value="karo" ${gridStyle === "karo" ? "selected" : ""}>5-mm-Karo (Standard)</option>
                  <option value="cm" ${gridStyle === "cm" ? "selected" : ""}>1-cm-Karo</option>
                  <option value="dots" ${gridStyle === "dots" ? "selected" : ""}>Punktraster (5 mm)</option>
                  <option value="none" ${gridStyle === "none" ? "selected" : ""}>Ohne Karo</option>
                </select>
              </div>
              <div class="gw-field">
                <label for="g-surface">Flächen</label>
                <select id="g-surface" class="gw-select">
                  <option value="durchsichtig" ${surface === "durchsichtig" ? "selected" : ""}>Durchsichtig (Standard)</option>
                  <option value="getoent" ${surface === "getoent" ? "selected" : ""}>Leicht getönt</option>
                  <option value="weiss" ${surface === "weiss" ? "selected" : ""}>Weiß (deckend)</option>
                </select>
              </div>
            </div>
            <div class="gw-row-2">
              <div class="gw-field">
                <label for="g-labelmode">Bemaßung</label>
                <select id="g-labelmode" class="gw-select">
                  <option value="wert" ${labelMode === "wert" ? "selected" : ""}>Name &amp; Wert</option>
                  <option value="name" ${labelMode === "name" ? "selected" : ""}>Nur Buchstaben</option>
                  <option value="none" ${labelMode === "none" ? "selected" : ""}>Ohne Maße</option>
                </select>
              </div>
              ${isSolidCav ? `
                <div class="gw-field">
                  <label for="g-cav">Tiefe (45°)</label>
                  <select id="g-cav" class="gw-select">
                    <option value="streng" ${g.cavalierMode === "streng" ? "selected" : ""}>Kavalier 0,5 (streng)</option>
                    <option value="karo" ${g.cavalierMode === "karo" ? "selected" : ""}>Karo-Diagonale (1 Kästchen/cm)</option>
                  </select>
                </div>
              ` : `<div></div>`}
            </div>
            ${isPlane ? `
              <label class="gw-check"><input id="g-verts" type="checkbox" ${g.showVertices !== false ? "checked" : ""}> Eckpunkte (A, B, …)</label>
              <label class="gw-check"><input id="g-angles" type="checkbox" ${g.showAngles !== false ? "checked" : ""}> Winkelbögen</label>
              ${g.kind !== "polygon" ? `<label class="gw-check"><input id="g-alt" type="checkbox" ${g.showAltitude ? "checked" : ""}> Höhe h einzeichnen</label>` : ""}
              ${g.kind === "dreieck" && g.triMode === "sss" ? `<label class="gw-check"><input id="g-compass" type="checkbox" ${g.showCompass ? "checked" : ""}> Zirkelbögen (Konstruktion)</label>` : ""}
            ` : ""}
          </div>
          <p class="gw-hint" style="margin-top:0.5rem;">Im Aufgabenblatt-Modus bleiben gesuchte Maße, Eckpunkt-Hinweise und Hilfslinien verdeckt.</p>
          ${warnDiv}
        </div>`;
      }

      // Tab: Verteilung & Diagramm
      const d = state.dist;
      return `
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Vorlagen</span></div>
          ${makePresetButtons("dist")}
        </div>
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Diagrammtyp &amp; Parameter</span></div>
          <div class="gw-fields">
            <div class="gw-field">
              <label for="d-kind">Typ</label>
              <select id="d-kind" class="gw-select">
                <option value="normal" ${d.kind === "normal" ? "selected" : ""}>Normalverteilung N(μ; σ²)</option>
                <option value="binomial" ${d.kind === "binomial" ? "selected" : ""}>Binomialverteilung B(n; p)</option>
                <option value="bars" ${d.kind === "bars" ? "selected" : ""}>Säulendiagramm / Häufigkeiten</option>
              </select>
            </div>
            ${d.kind === "normal" ? `
              <div class="gw-row-2">
                <div class="gw-field"><label for="d-mu">Erwartungswert μ</label><input id="d-mu" class="gw-input" value="${escXml(d.mu)}"></div>
                <div class="gw-field"><label for="d-sigma">Standardabw. σ</label><input id="d-sigma" class="gw-input" value="${escXml(d.sigma)}"></div>
              </div>
              <div class="gw-field">
                <label for="d-area">Markierte Fläche / Intervall</label>
                <select id="d-area" class="gw-select">
                  <option value="between" ${d.areaMode === "between" ? "selected" : ""}>Intervall a ≤ X ≤ b</option>
                  <option value="left" ${d.areaMode === "left" ? "selected" : ""}>Linksseitig X ≤ b</option>
                  <option value="right" ${d.areaMode === "right" ? "selected" : ""}>Rechtsseitig X ≥ a</option>
                  <option value="none" ${d.areaMode === "none" ? "selected" : ""}>Keine Fläche hervorheben</option>
                </select>
              </div>
              ${d.areaMode !== "none" ? `
                <div class="gw-row-2">
                  ${d.areaMode !== "left" ? `<div class="gw-field"><label for="d-a">Untergrenze a</label><input id="d-a" class="gw-input" value="${escXml(d.a)}"></div>` : ""}
                  ${d.areaMode !== "right" ? `<div class="gw-field"><label for="d-b">Obergrenze b</label><input id="d-b" class="gw-input" value="${escXml(d.b)}"></div>` : ""}
                </div>
              ` : ""}
              <label class="gw-check"><input id="d-sigmaticks" type="checkbox" ${d.showSigmaTicks ? "checked" : ""}> μ ± σ und μ ± 2σ beschriften</label>
            ` : d.kind === "binomial" ? `
              <div class="gw-row-2">
                <div class="gw-field"><label for="d-n">Stichprobe n</label><input id="d-n" class="gw-input" value="${escXml(d.n)}"></div>
                <div class="gw-field"><label for="d-p">Trefferwahrsch. p</label><input id="d-p" class="gw-input" value="${escXml(d.p)}"></div>
              </div>
              <div class="gw-field">
                <label for="d-area">Hervorgehobene Säulen</label>
                <select id="d-area" class="gw-select">
                  <option value="between" ${d.areaMode === "between" ? "selected" : ""}>Intervall kₐ ≤ X ≤ k_b</option>
                  <option value="left" ${d.areaMode === "left" ? "selected" : ""}>Kumulativ X ≤ k_b</option>
                  <option value="right" ${d.areaMode === "right" ? "selected" : ""}>Ab kₐ (X ≥ kₐ)</option>
                  <option value="none" ${d.areaMode === "none" ? "selected" : ""}>Alle neutral</option>
                </select>
              </div>
              ${d.areaMode !== "none" ? `
                <div class="gw-row-2">
                  ${d.areaMode !== "left" ? `<div class="gw-field"><label for="d-ka">Von kₐ</label><input id="d-ka" class="gw-input" value="${escXml(d.ka)}"></div>` : ""}
                  ${d.areaMode !== "right" ? `<div class="gw-field"><label for="d-kb">Bis k_b</label><input id="d-kb" class="gw-input" value="${escXml(d.kb)}"></div>` : ""}
                </div>
              ` : ""}
            ` : `
              <div class="gw-field">
                <label for="d-ylabel">Y-Achsenbeschriftung</label>
                <input id="d-ylabel" class="gw-input" value="${escXml(d.yLabel)}">
              </div>
              <div class="gw-field">
                <label for="d-bars">Werte (Kategorie: Zahl; …)</label>
                <textarea id="d-bars" class="gw-textarea" rows="3">${escXml(d.barsText)}</textarea>
              </div>
            `}
            <label class="gw-check"><input id="d-grid" type="checkbox" ${d.showGrid !== false ? "checked" : ""}> 5-mm-Ableseraster</label>
          </div>
          <p class="gw-hint" style="margin-top:0.5rem;">Im Lösungsblatt erscheinen berechnete Wahrscheinlichkeiten, μ, σ bzw. exakte Säulenwerte.</p>
          ${warnDiv}
        </div>`;
    }

    function bindPanelEvents() {
      // Vorlagen (Dropdown)
      const presetSel = els.panel.querySelector("#gw-preset-select");
      if (presetSel) {
        presetSel.addEventListener("change", () => {
          const k = presetSel.value;
          const p = PRESETS[state.tab]?.[k];
          if (!p) return;
          activePresets[state.tab] = k;
          state[state.tab] = clone(p.data);
          renderPanel();
          updatePreview();
          setStatus(`Vorlage „${p.label}“ geladen.`);
        });
      }

      if (state.tab === "coord") {
        const c = state.coord;
        const bind = (id, key, isCheck = false) => {
          const el = els.panel.querySelector(`#${id}`);
          if (!el) return;
          el.addEventListener(isCheck || el.tagName === "SELECT" ? "change" : "input", () => {
            c[key] = isCheck ? el.checked : el.value;
            updatePreview();
          });
        };
        bind("c-xmin", "xMin"); bind("c-xmax", "xMax");
        bind("c-ymin", "yMin"); bind("c-ymax", "yMax");
        bind("c-scale", "scale"); bind("c-grid", "grid");
        bind("c-xlabel", "xLabel"); bind("c-ylabel", "yLabel");
        bind("c-tick", "tickStep"); bind("c-pi", "piTicks", true);
        bind("c-pts", "pointsText");
        bind("c-pts-sol", "pointsSolutionOnly", true);
        bind("c-empty-task", "emptyGridInTask", true);

        const addBtn = els.panel.querySelector("#c-add-fn");
        if (addBtn) {
          addBtn.addEventListener("click", () => {
            if (c.functions.length >= 4) return;
            const names = ["f", "g", "h", "k"];
            c.functions.push({ name: names[c.functions.length] || "p", expr: "", solutionOnly: false, style: "auto" });
            renderPanel();
            updatePreview();
          });
        }
        els.panel.querySelectorAll("[data-fn-idx]").forEach((box) => {
          const idx = Number(box.dataset.fnIdx);
          box.querySelectorAll("[data-fn-field]").forEach((inp) => {
            const f = inp.dataset.fnField;
            inp.addEventListener(inp.type === "checkbox" || inp.tagName === "SELECT" ? "change" : "input", () => {
              c.functions[idx][f] = inp.type === "checkbox" ? inp.checked : inp.value;
              updatePreview();
            });
          });
          const del = box.querySelector("[data-fn-del]");
          if (del) {
            del.addEventListener("click", () => {
              if (c.functions.length <= 1) { c.functions[0].expr = ""; }
              else c.functions.splice(idx, 1);
              renderPanel();
              updatePreview();
            });
          }
        });
      }

      if (state.tab === "tree") {
        const t = state.tree;
        els.panel.querySelector("#t-levels").addEventListener("change", (e) => {
          t.levels = Number(e.target.value);
          updatePreview();
        });
        els.panel.querySelector("#t-count1").addEventListener("change", (e) => {
          const n = Number(e.target.value);
          while (t.branches1.length < n) t.branches1.push({ label: "C", prob: "0,2" });
          if (t.branches1.length > n) t.branches1.length = n;
          while (t.branches2.length < n) t.branches2.push(clone(t.branches1));
          t.branches2.forEach((arr) => {
            while (arr.length < n) arr.push({ label: "C", prob: "0,2" });
            if (arr.length > n) arr.length = n;
          });
          renderPanel();
          updatePreview();
        });
        els.panel.querySelector("#t-sym2").addEventListener("change", (e) => {
          t.sym2 = e.target.checked;
          renderPanel();
          updatePreview();
        });
        els.panel.querySelector("#t-hide").addEventListener("change", (e) => { t.taskHideMode = e.target.value; updatePreview(); });
        els.panel.querySelector("#t-pathprob").addEventListener("change", (e) => { t.pathProbMode = e.target.value; updatePreview(); });
        els.panel.querySelector("#t-outcome").addEventListener("change", (e) => { t.showOutcome = e.target.checked; updatePreview(); });

        els.panel.querySelectorAll("[data-b1]").forEach((inp) => {
          inp.addEventListener("input", () => {
            t.branches1[Number(inp.dataset.b1)][inp.dataset.bf] = inp.value;
            updatePreview();
          });
        });
        els.panel.querySelectorAll("[data-b2p]").forEach((inp) => {
          inp.addEventListener("input", () => {
            t.branches2[Number(inp.dataset.b2p)][Number(inp.dataset.b2c)][inp.dataset.bf] = inp.value;
            updatePreview();
          });
        });
      }

      if (state.tab === "table") {
        const tbl = state.table;
        const bind = (id, key) => {
          const el = els.panel.querySelector(`#${id}`);
          el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
            tbl[key] = el.value;
            if (id !== "tb-fmt") updatePreview();
            else updatePreview();
          });
        };
        bind("tb-ra", "rowA"); bind("tb-rna", "rowNotA");
        bind("tb-cb", "colB"); bind("tb-cnb", "colNotB");
        bind("tb-fmt", "format");

        els.panel.querySelectorAll("[data-tcell]").forEach((inp) => {
          inp.addEventListener("input", () => {
            tbl.cells[inp.dataset.tcell] = inp.value;
            updatePreview();
          });
        });
        els.panel.querySelectorAll("[data-tpin]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const k = btn.dataset.tpin;
            tbl.given[k] = !tbl.given[k];
            btn.setAttribute("aria-pressed", tbl.given[k] ? "true" : "false");
            btn.textContent = tbl.given[k] ? "Gegeben" : "Lücke";
            updatePreview();
          });
        });
        els.panel.querySelector("#tb-solve").addEventListener("click", () => {
          const res = solveVierfeldertafel(tbl.cells, tbl.format);
          Object.keys(res.vals).forEach((k) => {
            if (res.vals[k] != null && !tbl.cells[k]) {
              if (tbl.format === "pct") tbl.cells[k] = formatNumberDE(res.vals[k] * 100, 1) + "%";
              else if (tbl.format === "frac") {
                const rat = toCleanRational(res.vals[k], 200);
                tbl.cells[k] = rat.den === 1 ? String(rat.num) : `${rat.num}/${rat.den}`;
              } else {
                tbl.cells[k] = formatNumberDE(res.vals[k], 4);
              }
            }
          });
          renderPanel();
          updatePreview();
          setStatus("Fehlende Felder ergänzt.");
        });
        els.panel.querySelector("#tb-to-tree").addEventListener("click", () => {
          const res = solveVierfeldertafel(tbl.cells, tbl.format);
          const v = res.vals;
          if (!(v.tot > 0 && v.c0r != null && v.c1r != null && v.c00 != null && v.c01 != null && v.c10 != null && v.c11 != null)) {
            setStatus("Bitte zuerst eine vollständige Tafel (z. B. 4 Werte) angeben.");
            return;
          }
          const fmt = (num, den) => {
            if (tbl.format === "abs" && Number.isInteger(num) && Number.isInteger(den)) {
              const g = gcd(num, den);
              return `${num / g}/${den / g}`;
            }
            return formatNumberDE(num / den, 4);
          };
          const aLbl = (tbl.rowA || "A").slice(0, 4);
          const naLbl = (tbl.rowNotA || "Ā").slice(0, 4);
          const bLbl = (tbl.colB || "B").slice(0, 4);
          const nbLbl = (tbl.colNotB || "B̄").slice(0, 4);
          state.tree = {
            levels: 2, sym2: false, sym3: true, showOutcome: true,
            pathProbMode: "loesung", taskHideMode: "complements",
            branches1: [{ label: aLbl, prob: fmt(v.c0r, v.tot) }, { label: naLbl, prob: fmt(v.c1r, v.tot) }],
            branches2: [
              [{ label: bLbl, prob: fmt(v.c00, v.c0r || 1) }, { label: nbLbl, prob: fmt(v.c01, v.c0r || 1) }],
              [{ label: bLbl, prob: fmt(v.c10, v.c1r || 1) }, { label: nbLbl, prob: fmt(v.c11, v.c1r || 1) }]
            ],
            branches3: [{ label: bLbl, prob: "0,5" }, { label: nbLbl, prob: "0,5" }]
          };
          state.tab = "tree";
          updateTopBar();
          renderPanel();
          updatePreview();
          setStatus("Werte in ein 2-stufiges Baumdiagramm übernommen.");
        });
      }

      if (state.tab === "numberline") {
        const nl = state.numberline;
        const bind = (id, key) => {
          const el = els.panel.querySelector(`#${id}`);
          el.addEventListener(el.tagName === "SELECT" ? "change" : "input", () => {
            nl[key] = el.value;
            updatePreview();
          });
        };
        bind("n-min", "min"); bind("n-max", "max");
        bind("n-step", "step"); bind("n-sub", "subdiv");
        bind("n-lbl", "labelMode"); bind("n-arr", "arrows");
        bind("n-mark", "markersText"); bind("n-arcs", "arcsText");
        bind("n-hide", "taskHideMode");
      }

      if (state.tab === "boxplot") {
        const bp = state.boxplot;
        const bind = (id, key, isCheck = false) => {
          const el = els.panel.querySelector(`#${id}`);
          el.addEventListener(isCheck || el.tagName === "SELECT" ? "change" : "input", () => {
            bp[key] = isCheck ? el.checked : el.value;
            updatePreview();
          });
        };
        bind("b-min", "axisMin"); bind("b-max", "axisMax"); bind("b-step", "axisStep");
        bind("b-lbl", "axisLabel"); bind("b-out", "outlierMode"); bind("b-grid", "showGrid", true);

        const addBtn = els.panel.querySelector("#b-add-grp");
        if (addBtn) {
          addBtn.addEventListener("click", () => {
            if (bp.groups.length >= 3) return;
            bp.groups.push({ name: `Gruppe ${bp.groups.length + 1}`, inputMode: "stats", values: "5; 10; 14; 18; 24" });
            renderPanel();
            updatePreview();
          });
        }
        els.panel.querySelectorAll("[data-bp-idx]").forEach((box) => {
          const idx = Number(box.dataset.bpIdx);
          box.querySelectorAll("[data-bp-field]").forEach((inp) => {
            const f = inp.dataset.bpField;
            inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
              bp.groups[idx][f] = inp.value;
              if (f === "inputMode") renderPanel();
              updatePreview();
            });
          });
          const del = box.querySelector("[data-bp-del]");
          if (del) {
            del.addEventListener("click", () => {
              if (bp.groups.length > 1) {
                bp.groups.splice(idx, 1);
                renderPanel();
                updatePreview();
              }
            });
          }
        });
      } else if (state.tab === "geometry") {
        const g = state.geometry;
        const bind = (id, key, { isCheck = false, rerender = false, onChange = null } = {}) => {
          const el = els.panel.querySelector(`#${id}`);
          if (!el) return;
          el.addEventListener(isCheck || el.tagName === "SELECT" ? "change" : "input", () => {
            g[key] = isCheck ? el.checked : el.value;
            if (onChange) onChange(g[key]);
            if (rerender) renderPanel();
            updatePreview();
          });
        };
        bind("g-kind", "kind", { rerender: true });
        bind("g-trimode", "triMode", { rerender: true });
        bind("g-a", "a"); bind("g-b", "b"); bind("g-c", "c");
        bind("g-alpha", "alpha"); bind("g-beta", "beta");
        bind("g-quadtype", "quadType", { rerender: true });
        bind("g-qa", "qa"); bind("g-qb", "qb"); bind("g-qc", "qc"); bind("g-qalpha", "qAlpha");
        bind("g-poly", "polyPoints");
        bind("g-sa", "sa"); bind("g-sb", "sb"); bind("g-sh", "sh"); bind("g-sr", "sr");
        bind("g-unit", "unit");
        bind("g-scalemode", "scaleMode");
        bind("g-cav", "cavalierMode");
        bind("g-gridstyle", "gridStyle", { onChange: (v) => { g.showGrid = v !== "none"; } });
        bind("g-surface", "surface");
        bind("g-labelmode", "labelMode", { onChange: (v) => { g.showLabels = v !== "none"; } });
        bind("g-verts", "showVertices", { isCheck: true });
        bind("g-angles", "showAngles", { isCheck: true });
        bind("g-alt", "showAltitude", { isCheck: true });
        bind("g-compass", "showCompass", { isCheck: true });
      } else if (state.tab === "dist") {
        const d = state.dist;
        const bind = (id, key, { isCheck = false, rerender = false } = {}) => {
          const el = els.panel.querySelector(`#${id}`);
          if (!el) return;
          el.addEventListener(isCheck || el.tagName === "SELECT" ? "change" : "input", () => {
            d[key] = isCheck ? el.checked : el.value;
            if (rerender) renderPanel();
            updatePreview();
          });
        };
        bind("d-kind", "kind", { rerender: true });
        bind("d-mu", "mu"); bind("d-sigma", "sigma");
        bind("d-area", "areaMode", { rerender: true });
        bind("d-a", "a"); bind("d-b", "b");
        bind("d-sigmaticks", "showSigmaTicks", { isCheck: true });
        bind("d-n", "n"); bind("d-p", "p");
        bind("d-ka", "ka"); bind("d-kb", "kb");
        bind("d-ylabel", "yLabel"); bind("d-bars", "barsText");
        bind("d-grid", "showGrid", { isCheck: true });
      }
    }

    function renderPanel() {
      els.panel.innerHTML = buildPanelHtml();
      bindPanelEvents();
    }

    // Top-Bar Ereignisse
    els.tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.tab;
        updateTopBar();
        renderPanel();
        updatePreview();
      });
    });

    els.modeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mode = btn.dataset.mode;
        updateTopBar();
        updatePreview();
      });
    });

    els.paletteBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.palette = btn.dataset.palette;
        updateTopBar();
        updatePreview();
      });
    });

    async function copyPlainText(text) {
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(text); return true; } catch { /* Fallback */ }
      }
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch { return false; }
    }

    function buildWerkstattPayload() {
      const a = renderGraphic(state, "aufgabe");
      const l = renderGraphic(state, "loesung");
      return {
        typ: "grafik-werkstatt",
        modus: state.mode,
        svg: state.mode === "loesung" ? l.svg : a.svg,
        aufgabe: a.svg,
        loesung: l.svg
      };
    }

    function actCopyPng() {
      if (!lastRender) return;
      if (!canClipboardPng()) {
        setStatus("Zwischenablage im lokalen Dateimodus nicht verfügbar – nutze „300-DPI-PNG laden“.");
        return;
      }
      const pngPromise = svgStringTo300DpiPngBlob(lastRender.svg, lastRender.wMm, lastRender.hMm, 300);
      navigator.clipboard.write([new ClipboardItem({ "image/png": pngPromise })])
        .then(() => setStatus("300-DPI-PNG in Zwischenablage kopiert (Strg+V in Word/PowerPoint)."))
        .catch(() => setStatus("Kopieren blockiert – bitte „300-DPI-PNG laden“ nutzen."));
    }

    async function actDlPng() {
      if (!lastRender) return;
      try {
        const blob = await svgStringTo300DpiPngBlob(lastRender.svg, lastRender.wMm, lastRender.hMm, 300);
        triggerDownload(blob, `grafik-${state.tab}-${state.mode}-300dpi.png`);
        setStatus("300-DPI-PNG mit exaktem cm-Maßstab (pHYs) geladen.");
      } catch {
        setStatus("PNG-Export in diesem Browser fehlgeschlagen.");
      }
    }

    async function actDlDocx() {
      if (!lastRender) return;
      try {
        const pngBlob = await svgStringTo300DpiPngBlob(lastRender.svg, lastRender.wMm, lastRender.hMm, 300);
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const docxBytes = buildDocxFromPngBytes(pngBytes, lastRender.wMm, lastRender.hMm, `grafik-${state.tab}`);
        const blob = new Blob([docxBytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
        triggerDownload(blob, `grafik-${state.tab}-${state.mode}.docx`);
        setStatus(`Word-Dokument (.docx) mit exakter Größe (${Math.round(lastRender.wMm)} × ${Math.round(lastRender.hMm)} mm) geladen.`);
      } catch {
        setStatus("Word-Export in diesem Browser fehlgeschlagen.");
      }
    }

    function actDlSvg() {
      if (!lastRender) return;
      const blob = new Blob([lastRender.svg], { type: "image/svg+xml;charset=utf-8" });
      triggerDownload(blob, `grafik-${state.tab}-${state.mode}.svg`);
      setStatus("Maßstabstreues SVG geladen (für Word, LibreOffice, Inkscape, Material-Werkstatt).");
    }

    function actDlPair() {
      const a = renderGraphic(state, "aufgabe");
      const l = renderGraphic(state, "loesung");
      triggerDownload(new Blob([a.svg], { type: "image/svg+xml;charset=utf-8" }), `grafik-${state.tab}-aufgabe.svg`);
      setTimeout(() => {
        triggerDownload(new Blob([l.svg], { type: "image/svg+xml;charset=utf-8" }), `grafik-${state.tab}-loesung.svg`);
      }, 200);
      setStatus("Beide Varianten geladen: Aufgabenblatt-SVG und Lösungsblatt-SVG.");
    }

    async function actCopyWerkstatt() {
      const payload = buildWerkstattPayload();
      const jsonStr = JSON.stringify(payload);
      if (await copyPlainText(jsonStr)) {
        setStatus("Werkstatt-Baustein (Aufgabe + Lösung) kopiert – in Material-Werkstatt mit „+ Grafik“ einfügen.");
      } else {
        triggerDownload(new Blob([jsonStr], { type: "application/json;charset=utf-8" }), `grafik-${state.tab}-werkstatt.json`);
        setStatus("Zwischenablage blockiert – Werkstatt-Baustein als JSON geladen.");
      }
    }

    async function actHandoffWerkstatt() {
      const payload = buildWerkstattPayload();
      if (window.opener && !window.opener.closed) {
        try {
          const targetOrigin = (location.protocol === "http:" || location.protocol === "https:") ? location.origin : "*";
          window.opener.postMessage({ source: "gw-fw-handoff", kind: "svg-baustein", payload }, targetOrigin);
          setStatus("Grafik direkt an das geöffnete Material-Werkstatt-Fenster übergeben.");
          return;
        } catch { /* Fallback unten */ }
      }
      if (location.protocol === "file:") {
        try {
          localStorage.setItem("material-werkstatt-eingang-v1", JSON.stringify({ kind: "svg-baustein", payload, ts: Date.now() }));
          window.open("../material-werkstatt/werkstatt.html#eingang", "material-werkstatt");
          setStatus("Grafik an die lokale Material-Werkstatt übergeben.");
          return;
        } catch { /* Fallback auf Zwischenablage */ }
      }
      const ok = await copyPlainText(JSON.stringify(payload));
      setStatus(ok
        ? "Baustein in Zwischenablage kopiert – in Material-Werkstatt unter „+ Grafik“ einfügen (1-Klick-Rückgabe: dort „Grafik-Werkstatt ↗“ öffnen)."
        : "Baustein als JSON geladen – in Material-Werkstatt unter „+ Grafik“ importieren.");
      if (!ok) {
        triggerDownload(new Blob([JSON.stringify(payload)], { type: "application/json;charset=utf-8" }), `grafik-${state.tab}-werkstatt.json`);
      }
    }

    function actHandoffWtable() {
      const target = buildCoordToWtableState(state.coord, state.mode);
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(target))));
      window.open(`formel-werkstatt.html#s=${encoded}`, "_blank", "noopener");
      setStatus("Funktionen in der Formel- & Satzwerkstatt als Wertetabelle geöffnet.");
    }

    async function actShare() {
      try {
        const json = JSON.stringify(state);
        const encoded = btoa(unescape(encodeURIComponent(json)));
        const url = `${location.origin === "null" ? location.href.split("#")[0] : location.origin + location.pathname}#s=${encoded}`;
        history.replaceState(null, "", `#s=${encoded}`);
        const ok = await copyPlainText(url);
        setStatus(ok ? "Zustands-Link kopiert (für späteres Weiterbearbeiten)." : "Zustand in Adresszeile gespeichert.");
      } catch {
        setStatus("Link konnte nicht erzeugt werden.");
      }
    }

    // Export-Aktionen
    if (els.btnPrimary) {
      els.btnPrimary.addEventListener("click", () => {
        if (isPicker) actHandoffWerkstatt();
        else if (!canClipboardPng()) actDlPng();
        else actCopyPng();
      });
    }

    if (els.exportSelect) {
      els.exportSelect.addEventListener("change", () => {
        const act = els.exportSelect.value;
        els.exportSelect.value = "";
        switch (act) {
          case "copy-png": actCopyPng(); break;
          case "dl-png": actDlPng(); break;
          case "dl-docx": actDlDocx(); break;
          case "dl-svg": actDlSvg(); break;
          case "dl-pair": actDlPair(); break;
          case "handoff-werkstatt": actHandoffWerkstatt(); break;
          case "copy-werkstatt": actCopyWerkstatt(); break;
          case "handoff-wtable": actHandoffWtable(); break;
          case "share": actShare(); break;
        }
      });
    }

    if (els.btnPrint) els.btnPrint.addEventListener("click", () => window.print());

    updateTopBar();
    renderPanel();
    updatePreview();
  }

  // Test-Hook für Node/Playwright-Verifikation
  globalThis.__GW__ = {
    compileMathExpr,
    parseNumberDE,
    formatNumberDE,
    parseRational,
    solveVierfeldertafel,
    computeBoxplotStats,
    injectPngPhysChunk,
    renderCoord,
    renderTree,
    renderTable,
    renderNumberLine,
    renderBoxplot,
    renderGeometry,
    buildGeometryTriangle,
    computeSolidProjection,
    parseGeomPolygon,
    renderDist,
    normalCdf,
    binomialPmfAll,
    buildDocxFromPngBytes,
    buildCoordToWtableState,
    PRESETS
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountApp);
    } else {
      mountApp();
    }
  }
})();
