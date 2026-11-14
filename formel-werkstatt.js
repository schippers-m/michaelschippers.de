/*! Formel-Werkstatt — client-side, ohne externe Abhängigkeiten */
(() => {
  "use strict";

  /* ========================================================================
     1. Hilfsfunktionen (Zahlenformat, Escaping, sicherer Math-Parser)
     ======================================================================== */
  function escXml(s) {
    return String(s ?? "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function parseNumberDE(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    const s = String(raw ?? "").trim().replace(/\u2212/g, "-").replace(/\s+/g, "");
    if (!s) return NaN;
    if (/^[+-]?\d+\/\d+$/.test(s)) {
      const [a, b] = s.split("/").map(Number);
      return b === 0 ? NaN : a / b;
    }
    const norm = s.replace(",", ".");
    const n = Number(norm);
    return Number.isFinite(n) ? n : NaN;
  }

  function formatNumberDE(num, maxDecimals = 4) {
    if (!Number.isFinite(num)) return "–";
    const rounded = Math.abs(num) < 1e-12 ? 0 : Number(num.toFixed(maxDecimals));
    const str = String(rounded).replace(".", ",");
    return rounded < 0 ? "\u2212" + str.slice(1) : str;
  }

  function compileMathExpr(raw) {
    const src = String(raw ?? "").trim();
    if (!src) return { ok: false, error: "Leerer Term" };

    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.,]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9.,]/.test(src[j])) j++;
        const numStr = src.slice(i, j).replace(",", ".");
        const val = Number(numStr);
        if (!Number.isFinite(val)) return { ok: false, error: `Ungültige Zahl: ${src.slice(i, j)}` };
        tokens.push({ t: "num", v: val });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        let j = i;
        while (j < src.length && /[a-zA-Z0-9]/.test(src[j])) j++;
        tokens.push({ t: "id", v: src.slice(i, j).toLowerCase() });
        i = j;
        continue;
      }
      if ("+-*/^()".includes(ch)) {
        tokens.push({ t: "op", v: ch === "\u2212" ? "-" : ch });
        i++;
        continue;
      }
      if (ch === "\u2212") {
        tokens.push({ t: "op", v: "-" });
        i++;
        continue;
      }
      return { ok: false, error: `Unbekanntes Zeichen: ${ch}` };
    }

    const FNS = {
      sin: Math.sin, cos: Math.cos, tan: Math.tan,
      sqrt: Math.sqrt, abs: Math.abs, ln: Math.log,
      log: (v) => Math.log10(v), exp: Math.exp
    };
    const CONSTS = { pi: Math.PI, e: Math.E };
    const expanded = [];
    for (let k = 0; k < tokens.length; k++) {
      const cur = tokens[k];
      expanded.push(cur);
      const nxt = tokens[k + 1];
      if (!nxt) continue;
      const curEnds = cur.t === "num" || (cur.t === "id" && !FNS[cur.v]) || (cur.t === "op" && cur.v === ")");
      const nxtStarts = nxt.t === "num" || nxt.t === "id" || (nxt.t === "op" && nxt.v === "(");
      if (curEnds && nxtStarts) expanded.push({ t: "op", v: "*" });
    }

    let pos = 0;
    const peek = () => expanded[pos];
    const next = () => expanded[pos++];

    function parseExpr() {
      let node = parseTerm();
      while (peek()?.t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = next().v;
        const right = parseTerm();
        node = { k: "bin", op, l: node, r: right };
      }
      return node;
    }

    function parseTerm() {
      let node = parseUnary();
      while (peek()?.t === "op" && (peek().v === "*" || peek().v === "/")) {
        const op = next().v;
        const right = parseUnary();
        node = { k: "bin", op, l: node, r: right };
      }
      return node;
    }

    function parseUnary() {
      if (peek()?.t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = next().v;
        return op === "-" ? { k: "neg", a: parseUnary() } : parseUnary();
      }
      return parsePow();
    }

    function parsePow() {
      const base = parseAtom();
      if (peek()?.t === "op" && peek().v === "^") {
        next();
        return { k: "bin", op: "^", l: base, r: parseUnary() };
      }
      return base;
    }

    function parseAtom() {
      const tk = peek();
      if (!tk) throw new Error("Unerwartetes Termende");
      if (tk.t === "num") { next(); return { k: "num", v: tk.v }; }
      if (tk.t === "id") {
        next();
        if (tk.v === "x") return { k: "x" };
        if (CONSTS[tk.v] !== undefined) return { k: "num", v: CONSTS[tk.v] };
        if (FNS[tk.v]) {
          if (peek()?.t !== "op" || peek().v !== "(") throw new Error(`${tk.v}(...) erwartet`);
          next();
          const arg = parseExpr();
          if (peek()?.t !== "op" || peek().v !== ")") throw new Error("Fehlende )");
          next();
          return { k: "fn", fn: FNS[tk.v], a: arg };
        }
        throw new Error(`Unbekannt: ${tk.v}`);
      }
      if (tk.t === "op" && tk.v === "(") {
        next();
        const inner = parseExpr();
        if (peek()?.t !== "op" || peek().v !== ")") throw new Error("Fehlende )");
        next();
        return inner;
      }
      throw new Error(`Unerwartet: ${tk.v}`);
    }

    function evalAst(node, x) {
      switch (node.k) {
        case "num": return node.v;
        case "x": return x;
        case "neg": return -evalAst(node.a, x);
        case "fn": return node.fn(evalAst(node.a, x));
        case "bin": {
          const l = evalAst(node.l, x), r = evalAst(node.r, x);
          if (node.op === "+") return l + r;
          if (node.op === "-") return l - r;
          if (node.op === "*") return l * r;
          if (node.op === "/") return r === 0 ? NaN : l / r;
          return Math.pow(l, r);
        }
      }
    }

    try {
      const ast = parseExpr();
      if (pos !== expanded.length) return { ok: false, error: "Überzählige Zeichen im Term" };
      return { ok: true, fn: (x) => evalAst(ast, x) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /* ========================================================================
     2. LaTeX -> MathML Konverter (ohne externe Bibliothek)
     ======================================================================== */
  const SYMBOLS = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ",
    lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", phi: "φ", omega: "ω",
    Delta: "Δ", Sigma: "Σ", Phi: "Φ", Omega: "Ω",
    cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓",
    le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
    approx: "≈", equiv: "≡", to: "→", rightarrow: "→",
    Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔",
    in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆",
    infty: "∞", degree: "°", partial: "∂", forall: "∀", exists: "∃",
    setminus: "∖", emptyset: "∅", varnothing: "∅", cup: "∪", cap: "∩", mid: "∣",
    ldots: "…", cdots: "⋯", perp: "⊥", parallel: "∥", angle: "∠"
  };
  const TEXT_OPS = new Set(["sin", "cos", "tan", "ln", "log", "exp", "lim", "max", "min", "det", "gcd", "kgV", "ggT"]);
  const BIG_OPS = { int: "∫", sum: "∑", prod: "∏", lim: "lim" };
  const BB_MAP = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", L: "𝕃", E: "𝔼" };

  function preprocessGaps(tex, mode) {
    // [[...]] wird im Aufgabenblatt als Lücke, im Lösungsblatt als normaler Inhalt gesetzt
    return String(tex ?? "").replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) =>
      mode === "aufgabe" ? "\\fbox{\\quad}" : inner
    );
  }

  function texToLatexOutput(tex, mode) {
    return String(tex ?? "").replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) =>
      mode === "aufgabe" ? `\\fbox{\\phantom{${inner || "xxxx"}}}` : inner
    );
  }

  function tokenizeLatex(src) {
    const out = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === "\\") {
        const nxt = src[i + 1];
        if (!nxt) { i++; continue; }
        if ("\\{}%$_&#~ ,;:!".includes(nxt)) {
          out.push({ t: "cmd", v: nxt });
          i += 2;
          continue;
        }
        let j = i + 1;
        while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
        out.push({ t: "cmd", v: src.slice(i + 1, j) });
        i = j;
        continue;
      }
      if ("{}_^&[]()|".includes(ch)) {
        out.push({ t: "sym", v: ch });
        i++;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
        // Deutsches Komma in Zahlen zusammenhalten, falls direkt gefolgt von Ziffern
        if (src[j] === "," && /[0-9]/.test(src[j + 1] || "")) {
          j++;
          while (j < src.length && /[0-9]/.test(src[j])) j++;
        }
        out.push({ t: "num", v: src.slice(i, j) });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        out.push({ t: "id", v: ch });
        i++;
        continue;
      }
      out.push({ t: "op", v: ch === "-" ? "\u2212" : ch });
      i++;
    }
    return out;
  }

  function texToMathML(rawTex, mode = "loesung", { display = true } = {}) {
    const pre = preprocessGaps(rawTex, mode);
    const tokens = tokenizeLatex(pre);
    let pos = 0;
    const peek = (off = 0) => tokens[pos + off];
    const next = () => tokens[pos++];

    function readBracedTokens() {
      if (peek()?.t === "sym" && peek().v === "{") {
        next();
        const inner = [];
        let depth = 1;
        while (pos < tokens.length && depth > 0) {
          const tk = next();
          if (tk.t === "sym" && tk.v === "{") depth++;
          else if (tk.t === "sym" && tk.v === "}") { depth--; if (depth === 0) break; }
          inner.push(tk);
        }
        return inner;
      }
      return pos < tokens.length ? [next()] : [];
    }

    function tokensToText(tks) {
      return tks.map(tk => tk.t === "cmd" ? (SYMBOLS[tk.v] || `\\${tk.v}`) : tk.v).join(" ");
    }

    function parseGroupOrSingle() {
      if (peek()?.t === "sym" && peek().v === "{") {
        next();
        const inner = parseSeq((tk) => tk.t === "sym" && tk.v === "}");
        if (peek()?.t === "sym" && peek().v === "}") next();
        return inner;
      }
      return parseAtomOnly();
    }

    function parseMatrixRows(envName) {
      const stopCmd = "end";
      const rows = [[]];
      let cell = [];
      const flushCell = () => {
        const mml = parseTokenSlice(cell);
        rows[rows.length - 1].push(`<mtd>${mml}</mtd>`);
        cell = [];
      };
      while (pos < tokens.length) {
        const tk = peek();
        if (tk.t === "cmd" && tk.v === stopCmd) {
          next();
          readBracedTokens();
          break;
        }
        if (tk.t === "cmd" && tk.v === "\\") {
          next();
          flushCell();
          rows.push([]);
          continue;
        }
        if (tk.t === "sym" && tk.v === "&") {
          next();
          flushCell();
          continue;
        }
        cell.push(next());
      }
      if (cell.length > 0 || rows[rows.length - 1].length > 0) flushCell();
      const nonEmptyRows = rows.filter(r => r.length > 0);
      const colAlign = envName === "aligned" ? ' columnalign="right left"' : envName === "cases" ? ' columnalign="left"' : "";
      const tbl = `<mtable${colAlign}>${nonEmptyRows.map(r => `<mtr>${r.join("")}</mtr>`).join("")}</mtable>`;
      if (envName === "pmatrix") return `<mrow><mo stretchy="true">(</mo>${tbl}<mo stretchy="true">)</mo></mrow>`;
      if (envName === "bmatrix") return `<mrow><mo stretchy="true">[</mo>${tbl}<mo stretchy="true">]</mo></mrow>`;
      if (envName === "cases") return `<mrow><mo stretchy="true">{</mo>${tbl}</mrow>`;
      return tbl;
    }

    function parseTokenSlice(slice) {
      if (!slice.length) return "<mrow></mrow>";
      const savedTokens = tokens.slice();
      const savedPos = pos;
      tokens.length = 0;
      tokens.push(...slice);
      pos = 0;
      const res = parseSeq(() => false);
      tokens.length = 0;
      tokens.push(...savedTokens);
      pos = savedPos;
      return res;
    }

    function parseAtomOnly() {
      const tk = peek();
      if (!tk) return "<mrow></mrow>";
      if (tk.t === "sym" && tk.v === "{") {
        return parseGroupOrSingle();
      }
      next();
      if (tk.t === "num") return `<mn>${escXml(tk.v)}</mn>`;
      if (tk.t === "id") return `<mi>${escXml(tk.v)}</mi>`;
      if (tk.t === "op") return `<mo>${escXml(tk.v)}</mo>`;
      if (tk.t === "sym") return `<mo>${escXml(tk.v)}</mo>`;
      if (tk.t === "cmd") {
        const c = tk.v;
        if (c === "frac" || c === "dfrac" || c === "tfrac") {
          const num = parseGroupOrSingle();
          const den = parseGroupOrSingle();
          return `<mfrac>${num}${den}</mfrac>`;
        }
        if (c === "binom") {
          const n = parseGroupOrSingle();
          const k = parseGroupOrSingle();
          return `<mrow><mo stretchy="true">(</mo><mfrac linethickness="0">${n}${k}</mfrac><mo stretchy="true">)</mo></mrow>`;
        }
        if (c === "sqrt") {
          if (peek()?.t === "sym" && peek().v === "[") {
            next();
            const deg = parseSeq((x) => x.t === "sym" && x.v === "]");
            if (peek()?.t === "sym" && peek().v === "]") next();
            const body = parseGroupOrSingle();
            return `<mroot>${body}${deg}</mroot>`;
          }
          return `<msqrt>${parseGroupOrSingle()}</msqrt>`;
        }
        if (c === "fbox") {
          readBracedTokens();
          return `<mtext class="fw-mml-gap">&#160;&#160;&#160;</mtext>`;
        }
        if (c === "phantom") {
          readBracedTokens();
          return `<mspace width="1em"/>`;
        }
        if (c === "text" || c === "mathrm" || c === "operatorname") {
          const tks = readBracedTokens();
          return `<mtext>${escXml(tokensToText(tks)).replace(/^ +| +$/g, (sp) => "&#160;".repeat(sp.length))}</mtext>`;
        }
        if (c === "mathbb") {
          const tks = readBracedTokens();
          const ch = (tks[0]?.v || "R");
          return `<mi mathvariant="double-struck">${escXml(BB_MAP[ch] || ch)}</mi>`;
        }
        if (c === "vec") return `<mover accent="true">${parseGroupOrSingle()}<mo>→</mo></mover>`;
        if (c === "overline" || c === "bar") return `<mover accent="true">${parseGroupOrSingle()}<mo>¯</mo></mover>`;
        if (c === "hat") return `<mover accent="true">${parseGroupOrSingle()}<mo>^</mo></mover>`;
        if (c === "quad") return `<mspace width="1em"/>`;
        if (c === "qquad") return `<mspace width="2em"/>`;
        if (c === "," || c === ";") return `<mspace width="0.2em"/>`;
        if (c === "begin") {
          const envName = tokensToText(readBracedTokens()).replace(/\s+/g, "");
          return parseMatrixRows(envName);
        }
        if (c === "left") {
          const openTk = next();
          const openSym = openTk ? (openTk.v === "." ? "" : openTk.v === "{" ? "{" : openTk.v) : "(";
          const inner = parseSeq((x) => x.t === "cmd" && x.v === "right");
          let closeSym = ")";
          if (peek()?.t === "cmd" && peek().v === "right") {
            next();
            const closeTk = next();
            closeSym = closeTk ? (closeTk.v === "." ? "" : closeTk.v === "}" ? "}" : closeTk.v) : "";
          }
          return `<mrow>${openSym ? `<mo stretchy="true">${escXml(openSym)}</mo>` : ""}${inner}${closeSym ? `<mo stretchy="true">${escXml(closeSym)}</mo>` : ""}</mrow>`;
        }
        if (BIG_OPS[c]) return `<mo largeop="true">${BIG_OPS[c]}</mo>`;
        if (TEXT_OPS.has(c)) return `<mi mathvariant="normal">${c}</mi>`;
        if (SYMBOLS[c]) return `<mo>${SYMBOLS[c]}</mo>`;
        if ("{}%$&#_".includes(c)) return `<mo>${escXml(c)}</mo>`;
        return `<mi>${escXml(c)}</mi>`;
      }
      return "<mrow></mrow>";
    }

    function parseWithScripts() {
      const base = parseAtomOnly();
      let sub = null, sup = null;
      while (peek()?.t === "sym" && (peek().v === "_" || peek().v === "^")) {
        const s = next().v;
        const arg = parseGroupOrSingle();
        if (s === "_") sub = arg;
        else sup = arg;
      }
      if (sub && sup) return `<msubsup>${base}${sub}${sup}</msubsup>`;
      if (sub) return `<msub>${base}${sub}</msub>`;
      if (sup) return `<msup>${base}${sup}</msup>`;
      return base;
    }

    function parseSeq(stopPred) {
      const items = [];
      while (pos < tokens.length) {
        const tk = peek();
        if (stopPred(tk)) break;
        if (tk.t === "cmd" && tk.v === "end") break;
        items.push(parseWithScripts());
      }
      return items.length === 1 ? items[0] : `<mrow>${items.join("")}</mrow>`;
    }

    const body = parseSeq(() => false);
    const disp = display ? ' display="block"' : "";
    return `<math xmlns="http://www.w3.org/1998/Math/MathML"${disp}>${body}</math>`;
  }

  function mixedTextToHtmlAndMathML(text, mode) {
    const parts = [];
    let rest = String(text ?? "");
    const re = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\$([^$]+?)\$/;
    let m;
    while ((m = re.exec(rest))) {
      parts.push(escXml(rest.slice(0, m.index)).replace(/\n/g, "<br>"));
      const tex = m[1] || m[2] || m[3] || m[4];
      const disp = Boolean(m[2] || m[3]);
      parts.push(texToMathML(tex, mode, { display: disp }));
      rest = rest.slice(m.index + m[0].length);
    }
    parts.push(escXml(rest).replace(/\n/g, "<br>"));
    return parts.join("");
  }

  /* ========================================================================
     3. LGS-Löser (exakt rational mit BigInt)
     ======================================================================== */
  function gcdBig(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b !== 0n) { const t = a % b; a = b; b = t; }
    return a === 0n ? 1n : a;
  }

  function makeRat(n, d = 1n) {
    if (d === 0n) throw new Error("Division durch 0");
    if (d < 0n) { n = -n; d = -d; }
    const g = gcdBig(n, d);
    return { n: n / g, d: d / g };
  }

  function parseRatStrict(raw) {
    const s = String(raw ?? "").trim().replace(/\u2212/g, "-").replace(/\s+/g, "");
    if (!s) return makeRat(0n, 1n);
    if (/^[+-]?\d+\/\d+$/.test(s)) {
      const [a, b] = s.split("/");
      return makeRat(BigInt(a), BigInt(b));
    }
    const norm = s.replace(",", ".");
    if (/^[+-]?\d+(?:\.\d+)?$/.test(norm)) {
      const neg = norm.startsWith("-");
      const unsigned = norm.replace(/^[+-]/, "");
      const [intPart, decPart = ""] = unsigned.split(".");
      const scale = 10n ** BigInt(decPart.length);
      const val = BigInt(intPart + decPart);
      return makeRat(neg ? -val : val, scale);
    }
    return null;
  }

  const ratSub = (a, b) => makeRat(a.n * b.d - b.n * a.d, a.d * b.d);
  const ratMul = (a, b) => makeRat(a.n * b.n, a.d * b.d);
  const ratDiv = (a, b) => makeRat(a.n * b.d, a.d * b.n);

  function formatRatTex(r) {
    if (r.d === 1n) return r.n.toString();
    if (r.n < 0n) return `-\\frac{${(-r.n).toString()}}{${r.d.toString()}}`;
    return `\\frac{${r.n.toString()}}{${r.d.toString()}}`;
  }

  function solveLinearSystemRational(rows, vars) {
    const m = rows.length;
    const n = vars.length;
    const mat = [];
    for (let i = 0; i < m; i++) {
      const r = [];
      for (let j = 0; j < n + 1; j++) {
        const val = parseRatStrict(rows[i][j]);
        if (!val) return { ok: false, error: `Ungültige Zahl in Zeile ${i + 1}, Spalte ${j + 1}` };
        r.push(val);
      }
      mat.push(r);
    }

    // Eingabe-LGS als LaTeX formatieren
    const eqLines = mat.map((r) => {
      let lhs = "";
      for (let j = 0; j < n; j++) {
        const c = r[j];
        if (c.n === 0n) continue;
        const absC = makeRat(c.n < 0n ? -c.n : c.n, c.d);
        const sign = c.n < 0n ? (lhs ? " - " : "-") : (lhs ? " + " : "");
        const coefStr = (absC.n === 1n && absC.d === 1n) ? "" : formatRatTex(absC);
        lhs += `${sign}${coefStr}${vars[j]}`;
      }
      if (!lhs) lhs = "0";
      return `${lhs} &= ${formatRatTex(r[n])}`;
    });
    const texSystem = `\\left\\{\\begin{aligned}\n  ${eqLines.join(" \\\\\n  ")}\n\\end{aligned}\\right.`;

    // Gauß-Jordan auf erweiterter Koeffizientenmatrix
    let lead = 0;
    const pivots = [];
    for (let r = 0; r < m && lead < n; r++) {
      let i = r;
      while (i < m && mat[i][lead].n === 0n) i++;
      if (i === m) { lead++; r--; continue; }
      [mat[i], mat[r]] = [mat[r], mat[i]];
      const piv = mat[r][lead];
      for (let j = lead; j <= n; j++) mat[r][j] = ratDiv(mat[r][j], piv);
      for (let k = 0; k < m; k++) {
        if (k === r || mat[k][lead].n === 0n) continue;
        const factor = mat[k][lead];
        for (let j = lead; j <= n; j++) {
          mat[k][j] = ratSub(mat[k][j], ratMul(factor, mat[r][j]));
        }
      }
      pivots.push(lead);
      lead++;
    }

    let inconsistent = false;
    for (let r = 0; r < m; r++) {
      const allZero = mat[r].slice(0, n).every(c => c.n === 0n);
      if (allZero && mat[r][n].n !== 0n) inconsistent = true;
    }

    if (inconsistent) {
      return {
        ok: true,
        status: "inconsistent",
        texSystem,
        texSolution: "\\mathbb{L} = \\emptyset \\quad (\\text{Widerspruch})",
        solution: null
      };
    }
    if (pivots.length < n) {
      return {
        ok: true,
        status: "infinite",
        texSystem,
        texSolution: "\\mathbb{L}\\text{ hat unendlich viele Lösungen (unterbestimmt)}",
        solution: null
      };
    }

    const sol = [];
    for (let j = 0; j < n; j++) sol.push(mat[j][n]);
    const tupleTex = `\\left(${sol.map(formatRatTex).join(" \\mid ")}\\right)`;
    const assignTex = vars.map((v, idx) => `${v} = ${formatRatTex(sol[idx])}`).join(",\\; ");
    return {
      ok: true,
      status: "unique",
      solution: sol,
      texSystem,
      texSolution: `\\mathbb{L} = \\left\\{${tupleTex}\\right\\} \\quad (${assignTex})`
    };
  }

  /* ========================================================================
     4. Wertetabellen-Rechner + Office-festes SVG + LaTeX tabular
     ======================================================================== */
  function buildValueTable(wt, mode) {
    const xMin = parseNumberDE(wt.xMin);
    const xMax = parseNumberDE(wt.xMax);
    const step = parseNumberDE(wt.step);
    const warnings = [];
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || !(step > 0) || xMax < xMin) {
      return { ok: false, error: "Ungültiger x-Bereich oder Schrittweite ≤ 0." };
    }

    const cols = [];
    for (let x = xMin; x <= xMax + step * 1e-6 && cols.length < 18; x += step) {
      cols.push(Math.abs(x) < 1e-12 ? 0 : Number(x.toFixed(6)));
    }
    if (cols.length === 18 && xMin + 18 * step <= xMax + step * 1e-6) {
      warnings.push("Auf maximal 18 Spalten begrenzt.");
    }

    const fns = [];
    const c1 = compileMathExpr(wt.expr1);
    if (!c1.ok) return { ok: false, error: `f(x): ${c1.error}` };
    fns.push({ name: wt.name1 || "f(x)", fn: c1.fn });

    if (String(wt.expr2 || "").trim()) {
      const c2 = compileMathExpr(wt.expr2);
      if (!c2.ok) return { ok: false, error: `g(x): ${c2.error}` };
      fns.push({ name: wt.name2 || "g(x)", fn: c2.fn });
    }

    const dec = Math.max(0, Math.min(4, Number(wt.decimals ?? 2)));
    const hideMode = mode === "aufgabe" ? (wt.taskHide || "values") : "none";

    const rows = fns.map((f, rIdx) => {
      const cells = cols.map((xv, cIdx) => {
        const yv = f.fn(xv);
        const txt = Number.isFinite(yv) ? formatNumberDE(yv, dec) : "n. d.";
        const hidden = (hideMode === "values") || (hideMode === "alternate" && (cIdx + rIdx) % 2 === 1);
        return { text: txt, hidden };
      });
      return { name: f.name, cells };
    });

    // LaTeX-Tabular
    const colSpec = wt.borders ? ("|c|" + cols.map(() => "c|").join("")) : ("l" + cols.map(() => "c").join(""));
    const xLine = "$x$ & " + cols.map(v => `$${formatNumberDE(v, 3)}$`).join(" & ") + " \\\\";
    const rowLines = rows.map(r =>
      `$${r.name}$ & ` + r.cells.map(c => c.hidden ? "\\phantom{0,00}" : `$${c.text}$`).join(" & ") + " \\\\"
    );
    const tex = wt.borders
      ? `\\begin{tabular}{${colSpec}}\n  \\hline\n  ${xLine}\n  \\hline\n  ${rowLines.join("\n  \\hline\n  ")}\n  \\hline\n\\end{tabular}`
      : `\\begin{tabular}{${colSpec}}\n  \\toprule\n  ${xLine}\n  \\midrule\n  ${rowLines.join("\n  ")}\n  \\bottomrule\n\\end{tabular}`;

    // Office-festes SVG (mm-Maße)
    const labelW = 20;
    const cellW = Math.max(11, Math.min(18, Math.floor(135 / Math.max(1, cols.length))));
    const rowH = 8;
    const wMm = labelW + cols.length * cellW;
    const hMm = (1 + rows.length) * rowH;

    const svgTextAt = (x, y, s, bold = false) =>
      `<text x="${x.toFixed(2)}" y="${(y + 1.05).toFixed(2)}" font-family="Arial, Helvetica, sans-serif" font-size="3.0" font-weight="${bold ? 700 : 400}" text-anchor="middle" fill="#1b1c1e">${escXml(s)}</text>`;

    let inner = `<rect x="0" y="0" width="${wMm}" height="${rowH}" fill="#f1f2f4"/>`;
    inner += `<rect x="0" y="0" width="${wMm}" height="${hMm}" fill="none" stroke="#1b1c1e" stroke-width="0.4"/>`;
    for (let r = 1; r <= rows.length; r++) {
      inner += `<line x1="0" y1="${r * rowH}" x2="${wMm}" y2="${r * rowH}" stroke="#1b1c1e" stroke-width="0.32"/>`;
    }
    inner += `<line x1="${labelW}" y1="0" x2="${labelW}" y2="${hMm}" stroke="#1b1c1e" stroke-width="0.36"/>`;
    for (let c = 1; c < cols.length; c++) {
      const gx = labelW + c * cellW;
      inner += `<line x1="${gx}" y1="0" x2="${gx}" y2="${hMm}" stroke="#6b7078" stroke-width="0.24"/>`;
    }
    inner += svgTextAt(labelW / 2, rowH / 2, "x", true);
    cols.forEach((xv, c) => {
      inner += svgTextAt(labelW + (c + 0.5) * cellW, rowH / 2, formatNumberDE(xv, 3), true);
    });
    rows.forEach((row, r) => {
      const cy = (r + 1.5) * rowH;
      inner += svgTextAt(labelW / 2, cy, row.name, true);
      row.cells.forEach((cell, c) => {
        if (!cell.hidden) inner += svgTextAt(labelW + (c + 0.5) * cellW, cy, cell.text, false);
      });
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wMm}mm" height="${hMm}mm" viewBox="0 0 ${wMm} ${hMm}" preserveAspectRatio="xMidYMid meet"><title>Wertetabelle</title>${inner}</svg>`;
    return { ok: true, cols, rows, tex, svg, wMm, hMm, warnings };
  }

  /* ========================================================================
     5. Aufgabenblatt (.tex) & Material-Werkstatt-Export
     ======================================================================== */
  function buildWorksheetTex(ws, mode) {
    const tasksTex = ws.tasks.map((t, idx) => {
      const pts = t.pts ? ` \\hfill (${t.pts}\\,P.)` : "";
      const body = texToLatexOutput(t.text, mode);
      const solBlock = t.sol
        ? `\n\\ifloesung\n\\begin{quote}\\small\\textbf{Lösung: } ${texToLatexOutput(t.sol, "loesung")}\\end{quote}\n\\fi`
        : "";
      return `\\textbf{Aufgabe ${idx + 1}}${pts}\\\\[2pt]\n${body}${solBlock}`;
    }).join("\n\n\\medskip\n\n");

    return `\\documentclass[a4paper,11pt]{scrartcl}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[ngerman]{babel}
\\usepackage{amsmath,amssymb,booktabs,enumitem}
\\usepackage[margin=2cm]{geometry}

\\newif\\ifloesung
${mode === "loesung" ? "\\loesungtrue" : "\\loesungfalse"} % Für die Lösungsfassung auf \\loesungtrue ändern

\\begin{document}
\\thispagestyle{empty}
\\noindent\\textsc{${ws.sub || "Mathematik"}} \\hfill \\textsc{${ws.meta || ""}}\\\\[4pt]
{\\Large\\bfseries ${ws.title || "Arbeitsblatt"}}\\par
\\noindent\\rule{\\linewidth}{0.8pt}\\\\[4pt]
{\\small\\textit{Hilfsmittel: ${ws.tools || "—"}}}\\par
\\bigskip

${tasksTex}

\\end{document}
`;
  }

  function cleanGapSyntaxForKaTeX(raw, mode = "aufgabe") {
    return String(raw || "").replace(/\[\[([^\]]+)\]\]/g, (_, inner) =>
      mode === "loesung" ? inner : `\\fbox{\\phantom{${inner}}}`
    );
  }

  function buildMaterialWerkstattDoc(ws, mode = "aufgabe") {
    return {
      typ: "arbeitsblatt",
      tag: mode === "loesung" ? "Lösungsblatt" : "Arbeitsblatt",
      kopf: {
        schule: "",
        sub: ws.sub || "Mathematik",
        kicker: "Mathematik",
        titel: ws.title || "Arbeitsblatt",
        meta: ws.meta || ""
      },
      felder: [{ lbl: "Name", br: 2 }, { lbl: "Datum", br: 1 }],
      hilfsmittel: ws.tools || "ohne Hilfsmittel",
      seiten: [{
        bloecke: ws.tasks.map((t) => {
          const teile = [{
            lbl: "",
            text: cleanGapSyntaxForKaTeX(t.text, mode),
            pts: parseNumberDE(t.pts) || null
          }];
          if (mode === "loesung" && String(t.sol || "").trim()) {
            teile.push({
              lbl: "Lösung:",
              text: cleanGapSyntaxForKaTeX(t.sol, "loesung"),
              pts: null
            });
          }
          return {
            titel: "",
            punkte: parseNumberDE(t.pts) || null,
            teile
          };
        })
      }]
    };
  }

  /* ========================================================================
     6. Vorlagen & Initialzustand
     ======================================================================== */
  const PRESETS = {
    formel: {
      pq: {
        label: "pq-Formel",
        data: {
          tex: "x_{1,2} = -\\frac{p}{2} \\pm \\sqrt{\\left(\\frac{p}{2}\\right)^2 - [[q]]}",
          note: "Quadratische Gleichung x² + px + q = 0 in Normalform lösen."
        }
      },
      bruch: {
        label: "Bruchgleichung",
        data: {
          tex: "\\frac{3}{x - 2} + \\frac{1}{2} = \\frac{[[5]]}{x - 2} \\quad (x \\neq 2)",
          note: "Mit dem Hauptnenner 2(x − 2) multiplizieren."
        }
      },
      integral: {
        label: "Bestimmtes Integral",
        data: {
          tex: "\\int_{0}^{2} \\left(x^2 - 1\\right)\\,dx = \\left[\\frac{1}{3}x^3 - x\\right]_{0}^{2} = [[\\frac{2}{3}]]",
          note: "Hauptsatz der Differenzial- und Integralrechnung."
        }
      },
      binom: {
        label: "Bernoulli-Formel",
        data: {
          tex: "P(X = k) = \\binom{n}{k} \\cdot p^{k} \\cdot (1 - p)^{[[n-k]]}",
          note: "Binomialverteilung mit n Versuchen und Trefferwahrscheinlichkeit p."
        }
      },
      scheitel: {
        label: "Scheitelpunktform",
        data: {
          tex: "f(x) = a \\cdot (x - d)^2 + [[e]]",
          note: "Scheitelpunkt S(d | e) ablesen."
        }
      },
      diffquot: {
        label: "Differenzenquotient",
        data: {
          tex: "m_s = \\frac{f(x_2) - f(x_1)}{[[x_2 - x_1]]}",
          note: "Mittlere Änderungsrate im Intervall [x₁; x₂]."
        }
      }
    },
    lgs: {
      lgs2: {
        label: "2×2 System",
        data: {
          size: 2,
          vars: ["x", "y"],
          rows: [["2", "3", "13"], ["1", "-2", "-4"]]
        }
      },
      lgs3: {
        label: "3×3 System",
        data: {
          size: 3,
          vars: ["x", "y", "z"],
          rows: [["1", "2", "-1", "2"], ["2", "-1", "3", "9"], ["-1", "1", "2", "7"]]
        }
      },
      unloesbar: {
        label: "Widerspruch",
        data: {
          size: 2,
          vars: ["x", "y"],
          rows: [["1", "2", "5"], ["2", "4", "7"]]
        }
      }
    },
    wtable: {
      parabel: {
        label: "Parabel f(x) = 0,5x² − 2",
        data: {
          expr1: "0,5x^2 - 2", name1: "f(x)",
          expr2: "", name2: "g(x)",
          xMin: "-3", xMax: "3", step: "1", decimals: 1,
          taskHide: "values", borders: true
        }
      },
      vergleich: {
        label: "Gerade & Parabel",
        data: {
          expr1: "x^2", name1: "f(x)",
          expr2: "2x + 3", name2: "g(x)",
          xMin: "-2", xMax: "4", step: "1", decimals: 1,
          taskHide: "alternate", borders: true
        }
      },
      exp: {
        label: "Exponentialfunktion",
        data: {
          expr1: "2 * 1,5^x", name1: "f(x)",
          expr2: "", name2: "g(x)",
          xMin: "0", xMax: "5", step: "1", decimals: 2,
          taskHide: "values", borders: true
        }
      }
    },
    blatt: {
      sek1: {
        label: "Sek I: Gleichungen",
        data: {
          title: "Übungsblatt: Bruchgleichungen & Terme",
          sub: "Mathematik · Klasse 9",
          meta: "15 Minuten",
          tools: "ohne Taschenrechner",
          tasks: [
            { text: "Löse die Bruchgleichung \\(\\frac{4}{x + 1} = \\frac{2}{x - 1}\\) über \\(\\mathbb{R} \\setminus \\{-1; 1\\}\\).", sol: "\\(4(x - 1) = 2(x + 1) \\Rightarrow x = 3\\)", pts: "4" },
            { text: "Berechne mit der binomischen Formel: \\((2x - 3)^2 = [[4x^2 - 12x + 9]]\\).", sol: "\\(4x^2 - 12x + 9\\)", pts: "3" }
          ]
        }
      },
      sek2: {
        label: "Sek II: Analysis",
        data: {
          title: "Kurzkontrolle: Integralrechnung",
          sub: "Mathematik · Jahrgang Q1",
          meta: "20 Minuten",
          tools: "WTR, Formelsammlung",
          tasks: [
            { text: "Bestimme die Fläche unter \\(f(x) = -x^2 + 4\\) über \\([-2; 2]\\): \\(\\int_{-2}^{2} (-x^2 + 4)\\,dx\\).", sol: "\\(\\left[-\\frac{1}{3}x^3 + 4x\\right]_{-2}^{2} = \\frac{32}{3} \\approx 10{,}67\\)", pts: "5" }
          ]
        }
      },
      stochastik: {
        label: "Stochastik: Binomial & Baum",
        data: {
          title: "Übungsblatt: Bernoulli-Ketten",
          sub: "Mathematik · Sek II",
          meta: "20 Minuten",
          tools: "WTR",
          tasks: [
            { text: "Ein Würfel wird 10-mal geworfen. Berechne \\(P(X = 2) = \\binom{10}{2} \\cdot \\left(\\frac{1}{6}\\right)^2 \\cdot \\left([[\\frac{5}{6}]]\\right)^8\\).", sol: "\\(P(X = 2) \\approx 0{,}2907\\)", pts: "4" }
          ]
        }
      }
    }
  };

  const SNIPPETS = [
    { label: "Bruch \\frac", ins: "\\frac{□}{□}" },
    { label: "Wurzel \\sqrt", ins: "\\sqrt{□}" },
    { label: "Potenz ^{}", ins: "^{□}" },
    { label: "Index _{}", ins: "_{□}" },
    { label: "Integral", ins: "\\int_{a}^{b} □\\,dx" },
    { label: "Summe", ins: "\\sum_{i=1}^{n} □" },
    { label: "Limes", ins: "\\lim_{x \\to \\infty} " },
    { label: "Binom", ins: "\\binom{n}{k}" },
    { label: "Lücke [[…]]", ins: "[[…]]" },
    { label: "±", ins: "\\pm " },
    { label: "≤", ins: "\\le " },
    { label: "∈ ℝ", ins: "\\in \\mathbb{R}" },
    { label: "⇒", ins: "\\Rightarrow " }
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function createInitialState() {
    const s = {
      tab: "formel",
      mode: "aufgabe",
      formel: clone(PRESETS.formel.pq.data),
      lgs: clone(PRESETS.lgs.lgs2.data),
      wtable: clone(PRESETS.wtable.parabel.data),
      blatt: clone(PRESETS.blatt.sek1.data)
    };
    let loadedFromHash = false;
    if (typeof location !== "undefined" && location.hash && location.hash.startsWith("#s=") && location.hash.length <= 120000) {
      try {
        const json = decodeURIComponent(escape(atob(location.hash.slice(3))));
        const parsed = JSON.parse(json);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          if (["formel", "lgs", "wtable", "blatt"].includes(parsed.tab)) s.tab = parsed.tab;
          if (parsed.mode === "aufgabe" || parsed.mode === "loesung") s.mode = parsed.mode;
          if (parsed.formel && typeof parsed.formel === "object" && !Array.isArray(parsed.formel)) Object.assign(s.formel, parsed.formel);
          if (parsed.lgs && typeof parsed.lgs === "object" && Array.isArray(parsed.lgs.rows)) Object.assign(s.lgs, parsed.lgs);
          if (parsed.wtable && typeof parsed.wtable === "object" && !Array.isArray(parsed.wtable)) Object.assign(s.wtable, parsed.wtable);
          if (parsed.blatt && typeof parsed.blatt === "object" && Array.isArray(parsed.blatt.tasks)) Object.assign(s.blatt, parsed.blatt);
          loadedFromHash = true;
        }
      } catch { /* Hash ignorieren */ }
    }
    if (!loadedFromHash && typeof location !== "undefined") {
      const qTab = new URLSearchParams(location.search).get("tab");
      if (qTab && ["formel", "lgs", "wtable", "blatt"].includes(qTab)) {
        s.tab = qTab;
      }
    }
    return s;
  }

  /* ========================================================================
     7. Rendering aller 4 Werkzeuge
     ======================================================================== */
  function renderView(state, overrideMode = null) {
    const mode = overrideMode || state.mode;
    if (state.tab === "formel") {
      const f = state.formel;
      const mml = texToMathML(f.tex, mode, { display: true });
      const texOut = texToLatexOutput(f.tex, mode);
      const html = `<div class="fw-paper-inner"><div class="fw-math-stage">${mml}${mode === "loesung" && f.note ? `<div class="fw-sol-note">${escXml(f.note)}</div>` : ""}</div></div>`;
      return { html, tex: `\\[ ${texOut} \\]`, wordClip: mml, svg: null, dims: "Formelsatz · MathML & LaTeX", warnings: [] };
    }

    if (state.tab === "lgs") {
      const g = state.lgs;
      const res = solveLinearSystemRational(g.rows, g.vars);
      if (!res.ok) {
        return {
          html: `<div class="fw-paper-inner"><div class="fw-math-stage"><p>${escXml(res.error)}</p></div></div>`,
          tex: "% Eingabe prüfen", wordClip: "", svg: null, dims: "LGS · Eingabe prüfen", warnings: [res.error]
        };
      }
      const sysMml = texToMathML(res.texSystem, "loesung", { display: true });
      const solMml = texToMathML(res.texSolution, "loesung", { display: true });
      const html = `<div class="fw-paper-inner"><div class="fw-math-stage">${sysMml}${mode === "loesung" ? `<div class="fw-sol-note">${solMml}</div>` : ""}</div></div>`;
      const tex = mode === "loesung"
        ? `\\[\n${res.texSystem}\n\\]\n\\[\n${res.texSolution}\n\\]`
        : `\\[\n${res.texSystem}\n\\]`;
      const wordClip = mode === "loesung" ? `${sysMml}\n${solMml}` : sysMml;
      return { html, tex, wordClip, svg: null, dims: `${g.size}×${g.size}-LGS · Exakter Rational-Löser`, warnings: [] };
    }

    if (state.tab === "wtable") {
      const wt = buildValueTable(state.wtable, mode);
      if (!wt.ok) {
        return {
          html: `<div class="fw-paper-inner"><div class="fw-wtable-wrap"><p>${escXml(wt.error)}</p></div></div>`,
          tex: "% Eingabe prüfen", wordClip: "", svg: null, dims: "Wertetabelle · Eingabe prüfen", warnings: [wt.error]
        };
      }
      const ths = `<th>x</th>` + wt.cols.map(v => `<th>${escXml(formatNumberDE(v, 3))}</th>`).join("");
      const trs = wt.rows.map(r =>
        `<tr><th>${escXml(r.name)}</th>${r.cells.map(c => `<td>${c.hidden ? '<span class="fw-blank-box" style="min-width:1.8em;height:1em;"></span>' : escXml(c.text)}</td>`).join("")}</tr>`
      ).join("");
      const tableHtml = `<table class="fw-wtable"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
      const html = `<div class="fw-paper-inner"><div class="fw-wtable-wrap">${tableHtml}</div></div>`;
      return {
        html,
        tex: wt.tex,
        wordClip: `<table><thead><tr>${ths}</tr></thead><tbody>${wt.rows.map(r => `<tr><th>${escXml(r.name)}</th>${r.cells.map(c => `<td>${c.hidden ? "" : escXml(c.text)}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
        svg: wt.svg,
        dims: `${wt.wMm} × ${wt.hMm} mm · Wertetabelle (${wt.cols.length} Spalten)`,
        warnings: wt.warnings
      };
    }

    // Tab: blatt
    const ws = state.blatt;
    const tasksHtml = ws.tasks.map((t, idx) => `
      <div class="fw-task">
        <div class="fw-task-head">
          <span>Aufgabe ${idx + 1}</span>
          ${t.pts ? `<span class="fw-task-pts">${escXml(t.pts)} Punkte</span>` : ""}
        </div>
        <div>${mixedTextToHtmlAndMathML(t.text, mode)}</div>
        ${mode === "loesung" && t.sol ? `<div class="fw-task-sol"><strong>Lösung:</strong> ${mixedTextToHtmlAndMathML(t.sol, "loesung")}</div>` : ""}
      </div>
    `).join("");

    const html = `
      <div class="fw-paper-inner">
        <div class="fw-sheet">
          <div class="fw-sheet-head">
            <div class="fw-sheet-meta">${escXml(ws.sub || "Mathematik")}${ws.meta ? " · " + escXml(ws.meta) : ""}</div>
            <div class="fw-sheet-title">${escXml(ws.title || "Arbeitsblatt")}</div>
            <div class="fw-sheet-tools">Hilfsmittel: ${escXml(ws.tools || "—")}</div>
          </div>
          ${tasksHtml}
        </div>
      </div>`;
    const tex = buildWorksheetTex(ws, mode);
    return { html, tex, wordClip: html, svg: null, dims: `Aufgabenblatt · ${ws.tasks.length} Aufgabe${ws.tasks.length === 1 ? "" : "n"}`, warnings: [] };
  }

  /* ========================================================================
     8. UI-Mount
     ======================================================================== */
  function buildWtableToCoordState(wtable, mode = "aufgabe") {
    const cleanName = (n, fallback) => String(n || fallback).replace(/\(x\)$/i, "").trim() || fallback;
    const fns = [];
    if (String(wtable.expr1 || "").trim()) {
      fns.push({ name: cleanName(wtable.name1, "f"), expr: String(wtable.expr1).trim(), solutionOnly: false, style: "auto" });
    }
    if (String(wtable.expr2 || "").trim()) {
      fns.push({ name: cleanName(wtable.name2, "g"), expr: String(wtable.expr2).trim(), solutionOnly: false, style: "auto" });
    }
    if (!fns.length) fns.push({ name: "f", expr: "0,5x^2 - 2", solutionOnly: false, style: "auto" });
    return {
      tab: "coord",
      mode,
      coord: {
        xMin: String(wtable.xMin ?? "-5"),
        xMax: String(wtable.xMax ?? "5"),
        yMin: "-5",
        yMax: "5",
        scale: "10",
        grid: "karo",
        tickStep: "auto",
        piTicks: false,
        xLabel: "x",
        yLabel: "y",
        emptyGridInTask: false,
        pointsText: "",
        pointsSolutionOnly: true,
        functions: fns
      }
    };
  }

  function mountApp() {
    const root = document.getElementById("fw-app");
    if (!root) return;

    const state = createInitialState();
    const isPicker = typeof location !== "undefined" && new URLSearchParams(location.search).get("picker") === "1" && !!(typeof window !== "undefined" && window.opener);
    const activePresets = { formel: "pq", lgs: "lgs2", wtable: "parabel", blatt: "sek1" };
    const els = {
      tabs: [...root.querySelectorAll("[data-tab]")],
      modeBtns: [...root.querySelectorAll("[data-mode]")],
      panel: root.querySelector("#fw-panel"),
      paper: root.querySelector("#fw-paper"),
      dims: root.querySelector("#fw-dims"),
      modeNote: root.querySelector("#fw-mode-note"),
      texOut: root.querySelector("#fw-tex-out"),
      status: root.querySelector("#fw-status"),
      btnCopyTex: root.querySelector("#fw-copy-tex"),
      exportSelect: root.querySelector("#fw-export-select"),
      btnPrint: root.querySelector("#fw-print")
    };

    let lastView = null;
    let statusTimer = null;
    function setStatus(msg) {
      els.status.textContent = msg;
      clearTimeout(statusTimer);
      if (msg) statusTimer = setTimeout(() => { els.status.textContent = ""; }, 4500);
    }

    async function copyPlainOrRich(text, htmlFlavor = null) {
      if (htmlFlavor && navigator.clipboard?.write && typeof ClipboardItem !== "undefined" && window.isSecureContext) {
        try {
          await navigator.clipboard.write([new ClipboardItem({
            "text/html": new Blob([htmlFlavor], { type: "text/html" }),
            "text/plain": new Blob([text], { type: "text/plain" })
          })]);
          return true;
        } catch { /* Fallback auf Plaintext */ }
      }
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

    function downloadText(content, filename, mime = "text/plain;charset=utf-8") {
      const url = URL.createObjectURL(new Blob([content], { type: mime }));
      const a = document.createElement("a");
      a.href = url; a.download = filename;
      document.body.appendChild(a);
      a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function updateTopBar() {
      els.tabs.forEach(b => b.setAttribute("aria-selected", b.dataset.tab === state.tab ? "true" : "false"));
      els.modeBtns.forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === state.mode ? "true" : "false"));
      els.modeNote.textContent = state.mode === "aufgabe"
        ? "Ansicht: Aufgabenblatt (Lösungen/Lücken verborgen)"
        : "Ansicht: Lösungsblatt (vollständig für Erwartungshorizont)";
      if (els.btnCopyTex) {
        els.btnCopyTex.textContent = isPicker ? "An Material-Werkstatt übergeben" : "LaTeX kopieren";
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
      lastView = renderView(state);
      els.paper.innerHTML = lastView.html;
      els.texOut.textContent = lastView.tex;
      els.dims.textContent = lastView.dims;
      const warnBox = els.panel.querySelector("#fw-panel-warnings");
      if (warnBox) {
        if (lastView.warnings.length) { warnBox.hidden = false; warnBox.textContent = lastView.warnings.join(" · "); }
        else { warnBox.hidden = true; warnBox.textContent = ""; }
      }
    }

    function makePresetButtons(tabKey) {
      const entries = Object.entries(PRESETS[tabKey]);
      const cur = activePresets[tabKey] || "";
      return `
        <div class="gw-field">
          <label for="fw-preset-select" class="gw-label-mono">Vorlage</label>
          <select id="fw-preset-select" class="gw-select">
            <option value="">Vorlage wählen …</option>
            ${entries.map(([k, p]) =>
              `<option value="${k}" ${cur === k ? "selected" : ""}>${escXml(p.label)}</option>`
            ).join("")}
          </select>
        </div>`;
    }

    function buildPanelHtml() {
      const warnDiv = `<div id="fw-panel-warnings" class="gw-warn" hidden></div>`;
      if (state.tab === "formel") {
        const f = state.formel;
        return `
          <div class="gw-group">
            ${makePresetButtons("formel")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head">
              <span class="gw-label-mono">Formel &amp; Lösungsnotiz</span>
              <select id="fw-snip-select" class="gw-select fw-snip-select" aria-label="Baustein an Cursorposition einfügen">
                <option value="">+ Baustein …</option>
                ${SNIPPETS.map((s, idx) => `<option value="${idx}">${escXml(s.label)}</option>`).join("")}
              </select>
            </div>
            <div class="gw-fields">
              <div class="gw-field">
                <label for="f-tex">Ausdruck (Teile in [[…]] werden im Aufgabenblatt zur Lücke)</label>
                <textarea id="f-tex" class="gw-textarea" rows="4">${escXml(f.tex)}</textarea>
              </div>
              <div class="gw-field">
                <label for="f-note">Hinweis für Lösungsblatt (optional)</label>
                <input id="f-note" class="gw-input" value="${escXml(f.note)}">
              </div>
            </div>
            ${warnDiv}
          </div>`;
      }

      if (state.tab === "lgs") {
        const g = state.lgs;
        return `
          <div class="gw-group">
            ${makePresetButtons("lgs")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Größe</span></div>
            <div class="gw-field">
              <label for="l-size">Unbekannte &amp; Gleichungen</label>
              <select id="l-size" class="gw-select">
                <option value="2" ${g.size === 2 ? "selected" : ""}>2 Gleichungen (x, y)</option>
                <option value="3" ${g.size === 3 ? "selected" : ""}>3 Gleichungen (x, y, z)</option>
              </select>
            </div>
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Koeffizienten &amp; Rechte Seite</span></div>
            <div class="fw-lgs-grid">
              ${g.rows.map((row, r) => `
                <div class="fw-lgs-row" style="grid-template-columns: repeat(${g.size}, minmax(0, 1fr)) 1.1rem minmax(0, 1fr);">
                  ${g.vars.map((v, c) => `<input class="gw-input" data-lgs-r="${r}" data-lgs-c="${c}" aria-label="Zeile ${r + 1} ${v}" value="${escXml(row[c])}" title="${escXml(v)}">`).join("")}
                  <span class="fw-lgs-sep">=</span>
                  <input class="gw-input" data-lgs-r="${r}" data-lgs-c="${g.size}" aria-label="Zeile ${r + 1} rechte Seite" value="${escXml(row[g.size])}">
                </div>
              `).join("")}
            </div>
            <p class="gw-hint" style="margin-top:0.5rem;">Ganze Zahlen, Kommazahlen (1,5) oder Brüche (2/3) erlaubt.</p>
            ${warnDiv}
          </div>`;
      }

      if (state.tab === "wtable") {
        const wt = state.wtable;
        return `
          <div class="gw-group">
            ${makePresetButtons("wtable")}
          </div>
          <div class="gw-group">
            <div class="gw-group-head"><span class="gw-label-mono">Funktionen &amp; Bereich</span></div>
            <div class="gw-fields">
              <div class="gw-row-2">
                <div class="gw-field"><label for="w-n1">Name 1</label><input id="w-n1" class="gw-input" value="${escXml(wt.name1)}"></div>
                <div class="gw-field"><label for="w-e1">Term 1</label><input id="w-e1" class="gw-input" value="${escXml(wt.expr1)}"></div>
              </div>
              <div class="gw-row-2">
                <div class="gw-field"><label for="w-n2">Name 2</label><input id="w-n2" class="gw-input" value="${escXml(wt.name2)}"></div>
                <div class="gw-field"><label for="w-e2">Term 2 (opt.)</label><input id="w-e2" class="gw-input" value="${escXml(wt.expr2)}"></div>
              </div>
              <div class="gw-row-3">
                <div class="gw-field"><label for="w-xmin">x von</label><input id="w-xmin" class="gw-input" value="${escXml(wt.xMin)}"></div>
                <div class="gw-field"><label for="w-xmax">x bis</label><input id="w-xmax" class="gw-input" value="${escXml(wt.xMax)}"></div>
                <div class="gw-field"><label for="w-step">Schritt</label><input id="w-step" class="gw-input" value="${escXml(wt.step)}"></div>
              </div>
              <div class="gw-field">
                <label for="w-hide">Aufgabenblatt-Modus</label>
                <select id="w-hide" class="gw-select">
                  <option value="values" ${wt.taskHide === "values" ? "selected" : ""}>Alle y-Werte ausblenden</option>
                  <option value="alternate" ${wt.taskHide === "alternate" ? "selected" : ""}>Jeden zweiten Wert ausblenden</option>
                  <option value="none" ${wt.taskHide === "none" ? "selected" : ""}>Alle Werte zeigen</option>
                </select>
              </div>
              <label class="gw-check"><input id="w-borders" type="checkbox" ${wt.borders ? "checked" : ""}> Gitterlinien in LaTeX (sonst booktabs)</label>
            </div>
            ${warnDiv}
          </div>`;
      }

      // Tab: blatt
      const ws = state.blatt;
      return `
        <div class="gw-group">
          ${makePresetButtons("blatt")}
        </div>
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Kopfdaten</span></div>
          <div class="gw-fields">
            <div class="gw-field"><label for="b-title">Titel</label><input id="b-title" class="gw-input" value="${escXml(ws.title)}"></div>
            <div class="gw-row-2">
              <div class="gw-field"><label for="b-sub">Fach / Klasse</label><input id="b-sub" class="gw-input" value="${escXml(ws.sub)}"></div>
              <div class="gw-field"><label for="b-meta">Dauer / Datum</label><input id="b-meta" class="gw-input" value="${escXml(ws.meta)}"></div>
            </div>
            <div class="gw-field"><label for="b-tools">Hilfsmittel</label><input id="b-tools" class="gw-input" value="${escXml(ws.tools)}"></div>
          </div>
        </div>
        <div class="gw-group">
          <div class="gw-group-head">
            <span class="gw-label-mono">Aufgaben (LaTeX in \\( … \\))</span>
            <button type="button" id="b-add-task" class="gw-mini-btn" ${ws.tasks.length >= 6 ? "disabled" : ""}>+ Aufgabe</button>
          </div>
          <div class="gw-fn-list">
            ${ws.tasks.map((t, idx) => `
              <div class="fw-task-card" data-t-idx="${idx}">
                <div class="fw-task-card-top">
                  <span class="gw-label-mono">Aufgabe ${idx + 1}</span>
                  <input class="gw-input" data-t-field="pts" value="${escXml(t.pts)}" placeholder="P.">
                  <button type="button" class="gw-icon-btn" data-t-del="${idx}" aria-label="Aufgabe entfernen">×</button>
                </div>
                <textarea class="gw-textarea" rows="2" data-t-field="text" placeholder="Aufgabentext mit \\( ... \\)">${escXml(t.text)}</textarea>
                <input class="gw-input" data-t-field="sol" value="${escXml(t.sol)}" placeholder="Lösung (optional)">
              </div>
            `).join("")}
          </div>
          ${warnDiv}
        </div>`;
    }

    function bindPanelEvents() {
      const presetSel = els.panel.querySelector("#fw-preset-select");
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

      if (state.tab === "formel") {
        const ta = els.panel.querySelector("#f-tex");
        ta.addEventListener("input", () => { state.formel.tex = ta.value; updatePreview(); });
        els.panel.querySelector("#f-note").addEventListener("input", (e) => { state.formel.note = e.target.value; updatePreview(); });
        const snipSel = els.panel.querySelector("#fw-snip-select");
        if (snipSel) {
          snipSel.addEventListener("change", () => {
            if (snipSel.value === "") return;
            const ins = SNIPPETS[Number(snipSel.value)].ins;
            snipSel.value = "";
            const s = ta.selectionStart ?? ta.value.length;
            const e = ta.selectionEnd ?? ta.value.length;
            ta.value = ta.value.slice(0, s) + ins + ta.value.slice(e);
            state.formel.tex = ta.value;
            ta.focus();
            ta.selectionStart = ta.selectionEnd = s + ins.length;
            updatePreview();
          });
        }
      } else if (state.tab === "lgs") {
        const g = state.lgs;
        els.panel.querySelector("#l-size").addEventListener("change", (e) => {
          const ns = Number(e.target.value);
          g.size = ns;
          g.vars = ns === 3 ? ["x", "y", "z"] : ["x", "y"];
          while (g.rows.length < ns) g.rows.push(new Array(ns + 1).fill("0"));
          if (g.rows.length > ns) g.rows.length = ns;
          g.rows = g.rows.map((r) => {
            const nr = r.slice(0, ns + 1);
            while (nr.length < ns + 1) nr.splice(nr.length - 1, 0, "0");
            return nr;
          });
          renderPanel();
          updatePreview();
        });
        els.panel.querySelectorAll("[data-lgs-r]").forEach((inp) => {
          inp.addEventListener("input", () => {
            g.rows[Number(inp.dataset.lgsR)][Number(inp.dataset.lgsC)] = inp.value;
            updatePreview();
          });
        });
      } else if (state.tab === "wtable") {
        const wt = state.wtable;
        const bind = (id, key, isCheck = false) => {
          const el = els.panel.querySelector(`#${id}`);
          el.addEventListener(isCheck || el.tagName === "SELECT" ? "change" : "input", () => {
            wt[key] = isCheck ? el.checked : el.value;
            updatePreview();
          });
        };
        bind("w-n1", "name1"); bind("w-e1", "expr1");
        bind("w-n2", "name2"); bind("w-e2", "expr2");
        bind("w-xmin", "xMin"); bind("w-xmax", "xMax"); bind("w-step", "step");
        bind("w-hide", "taskHide"); bind("w-borders", "borders", true);
      } else if (state.tab === "blatt") {
        const ws = state.blatt;
        const bind = (id, key) => {
          els.panel.querySelector(`#${id}`).addEventListener("input", (e) => { ws[key] = e.target.value; updatePreview(); });
        };
        bind("b-title", "title"); bind("b-sub", "sub"); bind("b-meta", "meta"); bind("b-tools", "tools");
        els.panel.querySelector("#b-add-task").addEventListener("click", () => {
          if (ws.tasks.length < 6) {
            ws.tasks.push({ text: "Neue Aufgabe mit \\( x^2 \\).", sol: "", pts: "3" });
            renderPanel(); updatePreview();
          }
        });
        els.panel.querySelectorAll("[data-t-idx]").forEach((card) => {
          const idx = Number(card.dataset.tIdx);
          card.querySelectorAll("[data-t-field]").forEach((inp) => {
            inp.addEventListener("input", () => {
              ws.tasks[idx][inp.dataset.tField] = inp.value;
              updatePreview();
            });
          });
          card.querySelector("[data-t-del]").addEventListener("click", () => {
            if (ws.tasks.length > 1) {
              ws.tasks.splice(idx, 1);
              renderPanel(); updatePreview();
            }
          });
        });
      }
    }

    function renderPanel() {
      els.panel.innerHTML = buildPanelHtml();
      bindPanelEvents();
    }

    els.tabs.forEach((btn) => btn.addEventListener("click", () => {
      state.tab = btn.dataset.tab;
      updateTopBar(); renderPanel(); updatePreview();
    }));

    els.modeBtns.forEach((btn) => btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      updateTopBar(); updatePreview();
    }));

    const copyTexAction = async () => {
      if (!lastView) return;
      const ok = await copyPlainOrRich(lastView.tex);
      setStatus(ok ? "LaTeX-Code in Zwischenablage kopiert." : "Kopieren blockiert – Text oben direkt markieren.");
    };

    const copyWordAction = async () => {
      if (!lastView) return;
      const ok = await copyPlainOrRich(lastView.wordClip || lastView.tex, lastView.wordClip || null);
      setStatus(ok ? "Für Word/HTML kopiert (Strg+V fügt Formel/Tabelle ein)." : "Kopieren in diesem Browser blockiert.");
    };

    const dlTexAction = () => {
      if (!lastView) return;
      const body = state.tab === "blatt" ? lastView.tex : `\\documentclass[a4paper,11pt]{scrartcl}\n\\usepackage[utf8]{inputenc}\n\\usepackage[T1]{fontenc}\n\\usepackage[ngerman]{babel}\n\\usepackage{amsmath,amssymb,booktabs}\n\\begin{document}\n${lastView.tex}\n\\end{document}\n`;
      downloadText(body, `satz-${state.tab}-${state.mode}.tex`, "application/x-tex;charset=utf-8");
      setStatus("Eigenständige .tex-Datei heruntergeladen.");
    };

    const dlSvgAction = () => {
      if (!lastView?.svg) return;
      downloadText(lastView.svg, `wertetabelle-${state.mode}.svg`, "image/svg+xml;charset=utf-8");
      setStatus("Maßstabstreues Wertetabellen-SVG geladen.");
    };

    function buildWerkstattHandoffPacket() {
      if (state.tab === "blatt") {
        return { kind: "werkstatt-doc", payload: buildMaterialWerkstattDoc(state.blatt, state.mode) };
      }
      if (state.tab === "wtable") {
        const a = renderView(state, "aufgabe");
        const l = renderView(state, "loesung");
        return {
          kind: "svg-baustein",
          payload: { typ: "grafik-werkstatt", modus: state.mode, svg: state.mode === "loesung" ? l.svg : a.svg, aufgabe: a.svg, loesung: l.svg }
        };
      }
      const cleanTex = state.tab === "formel" ? texToLatexOutput(state.formel.tex, state.mode) : lastView.tex.replace(/^\\\[|\\\]$/g, "").trim();
      return { kind: "math-tex", payload: `\\( ${cleanTex} \\)` };
    }

    const copyWerkstattAction = async () => {
      const pkt = buildWerkstattHandoffPacket();
      if (pkt.kind === "werkstatt-doc") {
        downloadText(JSON.stringify(pkt.payload, null, 2), `${(state.blatt.title || "arbeitsblatt").replace(/[^\w\u00c0-\u024f -]/g, "").trim() || "arbeitsblatt"}.json`, "application/json;charset=utf-8");
        setStatus("Arbeitsblatt als Werkstatt-JSON geladen (in Material-Werkstatt über „Laden“ öffnen).");
        return;
      }
      if (pkt.kind === "svg-baustein") {
        const ok = await copyPlainOrRich(JSON.stringify(pkt.payload));
        setStatus(ok ? "Wertetabellen-Baustein kopiert – in Material-Werkstatt mit „+ Grafik“ einfügen." : "Kopieren blockiert – bitte „SVG laden“ nutzen.");
        return;
      }
      const ok = await copyPlainOrRich(pkt.payload);
      setStatus(ok ? "Als \\( … \\)-Ausdruck für die Material-Werkstatt kopiert." : "Kopieren blockiert.");
    };

    const handoffWerkstattAction = async () => {
      const pkt = buildWerkstattHandoffPacket();
      if (window.opener && !window.opener.closed) {
        try {
          const targetOrigin = (location.protocol === "http:" || location.protocol === "https:") ? location.origin : "*";
          window.opener.postMessage({ source: "gw-fw-handoff", kind: pkt.kind, payload: pkt.payload }, targetOrigin);
          setStatus("Direkt an das geöffnete Material-Werkstatt-Fenster übergeben.");
          return;
        } catch { /* Fallback unten */ }
      }
      if (location.protocol === "file:") {
        try {
          localStorage.setItem("material-werkstatt-eingang-v1", JSON.stringify({ ...pkt, ts: Date.now() }));
          window.open("../material-werkstatt/werkstatt.html#eingang", "material-werkstatt");
          setStatus("An die lokale Material-Werkstatt übergeben.");
          return;
        } catch { /* Fallback unten */ }
      }
      await copyWerkstattAction();
    };

    const handoffGraphAction = () => {
      const target = buildWtableToCoordState(state.wtable, state.mode);
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(target))));
      window.open(`grafik-werkstatt.html#s=${encoded}`, "_blank", "noopener");
      setStatus("Wertetabelle in der Grafik-Werkstatt als Funktionsgraph geöffnet.");
    };

    const shareAction = async () => {
      try {
        const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
        const url = `${location.origin === "null" ? location.href.split("#")[0] : location.origin + location.pathname}#s=${encoded}`;
        history.replaceState(null, "", `#s=${encoded}`);
        const ok = await copyPlainOrRich(url);
        setStatus(ok ? "Link mit diesem Stand kopiert. Wer ihn öffnet, sieht genau diesen Stand." : "Stand in der Adresszeile gespeichert; Adresse kopieren oder als Lesezeichen sichern.");
      } catch {
        setStatus("Link konnte nicht erzeugt werden.");
      }
    };

    if (els.btnCopyTex) {
      els.btnCopyTex.addEventListener("click", () => {
        if (isPicker) handoffWerkstattAction();
        else copyTexAction();
      });
    }

    if (els.exportSelect) {
      els.exportSelect.addEventListener("change", () => {
        const act = els.exportSelect.value;
        els.exportSelect.value = "";
        switch (act) {
          case "copy-word": copyWordAction(); break;
          case "dl-tex": dlTexAction(); break;
          case "dl-svg": dlSvgAction(); break;
          case "handoff-werkstatt": handoffWerkstattAction(); break;
          case "copy-werkstatt": copyWerkstattAction(); break;
          case "handoff-graph": handoffGraphAction(); break;
          case "share": shareAction(); break;
        }
      });
    }

    if (els.btnPrint) els.btnPrint.addEventListener("click", () => window.print());

    updateTopBar();
    renderPanel();
    updatePreview();
  }

  globalThis.__FW__ = {
    compileMathExpr,
    texToMathML,
    texToLatexOutput,
    solveLinearSystemRational,
    buildValueTable,
    buildWorksheetTex,
    buildMaterialWerkstattDoc,
    buildWtableToCoordState,
    PRESETS
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountApp);
    else mountApp();
  }
})();
