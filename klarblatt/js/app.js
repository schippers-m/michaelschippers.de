/*! Klarblatt-Werkstatt · Oberfläche
 *  Vier Bereiche: 1 Aufgaben · 2 Fassung & Bausteine · 3 Prüfen & KI · 4 Vorschau & Export (immer sichtbar).
 *  Die Fachlogik steht in fachlogik.js (globalThis.__KW__); hier nur Bedienung, Zustand und Darstellung.
 */
(function () {
  "use strict";

  const KW = globalThis.__KW__;
  if (!KW || typeof document === "undefined") return;
  const { PROFILES, PRESETS, escXml: esc } = KW;

  const SPEICHER = "klarblatt-werkstatt:stand:v1";
  const MAX_AUFGABEN = 12;

  /* ---------------------------------------------------------------- Texte */
  const FORM = [
    ["stepFrames", "Aufgaben umrahmen", "Jede Aufgabe steht in einem eigenen Kasten."],
    ["senseLines", "Sinnzeilen", "Jeder Satz des Aufgabentexts beginnt in einer neuen Zeile."],
    ["checkBoxes", "Abhak-Kästchen ☐", "Vor jedem Teilschritt und am Aufgabenende („Ergebnis geprüft“)."],
    ["highlightOperators", "Operatoren betonen", "Berechne, Bestimme, Begründe … fett und unterstrichen."],
    ["highlightMathSigns", "Rechenzeichen betonen", "+ − = größer und fett, auch in Formeln."],
    ["foldLines", "Falz- und Abdecklinien", "Gestrichelte Linie zwischen den Aufgaben zum Abdecken."],
    ["showEndMarker", "„Ende Aufgabe“-Zeile", "Macht sichtbar, wo eine Aufgabe aufhört."],
    ["highContrast", "Maximal-Kontrast", "Schwarz statt Grau, kräftigere Linien, größere Formeln."],
    ["noItalics", "Keine Kursive", "Kursiv gesetzte Textteile erscheinen aufrecht."]
  ];
  const HILFEN = [
    ["showWorkedExample", "Musterbeispiel", "Vorgerechnetes „So geht’s“-Beispiel vor der Aufgabe."],
    ["showGivenWanted", "Gegeben / Gesucht", "Füllt die Struktur der Aufgabe schon vor."],
    ["answerScaffold", "Antwortsatz-Gerüst", "Gibt den Antwortsatz mit Lücke vor (nur Aufgabenblatt)."],
    ["showVocabShelf", "Wortgeländer", "Erklärt Fachwörter wie „Grundwert“ oder „Durchschnitt“ – teils mit Rechenweg."]
  ];
  const ALLE_BAUSTEINE = Object.fromEntries([...FORM, ...HILFEN].map(([k, l]) => [k, l]));

  const fmt = (n) => String(n).replace(".", ",");

  /* Was ein Profil gegenüber „Basis“ wirklich ändert – aus den Werten berechnet, nicht behauptet. */
  function profilAenderungen(id) {
    const p = PROFILES[id], b = PROFILES.basis;
    if (id === "basis") return [];
    const out = [];
    if (p.fontPt !== b.fontPt) out.push(`Schrift ${fmt(p.fontPt)} pt statt ${fmt(b.fontPt)} pt`);
    if (p.lineHeight !== b.lineHeight) out.push(`Zeilenabstand ${fmt(p.lineHeight)} statt ${fmt(b.lineHeight)}`);
    if (p.letterSpacingEm > b.letterSpacingEm || p.wordSpacingEm > b.wordSpacingEm) out.push("mehr Buchstaben- und Wortabstand");
    if (p.measureCh !== b.measureCh) out.push(`Zeilen höchstens ${p.measureCh} statt ${b.measureCh} Zeichen`);
    if (p.karoMm !== b.karoMm) out.push(`${p.karoMm}-mm-Karo statt ${b.karoMm} mm`);
    if (id === "adhs" || id === "ass") out.push("Ablauf-Leiste im Blattkopf");
    for (const [k, l] of [...FORM, ...HILFEN]) {
      if (p[k] !== b[k]) out.push(`${p[k] ? "+" : "−"} ${l}`);
    }
    return out;
  }

  /* ---------------------------------------------------------------- Zustand */
  const state = KW.createDefaultState();
  let aktiveVorlage = "prozent";
  const ui = { anleitung: true, offeneAufgaben: new Set(), zielAufgabe: null };

  let geladen = "";
  if (KW.decodeShareHash(location.hash, state)) {
    aktiveVorlage = "";
    geladen = "Stand aus dem Link geladen.";
  } else {
    try {
      const roh = localStorage.getItem(SPEICHER);
      if (roh && KW.sanitizeSharedState(state, JSON.parse(roh))) {
        aktiveVorlage = "";
        geladen = "Letzter Stand aus diesem Browser wiederhergestellt.";
      }
    } catch { /* kein Speicher (z. B. privater Modus) – dann eben frisch */ }
  }
  const qParams = new URLSearchParams(location.search);
  const qTab = qParams.get("tab");
  if (!geladen && ["eingabe", "fassung", "pruefen"].includes(qTab)) state.tab = qTab;

  /* Interne Material-Werkstatt-Knöpfe nur bei Picker, ?werkstatt=1 oder lokal über file: zeigen */
  const werkstattModus = qParams.get("picker") === "1" || qParams.get("werkstatt") === "1" || location.protocol === "file:";
  if (werkstattModus) {
    document.querySelectorAll("[data-werkstatt]").forEach(el => { el.hidden = false; });
  }

  let speicherTimer = 0;
  function merken() {
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(() => {
      try {
        const opts = {};
        for (const k of KW.OPT_KEYS) opts[k] = state.opts[k];
        localStorage.setItem(SPEICHER, JSON.stringify({
          profile: state.profile, opts, sheet: state.sheet, mode: state.mode,
          klassenarbeit: state.klassenarbeit, tab: state.tab, bwSim: state.bwSim
        }));
      } catch { /* Speicher voll oder gesperrt */ }
    }, 400);
  }

  /* ---------------------------------------------------------------- DOM */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const els = {
    edit: $("#kw-edit"),
    paper: $("#kw-paper"),
    fakten: $("#kw-fakten"),
    prevTitle: $("#kw-prev-title"),
    modeNote: $("#kw-mode-note"),
    status: $("#kw-status"),
    ka: $("#kw-ka"),
    kaZustand: $("#kw-ka-zustand"),
    kaBanner: $("#kw-ka-banner"),
    bw: $("#kw-bw"),
    cntAufgaben: $("#kw-cnt-aufgaben"),
    cntHinweise: $("#kw-cnt-hinweise"),
    exportFuss: $("#kw-export-fuss")
  };

  let statusTimer = 0;
  function setStatus(msg) {
    els.status.textContent = msg || "";
    els.status.classList.add("neu");
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => els.status.classList.remove("neu"), 2500);
  }

  const befunde = () => KW.analyzeWorksheet(state.sheet, state.profile, { klassenarbeit: state.klassenarbeit });
  const angepasst = () => KW.OPT_KEYS.filter(k => state.opts[k] !== PROFILES[state.profile][k]);

  /* ---------------------------------------------------------------- Bereich 1: Aufgaben */
  function renderEingabe() {
    const s = state.sheet;
    const ka = state.klassenarbeit;
    const vorlagen = Object.entries(PRESETS).map(([k, v]) =>
      `<button type="button" class="chip" data-vorlage="${k}" aria-pressed="${aktiveVorlage === k}">${esc(v.label)}</button>`).join("");

    const karten = s.tasks.map((t, i) => {
      const offen = ui.offeneAufgaben.has(i);
      const hilfenGefuellt = ["example", "given", "wanted", "answerStart", "vocab"].filter(f => String(t[f] || "").trim()).length;
      return `
      <div class="aufgabe-karte${ui.zielAufgabe === i ? " ziel" : ""}" data-t-idx="${i}" id="kw-aufgabe-${i}">
        <div class="aufgabe-kopf">
          <span class="aufgabe-nr">A${i + 1}</span>
          <input data-t-field="title" value="${esc(t.title)}" placeholder="Titel (optional)" aria-label="Titel von Aufgabe ${i + 1}">
          <input data-t-field="pts" value="${esc(t.pts)}" placeholder="P." aria-label="Punkte von Aufgabe ${i + 1}" inputmode="decimal">
          <span class="aufgabe-aktionen">
            <button type="button" class="icon-btn" data-t-move="-1" ${i === 0 ? "disabled" : ""} aria-label="Aufgabe ${i + 1} nach oben" title="nach oben">↑</button>
            <button type="button" class="icon-btn" data-t-move="1" ${i === s.tasks.length - 1 ? "disabled" : ""} aria-label="Aufgabe ${i + 1} nach unten" title="nach unten">↓</button>
            <button type="button" class="icon-btn weg" data-t-del ${s.tasks.length <= 1 ? "disabled" : ""} aria-label="Aufgabe ${i + 1} entfernen" title="entfernen">×</button>
          </span>
        </div>
        <div class="stapel">
          <div class="feld">
            <label for="kw-t${i}-text">Aufgabentext</label>
            <textarea id="kw-t${i}-text" rows="3" data-t-field="text" placeholder="Berechne … – Formeln in \\( … \\)">${esc(t.text)}</textarea>
          </div>
          <div class="feld">
            <label for="kw-t${i}-sub">Teilschritte <span class="m">– eine Zeile je Schritt, erscheinen als a), b), …</span></label>
            <textarea id="kw-t${i}-sub" rows="2" data-t-subtasks>${esc((t.subtasks || []).join("\n"))}</textarea>
          </div>
        </div>
        <details class="klapp" data-t-details ${offen ? "open" : ""}>
          <summary>Schreibfeld, Lösung und Hilfen ${hilfenGefuellt ? `<span class="badge b-sig">${hilfenGefuellt} Hilfe${hilfenGefuellt > 1 ? "n" : ""}</span>` : ""}</summary>
          <div class="klapp-inhalt">
            <div class="raster-2">
              <div class="feld"><label for="kw-t${i}-space">Schreibfeld</label>
                <select id="kw-t${i}-space" data-t-field="space">
                  <option value="karo" ${t.space === "karo" ? "selected" : ""}>Rechenkaro</option>
                  <option value="linien" ${t.space === "linien" ? "selected" : ""}>Schreiblinien</option>
                  <option value="blank" ${t.space === "blank" ? "selected" : ""}>Leeres Feld</option>
                  <option value="none" ${t.space === "none" ? "selected" : ""}>Kein Feld</option>
                </select></div>
              <div class="feld"><label for="kw-t${i}-mm">Höhe in mm</label>
                <input id="kw-t${i}-mm" type="number" min="15" max="120" step="5" data-t-field="spaceMm" value="${esc(t.spaceMm ?? 35)}"></div>
            </div>
            <div class="feld"><label for="kw-t${i}-sol">Lösung <span class="m">– nur auf dem Lösungsblatt</span></label>
              <textarea id="kw-t${i}-sol" rows="2" data-t-field="sol">${esc(t.sol || "")}</textarea></div>
            <div class="hilfen-gruppe${ka ? " gesperrt" : ""}">
              <div class="abschnitt">Inhaltliche Hilfen ${ka ? '<span class="badge b-sig">im Klassenarbeits-Modus nicht auf dem Blatt</span>' : '<span class="badge b-neutral">erscheinen nur mit passendem Baustein</span>'}</div>
              <div class="feld"><label for="kw-t${i}-ex">Musterbeispiel („So geht’s“)</label><input id="kw-t${i}-ex" data-t-field="example" value="${esc(t.example || "")}"></div>
              <div class="raster-2">
                <div class="feld"><label for="kw-t${i}-gv">Gegeben</label><input id="kw-t${i}-gv" data-t-field="given" value="${esc(t.given || "")}"></div>
                <div class="feld"><label for="kw-t${i}-ws">Gesucht</label><input id="kw-t${i}-ws" data-t-field="wanted" value="${esc(t.wanted || "")}"></div>
              </div>
              <div class="feld"><label for="kw-t${i}-as">Antwortsatz-Gerüst</label><input id="kw-t${i}-as" data-t-field="answerStart" value="${esc(t.answerStart || "")}" placeholder="Das Fahrrad kostet ______ €."></div>
              <div class="feld"><label for="kw-t${i}-vo">Eigenes Wortgeländer <span class="m">– Begriff = Erklärung; Begriff = Erklärung</span></label><input id="kw-t${i}-vo" data-t-field="vocab" value="${esc(t.vocab || "")}"></div>
            </div>
          </div>
        </details>
      </div>`;
    }).join("");

    return `
      <div class="bereich-kopf">
        <div class="st-kicker">1 · Aufgaben</div>
        <h1>Aufgaben eingeben oder importieren</h1>
        <p>Beispiel laden, Text aus Word/PDF einfügen oder eine JSON-Datei öffnen. Danach jede Aufgabe hier bearbeiten – die Vorschau rechts folgt sofort.</p>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Start</h2></div>
        <div class="abschnitt">Beispielblatt</div>
        <div class="chips">${vorlagen}</div>

        <div class="abschnitt">Import</div>
        <div class="import-zone" id="kw-dropzone">
          <textarea id="kw-raw" rows="5" placeholder="Aufgabe 1: Berechne …&#10;a) …&#10;b) …&#10;&#10;Aufgabe 2: …&#10;&#10;– oder JSON aus Material-Werkstatt / eduki-Paket hier einfügen oder als Datei hierher ziehen.">${esc(state.rawImport || "")}</textarea>
          <div class="knopfzeile">
            <button type="button" class="btn-primary" id="kw-do-import">Text übernehmen</button>
            <button type="button" class="btn-outline" id="kw-json-btn">JSON-Datei öffnen …</button>
            <input type="file" id="kw-json-file" accept=".json,application/json" hidden>
            <span class="m">Text ersetzt die Aufgaben, JSON das ganze Blatt.</span>
          </div>
        </div>

        <details class="klapp" id="kw-anleitung" ${ui.anleitung ? "open" : ""}>
          <summary>So funktioniert die Eingabe</summary>
          <div class="klapp-inhalt">
            <ul class="anleitung">
              <li><b>Aufgaben trennen:</b> Eine neue Aufgabe beginnt mit „Aufgabe 1“, „1.“ oder „1)“ am Zeilenanfang. Zeilen mit „a)“ bis „f)“ werden Teilschritte. Am Zeilenende getrennte Wörter („Fahr-“ / „rad“) fügt der Import wieder zusammen.</li>
              <li><b>Zahlen und Einheiten</b> einfach tippen: 7,50 €, 12 %, 6 m.</li>
              <li><b>Formeln</b> in <code>\\( … \\)</code> schreiben, zum Beispiel <code>\\(\\frac{2}{3}x - 4 = 8\\)</code>. Gängig: <code>\\frac{a}{b}</code>, <code>\\sqrt{x}</code>, <code>x^2</code>, <code>a_1</code>, <code>\\cdot</code>, <code>\\le</code>, <code>\\ge</code>, <code>\\pi</code>, <code>6\\text{ m}^2</code>. Eine Formel in einer eigenen Zeile: <code>\\[ … \\]</code>.</li>
              <li><b>Lücken</b> in Formeln: <code>\\(3 \\cdot 4 = [[12]]\\)</code> zeigt auf dem Aufgabenblatt ein leeres Kästchen, auf dem Lösungsblatt die 12.</li>
              <li><b>JSON:</b> Dateien aus der Material-Werkstatt und die Klarblatt-JSONs der eduki-Pakete (<code>…_klarblatt.json</code>). Übernommen werden Kopf, Aufgaben, Teilschritte, Punkte, Schreibfelder, Lösungen, Wortgeländer und Gegeben/Gesucht.</li>
              <li><b>Gespeichert</b> wird nur in diesem Browser. Zum Weitergeben: „Link mit diesem Stand“ oder eine Datei exportieren.</li>
            </ul>
          </div>
        </details>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Blattkopf</h2></div>
        <div class="stapel">
          <div class="feld"><label for="kw-s-title">Titel</label><input id="kw-s-title" data-s-field="title" value="${esc(s.title)}"></div>
          <div class="raster-3">
            <div class="feld"><label for="kw-s-sub">Fach / Klasse</label><input id="kw-s-sub" data-s-field="sub" value="${esc(s.sub)}"></div>
            <div class="feld"><label for="kw-s-meta">Dauer / Hinweis</label><input id="kw-s-meta" data-s-field="meta" value="${esc(s.meta)}"></div>
            <div class="feld"><label for="kw-s-tools">Hilfsmittel</label><input id="kw-s-tools" data-s-field="tools" value="${esc(s.tools)}"></div>
          </div>
          <p class="hinweis">Name, Klasse und Datum tragen die Lernenden auf dem Blatt ein. Schulname und Lehrkraft erscheinen nirgends.</p>
        </div>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Aufgaben <span class="pill-cnt">${s.tasks.length}</span></h2></div>
        ${karten}
        <button type="button" class="add-row" id="kw-add-task" ${s.tasks.length >= MAX_AUFGABEN ? "disabled" : ""}>+ Aufgabe hinzufügen</button>
      </div>`;
  }

  /* ---------------------------------------------------------------- Bereich 2: Fassung */
  function bausteinHtml([key, label, erkl], istHilfe) {
    const gesperrt = istHilfe && state.klassenarbeit;
    const an = gesperrt ? false : Boolean(state.opts[key]);
    return `<button type="button" class="baustein${istHilfe ? " hilfe" : ""}" role="switch" data-opt="${key}" aria-checked="${an}" ${gesperrt ? 'disabled aria-disabled="true"' : ""}>
      <span class="spur" aria-hidden="true"></span>
      <span><strong>${esc(label)}</strong><span class="erkl">${gesperrt ? "Im Klassenarbeits-Modus aus." : esc(erkl)}</span></span>
    </button>`;
  }

  function renderFassung() {
    const o = state.opts;
    const geaendert = angepasst();
    const profile = Object.values(PROFILES).map(p => {
      const an = state.profile === p.id;
      const aend = profilAenderungen(p.id);
      return `<button type="button" class="profil-zeile" role="radio" aria-checked="${an}" data-profil="${p.id}">
        <span class="radio" aria-hidden="true"></span>
        <span><span class="profil-name">${esc(p.label)}</span><br><span class="profil-kurz">${esc(p.shortDesc)}</span></span>
        ${an ? `<span class="profil-detail">
          <span>${esc(p.idee)}</span>
          ${aend.length ? `<span><b>Ändert gegenüber Basis:</b></span><span class="ae">${aend.map(a => {
            const gesperrt = state.klassenarbeit && a.startsWith("+") && HILFEN.some(([, l]) => a === `+ ${l}`);
            return `<span class="badge ${gesperrt ? "b-sig" : a.startsWith("−") ? "b-neutral" : "b-acc"}">${esc(a)}${gesperrt ? " · aus (Klassenarbeit)" : ""}</span>`;
          }).join("")}</span>` : ""}
          <span><b>Ändert nicht:</b> Aufgabentext, Zahlen, Punkte, Schwierigkeit.</span>
        </span>` : ""}
      </button>`;
    }).join("");

    const sel = (id, label, werte, aktuell, einheit) => `
      <div class="feld"><label for="${id}">${label}</label>
        <select id="${id}">${werte.map(v => `<option value="${v}" ${Number(aktuell) === v ? "selected" : ""}>${fmt(v)}${einheit}</option>`).join("")}
        ${werte.includes(Number(aktuell)) ? "" : `<option value="${aktuell}" selected>${fmt(aktuell)}${einheit}</option>`}</select></div>`;

    return `
      <div class="bereich-kopf">
        <div class="st-kicker">2 · Fassung</div>
        <h1>Fassung und Bausteine wählen</h1>
        <p>Ein Profil setzt Startwerte für Schrift, Abstände und Bausteine. Es ist kein Rezept für eine Diagnose: Wählen Sie, was der Schülerin oder dem Schüler hilft, und schalten Sie Bausteine einzeln um. Auf dem Blatt erscheint kein Profilname.</p>
      </div>

      <div class="grenze" id="kw-grenze">
        <div class="karte-kopf">
          <h2>Nachteilsausgleich oder inhaltliche Hilfe?</h2>
          <button type="button" class="ka-schalter" data-ka-toggle role="switch" aria-checked="${state.klassenarbeit}">
            <span class="spur" aria-hidden="true"></span>Klassenarbeits-Modus <span class="zustand">${state.klassenarbeit ? "an" : "aus"}</span>
          </button>
        </div>
        <div class="grenze-raster">
          <div class="form"><b>Form – Nachteilsausgleich</b>Schriftgröße, Abstände, Rahmen, Sinnzeilen, Kästchen, Karo, Kontrast, mehr Zeit. Die Anforderung bleibt gleich.</div>
          <div class="inhalt"><b>Inhalt – Hilfe zur Lösung</b>Musterbeispiel, Gegeben/Gesucht, Antwortsatz-Gerüst, Wortgeländer. Sie nehmen einen Teil des Lösungswegs vorweg.</div>
        </div>
        <p class="hinweis">In Klassenarbeiten gehören inhaltliche Hilfen nur hinein, wenn sie für alle gelten oder die Förderplanung sie ausdrücklich vorsieht; was im Einzelfall gilt, regeln Förderplan und Erlasslage. Der Modus schaltet die vier Hilfen in Vorschau und allen Exporten ab. Teilschritte im Aufgabentext bleiben stehen – der Prüfer weist darauf hin.</p>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Profil</h2>${geaendert.length ? `<span class="badge b-sig">${geaendert.length} Abweichung${geaendert.length > 1 ? "en" : ""} vom Profil</span>` : `<span class="badge b-ok">Profil-Standard</span>`}</div>
        <div class="profil-liste" role="radiogroup" aria-label="Profil">${profile}</div>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Maße</h2>${geaendert.length ? `<button type="button" class="btn-leise" id="kw-reset">Auf Profil-Standard zurücksetzen</button>` : ""}</div>
        <div class="raster-3">
          ${sel("kw-font-pt", "Schrift", [11, 12, 12.5, 13, 13.5, 14, 16, 17, 18], o.fontPt, " pt")}
          ${sel("kw-line", "Zeilenabstand", [1.3, 1.4, 1.45, 1.5, 1.55, 1.6, 1.8], o.lineHeight, "")}
          ${sel("kw-karo-mm", "Karo-Raster", [5, 7, 10], o.karoMm, " mm")}
        </div>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Bausteine</h2></div>
        <div class="abschnitt">Form <span class="badge b-acc">Nachteilsausgleich</span></div>
        <div class="bausteine">${FORM.map(b => bausteinHtml(b, false)).join("")}</div>
        <div class="abschnitt">Inhaltliche Hilfen <span class="badge b-sig">nicht für Klassenarbeiten</span></div>
        <div class="bausteine">${HILFEN.map(b => bausteinHtml(b, true)).join("")}</div>
        <p class="hinweis" style="margin-top:10px">Ob ein Baustein etwas zeigt, hängt auch von den Aufgaben ab: Das Musterbeispiel braucht einen Eintrag „Musterbeispiel“, Gegeben/Gesucht die beiden Felder. Das Wortgeländer nutzt eigene Einträge und erkennt typische Stolperwörter selbst.</p>
      </div>`;
  }

  /* ---------------------------------------------------------------- Bereich 3: Prüfen & KI */
  function integritaetHtml() {
    const r = KW.evaluateAiResponse(state.sheet.tasks, state.aiOutput);
    if (!r) return "";
    if (r.ok) {
      return `<div class="befund ok"><div class="befund-kopf"><span class="befund-titel">Zahlen, Einheiten und Formeln stimmen mit dem Original überein.</span><span class="badge b-ok">geprüft</span></div>
        <div class="befund-text">Geprüft werden Zahlen mit Vorzeichen, Zahl-Einheit-Paare und Formeln. Den Wortlaut prüft das nicht – bitte trotzdem gegenlesen, besonders Wörter wie „mindestens“, „jeweils“, „um … mehr als“.</div></div>`;
    }
    const m = [];
    if (r.structureError) m.push(r.structureError);
    if (r.numDiff.missing.length) m.push(`Fehlende Zahlen: ${r.numDiff.missing.join(", ")}`);
    if (r.numDiff.added.length) m.push(`Neue Zahlen: ${r.numDiff.added.join(", ")}`);
    if (r.unitDiff.missing.length) m.push(`Fehlende Einheiten: ${r.unitDiff.missing.join(", ")}`);
    if (r.unitDiff.added.length) m.push(`Zusätzliche Einheiten: ${r.unitDiff.added.join(", ")}`);
    if (r.pairDiff.missing.length) m.push(`Zahl-Einheit-Paare fehlen: ${r.pairDiff.missing.join(", ")}`);
    if (r.pairDiff.added.length) m.push(`Zahl-Einheit-Paare neu: ${r.pairDiff.added.join(", ")}`);
    if (r.texDiff.missing.length) m.push(`Fehlende Formeln: ${r.texDiff.missing.join(" | ")}`);
    if (r.texDiff.added.length) m.push(`Zusätzliche Formeln: ${r.texDiff.added.join(" | ")}`);
    return `<div class="befund err"><div class="befund-kopf"><span class="befund-titel">Die KI-Fassung weicht vom Original ab.</span><span class="badge b-err">prüfen</span></div>
      <ul class="befund-text" style="margin:4px 0 0;padding-left:18px">${m.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
  }

  function renderPruefen() {
    const liste = befunde();
    const n = { err: 0, warn: 0, ok: 0 };
    liste.forEach(b => { n[b.severity]++; });
    const items = liste.length ? liste.map(b => `
      <div class="befund ${b.severity}">
        <div class="befund-kopf"><span class="befund-titel">${esc(b.title)}</span><span class="badge ${b.severity === "err" ? "b-err" : b.severity === "warn" ? "b-warn" : "b-ok"}">${esc(b.code)}</span></div>
        <div class="befund-text">${esc(b.msg)}</div>
        <div class="befund-tipp">Vorschlag: ${esc(b.tip)}${Number.isInteger(b.taskIdx) ? ` · <button type="button" class="verweis" data-zur-aufgabe="${b.taskIdx}">zu Aufgabe ${b.taskIdx + 1}</button>` : ""}</div>
      </div>`).join("")
      : `<div class="befund ok"><div class="befund-titel">Keine sprachlichen oder strukturellen Stolpersteine gefunden.</div></div>`;

    const prompt = KW.buildAiPromptForProfile(state.sheet, state.profile);
    const pruef = KW.evaluateAiResponse(state.sheet.tasks, state.aiOutput);
    const uebernehmbar = Boolean(String(state.aiOutput || "").trim()) && KW.parseAiAdaptedOutput(state.aiOutput, state.sheet.tasks) !== null;

    return `
      <div class="bereich-kopf">
        <div class="st-kicker">3 · Prüfen</div>
        <h1>Stolpersteine prüfen, Sprache entlasten</h1>
        <p>Der Prüfer arbeitet ohne KI und schreibt nichts um. Ob sprachliche Vereinfachung Mathematikleistungen verbessert, ist in Studien uneinheitlich – die Entscheidung bleibt bei Ihnen.</p>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>Stolperstein-Prüfer</h2>
          <span class="zaehler"><span class="badge b-err">${n.err} kritisch</span><span class="badge b-warn">${n.warn} Hinweise</span><span class="badge b-ok">${n.ok} Info</span></span></div>
        <p>Sucht nach sehr langen Sätzen (ab 16 Wörtern), Schachtelsätzen, Passiv, indirekten Fragen, fehlenden Operatoren, fehlendem Schreibfeld und typischen Stolperwörtern. Das sind Faustregeln; ein Treffer ist ein Anlass zum Hinsehen, kein Fehler.</p>
        <div class="befunde">${items}</div>
      </div>

      <div class="karte">
        <div class="karte-kopf"><h2>KI-Sprachbrücke <span class="badge b-neutral">optional</span></h2></div>
        <p>Nur nötig, wenn Sie lange Texte sprachlich entzerren wollen; für Schrift, Abstände und Karo braucht es keine KI. Die Werkstatt sendet nichts: Sie kopieren den Prompt selbst in das KI-Werkzeug Ihrer Schule (z. B. telli, fobizz, AIS.chat). Er enthält nur die Aufgabentexte und das gewählte Profil, keine Namen.</p>
        <div class="abschnitt">Schritt 1 · Prompt kopieren</div>
        <pre class="kw-pre" id="kw-prompt">${esc(prompt)}</pre>
        <div class="knopfzeile" style="margin-top:8px"><button type="button" class="btn-primary" id="kw-copy-prompt">Prompt kopieren</button></div>
        <div class="abschnitt">Schritt 2 · Antwort einfügen und prüfen lassen</div>
        <textarea id="kw-ai-paste" rows="6" style="width:100%" placeholder="Antwort der KI hier einfügen. Zahlen, Einheiten und Formeln werden sofort mit dem Original verglichen.">${esc(state.aiOutput || "")}</textarea>
        <div id="kw-ai-integrity" style="margin-top:8px">${integritaetHtml()}</div>
        <div class="abschnitt">Schritt 3 · Übernehmen</div>
        <div class="knopfzeile">
          <button type="button" class="${pruef && !pruef.ok ? "btn-outline warn" : "btn-outline"}" id="kw-apply-ai" ${uebernehmbar ? "" : "disabled"}>${pruef && !pruef.ok ? "Trotz Abweichung übernehmen" : "Geprüfte Texte ins Blatt übernehmen"}</button>
          <span class="m">Ersetzt Aufgabentexte, Teilschritte und Wortgeländer; Lösungen und Punkte bleiben.</span>
        </div>
      </div>`;
  }

  /* ---------------------------------------------------------------- Rendern */
  function renderEdit() {
    const t = state.tab;
    els.edit.setAttribute("aria-labelledby", `tab-${t}`);
    els.edit.innerHTML = t === "fassung" ? renderFassung() : t === "pruefen" ? renderPruefen() : renderEingabe();
    if (t === "eingabe") bindEingabe();
    else if (t === "fassung") bindFassung();
    else bindPruefen();
  }

  function renderTopbar() {
    $$(".nav [data-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === state.tab)));
    const ka = state.klassenarbeit;
    els.ka.setAttribute("aria-checked", String(ka));
    els.kaZustand.textContent = ka ? "an" : "aus";
    els.kaBanner.hidden = !ka;
    $$("[data-mode]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode)));
    els.bw.setAttribute("aria-pressed", String(state.bwSim));
  }

  function renderVorschau() {
    const liste = befunde();
    const warn = liste.filter(b => b.severity !== "ok").length;
    const p = PROFILES[state.profile] || PROFILES.basis;
    const s = state.sheet;
    els.cntAufgaben.textContent = String(s.tasks.length);
    els.cntHinweise.textContent = String(warn);
    els.cntHinweise.className = `pill-cnt${warn ? " warn" : " leer"}`;
    els.prevTitle.textContent = s.title || "Arbeitsblatt";
    const ab = angepasst().length;
    els.fakten.innerHTML = [
      [esc(p.label.split(" · ")[0]) + (ab ? "*" : ""), ab ? "Fassung (angepasst)" : "Fassung"],
      [`${fmt(state.opts.fontPt)} pt`, "Schrift"],
      [`${state.opts.karoMm} mm`, "Karo"],
      [String(s.tasks.length), s.tasks.length === 1 ? "Aufgabe" : "Aufgaben"],
      [String(warn), "Hinweise"],
      [state.klassenarbeit ? "an" : "aus", "Klassenarbeit"]
    ].map(([b, l]) => `<div><b>${b}</b><span>${esc(l)}</span></div>`).join("");
    els.modeNote.textContent = state.bwSim ? "Graustufen mit hartem Kontrast – so etwa sieht eine Schulkopie aus." : "";
    els.exportFuss.textContent = `Exportiert wird das ${state.mode === "loesung" ? "Lösungsblatt" : "Aufgabenblatt"}${state.klassenarbeit ? " im Klassenarbeits-Modus (ohne inhaltliche Hilfen)" : ""}. Kein Profil- oder Diagnosename auf dem Blatt und in den Dateinamen. Für PDF: Drucken → „Als PDF speichern“.`;
    els.paper.classList.toggle("is-bw-sim", state.bwSim);
    els.paper.innerHTML = KW.renderSheetHtml(state, state.mode);
  }

  function alles() {
    renderTopbar();
    renderEdit();
    renderVorschau();
    merken();
  }

  function nurVorschau() {
    renderVorschau();
    merken();
  }

  /* ---------------------------------------------------------------- Bindungen */
  function ladeSheet(neu, meldung) {
    state.sheet = neu;
    ui.offeneAufgaben.clear();
    ui.zielAufgabe = null;
    alles();
    setStatus(meldung);
  }

  function importBericht(sheet, quelle) {
    const r = KW.describeImport(sheet);
    const teile = [`${r.tasks} Aufgabe${r.tasks === 1 ? "" : "n"}`];
    if (r.subtasks) teile.push(`${r.subtasks} Teilschritte`);
    if (r.solutions) teile.push(`${r.solutions} Lösungen`);
    if (r.vocab) teile.push(`${r.vocab}× Wortgeländer`);
    if (r.givenWanted) teile.push(`${r.givenWanted}× Gegeben/Gesucht`);
    if (r.examples) teile.push(`${r.examples} Musterbeispiele`);
    return `${quelle}: ${teile.join(", ")} übernommen.`;
  }

  function importiereJsonText(txt, quelle) {
    try {
      const sheet = KW.importMaterialWerkstattJson(JSON.parse(txt));
      aktiveVorlage = "";
      ladeSheet(sheet, importBericht(sheet, quelle));
    } catch (err) {
      setStatus(err instanceof SyntaxError ? "Die Datei ist kein gültiges JSON." : err.message);
    }
  }

  function bindEingabe() {
    const root = els.edit;
    $$("[data-vorlage]", root).forEach(b => b.addEventListener("click", () => {
      const p = PRESETS[b.dataset.vorlage];
      aktiveVorlage = b.dataset.vorlage;
      ladeSheet(KW.clone(p.data), `Beispiel „${p.label}“ geladen.`);
    }));

    const raw = $("#kw-raw", root);
    raw.addEventListener("input", () => { state.rawImport = raw.value; });
    $("#kw-do-import", root).addEventListener("click", () => {
      const txt = raw.value.trim();
      if (!txt) { setStatus("Erst Text einfügen."); raw.focus(); return; }
      if (txt.startsWith("{")) { importiereJsonText(txt, "JSON"); return; }
      const tasks = KW.parseRawWorksheetText(txt);
      if (!tasks.length) { setStatus("Keine Aufgaben erkannt."); return; }
      aktiveVorlage = "";
      ladeSheet({ ...state.sheet, tasks }, importBericht({ tasks }, "Rohtext"));
    });

    const file = $("#kw-json-file", root);
    $("#kw-json-btn", root).addEventListener("click", () => file.click());
    const leseDatei = async (f) => {
      if (!f) return;
      if (f.size > 5_000_000) { setStatus("Datei ist zu groß (über 5 MB)."); return; }
      importiereJsonText(await f.text(), `„${f.name}“`);
    };
    file.addEventListener("change", () => leseDatei(file.files?.[0]));
    const zone = $("#kw-dropzone", root);
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("drueber"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("drueber"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("drueber");
      leseDatei(e.dataTransfer?.files?.[0]);
    });

    const anl = $("#kw-anleitung", root);
    anl.addEventListener("toggle", () => { ui.anleitung = anl.open; });

    $$("[data-s-field]", root).forEach(inp => inp.addEventListener("input", () => {
      state.sheet[inp.dataset.sField] = inp.value;
      aktiveVorlage = "";
      nurVorschau();
    }));

    $$("[data-t-idx]", root).forEach(card => {
      const i = Number(card.dataset.tIdx);
      const task = state.sheet.tasks[i];
      $$("[data-t-field]", card).forEach(inp => {
        inp.addEventListener(inp.tagName === "SELECT" ? "change" : "input", () => {
          const f = inp.dataset.tField;
          task[f] = f === "spaceMm" ? KW.clampNum(inp.value, 15, 120, 35) : inp.value;
          nurVorschau();
        });
      });
      const sub = $("[data-t-subtasks]", card);
      sub.addEventListener("input", () => {
        task.subtasks = sub.value.split("\n").map(x => x.trim()).filter(Boolean);
        nurVorschau();
      });
      const det = $("[data-t-details]", card);
      det.addEventListener("toggle", () => { if (det.open) ui.offeneAufgaben.add(i); else ui.offeneAufgaben.delete(i); });
      $$("[data-t-move]", card).forEach(b => b.addEventListener("click", () => {
        const j = i + Number(b.dataset.tMove);
        const t = state.sheet.tasks;
        if (j < 0 || j >= t.length) return;
        [t[i], t[j]] = [t[j], t[i]];
        ui.offeneAufgaben.clear();
        alles();
        $(`#kw-aufgabe-${j} [data-t-move="${b.dataset.tMove}"]`)?.focus();
        setStatus(`Aufgabe ${i + 1} ist jetzt Aufgabe ${j + 1}.`);
      }));
      $("[data-t-del]", card).addEventListener("click", () => {
        if (state.sheet.tasks.length <= 1) return;
        state.sheet.tasks.splice(i, 1);
        ui.offeneAufgaben.clear();
        alles();
        setStatus(`Aufgabe ${i + 1} entfernt.`);
      });
    });

    $("#kw-add-task", root).addEventListener("click", () => {
      if (state.sheet.tasks.length >= MAX_AUFGABEN) return;
      state.sheet.tasks.push({
        title: "", pts: "", text: "", subtasks: [], example: "", given: "", wanted: "",
        vocab: "", answerStart: "", sol: "", space: "karo", spaceMm: 35
      });
      alles();
      const n = state.sheet.tasks.length - 1;
      $(`#kw-t${n}-text`)?.focus();
      setStatus(`Aufgabe ${n + 1} angelegt.`);
    });

    if (ui.zielAufgabe !== null) {
      const ziel = $(`#kw-aufgabe-${ui.zielAufgabe}`, root);
      ziel?.scrollIntoView({ block: "center" });
      $(`#kw-t${ui.zielAufgabe}-text`, root)?.focus({ preventScroll: true });
      ui.zielAufgabe = null;
    }
  }

  function setzeKlassenarbeit(an) {
    state.klassenarbeit = an;
    const fokus = document.activeElement?.hasAttribute?.("data-ka-toggle");
    alles();
    if (fokus) $("[data-ka-toggle]")?.focus();
    setStatus(an
      ? "Klassenarbeits-Modus an: Musterbeispiel, Gegeben/Gesucht, Antwortsatz-Gerüst und Wortgeländer sind aus."
      : "Klassenarbeits-Modus aus: Die inhaltlichen Hilfen folgen wieder der Fassung.");
  }

  function bindFassung() {
    const root = els.edit;
    $$("[data-profil]", root).forEach(b => b.addEventListener("click", () => {
      KW.applyProfileDefaults(state, b.dataset.profil);
      alles();
      $(`[data-profil="${state.profile}"]`)?.focus();
      setStatus(`Fassung „${PROFILES[state.profile].label}“ gewählt.`);
    }));
    $(".profil-liste", root).addEventListener("keydown", (e) => {
      if (!["ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault();
      const ids = Object.keys(PROFILES);
      const i = ids.indexOf(state.profile);
      const n = ids[(i + (e.key === "ArrowDown" ? 1 : ids.length - 1)) % ids.length];
      $(`[data-profil="${n}"]`, root).click();
    });
    $$("[data-opt]", root).forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.opt;
      state.opts[k] = !state.opts[k];
      alles();
      $(`[data-opt="${k}"]`)?.focus();
      setStatus(`${ALLE_BAUSTEINE[k]}: ${state.opts[k] ? "an" : "aus"}.`);
    }));
    const num = (id, key) => $(`#${id}`, root).addEventListener("change", (e) => {
      state.opts[key] = Number(e.target.value);
      alles();
      $(`#${id}`)?.focus();
    });
    num("kw-font-pt", "fontPt");
    num("kw-line", "lineHeight");
    num("kw-karo-mm", "karoMm");
    $("#kw-reset", root)?.addEventListener("click", () => {
      KW.applyProfileDefaults(state, state.profile);
      alles();
      setStatus(`Auf die Standardwerte von „${PROFILES[state.profile].label}“ zurückgesetzt.`);
    });
    $("[data-ka-toggle]", root).addEventListener("click", () => setzeKlassenarbeit(!state.klassenarbeit));
  }

  function bindPruefen() {
    const root = els.edit;
    $$("[data-zur-aufgabe]", root).forEach(b => b.addEventListener("click", () => {
      ui.zielAufgabe = Number(b.dataset.zurAufgabe);
      ui.offeneAufgaben.add(ui.zielAufgabe);
      state.tab = "eingabe";
      alles();
    }));
    $("#kw-copy-prompt", root).addEventListener("click", async () => {
      const ok = await KW.copyPlainOrRich($("#kw-prompt", root).textContent);
      setStatus(ok ? "Prompt kopiert." : "Kopieren blockiert – bitte den Text oben markieren und kopieren.");
    });
    const paste = $("#kw-ai-paste", root);
    const apply = $("#kw-apply-ai", root);
    paste.addEventListener("input", () => {
      state.aiOutput = paste.value;
      $("#kw-ai-integrity", root).innerHTML = integritaetHtml();
      const pruef = KW.evaluateAiResponse(state.sheet.tasks, state.aiOutput);
      const ok = Boolean(paste.value.trim()) && KW.parseAiAdaptedOutput(state.aiOutput, state.sheet.tasks) !== null;
      apply.disabled = !ok;
      const abw = pruef && !pruef.ok;
      apply.className = abw ? "btn-outline warn" : "btn-outline";
      apply.textContent = abw ? "Trotz Abweichung übernehmen" : "Geprüfte Texte ins Blatt übernehmen";
    });
    apply.addEventListener("click", () => {
      const neu = KW.parseAiAdaptedOutput(state.aiOutput, state.sheet.tasks);
      if (!neu) { setStatus("Keine passenden „Aufgabe 1:“-Blöcke in der Antwort gefunden."); return; }
      state.sheet.tasks = neu;
      state.tab = "eingabe";
      alles();
      setStatus("KI-Fassung übernommen. Bitte die Vorschau gegenlesen.");
    });
  }

  /* ---------------------------------------------------------------- Exporte */
  async function exportiere(act) {
    const name = (ext, o) => KW.exportFileName(state, ext, o);
    if (act === "print") {
      window.print();
    } else if (act === "dl-docx") {
      const bytes = KW.buildDocxBytes(state, state.mode);
      KW.downloadBlob(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), name("docx"));
      setStatus(`Word-Datei „${name("docx")}“ erzeugt.`);
    } else if (act === "copy-word") {
      const ok = await KW.copyPlainOrRich(KW.buildPlainTextSheet(state, state.mode), KW.buildWordClipboardHtml(state, state.mode));
      setStatus(ok ? "Blatt kopiert (HTML mit MathML und reiner Text) – in Word einfügen." : "Kopieren blockiert.");
    } else if (act === "dl-html") {
      KW.downloadText(KW.buildStandalonePrintableHtml(state, state.mode), name("html"), "text/html;charset=utf-8");
      setStatus(`HTML-Datei „${name("html")}“ erzeugt.`);
    } else if (act === "dl-werkstatt-json") {
      KW.downloadText(JSON.stringify(KW.buildMaterialWerkstattDoc(state, state.mode), null, 2), name("json", { werkstatt: true }), "application/json;charset=utf-8");
      setStatus("Werkstatt-JSON erzeugt.");
    } else if (act === "handoff-werkstatt") {
      const doc = KW.buildMaterialWerkstattDoc(state, state.mode);
      // Direktübergabe nur an ein Fenster derselben Herkunft (http/https), nie an "*".
      if (window.opener && !window.opener.closed && (location.protocol === "http:" || location.protocol === "https:")) {
        try {
          window.opener.postMessage({ source: "gw-fw-handoff", kind: "werkstatt-doc", payload: doc }, location.origin);
          setStatus("An das geöffnete Material-Werkstatt-Fenster übergeben.");
          return;
        } catch { /* weiter mit Datei */ }
      }
      KW.downloadText(JSON.stringify(doc, null, 2), name("json", { werkstatt: true }), "application/json;charset=utf-8");
      setStatus("Kein Material-Werkstatt-Fenster offen – als Werkstatt-JSON gespeichert (dort über „Laden“ öffnen).");
    } else if (act === "share") {
      try {
        const kodiert = KW.encodeSharePayload(state);
        if (kodiert.length + 3 > KW.SHARE_MAX) { setStatus("Das Blatt ist für einen Link zu groß – bitte als Datei weitergeben."); return; }
        const basis = location.href.split("#")[0];
        history.replaceState(null, "", `#s=${kodiert}`);
        const ok = await KW.copyPlainOrRich(`${basis}#s=${kodiert}`);
        setStatus(ok ? "Link kopiert. Der Stand steckt im Link selbst; nichts wurde hochgeladen." : "Stand steht jetzt in der Adresszeile – Adresse kopieren oder als Lesezeichen sichern.");
      } catch {
        setStatus("Link konnte nicht erzeugt werden.");
      }
    }
  }

  /* ---------------------------------------------------------------- Global */
  $$(".nav [data-tab]").forEach(b => b.addEventListener("click", () => {
    state.tab = b.dataset.tab;
    alles();
  }));
  $(".nav").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const tabs = ["eingabe", "fassung", "pruefen"];
    const i = tabs.indexOf(state.tab);
    state.tab = tabs[(i + (e.key === "ArrowRight" ? 1 : 2)) % 3];
    alles();
    $(`#tab-${state.tab}`).focus();
  });
  $$("[data-mode]").forEach(b => b.addEventListener("click", () => {
    state.mode = b.dataset.mode;
    renderTopbar();
    nurVorschau();
  }));
  els.bw.addEventListener("click", () => {
    state.bwSim = !state.bwSim;
    renderTopbar();
    nurVorschau();
  });
  els.ka.addEventListener("click", () => setzeKlassenarbeit(!state.klassenarbeit));
  $$("[data-goto]").forEach(b => b.addEventListener("click", () => {
    state.tab = b.dataset.goto;
    alles();
    const ziel = b.dataset.ziel && document.getElementById(b.dataset.ziel);
    ziel?.scrollIntoView({ block: "start" });
  }));
  $$("[data-act]").forEach(b => b.addEventListener("click", () => exportiere(b.dataset.act)));

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key.toLowerCase();
    const tabs = { 1: "eingabe", 2: "fassung", 3: "pruefen" };
    if (tabs[k]) { state.tab = tabs[k]; alles(); }
    else if (k === "l") { state.mode = state.mode === "loesung" ? "aufgabe" : "loesung"; renderTopbar(); nurVorschau(); setStatus(state.mode === "loesung" ? "Lösungsblatt" : "Aufgabenblatt"); }
    else if (k === "s") { els.bw.click(); }
    else if (k === "k") { setzeKlassenarbeit(!state.klassenarbeit); }
    else return;
    e.preventDefault();
  });

  alles();
  setStatus(geladen || "Bereit. Beispielblatt geladen – eigene Aufgaben unter 1 eingeben oder importieren.");
})();
