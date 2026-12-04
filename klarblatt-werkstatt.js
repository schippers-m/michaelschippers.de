/*! Klarblatt-Werkstatt — Nachteilsausgleich & barrierearmer Aufgabensatz (client-side, offline) */
(function () {
  "use strict";

  /* ========================================================================
     1. Hilfsfunktionen
     ======================================================================== */
  const stripXmlIllegal = (s) =>
    String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

  const escXml = (s) =>
    stripXmlIllegal(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const clampNum = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function parseNumberDE(v) {
    const s = String(v ?? "").trim().replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadText(text, filename, mime = "text/plain;charset=utf-8") {
    downloadBlob(new Blob([text], { type: mime }), filename);
  }

  async function copyPlainOrRich(plain, html) {
    if (navigator.clipboard && window.ClipboardItem && html) {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/plain": new Blob([plain], { type: "text/plain" }),
            "text/html": new Blob([html], { type: "text/html" })
          })
        ]);
        return true;
      } catch {
        /* Fallback auf reinen Text */
      }
    }
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(plain);
        return true;
      } catch {
        /* Fallback */
      }
    }
    return false;
  }

  /* ========================================================================
     2. LaTeX -> MathML & Word-Text Konverter (ohne externe Abhängigkeiten)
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
    infty: "∞", degree: "°", partial: "∂", forall: "∀", exists: "∃"
  };
  const TEXT_OPS = new Set(["sin", "cos", "tan", "ln", "log", "exp", "lim", "max", "min", "det", "gcd", "kgV", "ggT"]);
  const BIG_OPS = { int: "∫", sum: "∑", prod: "∏", lim: "lim" };
  const BB_MAP = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", L: "𝕃", E: "𝔼" };

  function preprocessGaps(tex, mode) {
    return String(tex ?? "").replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) =>
      mode === "aufgabe" ? "\\fbox{\\quad}" : inner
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

  function texToMathML(rawTex, mode = "loesung", { display = false, emphasizeSigns = false } = {}) {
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

    function parseMatrixRows(envName) {
      const rows = [[]];
      let cell = [];
      const flushCell = () => {
        rows[rows.length - 1].push(`<mtd>${parseTokenSlice(cell)}</mtd>`);
        cell = [];
      };
      while (pos < tokens.length) {
        const tk = peek();
        if (tk.t === "cmd" && tk.v === "end") {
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

    function renderOpMo(sym) {
      const isMathSign = emphasizeSigns && "+−×·÷=:<>≤≥≠".includes(sym);
      return isMathSign
        ? `<mo mathvariant="bold" lspace="0.28em" rspace="0.28em">${escXml(sym)}</mo>`
        : `<mo>${escXml(sym)}</mo>`;
    }

    function parseAtomOnly() {
      const tk = peek();
      if (!tk) return "<mrow></mrow>";
      if (tk.t === "sym" && tk.v === "{") return parseGroupOrSingle();
      next();
      if (tk.t === "num") return `<mn>${escXml(tk.v)}</mn>`;
      if (tk.t === "id") return `<mi>${escXml(tk.v)}</mi>`;
      if (tk.t === "op") return renderOpMo(tk.v);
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
            return `<mroot>${parseGroupOrSingle()}${deg}</mroot>`;
          }
          return `<msqrt>${parseGroupOrSingle()}</msqrt>`;
        }
        if (c === "fbox") {
          readBracedTokens();
          return `<mtext>&#160;[&#160;&#160;]&#160;</mtext>`;
        }
        if (c === "phantom") {
          readBracedTokens();
          return `<mspace width="1em"/>`;
        }
        if (c === "text" || c === "mathrm" || c === "operatorname") {
          return `<mtext>${escXml(tokensToText(readBracedTokens())).replace(/^ +| +$/g, (sp) => "&#160;".repeat(sp.length))}</mtext>`;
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
        if (SYMBOLS[c]) return renderOpMo(SYMBOLS[c]);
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

  /* Konvertiert LaTeX in lesbaren Text (für .docx-Absätze und Plaintext) */
  function texToReadableText(rawTex, mode = "loesung") {
    let s = preprocessGaps(rawTex, mode);
    s = s.replace(/\\fbox\{[^}]*\}/g, "[   ]");
    const wrapFracPart = part => {
      const t = part.trim();
      return /^(?:\d+(?:[.,]\d+)?|[a-zA-Z])$/.test(t) ? t : `(${t})`;
    };
    for (let i = 0; i < 6; i++) {
      const next = s.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => `(${wrapFracPart(num)}/${wrapFracPart(den)})`);
      if (next === s) break;
      s = next;
    }
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
    s = s.replace(/\\(?:text|mathrm|operatorname)\{([^{}]+)\}/g, "$1");
    s = s.replace(/\\mathbb\{([A-Z])\}/g, (_, c) => BB_MAP[c] || c);
    s = s.replace(/\\left\s*/g, "").replace(/\\right\s*/g, "");
    s = s.replace(/\\([a-zA-Z]+)/g, (_, cmd) => SYMBOLS[cmd] || cmd);
    s = s.replace(/\{([^{}]+)\}/g, "$1");
    s = s.replace(/-/g, "−");
    return s.replace(/\s+/g, " ").trim();
  }

  /* ========================================================================
     3. Evidenzbasierte Fassungen (Profile)
     ======================================================================== */
  const PROFILES = {
    basis: {
      id: "basis",
      label: "Basis (Universal)",
      shortDesc: "Klares Einspalten-Raster nach UDL (12 pt, Linkssatz, 5-mm-Karo).",
      fontPt: 12,
      lineHeight: 1.45,
      letterSpacingEm: 0,
      wordSpacingEm: 0,
      measureCh: 68,
      highContrast: false,
      noItalics: false,
      stepFrames: true,
      senseLines: false,
      checkBoxes: false,
      highlightOperators: true,
      highlightMathSigns: false,
      showGivenWanted: false,
      showVocabShelf: false,
      showWorkedExample: true,
      showEndMarker: false,
      foldLines: false,
      answerScaffold: false,
      karoMm: 5
    },
    adhs: {
      id: "adhs",
      label: "ADHS (Fokus & Etappen)",
      shortDesc: "Kleine Aufgabenboxen, Abhak-Kästchen ☐, Musterbeispiel und Falzlinien.",
      fontPt: 12.5,
      lineHeight: 1.5,
      letterSpacingEm: 0.01,
      wordSpacingEm: 0.03,
      measureCh: 60,
      highContrast: false,
      noItalics: false,
      stepFrames: true,
      senseLines: true,
      checkBoxes: true,
      highlightOperators: true,
      highlightMathSigns: false,
      showGivenWanted: true,
      showVocabShelf: false,
      showWorkedExample: true,
      showEndMarker: true,
      foldLines: true,
      answerScaffold: false,
      karoMm: 5
    },
    lrs: {
      id: "lrs",
      label: "LRS (Abstand & Entzerrung)",
      shortDesc: "14 pt serifenfrei, erhöhter Buchstaben-/Zeilenabstand, Sinnzeilen, keine Kursive.",
      fontPt: 14,
      lineHeight: 1.55,
      letterSpacingEm: 0.035,
      wordSpacingEm: 0.12,
      measureCh: 56,
      highContrast: false,
      noItalics: true,
      stepFrames: true,
      senseLines: true,
      checkBoxes: false,
      highlightOperators: true,
      highlightMathSigns: false,
      showGivenWanted: true,
      showVocabShelf: true,
      showWorkedExample: true,
      showEndMarker: false,
      foldLines: false,
      answerScaffold: true,
      karoMm: 5
    },
    ass: {
      id: "ass",
      label: "ASS (Eindeutigkeit & Raster)",
      shortDesc: "Streng gleichbleibende Struktur, Arbeitsablauf-Leiste, klares Aufgabenende.",
      fontPt: 13,
      lineHeight: 1.48,
      letterSpacingEm: 0.015,
      wordSpacingEm: 0.04,
      measureCh: 60,
      highContrast: false,
      noItalics: true,
      stepFrames: true,
      senseLines: true,
      checkBoxes: true,
      highlightOperators: true,
      highlightMathSigns: false,
      showGivenWanted: true,
      showVocabShelf: false,
      showWorkedExample: true,
      showEndMarker: true,
      foldLines: false,
      answerScaffold: true,
      karoMm: 5
    },
    daz: {
      id: "daz",
      label: "DaZ (Sprachsensibel)",
      shortDesc: "Nach Prediger & Leisen: Sinnzeilen, Wortgeländer für Relationen, Gegeben/Gesucht.",
      fontPt: 13,
      lineHeight: 1.5,
      letterSpacingEm: 0.015,
      wordSpacingEm: 0.04,
      measureCh: 58,
      highContrast: false,
      noItalics: false,
      stepFrames: true,
      senseLines: true,
      checkBoxes: false,
      highlightOperators: true,
      highlightMathSigns: false,
      showGivenWanted: true,
      showVocabShelf: true,
      showWorkedExample: true,
      showEndMarker: false,
      foldLines: false,
      answerScaffold: true,
      karoMm: 5
    },
    sehen: {
      id: "sehen",
      label: "Sehfreundlich (DIN 1450)",
      shortDesc: "17 pt Großdruck auf A4, maximaler Kontrast, vergrößerte Brüche/Zeichen, 7-mm-Karo.",
      fontPt: 17,
      lineHeight: 1.5,
      letterSpacingEm: 0.02,
      wordSpacingEm: 0.06,
      measureCh: 48,
      highContrast: true,
      noItalics: true,
      stepFrames: true,
      senseLines: true,
      checkBoxes: false,
      highlightOperators: true,
      highlightMathSigns: true,
      showGivenWanted: false,
      showVocabShelf: false,
      showWorkedExample: true,
      showEndMarker: true,
      foldLines: false,
      answerScaffold: false,
      karoMm: 7
    },
    dyskalkulie: {
      id: "dyskalkulie",
      label: "Dyskalkulie (Rechen-Stütze)",
      shortDesc: "Betonte Rechenzeichen, Muster-Leitweg, Schritt-Kästchen und 7-mm-Rechenkaro.",
      fontPt: 13.5,
      lineHeight: 1.55,
      letterSpacingEm: 0.02,
      wordSpacingEm: 0.06,
      measureCh: 58,
      highContrast: false,
      noItalics: true,
      stepFrames: true,
      senseLines: true,
      checkBoxes: true,
      highlightOperators: true,
      highlightMathSigns: true,
      showGivenWanted: true,
      showVocabShelf: false,
      showWorkedExample: true,
      showEndMarker: false,
      foldLines: false,
      answerScaffold: true,
      karoMm: 7
    }
  };

  /* ========================================================================
     4. Curated DaZ-/LRS-Wortgeländer & Operatoren-Katalog
     ======================================================================== */
  const OPERATORS = [
    "Berechne", "Bestimme", "Gib an", "Zeichne", "Konstruiere", "Begründe",
    "Erkläre", "Prüfe", "Überprüfe", "Löse", "Stelle auf", "Vergleiche",
    "Markiere", "Unterstreiche", "Ergänze", "Ordne", "Schätze", "Vereinfache",
    "Fasse zusammen", "Rechne"
  ];

  const VOCAB_BANK = [
    { re: /\bmindestens\b/i, term: "mindestens", expl: "dieser Wert oder mehr (≥)" },
    { re: /\bhöchstens\b/i, term: "höchstens", expl: "dieser Wert oder weniger (≤)" },
    { re: /\bjeweils\b/i, term: "jeweils", expl: "für jede einzelne Person / jedes Stück einzeln" },
    { re: /\binsgesamt\b/i, term: "insgesamt", expl: "alles zusammengezählt (Summe)" },
    { re: /\bum\s+\d+[\s,]*%?\s+teurer\b/i, term: "um … teurer als", expl: "alter Preis plus Aufpreis (nicht der neue Endpreis allein)" },
    { re: /\bum\s+\d+[\s,]*%?\s+günstiger\b/i, term: "um … günstiger als", expl: "alter Preis minus Rabatt" },
    { re: /\bRabatt\b/i, term: "Rabatt", expl: "Preisnachlass, der vom ursprünglichen Preis abgezogen wird" },
    { re: /\bGrundwert\b/i, term: "Grundwert (G)", expl: "das Ganze (entspricht 100 %)" },
    { re: /\bProzentwert\b/i, term: "Prozentwert (W)", expl: "der konkrete Anteil (z. B. in Euro oder Stück)" },
    { re: /\bProzentsatz\b/i, term: "Prozentsatz (p %)", expl: "der Anteil in Prozent" },
    { re: /\bUmfang\b/i, term: "Umfang (u)", expl: "Länge einmal außen um die Figur herum" },
    { re: /\bFlächeninhalt\b/i, term: "Flächeninhalt (A)", expl: "Größe der Fläche innen (in cm² oder m²)" },
    { re: /\bsenkrecht\b/i, term: "senkrecht (⊥)", expl: "im rechten Winkel (90°) zueinander" },
    { re: /\bparallel\b/i, term: "parallel (∥)", expl: "überall gleicher Abstand, schneiden sich nie" },
    { re: /\bDifferenz\b/i, term: "Differenz", expl: "Ergebnis einer Minusaufgabe (Abstand zweier Zahlen)" },
    { re: /\bSumme\b/i, term: "Summe", expl: "Ergebnis einer Plusaufgabe" },
    { re: /\bProdukt\b/i, term: "Produkt", expl: "Ergebnis einer Malaufgabe" },
    { re: /\bQuotient\b/i, term: "Quotient", expl: "Ergebnis einer Geteiltaufgabe" },
    { re: /\bDurchschnitt\b/i, term: "Durchschnitt", expl: "Mittelwert: alle Werte addieren und durch die Anzahl teilen" },
    { re: /\bdoppelt so\b/i, term: "doppelt so groß/viel", expl: "mal 2 (· 2)" },
    { re: /\bhalb so\b/i, term: "halb so groß/viel", expl: "geteilt durch 2 (: 2)" },
    { re: /\bzuvor\b|\bvorher\b/i, term: "vorher / zuvor", expl: "der Ausgangswert vor der Veränderung (oft 100 %)" },
    { re: /\bRest\b|\bübrig\b/i, term: "Rest / übrig", expl: "was nach dem Abziehen oder Verteilen noch da ist" }
  ];

  /* ========================================================================
     5. Beispiel-Vorlagen (Sek I Mathematik)
     ======================================================================== */
  const PRESETS = {
    prozent: {
      label: "Prozentrechnung (Kl. 7 · Textaufgabe)",
      data: {
        title: "Prozente im Alltag",
        sub: "Mathematik · Jahrgang 7",
        meta: "Übungsblatt · ca. 20 Minuten",
        tools: "Taschenrechner erlaubt",
        tasks: [
          {
            title: "Fahrrad-Rabatt",
            pts: "4",
            text: "Ein Fahrrad, das im Frühjahr noch 480 € gekostet hat, wird im Herbst um 20 % günstiger angeboten, bevor beim Kauf im Laden zusätzlich ein Barzahlungsrabatt von 15 € abgezogen wird. Findest du heraus, wie viel das Fahrrad am Ende kostet?",
            subtasks: [
              "Berechne zuerst den Preis nach den 20 % Rabatt.",
              "Ziehe danach den Barzahlungsrabatt von 15 € ab."
            ],
            example: "Beispiel: 300 € werden um 10 % günstiger → \\(300 \\cdot 0{,}90 = 270\\) €.",
            given: "Alter Preis: 480 €, Rabatt: 20 %, Abzug: 15 €",
            wanted: "Endpreis in €",
            vocab: "",
            answerStart: "Das Fahrrad kostet am Ende ______ €.",
            sol: "Zwischenpreis: \\(480 \\cdot 0{,}80 = 384\\) €. Endpreis: \\(384 - 15 = 369\\) €.",
            space: "karo",
            spaceMm: 35
          },
          {
            title: "Mitglieder im Sportverein",
            pts: "4",
            text: "Im letzten Jahr hatte der Sportverein 250 Mitglieder, und nachdem neue Angebote geschaffen wurden, stieg die Zahl um 12 %, wobei mindestens 30 Jugendliche neu eingetreten sein sollen. Prüfe, ob diese Aussage stimmt.",
            subtasks: [
              "Berechne die Anzahl der neuen Mitglieder (12 % von 250).",
              "Prüfe: Ist das Ergebnis mindestens 30?"
            ],
            example: "",
            given: "Mitglieder vorher: 250, Anstieg: 12 %",
            wanted: "Anzahl neuer Mitglieder; Prüfung der Aussage",
            vocab: "",
            answerStart: "Die Aussage stimmt / stimmt nicht, weil ______.",
            sol: "\\(250 \\cdot 0{,}12 = 30\\) neue Mitglieder. Die Aussage („mindestens 30“) stimmt genau.",
            space: "karo",
            spaceMm: 35
          }
        ]
      }
    },
    gleichungen: {
      label: "Lineare Gleichungen (Kl. 8)",
      data: {
        title: "Lineare Gleichungen schrittweise lösen",
        sub: "Mathematik · Jahrgang 8",
        meta: "Training · ohne Taschenrechner",
        tools: "ohne Hilfsmittel",
        tasks: [
          {
            title: "Gleichung mit Klammer",
            pts: "4",
            text: "Löse die Gleichung nach \\(x\\) auf und mache die Probe: \\(3 \\cdot (x - 4) = 2x + 5\\).",
            subtasks: [
              "Multipliziere die Klammer links aus.",
              "Sortiere alle Terme mit x auf eine Seite und alle Zahlen auf die andere.",
              "Setze dein Ergebnis zur Probe in die Ausgangsgleichung ein."
            ],
            example: "Muster: \\(2 \\cdot (x + 3) = x + 10\\) → \\(2x + 6 = x + 10\\) → \\(x = 4\\). Probe: \\(2 \\cdot 7 = 14\\) und \\(4 + 10 = 14\\).",
            given: "Gleichung \\(3 \\cdot (x - 4) = 2x + 5\\)",
            wanted: "Wert für \\(x\\) und Probe",
            vocab: "Probe = Zahl für x einsetzen und prüfen, ob beide Seiten gleich groß sind",
            answerStart: "Die Lösung ist x = ______.",
            sol: "\\(3x - 12 = 2x + 5 \\Rightarrow x = 17\\). Probe: \\(3 \\cdot 13 = 39\\) und \\(34 + 5 = 39\\).",
            space: "karo",
            spaceMm: 45
          },
          {
            title: "Gleichung mit Bruch",
            pts: "4",
            text: "Löse die Gleichung: \\(\\frac{2}{3}x - 4 = 8\\).",
            subtasks: [
              "Addiere auf beiden Seiten 4.",
              "Multipliziere beide Seiten mit 3 und teile durch 2."
            ],
            example: "",
            given: "Gleichung \\(\\frac{2}{3}x - 4 = 8\\)",
            wanted: "Wert für \\(x\\)",
            vocab: "",
            answerStart: "Die Lösung ist x = ______.",
            sol: "\\(\\frac{2}{3}x = 12 \\Rightarrow 2x = 36 \\Rightarrow x = 18\\).",
            space: "karo",
            spaceMm: 40
          }
        ]
      }
    },
    geometrie: {
      label: "Umfang & Flächeninhalt (Kl. 6)",
      data: {
        title: "Rechtecke: Umfang und Flächeninhalt",
        sub: "Mathematik · Jahrgang 6",
        meta: "Übungsblatt · 15 Minuten",
        tools: "Geodreieck, Bleistift",
        tasks: [
          {
            title: "Schulgarten einzäunen und bepflanzen",
            pts: "5",
            text: "Ein rechteckiges Beet ist \\(6\\text{ m}\\) lang und \\(4\\text{ m}\\) breit. Berechne zuerst die Länge des Zauns rund um das Beet und bestimme anschließend, wie groß die bepflanzte Fläche innen ist.",
            subtasks: [
              "Berechne den Umfang u des Beets (Zaunlänge).",
              "Berechne den Flächeninhalt A des Beets (in m²)."
            ],
            example: "Muster: Rechteck \\(5\\text{ m} \\times 2\\text{ m}\\) → Umfang \\(u = 2 \\cdot 5 + 2 \\cdot 2 = 14\\text{ m}\\), Fläche \\(A = 5 \\cdot 2 = 10\\text{ m}^2\\).",
            given: "Länge \\(a = 6\\text{ m}\\), Breite \\(b = 4\\text{ m}\\)",
            wanted: "Umfang \\(u\\) in \\(\\text{m}\\) und Flächeninhalt \\(A\\) in \\(\\text{m}^2\\)",
            vocab: "",
            answerStart: "Der Zaun ist ______ m lang. Die Fläche ist ______ m² groß.",
            sol: "\\(u = 2 \\cdot 6 + 2 \\cdot 4 = 20\\text{ m}\\), \\(A = 6 \\cdot 4 = 24\\text{ m}^2\\).",
            space: "karo",
            spaceMm: 40
          }
        ]
      }
    },
    dreisatz: {
      label: "Dreisatz proportional (Kl. 7)",
      data: {
        title: "Proportionaler Dreisatz",
        sub: "Mathematik · Jahrgang 7",
        meta: "Übung · ca. 15 Minuten",
        tools: "Taschenrechner erlaubt",
        tasks: [
          {
            title: "Einkauf für das Klassenfest",
            pts: "4",
            text: "Für 5 Flaschen Apfelsaft werden an der Kasse insgesamt 7,50 € bezahlt. Berechne, wie viel 8 Flaschen kosten, wenn jede Flasche denselben Preis hat.",
            subtasks: [
              "Berechne den Preis für 1 Flasche (durch 5 teilen).",
              "Berechne den Preis für 8 Flaschen (mal 8 nehmen)."
            ],
            example: "Muster: \\(3\\text{ Hefte} \\to 4{,}50\\text{ €} \\Rightarrow 1\\text{ Heft} \\to 1{,}50\\text{ €} \\Rightarrow 4\\text{ Hefte} \\to 6{,}00\\) €.",
            given: "5 Flaschen kosten 7,50 €",
            wanted: "Preis für 8 Flaschen",
            vocab: "proportional = doppelte Menge bedeutet doppelter Preis",
            answerStart: "8 Flaschen kosten ______ €.",
            sol: "1 Flasche: \\(7{,}50 : 5 = 1{,}50\\) €. 8 Flaschen: \\(8 \\cdot 1{,}50 = 12{,}00\\) €.",
            space: "karo",
            spaceMm: 35
          }
        ]
      }
    }
  };

  /* ========================================================================
     6. Deterministischer Stolperstein-Prüfer (ohne KI)
     ======================================================================== */
  function stripLatexKeepPlaceholders(text) {
    return String(text ?? "")
      .replace(/\\\(([\s\S]*?)\\\)/g, " MATH ")
      .replace(/\\\[([\s\S]*?)\\\]/g, " MATH ")
      .replace(/\$\$([\s\S]*?)\$\$/g, " MATH ")
      .replace(/\$([^$]+?)\$/g, " MATH ");
  }

  function splitIntoSentences(text) {
    // Schützt Dezimalpunkte/Abkürzungen grob und trennt an . ! ?
    const clean = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    const parts = [];
    let cur = "";
    let inMath = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if ((ch === "\\" && (clean[i + 1] === "(" || clean[i + 1] === "[")) || ch === "$") {
        inMath = !inMath;
      } else if (ch === "\\" && (clean[i + 1] === ")" || clean[i + 1] === "]")) {
        inMath = false;
      }
      cur += ch;
      if (!inMath && (ch === "." || ch === "!" || ch === "?")) {
        const nextCh = clean[i + 1] || "";
        const prevCh = clean[i - 1] || "";
        if (ch === "." && /\d/.test(prevCh) && /\d/.test(nextCh)) continue;
        if (!nextCh || /\s/.test(nextCh)) {
          parts.push(cur.trim());
          cur = "";
        }
      }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  function detectVocabForText(text) {
    const found = [];
    const seen = new Set();
    for (const item of VOCAB_BANK) {
      if (item.re.test(text) && !seen.has(item.term)) {
        seen.add(item.term);
        found.push({ term: item.term, expl: item.expl });
      }
    }
    return found;
  }

  function parseCustomVocab(vocabStr) {
    return String(vocabStr ?? "")
      .split(/\n|;/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(line => {
        const idx = line.indexOf("=") >= 0 ? line.indexOf("=") : line.indexOf(":");
        if (idx > 0) {
          return { term: line.slice(0, idx).trim(), expl: line.slice(idx + 1).trim() };
        }
        return { term: line, expl: "" };
      });
  }

  function analyzeWorksheet(sheet, profileId) {
    const issues = [];
    const prof = PROFILES[profileId] || PROFILES.basis;

    if ((profileId === "adhs" || profileId === "sehen") && sheet.tasks.length > 4) {
      issues.push({
        taskIdx: null,
        severity: "warn",
        code: "Aufgabendichte",
        title: `${sheet.tasks.length} Aufgaben auf einem Blatt`,
        msg: `Für das Profil „${prof.label}“ empfiehlt sich eine Begrenzung auf maximal 3–4 Aufgaben pro Blatt oder das Aufteilen in zwei Blätter.`,
        tip: "Alternativ Falzlinien aktivieren, damit immer nur ein Aufgabenblock sichtbar bleibt."
      });
    }

    sheet.tasks.forEach((t, idx) => {
      const num = idx + 1;
      const proseOnly = stripLatexKeepPlaceholders(t.text);
      const sentences = splitIntoSentences(t.text);

      sentences.forEach((s, sIdx) => {
        const words = stripLatexKeepPlaceholders(s).split(/\s+/).filter(Boolean);
        if (words.length > 22) {
          issues.push({
            taskIdx: idx,
            severity: "err",
            code: "Satzlänge",
            title: `Aufgabe ${num}, Satz ${sIdx + 1}: sehr langer Satz (${words.length} Wörter)`,
            msg: "Überfordert das Arbeitsgedächtnis bei ADHS, LRS und DaZ.",
            tip: "In zwei kurze Hauptsätze teilen (Ziel: max. 12–15 Wörter je Satz)."
          });
        } else if (words.length > 15) {
          issues.push({
            taskIdx: idx,
            severity: "warn",
            code: "Satzlänge",
            title: `Aufgabe ${num}, Satz ${sIdx + 1}: langer Satz (${words.length} Wörter)`,
            msg: "Sätze ab 16 Wörtern erhöhen die Dekodierlast; Sinnzeilen-Umbruch hilft, kürzere Sätze sind besser.",
            tip: "Nebensätze oder Einschübe als eigenen Satz abtrennen."
          });
        }

        const commaCount = (stripLatexKeepPlaceholders(s).match(/,/g) || []).length;
        const subConjs = (stripLatexKeepPlaceholders(s).match(/\b(weil|obwohl|während|nachdem|bevor|falls|sofern|sodass|indem|wobei|welcher|welche|welches|deren|denen)\b/gi) || []).length;
        if (commaCount >= 2 || subConjs >= 2) {
          issues.push({
            taskIdx: idx,
            severity: "warn",
            code: "Schachtelsatz",
            title: `Aufgabe ${num}, Satz ${sIdx + 1}: verschachtelte Satzstruktur`,
            msg: `${commaCount} Kommas / ${subConjs} Nebensatz-Marker erschweren die Zuordnung von Informationen.`,
            tip: "Chronologisch gliedern: Erst Ausgangslage, dann Veränderung, dann Arbeitsauftrag."
          });
        }
      });

      const partPattern = "(?:(?:ab|an|auf|aus|bei|durch|ein|fort|her|hin|mit|nach|über|um|unter|vor|weg|weiter|zu|zurück|zusammen)?ge[a-zäöüß]{2,}(?:t|en)|berechnet|ermittelt|bestimmt|konstruiert|vergrößert|verkleinert|verdoppelt|halbiert|verkürzt|verlängert|reduziert|erhöht)";
      const passiveFwd = new RegExp(`\\b(wird|werden|wurde|wurden|worden)\\b[^.!?]{0,65}\\b${partPattern}\\b`, "i");
      const passiveBwd = new RegExp(`\\b${partPattern}\\s+(wird|werden|wurde|wurden|worden)\\b`, "i");
      if (passiveFwd.test(proseOnly) || passiveBwd.test(proseOnly)) {
        issues.push({
          taskIdx: idx,
          severity: "warn",
          code: "Passiv",
          title: `Aufgabe ${num}: Passivkonstruktion erkannt`,
          msg: "Passiv verschleiert Handlungen und erschwert DaZ- und LRS-Lernenden das Modellieren.",
          tip: "Aktiv formulieren (z. B. statt „wird abgezogen“ besser: „Der Laden zieht 15 € ab.“)."
        });
      }

      const vagueMatch = proseOnly.match(/\b(Findest du heraus|Was fällt dir auf|Kannst du|Überlege mal|irgendwie|sozusagen|quasi)\b/i);
      if (vagueMatch) {
        issues.push({
          taskIdx: idx,
          severity: "warn",
          code: "Eindeutigkeit (ASS)",
          title: `Aufgabe ${num}: indirekte oder vage Formulierung („${vagueMatch[0]}“)`,
          msg: "Für Lernende im Autismus-Spektrum wirken rhetorische Fragen („Findest du heraus…?“) wörtlich als Ja/Nein-Frage.",
          tip: "Direkten Operator nutzen: „Berechne …“ oder „Gib an …“."
        });
      }

      const hasOp = OPERATORS.some(op => new RegExp(`\\b${op}\\b`, "i").test(proseOnly));
      if (!hasOp && proseOnly.trim().length > 0) {
        issues.push({
          taskIdx: idx,
          severity: "warn",
          code: "Operator",
          title: `Aufgabe ${num}: kein klarer Operator erkannt`,
          msg: "Ohne explizites Handlungsverb bleibt unklar, welches Produkt erwartet wird.",
          tip: "Klaren Operator voranstellen (z. B. Berechne, Bestimme, Zeichne, Prüfe)."
        });
      }

      const autoVocab = detectVocabForText(`${t.text} ${(t.subtasks || []).join(" ")} ${t.given} ${t.wanted}`);
      if (autoVocab.length > 0 && !String(t.vocab || "").trim()) {
        issues.push({
          taskIdx: idx,
          severity: "ok",
          code: "Wortgeländer",
          title: `Aufgabe ${num}: ${autoVocab.length} mathematische(s) Stolperwort(e) erkannt`,
          msg: `Gefunden: ${autoVocab.map(v => `„${v.term}“`).join(", ")}.`,
          tip: "Im Profil DaZ/LRS wird dafür automatisch ein Wortgeländer eingeblendet."
        });
      }

      if (t.space === "none") {
        issues.push({
          taskIdx: idx,
          severity: "warn",
          code: "Schreibraum",
          title: `Aufgabe ${num}: kein Rechen-/Schreibfeld zugewiesen`,
          msg: "Bei ADHS, Dyskalkulie und motorischen Hürden entlastet ein direkt angehängtes Karofeld das Arbeitsgedächtnis.",
          tip: "Mindestens 30–45 mm Rechenkaro direkt unter der Aufgabe aktivieren."
        });
      }
    });

    if (sheet.tasks.length > 0 && !String(sheet.tasks[0].example || "").trim()) {
      issues.push({
        taskIdx: 0,
        severity: "warn",
        code: "Musterbeispiel",
        title: "Aufgabe 1 ohne vorgerechnetes Musterbeispiel",
        msg: "Gerade bei ADHS, Dyskalkulie und DaZ verhindert ein Beispiel am Anfang Initiierungs-Blockaden.",
        tip: "Kurzes „So geht’s“-Beispiel in Aufgabe 1 eintragen."
      });
    }

    return issues;
  }

  /* ========================================================================
     7. Rohtext-Importer & Material-Werkstatt-JSON Brücke
     ======================================================================== */
  function parseRawWorksheetText(rawText) {
    const cleaned = String(rawText ?? "")
      .replace(/\r\n/g, "\n")
      .replace(/([a-zäöüß])-\n([a-zäöüß])/g, "$1$2")
      .trim();
    if (!cleaned) return [];

    // Trennt bei "Aufgabe 1", "1.", "1)" am Zeilenanfang
    const lines = cleaned.split("\n");
    const chunks = [];
    let current = null;

    const startRe = /^(?:Aufgabe\s+(\d+)\s*:?|(\d+)\s*[.)])\s*(.*)$/i;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (current) current.lines.push("");
        continue;
      }
      const m = line.match(startRe);
      if (m) {
        if (current) chunks.push(current);
        current = { title: m[1] ? `Aufgabe ${m[1]}` : `Aufgabe ${m[2]}`, lines: m[3] ? [m[3]] : [] };
      } else {
        if (!current) current = { title: "Aufgabe 1", lines: [] };
        current.lines.push(line);
      }
    }
    if (current) chunks.push(current);

    return chunks.map((ch, idx) => {
      const subtasks = [];
      const bodyLines = [];
      for (const l of ch.lines) {
        if (!l) continue;
        const subM = l.match(/^[a-f]\)\s*(.+)$/i);
        if (subM) subtasks.push(subM[1].trim());
        else bodyLines.push(l);
      }
      // Kaputte PDF-Zeilenumbrüche innerhalb eines Absatzes zusammenführen
      const joinedText = bodyLines.join(" ").replace(/\s+/g, " ").trim();
      return {
        title: ch.title || `Aufgabe ${idx + 1}`,
        pts: "",
        text: joinedText || (subtasks[0] || "Aufgabentext ergänzen."),
        subtasks,
        example: "",
        given: "",
        wanted: "",
        vocab: "",
        answerStart: "",
        sol: "",
        space: "karo",
        spaceMm: 35
      };
    });
  }

  function importMaterialWerkstattJson(jsonObj) {
    const allowedTypes = new Set(["arbeitsblatt", "lzk", "test", "klausur", "rueckmeldebogen", "lernzettel"]);
    if (!jsonObj || typeof jsonObj !== "object" || !allowedTypes.has(String(jsonObj.typ || ""))) {
      throw new Error("Kein unterstütztes Material-Werkstatt-JSON (unbekannter oder fehlender Dokumenttyp).");
    }
    const tasks = [];
    const seiten = Array.isArray(jsonObj.seiten) ? jsonObj.seiten : [];
    for (const seite of seiten) {
      if (Array.isArray(seite.bloecke)) {
        for (const b of seite.bloecke) {
          const teile = Array.isArray(b.teile) ? b.teile : [];
          let firstText = "";
          let example = "";
          let given = "";
          let wanted = "";
          let vocab = "";
          let sol = "";
          const subtasks = [];
          for (const t of teile) {
            if (!t || typeof t !== "object") continue;
            const lbl = String(t.lbl || "").trim();
            const txt = String(t.text || "").trim();
            if (/^Lösung\s*:?$/i.test(lbl)) {
              if (txt) sol = sol ? `${sol}\n${txt}` : txt;
            } else if (/^Muster\s*:?$/i.test(lbl)) {
              if (txt) example = example ? `${example}\n${txt}` : txt;
            } else if (/^Wortgeländer\s*:?$/i.test(lbl)) {
              if (txt) {
                vocab = txt.split(/\s*·\s*/).map(item => {
                  const m = item.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
                  return m ? `${m[1].trim()} = ${m[2].trim()}` : item.trim();
                }).filter(Boolean).join("; ");
              }
            } else if (/^Struktur\s*:?$/i.test(lbl)) {
              const gm = txt.match(/Gegeben:\s*([^|]+)/i);
              const wm = txt.match(/Gesucht:\s*(.+)$/i);
              if (gm) given = gm[1].trim() === "—" ? "" : gm[1].trim();
              if (wm) wanted = wm[1].trim() === "—" ? "" : wm[1].trim();
            } else if (!firstText && (!lbl || !/^(?:☐\s*)?[a-f]\)$/i.test(lbl))) {
              firstText = lbl ? `${lbl} ${txt}`.trim() : txt;
            } else {
              const cleanSub = txt && /^(?:☐\s*)?[a-f]\)$/i.test(lbl) ? txt : `${lbl ? `${lbl} ` : ""}${txt}`.trim();
              if (cleanSub) subtasks.push(cleanSub);
            }
          }
          if (!firstText) firstText = String(b.titel || "").trim();
          tasks.push({
            title: String(b.titel || `Aufgabe ${tasks.length + 1}`).replace(/^Aufgabe\s+\d+\s*:\s*/i, "") || `Aufgabe ${tasks.length + 1}`,
            pts: b.punkte != null ? String(b.punkte) : "",
            text: firstText,
            subtasks,
            example,
            given,
            wanted,
            vocab,
            answerStart: "",
            sol,
            space: b.feld?.art === "linien" ? "linien" : "karo",
            spaceMm: 35
          });
        }
      } else if (Array.isArray(seite.paare)) {
        for (const p of seite.paare) {
          const part = p.links || p.rechts;
          if (!part) continue;
          tasks.push({
            title: part.label || `Aufgabe ${p.nr || tasks.length + 1}`,
            pts: part.pts != null ? String(part.pts) : "",
            text: part.text || "",
            subtasks: [],
            example: "",
            given: "",
            wanted: "",
            vocab: "",
            answerStart: "",
            sol: part.loesung || "",
            space: part.feld?.art === "linien" ? "linien" : "karo",
            spaceMm: 35
          });
        }
      }
    }
    if (!tasks.length) {
      throw new Error("Keine importierbaren Aufgaben im Werkstatt-JSON gefunden.");
    }
    return {
      title: jsonObj.kopf?.titel || "Importiertes Blatt",
      sub: jsonObj.kopf?.sub || "Mathematik",
      meta: jsonObj.kopf?.meta || "",
      tools: jsonObj.hilfsmittel || "ohne Hilfsmittel",
      tasks
    };
  }

  function buildMaterialWerkstattDoc(state, mode = "aufgabe") {
    const sheet = state.sheet;
    const opts = state.opts;
    const prof = PROFILES[state.profile] || PROFILES.basis;
    const gross = opts.fontPt >= 15;
    const firstExample = opts.showWorkedExample ? (sheet.tasks.find(t => String(t.example || "").trim())?.example || "") : "";

    return {
      typ: "arbeitsblatt",
      tag: mode === "loesung" ? "Lösungen" : "Arbeitsblatt",
      kopf: {
        schule: "",
        sub: sheet.sub || "Mathematik",
        kicker: "Mathematik",
        titel: sheet.title || "Arbeitsblatt",
        meta: sheet.meta || ""
      },
      felder: [{ lbl: "Name", br: 2 }, { lbl: "Klasse", br: 1 }, { lbl: "Datum", br: 1 }],
      merke: firstExample ? { titel: "So geht’s (Musterbeispiel)", text: firstExample.trim() } : null,
      gross,
      grau: true,
      punkte: true,
      seiten: [{
        bloecke: sheet.tasks.map((t, idx) => {
          const teile = [];
          if (opts.showWorkedExample && idx > 0 && String(t.example || "").trim()) {
            teile.push({ lbl: "Muster:", text: t.example.trim(), pts: null });
          }
          teile.push({ lbl: "", text: t.text || "", pts: parseNumberDE(t.pts) || null });
          if (opts.showVocabShelf) {
            const vList = getEffectiveVocab(t);
            if (vList.length) {
              teile.push({
                lbl: "Wortgeländer:",
                text: vList.map(v => `${v.term}${v.expl ? ` (${v.expl})` : ""}`).join(" · "),
                pts: null
              });
            }
          }
          if (opts.showGivenWanted && (t.given || t.wanted)) {
            teile.push({
              lbl: "Struktur:",
              text: `Gegeben: ${t.given || "—"} | Gesucht: ${t.wanted || "—"}`,
              pts: null
            });
          }
          (t.subtasks || []).forEach((st, sIdx) => {
            const prefix = opts.checkBoxes ? `☐ ${String.fromCharCode(97 + sIdx)})` : `${String.fromCharCode(97 + sIdx)})`;
            teile.push({ lbl: prefix, text: st, pts: null });
          });
          if (mode === "loesung" && String(t.sol || "").trim()) {
            teile.push({ lbl: "Lösung:", text: t.sol.trim(), pts: null });
          }
          const hMm = clampNum(t.spaceMm, 15, 200, 35);
          const rawH = Math.round((hMm * 3.4) / 40) * 40;
          const feld = (mode === "aufgabe" && t.space !== "none")
            ? { art: t.space === "linien" ? "linien" : "karo", hoehe: Math.max(80, rawH) }
            : null;
          return {
            art: "aufgabe",
            titel: t.title ? `Aufgabe ${idx + 1}: ${t.title}` : `Aufgabe ${idx + 1}`,
            punkte: parseNumberDE(t.pts) || null,
            teile,
            feld
          };
        })
      }]
    };
  }

  /* ========================================================================
     8. KI-Sprachbrücke: Prompt-Erzeugung & Zahlen-/Formel-Integritätsprüfung
     ======================================================================== */
  function buildAiPromptForProfile(sheet, profileId) {
    const prof = PROFILES[profileId] || PROFILES.daz;
    const ruleMap = {
      adhs: "Teile komplexe Texte in sehr kurze, chronologische Einzelschritte (max. 12 Wörter pro Satz). Nutze aktive Handlungsverben (Berechne, Markiere, Ziehe ab). Keine Ausschmückung.",
      lrs: "Schreibe in klaren, kurzen Hauptsätzen (max. 12–14 Wörter). Vermeide Passiv, Konjunktiv, Einschübe und verschachtelte Nebensätze. Jeder Sinnabschnitt beginnt in einer neuen Zeile.",
      ass: "Formuliere maximal wörtlich, sachlich und eindeutig. Ersetze indirekte Fragen ('Findest du heraus...?') oder Redewendungen durch direkte Operatoren ('Berechne...', 'Gib an...'). Keine Metaphern.",
      daz: "Entlaste nach den Prinzipien des sprachsensiblen Mathematikunterrichts (Prediger/Leisen): Löse Schachtelsätze und Passiv auf, aber erhalte ALLE mathematischen Relationen ('mindestens', 'um 20 % günstiger als vorher', 'jeweils') exakt. Erkläre Stolperwörter in einer kurzen 'Wortgeländer:'-Zeile.",
      sehen: "Reduziere Fülltext auf die reine Information, sodass Großdruck auf dem Blatt Platz hat. Kurze, direkte Sätze.",
      dyskalkulie: "Gliedere Rechenanweisungen in eindeutige, kleinschrittige Einzelschritte mit klaren Operationswörtern.",
      basis: "Formuliere klar, präzise und schülernah ohne unnötige Schachtelsätze."
    };

    const tasksBlock = sheet.tasks.map((t, i) => {
      const subs = (t.subtasks || []).map((s, j) => `  ${String.fromCharCode(97 + j)}) ${s}`).join("\n");
      return `Aufgabe ${i + 1}${t.title ? ` (${t.title})` : ""}:\n${t.text}${subs ? `\n${subs}` : ""}`;
    }).join("\n\n");

    return `Du arbeitest als Fachredaktion für sprachsensiblen Mathematikunterricht (Sek I).
Passe die folgenden Mathematik-Aufgaben für das Förderprofil „${prof.label}“ an.

STRENGE REGELN (bitte exakt einhalten):
1. Verändere KEINE Zahlenwerte, KEINE Maßeinheiten (€, m, m², cm, %, kg ...) und KEINE LaTeX-Ausdrücke in \\( ... \\).
2. ${ruleMap[profileId] || ruleMap.basis}
3. Gib das Ergebnis exakt in diesem Format zurück, damit es automatisch eingelesen werden kann:

Aufgabe 1:
<angepasster Aufgabentext mit \\( ... \\)>
a) <optionaler Teilschritt>
Wortgeländer: Begriff = kurze Erklärung; Begriff 2 = kurze Erklärung

--- ORIGINALE AUFGABEN ---
${tasksBlock}`;
  }

  function extractMathIntegrityTokens(text) {
    const src = String(text ?? "");
    const latex = [];
    const prose = src.replace(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\$([^$\n]+?)\$/g, (_, a, b, c, d) => {
      latex.push((a || b || c || d || "").replace(/\s+/g, " ").trim());
      return " ";
    });
    const normNum = (sign, num) => `${sign ? "-" : ""}${num.replace(".", ",")}`;
    const extractNums = str => {
      const out = [];
      const numRe = /(?<![\w.,)])([−-])(\d+(?:[.,]\d+)?)|\b(\d+(?:[.,]\d+)?)\b/g;
      let m;
      while ((m = numRe.exec(str))) {
        out.push(m[1] ? normNum(m[1], m[2]) : normNum("", m[3]));
      }
      return out;
    };
    const allNumbers = [...extractNums(prose), ...extractNums(latex.join(" "))];
    const unitRe = /((?:(?<![\w.,)])[−-])?\d+(?:[.,]\d+)?)\s*(°C|°F|°|€|EUR|%|m²|cm²|mm²|dm²|km²|cm³|mm³|dm³|m³|cm|mm|dm|km|kg|mg|ml|dl|cl|min|sek|std|m|s|h|g|l|t)(?![a-zA-Zäöüß²³])|(°C|°F|€|EUR|%|m²|cm²|mm²|dm²|km²|cm³|mm³|dm³|m³|\b(?:cm|mm|dm|km|kg|mg|ml|dl|cl|min|sek|std)\b)/gi;
    const units = [];
    const pairs = [];
    let um;
    while ((um = unitRe.exec(src))) {
      if (um[1] && um[2]) {
        const numNorm = um[1].replace("−", "-").replace(".", ",");
        const unitNorm = um[2].toLowerCase();
        units.push(unitNorm);
        pairs.push(`${numNorm} ${unitNorm}`);
      } else if (um[3]) {
        units.push(um[3].toLowerCase());
      }
    }
    return { latex, numbers: allNumbers, units, pairs };
  }

  function checkAiIntegrity(originalText, adaptedText) {
    const orig = extractMathIntegrityTokens(originalText);
    const adap = extractMathIntegrityTokens(adaptedText);

    const countDiff = (arrA, arrB) => {
      const m = new Map();
      arrA.forEach(x => m.set(x, (m.get(x) || 0) + 1));
      arrB.forEach(x => m.set(x, (m.get(x) || 0) - 1));
      const missing = [];
      const added = [];
      for (const [k, v] of m.entries()) {
        if (v > 0) missing.push(k);
        if (v < 0) added.push(k);
      }
      return { missing, added };
    };

    const numDiff = countDiff(orig.numbers, adap.numbers);
    const unitDiff = countDiff(orig.units, adap.units);
    const pairDiff = countDiff(orig.pairs, adap.pairs);
    const texDiff = countDiff(orig.latex, adap.latex);

    const ok =
      numDiff.missing.length === 0 &&
      numDiff.added.length === 0 &&
      unitDiff.missing.length === 0 &&
      unitDiff.added.length === 0 &&
      pairDiff.missing.length === 0 &&
      pairDiff.added.length === 0 &&
      texDiff.missing.length === 0 &&
      texDiff.added.length === 0;

    return { ok, numDiff, unitDiff, pairDiff, texDiff };
  }

  function parseAiBlockList(rawText) {
    const lines = String(rawText ?? "").split("\n");
    const parsed = [];
    let cur = null;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      const head = trimmed.match(/^Aufgabe\s+(\d+)\s*:?\s*(.*)$/i);
      if (head) {
        if (cur) parsed.push(cur);
        cur = { nr: Number(head[1]), lines: head[2] ? [head[2]] : [] };
      } else if (cur && trimmed) {
        cur.lines.push(trimmed);
      }
    }
    if (cur) parsed.push(cur);
    return parsed.map(blk => {
      const textLines = [];
      const subtasks = [];
      let vocab = null;
      for (const l of blk.lines) {
        const vocM = l.match(/^Wortgeländer\s*:\s*(.+)$/i);
        if (vocM) { vocab = vocM[1].trim(); continue; }
        const subM = l.match(/^[a-f]\)\s*(.+)$/i);
        if (subM) { subtasks.push(subM[1].trim()); continue; }
        textLines.push(l);
      }
      return { nr: blk.nr, text: textLines.join(" ").trim(), subtasks, vocab };
    });
  }

  function validateAiBlocks(rawText, expectedCount) {
    const blocks = parseAiBlockList(rawText);
    if (!blocks.length) return { ok: false, reason: "Keine „Aufgabe N:“-Blöcke gefunden.", byNum: null, blocks };
    const byNum = new Map();
    for (const blk of blocks) {
      if (!Number.isInteger(blk.nr) || blk.nr < 1 || blk.nr > expectedCount) {
        return { ok: false, reason: `Unerwartete Aufgabennummer: Aufgabe ${blk.nr} (erwartet 1–${expectedCount}).`, byNum: null, blocks };
      }
      if (byNum.has(blk.nr)) {
        return { ok: false, reason: `Doppelte Aufgabennummer: Aufgabe ${blk.nr}.`, byNum: null, blocks };
      }
      byNum.set(blk.nr, blk);
    }
    if (byNum.size !== expectedCount) {
      return { ok: false, reason: `Anzahl der Aufgaben weicht ab (${byNum.size} statt ${expectedCount}).`, byNum: null, blocks };
    }
    return { ok: true, reason: "", byNum, blocks };
  }

  function parseAiAdaptedOutput(rawText, existingTasks) {
    const res = validateAiBlocks(rawText, existingTasks.length);
    if (!res.ok) return null;
    return existingTasks.map((orig, idx) => {
      const blk = res.byNum.get(idx + 1);
      return {
        ...clone(orig),
        text: blk.text || orig.text,
        subtasks: blk.subtasks.length ? blk.subtasks : orig.subtasks,
        vocab: blk.vocab !== null ? blk.vocab : (orig.vocab || "")
      };
    });
  }

  function evaluateAiResponse(originalTasks, aiOutput) {
    const raw = String(aiOutput ?? "").trim();
    if (!raw) return null;
    const origCombined = originalTasks.map(t => `${t.text} ${(t.subtasks || []).join(" ")}`).join("\n");
    if (/^Aufgabe\s+\d+\b/im.test(raw)) {
      const check = validateAiBlocks(raw, originalTasks.length);
      if (!check.ok) {
        return {
          ok: false,
          structureError: check.reason,
          numDiff: { missing: [], added: [] },
          unitDiff: { missing: [], added: [] },
          pairDiff: { missing: [], added: [] },
          texDiff: { missing: [], added: [] }
        };
      }
      const adapCombined = originalTasks.map((_, idx) => {
        const blk = check.byNum.get(idx + 1);
        return `${blk.text} ${blk.subtasks.join(" ")}`;
      }).join("\n");
      return { ...checkAiIntegrity(origCombined, adapCombined), structureError: "" };
    }
    return { ...checkAiIntegrity(origCombined, raw), structureError: "" };
  }

  /* ========================================================================
     9. Text- & Satz-Renderer für die Blattvorschau
     ======================================================================== */
  function getEffectiveVocab(task) {
    const custom = parseCustomVocab(task.vocab);
    const auto = detectVocabForText(`${task.text} ${(task.subtasks || []).join(" ")} ${task.given} ${task.wanted}`);
    const seen = new Set(custom.map(c => c.term.toLowerCase()));
    const merged = [...custom];
    for (const a of auto) {
      if (!seen.has(a.term.toLowerCase())) {
        merged.push(a);
        seen.add(a.term.toLowerCase());
      }
    }
    return merged.slice(0, 5);
  }

  const OP_PATTERN = OPERATORS.slice().sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

  function renderProseSegment(rawProse, opts) {
    const src = String(rawProse ?? "");
    const parts = [];
    if (opts.highlightOperators) parts.push(`\\b(?:${OP_PATTERN})\\b`);
    if (opts.highlightMathSigns) parts.push(`[+=]|−|(?<=\\d)\\s*-\\s*(?=\\d)`);
    if (!parts.length) return escXml(src);
    const re = new RegExp(`(${parts.join("|")})`, "gi");
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(src))) {
      if (m.index > last) out += escXml(src.slice(last, m.index));
      const tok = m[0];
      if (opts.highlightMathSigns && /^[+=−-]$/.test(tok.trim())) {
        out += `<span class="kw-math-sign">${escXml(tok)}</span>`;
      } else {
        out += `<strong class="kw-op">${escXml(tok)}</strong>`;
      }
      last = m.index + tok.length;
    }
    if (last < src.length) out += escXml(src.slice(last));
    return out;
  }

  function renderRichMathText(text, mode, opts, { allowSenseLines = false } = {}) {
    const src = String(text ?? "");
    const parts = [];
    let rest = src;
    const re = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\$([^$]+?)\$/;
    let m;

    // Bei Sinnzeilen-Modus erst grob an Satzenden (außerhalb von Formeln) trennen
    if (allowSenseLines && opts.senseLines) {
      const sents = splitIntoSentences(src);
      if (sents.length > 1) {
        return sents
          .map(s => `<span class="kw-sense-line">${renderRichMathText(s, mode, opts, { allowSenseLines: false })}</span>`)
          .join("");
      }
    }

    while ((m = re.exec(rest))) {
      parts.push(renderProseSegment(rest.slice(0, m.index), opts).replace(/\n/g, "<br>"));
      const tex = m[1] || m[2] || m[3] || m[4];
      const disp = Boolean(m[2] || m[3]);
      parts.push(texToMathML(tex, mode, { display: disp, emphasizeSigns: opts.highlightMathSigns }));
      rest = rest.slice(m.index + m[0].length);
    }
    parts.push(renderProseSegment(rest, opts).replace(/\n/g, "<br>"));
    return parts.join("");
  }

  function renderSheetHtml(state, mode = "aufgabe") {
    const sheet = state.sheet;
    const opts = state.opts;
    const prof = PROFILES[state.profile] || PROFILES.basis;

    const styleVars = [
      `--kw-font-size:${clampNum(opts.fontPt, 8, 36, 12)}pt`,
      `--kw-line-height:${clampNum(opts.lineHeight, 1, 3, 1.5)}`,
      `--kw-letter-spacing:${clampNum(opts.letterSpacingEm, 0, 0.5, 0.02)}em`,
      `--kw-word-spacing:${clampNum(opts.wordSpacingEm, 0, 1, 0.08)}em`,
      `--kw-measure:${clampNum(opts.measureCh, 25, 120, 56)}ch`,
      `--kw-karo-mm:${clampNum(opts.karoMm, 3, 15, 5)}mm`,
      `--kw-grid-alpha:${opts.highContrast ? "0.42" : "0.24"}`
    ].join(";");

    const classes = [
      "kw-sheet",
      opts.highContrast ? "is-high-contrast" : "",
      opts.noItalics ? "is-no-italics" : ""
    ].filter(Boolean).join(" ");

    const flowBar = state.profile === "ass" || state.profile === "adhs"
      ? `<div class="kw-sheet-flow"><span>Ablauf:</span><span>1. Aufgabe lesen</span><span>2. Gegeben &amp; Gesucht markieren</span><span>3. Rechnen</span><span>4. Ergebnis prüfen</span></div>`
      : "";

    const tasksHtml = sheet.tasks.map((t, idx) => {
      const n = idx + 1;
      const vocabList = opts.showVocabShelf ? getEffectiveVocab(t) : [];
      const exampleHtml = opts.showWorkedExample && String(t.example || "").trim()
        ? `<div class="kw-example-box"><div class="kw-box-kicker">So geht’s (Musterbeispiel)</div><div>${renderRichMathText(t.example, mode, opts)}</div></div>`
        : "";

      const vocabHtml = vocabList.length
        ? `<div class="kw-vocab-box"><div class="kw-box-kicker">Wortgeländer</div><ul class="kw-vocab-list">${vocabList.map(v => `<li><strong>${escXml(v.term)}:</strong> ${renderRichMathText(v.expl, mode, opts)}</li>`).join("")}</ul></div>`
        : "";

      const givenWantedHtml = opts.showGivenWanted && (String(t.given || "").trim() || String(t.wanted || "").trim())
        ? `<div class="kw-scaffold-grid">
            <div class="kw-scaffold-cell"><div class="kw-box-kicker">Gegeben</div><div>${renderRichMathText(t.given || "—", mode, opts)}</div></div>
            <div class="kw-scaffold-cell"><div class="kw-box-kicker">Gesucht</div><div>${renderRichMathText(t.wanted || "—", mode, opts)}</div></div>
          </div>`
        : "";

      const subtasksHtml = (t.subtasks || []).length
        ? `<div class="kw-subtasks">${t.subtasks.map((st, sIdx) => `
            <div class="kw-subtask-row">
              ${opts.checkBoxes ? '<span class="kw-checkbox" aria-hidden="true"></span>' : ""}
              <div><strong>${String.fromCharCode(97 + sIdx)})</strong> ${renderRichMathText(st, mode, opts)}</div>
            </div>
          `).join("")}</div>`
        : "";

      let spaceHtml = "";
      if (mode === "aufgabe" && t.space !== "none") {
        const hMm = clampNum(t.spaceMm, 15, 200, 35);
        const cls = t.space === "linien" ? "kw-linien" : t.space === "blank" ? "kw-blank-area" : "kw-karo";
        spaceHtml = `<div class="kw-space"><div class="${cls}" style="height:${hMm}mm" aria-label="Rechen- und Schreibfeld"></div></div>`;
      }

      const answerHtml = mode === "aufgabe" && opts.answerScaffold && String(t.answerStart || "").trim()
        ? `<div class="kw-answer-line"><strong>Antwort:</strong> <span>${renderRichMathText(t.answerStart, mode, opts)}</span></div>`
        : "";

      const solHtml = mode === "loesung" && String(t.sol || "").trim()
        ? `<div class="kw-solution-box"><div class="kw-box-kicker">Lösung</div><div>${renderRichMathText(t.sol, "loesung", opts)}</div></div>`
        : "";

      const endHtml = opts.showEndMarker
        ? `<div class="kw-task-end"><span>Ende Aufgabe ${n}</span><span>${opts.checkBoxes ? "☐ Ergebnis geprüft" : "✓"}</span></div>`
        : "";

      const foldHtml = opts.foldLines && idx < sheet.tasks.length - 1
        ? `<div class="kw-fold-line"><span>✂ Falz- / Abdecklinie</span></div>`
        : "";

      return `
        ${exampleHtml}
        <article class="kw-task ${opts.stepFrames ? "is-framed" : ""}">
          <div class="kw-task-head">
            <span class="kw-task-num">Aufgabe ${n}${t.title ? ` · ${escXml(t.title)}` : ""}</span>
            ${t.pts ? `<span class="kw-task-pts">${escXml(t.pts)} P.</span>` : ""}
          </div>
          <div class="kw-task-body">
            <p class="kw-task-p">${renderRichMathText(t.text, mode, opts, { allowSenseLines: true })}</p>
            ${vocabHtml}
            ${givenWantedHtml}
            ${subtasksHtml}
            ${spaceHtml}
            ${answerHtml}
            ${solHtml}
            ${endHtml}
          </div>
        </article>
        ${foldHtml}
      `;
    }).join("");

    return `
      <div class="${escXml(classes)}" style="${escXml(styleVars)}">
        <header class="kw-sheet-head">
          <div class="kw-sheet-topmeta">
            <span>${escXml(sheet.sub || "Mathematik")}</span>
            <span>${escXml(sheet.meta || "")}${mode === "loesung" ? " · LÖSUNGSBLATT" : ""}</span>
          </div>
          <h2 class="kw-sheet-title">${escXml(sheet.title || "Arbeitsblatt")}</h2>
          <div class="kw-sheet-namegrid">
            <div class="kw-namecell">Name:</div>
            <div class="kw-namecell">Klasse:</div>
            <div class="kw-namecell">Datum:</div>
          </div>
          ${sheet.tools ? `<div class="kw-sheet-tools"><strong>Hilfsmittel:</strong> ${escXml(sheet.tools)}</div>` : ""}
          ${flowBar}
        </header>
        ${tasksHtml}
        <footer class="kw-sheet-foot">
          <span>Erstellt mit Klarblatt-Werkstatt</span>
        </footer>
      </div>
    `;
  }

  /* ========================================================================
     10. Standalone-HTML, Word-Zwischenablage & Reiner JS Word (.docx)-Export
     ======================================================================== */
  function buildSheetCss(opts) {
    const fontPt = clampNum(opts.fontPt, 8, 36, 12);
    const lineHeight = clampNum(opts.lineHeight, 1, 3, 1.45);
    const letterSpacing = clampNum(opts.letterSpacingEm, 0, 0.5, 0);
    const wordSpacing = clampNum(opts.wordSpacingEm, 0, 1, 0);
    const measureCh = clampNum(opts.measureCh, 25, 120, 64);
    const karoMm = clampNum(opts.karoMm, 3, 15, 5);
    return `
  .kw-sheet { width: 100%; max-width: 210mm; margin: 0 auto; font-family: Arial, Helvetica, sans-serif; font-size: ${fontPt}pt; line-height: ${lineHeight}; letter-spacing: ${letterSpacing}em; word-spacing: ${wordSpacing}em; text-align: left; color: ${opts.highContrast ? "#000" : "#111"}; }
  .kw-sheet * { box-sizing: border-box; }
  .kw-sheet math, .kw-sheet math * { font-family: "Latin Modern Math", "STIX Two Math", "Cambria Math", "Noto Sans Math", math, serif; }
  .kw-sheet.is-high-contrast { color: #000; }
  .kw-sheet.is-high-contrast math { font-size: 1.14em; }
  .kw-sheet.is-no-italics, .kw-sheet.is-no-italics em { font-style: normal !important; }
  .kw-sheet-head { border-bottom: 1.8px solid #111; padding-bottom: 0.55rem; margin-bottom: 0.9rem; }
  .kw-sheet-topmeta { display: flex; justify-content: space-between; font-size: 0.78em; text-transform: uppercase; color: #444; }
  .kw-sheet-title { font-size: 1.42em; font-weight: 700; margin: 0.1rem 0 0.35rem; }
  .kw-sheet-namegrid { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 0.65rem; margin-top: 0.45rem; font-size: 0.86em; }
  .kw-namecell { border-bottom: 1.2px solid #222; padding-bottom: 0.15rem; }
  .kw-sheet-tools { margin-top: 0.4rem; font-size: 0.85em; }
  .kw-sheet-flow { margin-top: 0.45rem; padding: 0.35rem 0.55rem; border: 1.2px solid #111; font-size: 0.84em; font-weight: 600; display: flex; flex-wrap: wrap; gap: 0.4rem 1rem; }
  .kw-task { margin-bottom: 1.15rem; break-inside: avoid; page-break-inside: avoid; }
  .kw-task.is-framed { border: 1.4px solid #222; padding: 0.75rem 0.85rem; }
  .kw-task-head { display: flex; justify-content: space-between; border-bottom: 1px solid rgba(0,0,0,0.22); padding-bottom: 0.25rem; margin-bottom: 0.5rem; }
  .kw-task-num { font-weight: 700; }
  .kw-task-body { max-width: ${measureCh}ch; }
  .kw-sense-line { display: block; margin-bottom: 0.28rem; }
  .kw-op { font-weight: 700; text-decoration: underline; }
  .kw-math-sign { font-weight: 700; padding: 0 0.14em; font-size: 1.12em; }
  .kw-example-box { border: 1.3px solid #222; border-left-width: 4px; padding: 0.5rem 0.7rem; margin-bottom: 0.75rem; background: #f7f7f8; }
  .kw-box-kicker { font-size: 0.78em; font-weight: 700; text-transform: uppercase; margin-bottom: 0.2rem; }
  .kw-vocab-box { border: 1.2px solid #222; padding: 0.45rem 0.65rem; margin: 0.45rem 0; font-size: 0.88em; }
  .kw-vocab-list { margin: 0.2rem 0 0; padding-left: 1.1rem; }
  .kw-scaffold-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.45rem; margin: 0.5rem 0; }
  .kw-scaffold-cell { border: 1.2px solid #222; padding: 0.35rem 0.5rem; font-size: 0.88em; }
  .kw-subtasks { display: grid; gap: 0.4rem; margin: 0.5rem 0; }
  .kw-subtask-row { display: flex; align-items: flex-start; gap: 0.5rem; }
  .kw-checkbox { display: inline-block; width: 1.05em; height: 1.05em; border: 1.5px solid #111; margin-top: 0.2em; flex: none; }
  .kw-karo { width: 100%; border: 1.2px solid #222; background-image: linear-gradient(to right, rgba(0,0,0,0.24) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.24) 1px, transparent 1px); background-size: ${karoMm}mm ${karoMm}mm; }
  .kw-linien { width: 100%; border: 1.2px solid #222; background-image: linear-gradient(to bottom, transparent calc(10mm - 1px), rgba(0,0,0,0.35) 1px); background-size: 100% 10mm; }
  .kw-blank-area { width: 100%; border: 1.2px solid #222; }
  .kw-answer-line { margin-top: 0.5rem; font-size: 0.92em; }
  .kw-task-end { margin-top: 0.55rem; padding-top: 0.25rem; border-top: 1px solid rgba(0,0,0,0.25); display: flex; justify-content: space-between; font-size: 0.8em; font-weight: 600; }
  .kw-fold-line { margin: 0.85rem 0 1rem; border-top: 1.3px dashed #333; text-align: center; font-size: 0.72em; }
  .kw-fold-line span { background: #fff; padding: 0 0.5rem; position: relative; top: -0.68em; }
  .kw-solution-box { margin-top: 0.55rem; padding: 0.45rem 0.65rem; border: 1.2px solid #222; border-left-width: 3.5px; background: #f5f6f7; }
  .kw-sheet-foot { margin-top: 1rem; padding-top: 0.45rem; border-top: 1px solid rgba(0,0,0,0.25); display: flex; justify-content: space-between; font-size: 0.75em; color: #444; }`;
  }

  function buildWordClipboardHtml(state, mode = "aufgabe") {
    const opts = state.opts;
    const fontPt = clampNum(opts.fontPt, 8, 36, 12);
    const lineHeight = clampNum(opts.lineHeight, 1, 3, 1.45);
    const raw = renderSheetHtml(state, mode)
      .replace(/<div class="kw-sheet([^"]*)" style="([^"]*)"/i, (_, cls, st) => `<div class="kw-sheet${cls}" style="font-family:Arial,Helvetica,sans-serif;font-size:${fontPt}pt;line-height:${lineHeight};color:${opts.highContrast ? "#000" : "#111"};${st}"`)
      .replace(/<article class="kw-task is-framed">/g, '<article class="kw-task is-framed" style="border:1.4px solid #222;padding:10px 12px;margin-bottom:14px;">')
      .replace(/<div class="kw-vocab-box">/g, '<div class="kw-vocab-box" style="border:1.2px solid #222;padding:6px 9px;margin:6px 0;">')
      .replace(/<div class="kw-solution-box">/g, '<div class="kw-solution-box" style="border:1.2px solid #222;border-left-width:3.5px;padding:6px 9px;margin-top:8px;background:#f5f6f7;">');
    return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><style>${buildSheetCss(opts)}</style></head><body>${raw}</body></html>`;
  }

  function buildPlainTextSheet(state, mode = "aufgabe") {
    const sheet = state.sheet;
    const opts = state.opts;
    const out = [
      `${sheet.title || "Arbeitsblatt"}${mode === "loesung" ? " (Lösungsblatt)" : ""}`,
      `${sheet.sub || "Mathematik"}${sheet.meta ? " · " + sheet.meta : ""}`,
      sheet.tools ? `Hilfsmittel: ${sheet.tools}` : ""
    ].filter(Boolean);

    sheet.tasks.forEach((t, idx) => {
      const n = idx + 1;
      const lines = [
        `Aufgabe ${n}${t.title ? " · " + t.title : ""}${t.pts ? ` (${t.pts} P.)` : ""}`
      ];
      if (opts.showWorkedExample && String(t.example || "").trim()) {
        lines.push(`Musterbeispiel: ${texToReadableText(t.example, mode)}`);
      }
      lines.push(texToReadableText(t.text, mode));
      if (opts.showVocabShelf) {
        const vList = getEffectiveVocab(t);
        if (vList.length) {
          lines.push(`Wortgeländer: ${vList.map(v => `${v.term}${v.expl ? ` (${texToReadableText(v.expl, mode)})` : ""}`).join(" · ")}`);
        }
      }
      if (opts.showGivenWanted && (t.given || t.wanted)) {
        lines.push(`Gegeben: ${texToReadableText(t.given || "—", mode)} | Gesucht: ${texToReadableText(t.wanted || "—", mode)}`);
      }
      (t.subtasks || []).forEach((st, sIdx) => {
        const prefix = opts.checkBoxes ? `☐ ${String.fromCharCode(97 + sIdx)}) ` : `${String.fromCharCode(97 + sIdx)}) `;
        lines.push(`${prefix}${texToReadableText(st, mode)}`);
      });
      if (mode === "aufgabe" && t.space !== "none") {
        const spaceLabel = t.space === "linien" ? "Schreiblinien" : t.space === "blank" ? "Freies Feld" : `Rechenkaro (${clampNum(opts.karoMm, 3, 15, 5)} mm)`;
        lines.push(`[${spaceLabel}, ${clampNum(t.spaceMm, 15, 200, 35)} mm]`);
      }
      if (mode === "aufgabe" && opts.answerScaffold && String(t.answerStart || "").trim()) {
        lines.push(`Antwort: ${texToReadableText(t.answerStart, mode)}`);
      }
      if (mode === "loesung" && String(t.sol || "").trim()) {
        lines.push(`Lösung: ${texToReadableText(t.sol, "loesung")}`);
      }
      if (opts.showEndMarker) {
        lines.push(`Ende Aufgabe ${n}`);
      }
      out.push(lines.join("\n"));
    });
    return out.join("\n\n");
  }

  function buildStandalonePrintableHtml(state, mode) {
    const inner = renderSheetHtml(state, mode);
    const title = escXml(state.sheet.title || "Arbeitsblatt");
    return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
  @page { size: A4 portrait; margin: 12mm 14mm; }
  body { margin: 0; padding: 14mm; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; }
  @media print { body { padding: 0; } }${buildSheetCss(state.opts)}
</style>
</head>
<body>${inner}</body>
</html>`;
  }

  /* Minimaler CRC32 + STORE-ZIP für echtes, bearbeitbares Word (.docx) */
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
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(12, 0x5421, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, bytes.length, true);
      lv.setUint32(22, bytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      locals.push(lh, bytes);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(14, 0x5421, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, bytes.length, true);
      cv.setUint32(24, bytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centrals.push(ch);
      offset += lh.length + bytes.length;
    }
    const cdSize = centrals.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    const out = new Uint8Array(offset + cdSize + 22);
    let pos = 0;
    for (const part of locals) { out.set(part, pos); pos += part.length; }
    for (const part of centrals) { out.set(part, pos); pos += part.length; }
    out.set(eocd, pos);
    return out;
  }

  function docxRunsFromMixedText(text, mode, szHalfPt, { bold = false } = {}) {
    const src = String(text ?? "");
    const re = /\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\$([^$]+?)\$/g;
    let last = 0;
    let m;
    const runs = [];
    const makeRun = (txt, isBold = bold) => {
      if (!txt) return;
      runs.push(`<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="${szHalfPt}"/><w:szCs w:val="${szHalfPt}"/>${isBold ? "<w:b/>" : ""}</w:rPr><w:t xml:space="preserve">${escXml(txt)}</w:t></w:r>`);
    };
    while ((m = re.exec(src))) {
      if (m.index > last) makeRun(src.slice(last, m.index));
      const tex = m[1] || m[2] || m[3] || m[4];
      makeRun(texToReadableText(tex, mode), bold);
      last = m.index + m[0].length;
    }
    if (last < src.length) makeRun(src.slice(last));
    return runs.join("");
  }

  function buildDocxBytes(state, mode = "aufgabe") {
    const sheet = state.sheet;
    const opts = state.opts;
    const prof = PROFILES[state.profile] || PROFILES.basis;
    const sz = Math.round(opts.fontPt * 2);
    const szSmall = Math.max(18, Math.round(opts.fontPt * 1.7));
    const szTitle = Math.round(opts.fontPt * 2.8);
    const lineTwips = Math.round(opts.lineHeight * 240);

    const p = (inner, { spaceAfter = 120, borderBox = false } = {}) => {
      const bdr = borderBox ? `<w:pBdr><w:top w:val="single" w:sz="8" w:space="6" w:color="111112"/><w:left w:val="single" w:sz="8" w:space="8" w:color="111112"/><w:bottom w:val="single" w:sz="8" w:space="6" w:color="111112"/><w:right w:val="single" w:sz="8" w:space="8" w:color="111112"/></w:pBdr>` : "";
      return `<w:p><w:pPr><w:spacing w:after="${spaceAfter}" w:line="${lineTwips}" w:lineRule="auto"/>${bdr}</w:pPr>${inner}</w:p>`;
    };

    const bodyParts = [];
    const metaParts = [sheet.sub || "Mathematik", sheet.meta || "", mode === "loesung" ? "LÖSUNGSBLATT" : ""].filter(Boolean);
    bodyParts.push(p(docxRunsFromMixedText(metaParts.join("  ·  "), mode, szSmall), { spaceAfter: 60 }));
    bodyParts.push(p(docxRunsFromMixedText(sheet.title || "Arbeitsblatt", mode, szTitle, { bold: true }), { spaceAfter: 100 }));
    if (mode !== "loesung") {
      bodyParts.push(p(docxRunsFromMixedText("Name: _______________________   Klasse: ________   Datum: ____________", mode, szSmall), { spaceAfter: 100 }));
    }
    if (sheet.tools) {
      bodyParts.push(p(docxRunsFromMixedText(`Hilfsmittel: ${sheet.tools}`, mode, szSmall), { spaceAfter: 180 }));
    }

    sheet.tasks.forEach((t, idx) => {
      const n = idx + 1;
      if (opts.showWorkedExample && String(t.example || "").trim()) {
        bodyParts.push(p(docxRunsFromMixedText(`So geht’s (Musterbeispiel): ${t.example}`, mode, szSmall), { spaceAfter: 120, borderBox: true }));
      }
      bodyParts.push(p(docxRunsFromMixedText(`Aufgabe ${n}${t.title ? ` · ${t.title}` : ""}${t.pts ? `  (${t.pts} P.)` : ""}`, mode, sz, { bold: true }), { spaceAfter: 80 }));

      const sentences = opts.senseLines ? splitIntoSentences(t.text) : [t.text];
      for (const s of sentences) {
        bodyParts.push(p(docxRunsFromMixedText(s, mode, sz), { spaceAfter: 70 }));
      }

      if (opts.showVocabShelf) {
        const vList = getEffectiveVocab(t);
        if (vList.length) {
          bodyParts.push(p(docxRunsFromMixedText(`Wortgeländer: ${vList.map(v => `${v.term}${v.expl ? ` (${v.expl})` : ""}`).join(" · ")}`, mode, szSmall), { spaceAfter: 90, borderBox: true }));
        }
      }

      if (opts.showGivenWanted && (t.given || t.wanted)) {
        bodyParts.push(p(docxRunsFromMixedText(`Gegeben: ${t.given || "—"}   |   Gesucht: ${t.wanted || "—"}`, mode, szSmall), { spaceAfter: 90, borderBox: true }));
      }

      (t.subtasks || []).forEach((st, sIdx) => {
        const prefix = opts.checkBoxes ? `☐ ${String.fromCharCode(97 + sIdx)}) ` : `${String.fromCharCode(97 + sIdx)}) `;
        bodyParts.push(p(docxRunsFromMixedText(prefix + st, mode, sz), { spaceAfter: 70 }));
      });

      if (mode === "aufgabe" && t.space !== "none") {
        const hMm = clampNum(t.spaceMm, 15, 200, 35);
        const emptyCellPara = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="auto"/></w:pPr></w:p>`;
        if (t.space === "karo") {
          const karoMm = clampNum(opts.karoMm, 3, 15, 5);
          const cellTwips = Math.round(karoMm * 56.7);
          const cols = Math.max(8, Math.floor(9600 / cellTwips));
          const colW = Math.floor(9600 / cols);
          const totalW = colW * cols;
          const rows = Math.max(2, Math.round(hMm / karoMm));
          const gridCols = Array.from({ length: cols }, () => `<w:gridCol w:w="${colW}"/>`).join("");
          const rowCells = Array.from({ length: cols }, () => `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/></w:tcPr>${emptyCellPara}</w:tc>`).join("");
          const trXml = `<w:tr><w:trPr><w:trHeight w:val="${cellTwips}" w:hRule="exact"/></w:trPr>${rowCells}</w:tr>`;
          const rowsXml = Array.from({ length: rows }, () => trXml).join("");
          bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="${totalW}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="6" w:color="222428"/><w:left w:val="single" w:sz="6" w:color="222428"/><w:bottom w:val="single" w:sz="6" w:color="222428"/><w:right w:val="single" w:sz="6" w:color="222428"/><w:insideH w:val="single" w:sz="4" w:color="A0A5AE"/><w:insideV w:val="single" w:sz="4" w:color="A0A5AE"/></w:tblBorders></w:tblPr><w:tblGrid>${gridCols}</w:tblGrid>${rowsXml}</w:tbl>`);
        } else if (t.space === "linien") {
          const rowTwips = 567;
          const rows = Math.max(2, Math.round(hMm / 10));
          const trXml = `<w:tr><w:trPr><w:trHeight w:val="${rowTwips}" w:hRule="exact"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="9600" w:type="dxa"/></w:tcPr>${emptyCellPara}</w:tc></w:tr>`;
          const rowsXml = Array.from({ length: rows }, () => trXml).join("");
          bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="6" w:color="222428"/><w:left w:val="single" w:sz="6" w:color="222428"/><w:bottom w:val="single" w:sz="6" w:color="222428"/><w:right w:val="single" w:sz="6" w:color="222428"/><w:insideH w:val="single" w:sz="4" w:color="888D96"/><w:insideV w:val="none"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="9600"/></w:tblGrid>${rowsXml}</w:tbl>`);
        } else {
          const hTwips = Math.round(hMm * 56.7);
          bodyParts.push(`<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="6" w:color="222428"/><w:left w:val="single" w:sz="6" w:color="222428"/><w:bottom w:val="single" w:sz="6" w:color="222428"/><w:right w:val="single" w:sz="6" w:color="222428"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="9600"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="${hTwips}" w:hRule="atLeast"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="9600" w:type="dxa"/></w:tcPr>${emptyCellPara}</w:tc></w:tr></w:tbl>`);
        }
        bodyParts.push(p("", { spaceAfter: 90 }));
      }

      if (mode === "aufgabe" && opts.answerScaffold && String(t.answerStart || "").trim()) {
        bodyParts.push(p(docxRunsFromMixedText(`Antwort: ${t.answerStart}`, mode, sz), { spaceAfter: 90 }));
      }

      if (mode === "loesung" && String(t.sol || "").trim()) {
        bodyParts.push(p(docxRunsFromMixedText(`Lösung: ${t.sol}`, "loesung", szSmall), { spaceAfter: 120, borderBox: true }));
      }

      if (opts.showEndMarker) {
        bodyParts.push(p(docxRunsFromMixedText(`Ende Aufgabe ${n}   ${opts.checkBoxes ? "☐ Ergebnis geprüft" : ""}`, mode, szSmall), { spaceAfter: 160 }));
      }
    });

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join("\n    ")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1020" w:right="960" w:bottom="1020" w:left="960"/>
    </w:sectPr>
  </w:body>
</w:document>`;

    return buildStoreZip([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rootRels },
      { name: "word/document.xml", data: documentXml }
    ]);
  }

  /* ========================================================================
     11. UI-Montage
     ======================================================================== */
  function createDefaultState() {
    const p = PROFILES.adhs;
    return {
      tab: "transform",
      mode: "aufgabe",
      bwSim: false,
      profile: p.id,
      opts: { ...p },
      sheet: clone(PRESETS.prozent.data),
      rawImport: "",
      aiOutput: ""
    };
  }

  function applyProfileDefaults(state, profileId) {
    const p = PROFILES[profileId] || PROFILES.basis;
    state.profile = p.id;
    state.opts = { ...p };
  }

  function sanitizeSharedState(state, parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    if (!parsed.sheet || typeof parsed.sheet !== "object" || !Array.isArray(parsed.sheet.tasks) || !parsed.sheet.tasks.length) {
      return false;
    }
    if (["transform", "linter", "ki-bruecke"].includes(parsed.tab)) state.tab = parsed.tab;
    if (parsed.mode === "aufgabe" || parsed.mode === "loesung") state.mode = parsed.mode;
    if (typeof parsed.bwSim === "boolean") state.bwSim = parsed.bwSim;
    const prof = PROFILES[parsed.profile] || PROFILES[state.profile] || PROFILES.adhs;
    state.profile = prof.id;
    const rawOpts = parsed.opts && typeof parsed.opts === "object" ? parsed.opts : {};
    state.opts = {
      ...prof,
      fontPt: clampNum(rawOpts.fontPt, 8, 36, prof.fontPt),
      lineHeight: clampNum(rawOpts.lineHeight, 1, 3, prof.lineHeight),
      letterSpacingEm: clampNum(rawOpts.letterSpacingEm, 0, 0.5, prof.letterSpacingEm),
      wordSpacingEm: clampNum(rawOpts.wordSpacingEm, 0, 1, prof.wordSpacingEm),
      measureCh: clampNum(rawOpts.measureCh, 25, 120, prof.measureCh),
      karoMm: clampNum(rawOpts.karoMm, 3, 15, prof.karoMm),
      senseLines: typeof rawOpts.senseLines === "boolean" ? rawOpts.senseLines : prof.senseLines,
      stepFrames: typeof rawOpts.stepFrames === "boolean" ? rawOpts.stepFrames : prof.stepFrames,
      foldLines: typeof rawOpts.foldLines === "boolean" ? rawOpts.foldLines : prof.foldLines,
      highlightMathSigns: typeof rawOpts.highlightMathSigns === "boolean" ? rawOpts.highlightMathSigns : prof.highlightMathSigns,
      highlightOperators: typeof rawOpts.highlightOperators === "boolean" ? rawOpts.highlightOperators : prof.highlightOperators,
      showWorkedExample: typeof rawOpts.showWorkedExample === "boolean" ? rawOpts.showWorkedExample : prof.showWorkedExample,
      showVocabShelf: typeof rawOpts.showVocabShelf === "boolean" ? rawOpts.showVocabShelf : prof.showVocabShelf,
      showGivenWanted: typeof rawOpts.showGivenWanted === "boolean" ? rawOpts.showGivenWanted : prof.showGivenWanted,
      checkBoxes: typeof rawOpts.checkBoxes === "boolean" ? rawOpts.checkBoxes : prof.checkBoxes,
      answerScaffold: typeof rawOpts.answerScaffold === "boolean" ? rawOpts.answerScaffold : prof.answerScaffold,
      showEndMarker: typeof rawOpts.showEndMarker === "boolean" ? rawOpts.showEndMarker : prof.showEndMarker,
      highContrast: typeof rawOpts.highContrast === "boolean" ? rawOpts.highContrast : prof.highContrast,
      noItalics: typeof rawOpts.noItalics === "boolean" ? rawOpts.noItalics : prof.noItalics
    };
    const sh = parsed.sheet;
    state.sheet = {
      sub: String(sh.sub ?? state.sheet.sub ?? "Mathematik"),
      meta: String(sh.meta ?? ""),
      title: String(sh.title ?? "Arbeitsblatt"),
      tools: String(sh.tools ?? ""),
      tasks: sh.tasks.slice(0, 40).filter(t => t && typeof t === "object").map(t => ({
        title: String(t.title ?? ""),
        pts: String(t.pts ?? ""),
        text: String(t.text ?? ""),
        example: String(t.example ?? ""),
        given: String(t.given ?? ""),
        wanted: String(t.wanted ?? ""),
        subtasks: Array.isArray(t.subtasks) ? t.subtasks.slice(0, 20).map(x => String(x ?? "")) : [],
        vocab: typeof t.vocab === "string"
          ? t.vocab.slice(0, 1200)
          : (Array.isArray(t.vocab)
              ? t.vocab.slice(0, 20).filter(v => v && typeof v === "object")
                  .map(v => `${String(v.term ?? "").trim()}${v.expl ? ` = ${String(v.expl).trim()}` : ""}`)
                  .filter(Boolean).join("; ").slice(0, 1200)
              : ""),
        space: ["karo", "linien", "blank", "none"].includes(t.space) ? t.space : "karo",
        spaceMm: clampNum(t.spaceMm, 15, 200, 35),
        answerStart: String(t.answerStart ?? ""),
        sol: String(t.sol ?? "")
      }))
    };
    if (!state.sheet.tasks.length) {
      state.sheet = clone(PRESETS.prozent.data);
      return false;
    }
    return true;
  }

  function mountApp() {
    const root = document.getElementById("kw-app");
    if (!root) return;

    const els = {
      tabs: Array.from(root.querySelectorAll(".gw-tab")),
      modeBtns: Array.from(root.querySelectorAll("[data-mode]")),
      bwBtn: root.querySelector("#kw-bw-toggle"),
      panel: root.querySelector("#kw-panel"),
      dims: root.querySelector("#kw-dims"),
      modeNote: root.querySelector("#kw-mode-note"),
      stageBody: root.querySelector("#kw-stage-body"),
      btnPrint: root.querySelector("#kw-print"),
      exportSelect: root.querySelector("#kw-export-select"),
      status: root.querySelector("#kw-status")
    };

    const state = createDefaultState();
    let activePreset = "prozent";
    const uiOpen = { tuning: false, importBox: false, head: false };

    // Zustands-Link (#s=...) oder Direkt-Tab (?tab=...) einlesen, falls vorhanden
    let loadedFromHash = false;
    try {
      const hash = location.hash || "";
      if (hash.startsWith("#s=") && hash.length <= 120000) {
        const parsed = JSON.parse(decodeURIComponent(escape(atob(hash.slice(3)))));
        if (sanitizeSharedState(state, parsed)) {
          activePreset = "";
          loadedFromHash = true;
        }
      }
    } catch { /* ungültigen Hash ignorieren */ }
    if (!loadedFromHash) {
      const qTab = new URLSearchParams(location.search).get("tab");
      if (qTab && ["transform", "linter", "ki-bruecke"].includes(qTab)) {
        state.tab = qTab;
      }
    }

    const setStatus = (msg) => {
      if (els.status) els.status.textContent = msg || "";
    };

    function updateTopBar() {
      els.tabs.forEach(btn => btn.setAttribute("aria-selected", String(btn.dataset.tab === state.tab)));
      els.modeBtns.forEach(btn => btn.setAttribute("aria-pressed", String(btn.dataset.mode === state.mode)));
      if (els.bwBtn) els.bwBtn.setAttribute("aria-pressed", String(state.bwSim));
    }

    function renderPanel() {
      const prof = PROFILES[state.profile] || PROFILES.basis;
      const o = state.opts;
      const issues = analyzeWorksheet(state.sheet, state.profile);
      const warnCount = issues.filter(i => i.severity !== "ok").length;

      const profileSelectHtml = `
        <div class="gw-group">
          <div class="gw-group-head">
            <span class="gw-label-mono">Fassung</span>
            <span class="kw-badge ${warnCount > 0 ? "kw-badge-warn" : "kw-badge-ok"}">${warnCount === 1 ? "1 Hinweis" : `${warnCount} Hinweise`}</span>
          </div>
          <div class="gw-fields">
            <div class="gw-field">
              <label for="kw-profile-sel">Profil (Standardwerte)</label>
              <select id="kw-profile-sel" class="gw-select">
                ${Object.values(PROFILES).map(p => `<option value="${p.id}" ${state.profile === p.id ? "selected" : ""}>${escXml(p.label)}</option>`).join("")}
              </select>
            </div>
            <p class="gw-hint">${escXml(prof.shortDesc)} Die Fassung ändert die Gestaltung; Satzbau und Wortwahl prüft der Stolperstein-Prüfer.</p>
            <p class="gw-hint">Für Klassenarbeiten: Nachteilsausgleich ändert die Form, nicht die Anforderung. Musterbeispiel, Gegeben/Gesucht und Antwortsatz sind inhaltliche Hilfen und gehören nur hinein, wenn sie für alle gelten oder die Förderplanung sie vorsieht.</p>
            <details id="kw-tuning-details" class="kw-task-details" ${uiOpen.tuning ? "open" : ""}>
              <summary>Fassung gezielt anpassen</summary>
              <div class="kw-task-extra">
                <div class="gw-row-2">
                  <div class="gw-field">
                    <label for="kw-font-pt">Schrift (pt)</label>
                    <select id="kw-font-pt" class="gw-select">
                      ${[11, 12, 12.5, 13, 13.5, 14, 16, 17, 18].map(v => `<option value="${v}" ${Number(o.fontPt) === v ? "selected" : ""}>${String(v).replace(".", ",")} pt</option>`).join("")}
                    </select>
                  </div>
                  <div class="gw-field">
                    <label for="kw-karo-mm">Karo-Raster</label>
                    <select id="kw-karo-mm" class="gw-select">
                      ${[5, 7, 10].map(v => `<option value="${v}" ${Number(o.karoMm) === v ? "selected" : ""}>${v} mm</option>`).join("")}
                    </select>
                  </div>
                </div>
                <div class="gw-field">
                  <label for="kw-toggle-opt">Einzelbaustein umschalten</label>
                  <select id="kw-toggle-opt" class="gw-select">
                    <option value="">Baustein wählen …</option>
                    <option value="senseLines">${o.senseLines ? "✓" : "○"} Sinnzeilen-Umbruch je Satz</option>
                    <option value="stepFrames">${o.stepFrames ? "✓" : "○"} Aufgaben umrahmen</option>
                    <option value="checkBoxes">${o.checkBoxes ? "✓" : "○"} Abhak-Kästchen (☐)</option>
                    <option value="showWorkedExample">${o.showWorkedExample ? "✓" : "○"} Musterbeispiel („So geht’s“)</option>
                    <option value="showGivenWanted">${o.showGivenWanted ? "✓" : "○"} Gegeben / Gesucht-Gerüst</option>
                    <option value="answerScaffold">${o.answerScaffold ? "✓" : "○"} Antwortsatz-Gerüst</option>
                    <option value="showVocabShelf">${o.showVocabShelf ? "✓" : "○"} Wortgeländer (Stolperwörter)</option>
                    <option value="highlightOperators">${o.highlightOperators ? "✓" : "○"} Operatoren betonen</option>
                    <option value="highlightMathSigns">${o.highlightMathSigns ? "✓" : "○"} Rechenzeichen vergrößern (+ − =)</option>
                    <option value="foldLines">${o.foldLines ? "✓" : "○"} Falz- / Abdecklinien</option>
                    <option value="showEndMarker">${o.showEndMarker ? "✓" : "○"} Explizites „Ende Aufgabe“</option>
                    <option value="highContrast">${o.highContrast ? "✓" : "○"} Maximal-Kontrast (DIN 1450)</option>
                  </select>
                </div>
                <button type="button" id="kw-reset-prof" class="gw-mini-btn">Auf Profil-Standard zurücksetzen</button>
              </div>
            </details>
          </div>
        </div>
      `;

      const presetGroupHtml = `
        <div class="gw-group">
          <div class="gw-group-head"><span class="gw-label-mono">Vorlage &amp; Import</span></div>
          <div class="gw-fields">
            <div class="gw-field">
              <label for="kw-preset-sel">Beispielblatt laden</label>
              <select id="kw-preset-sel" class="gw-select">
                <option value="">Vorlage wählen …</option>
                ${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}" ${activePreset === k ? "selected" : ""}>${escXml(v.label)}</option>`).join("")}
              </select>
            </div>
            <details id="kw-import-details" class="kw-task-details" ${uiOpen.importBox ? "open" : ""}>
              <summary>Rohtext oder JSON einfügen</summary>
              <div class="kw-import-box">
                <textarea id="kw-raw-import" class="gw-textarea" rows="4" placeholder="Aufgabentext aus Word oder PDF hier einfügen …">${escXml(state.rawImport)}</textarea>
                <div class="gw-row-2">
                  <button type="button" id="kw-do-import" class="gw-mini-btn">Text übernehmen</button>
                  <label class="gw-mini-btn" style="text-align:center;">JSON-Datei<input type="file" id="kw-json-file" accept=".json,application/json" style="display:none;"></label>
                </div>
              </div>
            </details>
          </div>
        </div>
      `;

      const tasksGroupHtml = `
        <div class="gw-group">
          <div class="gw-group-head">
            <span class="gw-label-mono">Aufgaben</span>
            <button type="button" id="kw-add-task" class="gw-mini-btn" ${state.sheet.tasks.length >= 8 ? "disabled" : ""}>+ Aufgabe</button>
          </div>
          <div class="gw-fields" style="margin-bottom:0.75rem;">
            <div class="gw-field"><label for="kw-s-title">Blatttitel</label><input id="kw-s-title" class="gw-input" value="${escXml(state.sheet.title)}"></div>
            <details id="kw-head-details" class="kw-task-details" ${uiOpen.head ? "open" : ""}>
              <summary>Kopfdaten (Fach, Dauer, Hilfsmittel)</summary>
              <div class="kw-task-extra">
                <div class="gw-row-2">
                  <div class="gw-field"><label for="kw-s-sub">Fach / Klasse</label><input id="kw-s-sub" class="gw-input" value="${escXml(state.sheet.sub)}"></div>
                  <div class="gw-field"><label for="kw-s-meta">Dauer / Hinweis</label><input id="kw-s-meta" class="gw-input" value="${escXml(state.sheet.meta)}"></div>
                </div>
                <div class="gw-field"><label for="kw-s-tools">Hilfsmittel</label><input id="kw-s-tools" class="gw-input" value="${escXml(state.sheet.tools)}"></div>
              </div>
            </details>
          </div>
          <div class="gw-fn-list">
            ${state.sheet.tasks.map((t, idx) => `
              <div class="kw-task-card" data-t-idx="${idx}">
                <div class="kw-task-card-top">
                  <input class="gw-input" data-t-field="title" value="${escXml(t.title)}" placeholder="Titel (Aufgabe ${idx + 1})">
                  <input class="gw-input" data-t-field="pts" value="${escXml(t.pts)}" placeholder="P.">
                  <button type="button" class="gw-icon-btn" data-t-del="${idx}" aria-label="Aufgabe entfernen">×</button>
                </div>
                <textarea class="gw-textarea" rows="3" data-t-field="text" placeholder="Aufgabentext; Zahlen und Einheiten einfach tippen, Formeln bei Bedarf in \\( … \\)">${escXml(t.text)}</textarea>
                <details class="kw-task-details">
                  <summary>Schreibfeld, Teilschritte, Beispiel &amp; Lösung</summary>
                  <div class="kw-task-extra">
                    <div class="gw-row-2">
                      <select class="gw-select" data-t-field="space" aria-label="Schreibraum">
                        <option value="karo" ${t.space === "karo" ? "selected" : ""}>Rechenkaro</option>
                        <option value="linien" ${t.space === "linien" ? "selected" : ""}>Schreiblinien</option>
                        <option value="blank" ${t.space === "blank" ? "selected" : ""}>Leeres Feld</option>
                        <option value="none" ${t.space === "none" ? "selected" : ""}>Kein Feld</option>
                      </select>
                      <input class="gw-input" type="number" min="15" max="120" step="5" data-t-field="spaceMm" value="${escXml(t.spaceMm ?? 35)}" placeholder="Höhe mm" title="Feldhöhe in mm">
                    </div>
                    <div class="gw-field">
                      <label>Teilschritte (eine Zeile = ein Schritt)</label>
                      <textarea class="gw-textarea" rows="2" data-t-subtasks>${escXml((t.subtasks || []).join("\n"))}</textarea>
                    </div>
                    <div class="gw-field"><label>Musterbeispiel („So geht’s“)</label><input class="gw-input" data-t-field="example" value="${escXml(t.example || "")}"></div>
                    <div class="gw-row-2">
                      <div class="gw-field"><label>Gegeben</label><input class="gw-input" data-t-field="given" value="${escXml(t.given || "")}"></div>
                      <div class="gw-field"><label>Gesucht</label><input class="gw-input" data-t-field="wanted" value="${escXml(t.wanted || "")}"></div>
                    </div>
                    <div class="gw-field"><label>Eigenes Wortgeländer (Begriff = Erklärung; …)</label><input class="gw-input" data-t-field="vocab" value="${escXml(t.vocab || "")}"></div>
                    <div class="gw-field"><label>Antwortsatz-Gerüst</label><input class="gw-input" data-t-field="answerStart" value="${escXml(t.answerStart || "")}"></div>
                    <div class="gw-field"><label>Lösung (Lösungsblatt)</label><input class="gw-input" data-t-field="sol" value="${escXml(t.sol || "")}"></div>
                  </div>
                </details>
              </div>
            `).join("")}
          </div>
        </div>
      `;

      els.panel.innerHTML = profileSelectHtml + presetGroupHtml + tasksGroupHtml;
      bindPanelEvents();
    }

    function bindPanelEvents() {
      const pSel = els.panel.querySelector("#kw-profile-sel");
      if (pSel) {
        pSel.addEventListener("change", () => {
          applyProfileDefaults(state, pSel.value);
          renderPanel();
          updateStage();
          setStatus(`Fassung „${PROFILES[state.profile].label}“ aktiviert.`);
        });
      }

      const fontSel = els.panel.querySelector("#kw-font-pt");
      if (fontSel) fontSel.addEventListener("change", () => { state.opts.fontPt = Number(fontSel.value); updateStage(); });

      const karoSel = els.panel.querySelector("#kw-karo-mm");
      if (karoSel) karoSel.addEventListener("change", () => { state.opts.karoMm = Number(karoSel.value); updateStage(); });

      const tuningDet = els.panel.querySelector("#kw-tuning-details");
      if (tuningDet) tuningDet.addEventListener("toggle", () => { uiOpen.tuning = tuningDet.open; });
      const impDet = els.panel.querySelector("#kw-import-details");
      if (impDet) impDet.addEventListener("toggle", () => { uiOpen.importBox = impDet.open; });
      const headDet = els.panel.querySelector("#kw-head-details");
      if (headDet) headDet.addEventListener("toggle", () => { uiOpen.head = headDet.open; });

      const OPT_LABELS = {
        senseLines: "Sinnzeilen-Umbruch je Satz",
        stepFrames: "Aufgaben umrahmen",
        checkBoxes: "Abhak-Kästchen (☐)",
        showWorkedExample: "Musterbeispiel („So geht’s“)",
        showGivenWanted: "Gegeben / Gesucht-Gerüst",
        answerScaffold: "Antwortsatz-Gerüst",
        showVocabShelf: "Wortgeländer",
        highlightOperators: "Operatoren betonen",
        highlightMathSigns: "Rechenzeichen vergrößern",
        foldLines: "Falz- / Abdecklinien",
        showEndMarker: "Explizites „Ende Aufgabe“",
        highContrast: "Maximal-Kontrast (DIN 1450)"
      };
      const toggleOpt = els.panel.querySelector("#kw-toggle-opt");
      if (toggleOpt) {
        toggleOpt.addEventListener("change", () => {
          const key = toggleOpt.value;
          if (!key) return;
          state.opts[key] = !state.opts[key];
          renderPanel();
          updateStage();
          setStatus(`${OPT_LABELS[key] || key}: ${state.opts[key] ? "aktiviert" : "deaktiviert"}.`);
        });
      }

      const resetProf = els.panel.querySelector("#kw-reset-prof");
      if (resetProf) {
        resetProf.addEventListener("click", () => {
          applyProfileDefaults(state, state.profile);
          renderPanel();
          updateStage();
          setStatus(`Auf Standardwerte von „${PROFILES[state.profile].label}“ zurückgesetzt.`);
        });
      }

      const presetSel = els.panel.querySelector("#kw-preset-sel");
      if (presetSel) {
        presetSel.addEventListener("change", () => {
          const p = PRESETS[presetSel.value];
          if (!p) return;
          activePreset = presetSel.value;
          state.sheet = clone(p.data);
          renderPanel();
          updateStage();
          setStatus(`Beispiel „${p.label}“ geladen.`);
        });
      }

      const rawTa = els.panel.querySelector("#kw-raw-import");
      const btnImport = els.panel.querySelector("#kw-do-import");
      if (rawTa && btnImport) {
        rawTa.addEventListener("input", () => { state.rawImport = rawTa.value; });
        btnImport.addEventListener("click", () => {
          const raw = rawTa.value.trim();
          if (!raw) return;
          if (raw.startsWith("{")) {
            try {
              state.sheet = importMaterialWerkstattJson(JSON.parse(raw));
              activePreset = "";
              renderPanel();
              updateStage();
              setStatus("Material-Werkstatt-JSON eingelesen.");
              return;
            } catch (err) {
              setStatus(err.message);
              return;
            }
          }
          const parsed = parseRawWorksheetText(raw);
          if (parsed.length) {
            state.sheet.tasks = parsed;
            activePreset = "";
            renderPanel();
            updateStage();
            setStatus(`${parsed.length} Aufgabe(n) aus Rohtext übernommen.`);
          }
        });
      }

      const fileInp = els.panel.querySelector("#kw-json-file");
      if (fileInp) {
        fileInp.addEventListener("change", async () => {
          const file = fileInp.files?.[0];
          if (!file) return;
          try {
            const txt = await file.text();
            state.sheet = importMaterialWerkstattJson(JSON.parse(txt));
            activePreset = "";
            renderPanel();
            updateStage();
            setStatus(`Datei „${file.name}“ eingelesen.`);
          } catch (err) {
            setStatus(err.message);
          }
        });
      }

      const bindHead = (id, key) => {
        const el = els.panel.querySelector(`#${id}`);
        if (el) el.addEventListener("input", () => { state.sheet[key] = el.value; updateStage(); });
      };
      bindHead("kw-s-title", "title");
      bindHead("kw-s-sub", "sub");
      bindHead("kw-s-meta", "meta");
      bindHead("kw-s-tools", "tools");

      const addBtn = els.panel.querySelector("#kw-add-task");
      if (addBtn) {
        addBtn.addEventListener("click", () => {
          if (state.sheet.tasks.length < 8) {
            state.sheet.tasks.push({
              title: "",
              pts: "3",
              text: "Berechne \\(2x + 4 = 12\\).",
              subtasks: [],
              example: "",
              given: "",
              wanted: "",
              vocab: "",
              answerStart: "",
              sol: "",
              space: "karo",
              spaceMm: 35
            });
            renderPanel();
            updateStage();
          }
        });
      }

      els.panel.querySelectorAll("[data-t-idx]").forEach(card => {
        const idx = Number(card.dataset.tIdx);
        const task = state.sheet.tasks[idx];
        card.querySelectorAll("[data-t-field]").forEach(inp => {
          const ev = inp.tagName === "SELECT" ? "change" : "input";
          inp.addEventListener(ev, () => {
            task[inp.dataset.tField] = inp.dataset.tField === "spaceMm" ? Number(inp.value) : inp.value;
            updateStage();
          });
        });
        const subTa = card.querySelector("[data-t-subtasks]");
        if (subTa) {
          subTa.addEventListener("input", () => {
            task.subtasks = subTa.value.split("\n").map(s => s.trim()).filter(Boolean);
            updateStage();
          });
        }
        const delBtn = card.querySelector("[data-t-del]");
        if (delBtn) {
          delBtn.addEventListener("click", () => {
            if (state.sheet.tasks.length > 1) {
              state.sheet.tasks.splice(idx, 1);
              renderPanel();
              updateStage();
            }
          });
        }
      });
    }

    function updateStage() {
      const prof = PROFILES[state.profile] || PROFILES.basis;
      const issues = analyzeWorksheet(state.sheet, state.profile);
      const warnCount = issues.filter(i => i.severity !== "ok").length;

      els.dims.textContent = `${prof.label} · ${state.opts.fontPt} pt · ${state.opts.karoMm}-mm-Karo · ${state.sheet.tasks.length === 1 ? "1 Aufgabe" : `${state.sheet.tasks.length} Aufgaben`}`;
      els.modeNote.textContent = state.bwSim
        ? "S/W-Kopiercheck aktiv (Graustufen-Vorschau)"
        : `${state.mode === "loesung" ? "Lösungsblatt" : "Aufgabenblatt"} · ${warnCount === 1 ? "1 Stolperstein-Hinweis" : `${warnCount} Stolperstein-Hinweise`}`;

      if (state.tab === "transform") {
        els.stageBody.innerHTML = `<div class="kw-paper-wrap ${state.bwSim ? "is-bw-sim" : ""}">${renderSheetHtml(state, state.mode)}</div>`;
        return;
      }

      if (state.tab === "linter") {
        const itemsHtml = issues.length
          ? issues.map(it => {
              const bClass = it.severity === "err" ? "kw-badge-err" : it.severity === "warn" ? "kw-badge-warn" : "kw-badge-ok";
              return `
                <div class="kw-lint-item">
                  <div class="kw-lint-head">
                    <span class="kw-lint-title">${escXml(it.title)}</span>
                    <span class="kw-badge ${bClass}">${escXml(it.code)}</span>
                  </div>
                  <div class="kw-lint-msg">${escXml(it.msg)}</div>
                  <div class="kw-lint-tip">Empfehlung: ${escXml(it.tip)}</div>
                </div>
              `;
            }).join("")
          : `<div class="kw-lint-item"><div class="kw-lint-title">Keine sprachlichen oder strukturellen Stolpersteine gefunden.</div></div>`;

        els.stageBody.innerHTML = `
          <div class="kw-stage-panel">
            <h3>Deterministischer Stolperstein-Prüfer (ohne KI)</h3>
            <p class="gw-hint">Prüft lokal im Browser auf Satzlänge (&gt; 15 Wörter), Schachtelsätze, Passiv, indirekte Aufträge (ASS), fehlende Operatoren, fehlenden Schreibraum und mathematische Stolperwörter (DaZ).</p>
            <div class="kw-lint-list">${itemsHtml}</div>
          </div>
        `;
        return;
      }

      // Tab: KI-Sprachbrücke
      const prompt = buildAiPromptForProfile(state.sheet, state.profile);
      const renderIntegrityMarkup = () => {
        const integrity = evaluateAiResponse(state.sheet.tasks, state.aiOutput);
        if (!integrity) return "";
        if (integrity.ok) {
          return `<div class="kw-lint-item"><div class="kw-lint-head"><span class="kw-lint-title">Plausibilitätsprüfung bestanden</span><span class="kw-badge kw-badge-ok">Geprüft</span></div><div class="kw-lint-msg">Erfasste Zahlen, Vorzeichen, Zahl-Einheit-Paare und Formeln stimmen mit dem Original überein (Text bitte trotzdem gegenlesen).</div></div>`;
        }
        const msgs = [];
        if (integrity.structureError) msgs.push(integrity.structureError);
        if (integrity.numDiff.missing.length) msgs.push(`Fehlende Zahlen: ${integrity.numDiff.missing.join(", ")}`);
        if (integrity.numDiff.added.length) msgs.push(`Neu erfundene Zahlen: ${integrity.numDiff.added.join(", ")}`);
        if (integrity.unitDiff.missing.length) msgs.push(`Fehlende Einheiten: ${integrity.unitDiff.missing.join(", ")}`);
        if (integrity.unitDiff.added.length) msgs.push(`Zusätzliche Einheiten: ${integrity.unitDiff.added.join(", ")}`);
        if (integrity.pairDiff.missing.length) msgs.push(`Veränderte Zahl-Einheit-Paare (fehlend): ${integrity.pairDiff.missing.join(", ")}`);
        if (integrity.pairDiff.added.length) msgs.push(`Veränderte Zahl-Einheit-Paare (neu): ${integrity.pairDiff.added.join(", ")}`);
        if (integrity.texDiff.missing.length) msgs.push(`Fehlende Formeln: ${integrity.texDiff.missing.join(" | ")}`);
        if (integrity.texDiff.added.length) msgs.push(`Zusätzliche Formeln: ${integrity.texDiff.added.join(" | ")}`);
        return `<div class="kw-lint-item"><div class="kw-lint-head"><span class="kw-lint-title">Abweichung in KI-Fassung entdeckt!</span><span class="kw-badge kw-badge-err">Prüfen</span></div><div class="kw-lint-msg">${escXml(msgs.join(" · "))}</div></div>`;
      };

      els.stageBody.innerHTML = `
        <div class="kw-stage-panel">
          <h3>1 · Prompt für Schul-KI (telli, AIS.chat, fobizz)</h3>
          <p class="gw-hint">Für die reine Layout-, Abstands- und Karo-Anpassung ist keine KI nötig. Falls Sie zusätzlich lange Sachaufgaben sprachlich entzerren wollen, kopieren Sie diesen Prompt in das datenschutzkonforme KI-Werkzeug Ihrer Schule:</p>
          <pre class="kw-pre">${escXml(prompt)}</pre>
          <div><button type="button" id="kw-copy-prompt" class="gw-btn gw-btn-primary">Prompt kopieren</button></div>

          <h3>2 · KI-Ergebnis prüfen &amp; übernehmen</h3>
          <textarea id="kw-ai-paste" class="gw-textarea" rows="6" placeholder="Antwort der Schul-KI hier einfügen – Zahlen, Einheiten und LaTeX-Formeln werden automatisch gegen das Original geprüft …">${escXml(state.aiOutput)}</textarea>
          <div id="kw-ai-integrity">${renderIntegrityMarkup()}</div>
          <div><button type="button" id="kw-apply-ai" class="gw-btn">Geprüfte Texte ins Blatt übernehmen</button></div>
        </div>
      `;

      const copyPromptBtn = els.stageBody.querySelector("#kw-copy-prompt");
      if (copyPromptBtn) {
        copyPromptBtn.addEventListener("click", async () => {
          const ok = await copyPlainOrRich(prompt);
          setStatus(ok ? "Prompt in die Zwischenablage kopiert." : "Kopieren blockiert – bitte Text manuell markieren.");
        });
      }
      const aiPaste = els.stageBody.querySelector("#kw-ai-paste");
      const aiIntegrityEl = els.stageBody.querySelector("#kw-ai-integrity");
      if (aiPaste) {
        aiPaste.addEventListener("input", () => {
          state.aiOutput = aiPaste.value;
          if (aiIntegrityEl) aiIntegrityEl.innerHTML = renderIntegrityMarkup();
        });
      }
      const applyBtn = els.stageBody.querySelector("#kw-apply-ai");
      if (applyBtn) {
        applyBtn.addEventListener("click", () => {
          const updated = parseAiAdaptedOutput(state.aiOutput, state.sheet.tasks);
          if (!updated) {
            setStatus("Konnte keine „Aufgabe 1:“-Blöcke in der KI-Antwort erkennen.");
            return;
          }
          state.sheet.tasks = updated;
          state.tab = "transform";
          updateTopBar();
          renderPanel();
          updateStage();
          setStatus("KI-Fassung übernommen. Bitte Blattvorschau kurz prüfen.");
        });
      }
    }

    /* Globale Schaltflächen */
    els.tabs.forEach(btn => btn.addEventListener("click", () => {
      state.tab = btn.dataset.tab;
      updateTopBar();
      updateStage();
    }));

    els.modeBtns.forEach(btn => btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      updateTopBar();
      updateStage();
    }));

    if (els.bwBtn) {
      els.bwBtn.addEventListener("click", () => {
        state.bwSim = !state.bwSim;
        updateTopBar();
        updateStage();
      });
    }

    if (els.btnPrint) {
      els.btnPrint.addEventListener("click", () => {
        if (state.tab !== "transform") {
          state.tab = "transform";
          updateTopBar();
          updateStage();
        }
        window.print();
      });
    }

    if (els.exportSelect) {
      els.exportSelect.addEventListener("change", async () => {
        const act = els.exportSelect.value;
        els.exportSelect.value = "";
        const slug = (state.sheet.title || "arbeitsblatt").toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-").replace(/^-|-$/g, "") || "arbeitsblatt";

        if (act === "dl-html") {
          downloadText(buildStandalonePrintableHtml(state, state.mode), `${slug}-${state.profile}.html`, "text/html;charset=utf-8");
          setStatus("Eigenständige druckfertige HTML-Datei geladen.");
        } else if (act === "dl-docx") {
          const bytes = buildDocxBytes(state, state.mode);
          downloadBlob(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), `${slug}-${state.profile}.docx`);
          setStatus("Bearbeitbares Word-Dokument (.docx) geladen.");
        } else if (act === "copy-word") {
          const html = buildWordClipboardHtml(state, state.mode);
          const plain = buildPlainTextSheet(state, state.mode);
          const ok = await copyPlainOrRich(plain, html);
          setStatus(ok ? "Blatt (HTML + MathML + Plaintext) für Word in die Zwischenablage kopiert." : "Kopieren blockiert.");
        } else if (act === "dl-werkstatt-json") {
          const doc = buildMaterialWerkstattDoc(state, state.mode);
          downloadText(JSON.stringify(doc, null, 2), `${slug}-${state.profile}-werkstatt.json`, "application/json;charset=utf-8");
          setStatus("Werkstatt-JSON heruntergeladen.");
        } else if (act === "handoff-werkstatt") {
          const doc = buildMaterialWerkstattDoc(state, state.mode);
          if (window.opener && !window.opener.closed && (location.protocol === "http:" || location.protocol === "https:")) {
            try {
              window.opener.postMessage({ source: "gw-fw-handoff", kind: "werkstatt-doc", payload: doc }, location.origin);
              setStatus("Direkt an das geöffnete Material-Werkstatt-Fenster übergeben.");
              return;
            } catch { /* Fallback */ }
          }
          downloadText(JSON.stringify(doc, null, 2), `${slug}-${state.profile}-werkstatt.json`, "application/json;charset=utf-8");
          setStatus("Als Werkstatt-JSON geladen (über „Laden“ in Material-Werkstatt öffnen).");
        } else if (act === "share") {
          try {
            const payload = { profile: state.profile, opts: state.opts, sheet: state.sheet, mode: state.mode };
            const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
            const url = `${location.origin === "null" ? location.href.split("#")[0] : location.origin + location.pathname}#s=${encoded}`;
            history.replaceState(null, "", `#s=${encoded}`);
            const ok = await copyPlainOrRich(url);
            setStatus(ok ? "Link mit diesem Stand kopiert. Wer ihn öffnet, sieht genau diesen Stand." : "Stand in der Adresszeile gespeichert; Adresse kopieren oder als Lesezeichen sichern.");
          } catch {
            setStatus("Link konnte nicht erzeugt werden.");
          }
        }
      });
    }

    updateTopBar();
    renderPanel();
    updateStage();
  }

  globalThis.__KW__ = {
    PROFILES,
    PRESETS,
    VOCAB_BANK,
    texToMathML,
    texToReadableText,
    splitIntoSentences,
    detectVocabForText,
    analyzeWorksheet,
    parseRawWorksheetText,
    importMaterialWerkstattJson,
    buildMaterialWerkstattDoc,
    buildAiPromptForProfile,
    extractMathIntegrityTokens,
    checkAiIntegrity,
    parseAiAdaptedOutput,
    evaluateAiResponse,
    renderSheetHtml,
    buildWordClipboardHtml,
    buildPlainTextSheet,
    sanitizeSharedState,
    buildStandalonePrintableHtml,
    buildDocxBytes
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountApp);
    else mountApp();
  }
})();
