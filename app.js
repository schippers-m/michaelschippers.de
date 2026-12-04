/* ==========================================================================
   michaelschippers.de — v2 „Instrument", Fassung 09/2026
   Kein Framework, keine externen Requests. Alles hier ist Zusatz: Ohne
   Skript bleibt jede Seite lesbar und navigierbar (siehe styles.css, html.js).
   1. Menü (mobil)          2. Randspalte (Fortschritt + aktiver Abschnitt)
   3. Einblenden            4. Filter und Aufklapper der Werkzeug-Seiten
   5. Beispiel kopieren     6. Die Klammer auf der Startseite
   ========================================================================== */

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 1. Menü ---------- */
(() => {
  const toggle = document.querySelector('.menu-toggle');
  const menu = document.querySelector('.menu');
  if (!toggle || !menu) return;
  const label = toggle.textContent;

  const setOpen = (open, focusToggle) => {
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.textContent = open ? 'Schließen' : label;
    if (!open && focusToggle) toggle.focus();
  };
  toggle.addEventListener('click', () => setOpen(!menu.classList.contains('is-open')));
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.classList.contains('is-open')) setOpen(false, true);
  });
  // Klick außerhalb schließt; im breiten Fenster gibt es kein Klappmenü.
  document.addEventListener('click', e => {
    if (menu.classList.contains('is-open') && !menu.contains(e.target) && e.target !== toggle) setOpen(false);
  });
  window.matchMedia('(min-width: 901px)').addEventListener('change', e => { if (e.matches) setOpen(false); });
})();

/* ---------- 2. Randspalte: Lesefortschritt und aktiver Abschnitt ---------- */
(() => {
  const rail = document.querySelector('.rail');
  const line = document.querySelector('.rail-line');
  const marks = [...document.querySelectorAll('.rail-items a')];
  if (!rail || !line) return;

  const targets = marks
    .map(a => ({ a, el: document.querySelector(a.getAttribute('href')) }))
    .filter(t => t.el);
  const papers = [...document.querySelectorAll('.invert')];

  let queued = false;
  const update = () => {
    queued = false;
    const h = document.documentElement.scrollHeight - window.innerHeight;
    const p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
    line.style.setProperty('--progress', (p * 100).toFixed(2) + '%');

    let active = targets[0];
    const probe = window.innerHeight * 0.36;
    targets.forEach(t => { if (t.el.getBoundingClientRect().top <= probe) active = t; });
    // Am Seitenende gilt der letzte Abschnitt, auch wenn er kurz ist.
    if (h > 0 && window.scrollY >= h - 4) active = targets[targets.length - 1];
    targets.forEach(t => t.a.classList.toggle('is-active', t === active));

    // Steht die Randspalte gerade vor der Papierfläche, dreht sie die Farben um.
    const mid = window.innerHeight / 2;
    rail.classList.toggle('on-paper', papers.some(sec => {
      const r = sec.getBoundingClientRect();
      return r.top < mid && r.bottom > mid;
    }));
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
})();

/* ---------- 3. Einblenden ---------- */
(() => {
  const items = [...document.querySelectorAll('.rise')];
  if (!items.length) return;
  const show = i => i.classList.add('is-in');
  if (reduced || !('IntersectionObserver' in window)) { items.forEach(show); return; }
  // Was beim Laden schon im Fenster steht, erscheint sofort — kein Flackern.
  items.forEach(i => { if (i.getBoundingClientRect().top < window.innerHeight) show(i); });
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.04 });
  items.forEach(i => { if (!i.classList.contains('is-in')) io.observe(i); });
  // Sprungziele nicht verstecken: nach einem Ankersprung alles bis dorthin zeigen.
  const showUpTo = () => {
    items.forEach(i => { if (i.getBoundingClientRect().top < window.innerHeight) show(i); });
  };
  window.addEventListener('hashchange', () => requestAnimationFrame(showUpTo));
  window.addEventListener('load', showUpTo);
})();

/* ---------- 4. Filter und Aufklapper (Werkzeuge, Operatoren, Prompt-Pakete) ----------
   Filter: Knöpfe mit aria-pressed, Pakete ([data-paket]) oder Katalogzeilen
   ([data-kat]) werden per hidden ausgeblendet, eine Statuszeile sagt, wie viel
   gerade zu sehen ist. Springt ein Anker auf ein ausgeblendetes Ziel, wird der
   Filter zurückgesetzt; ein Ziel-<details> wird dabei geöffnet. */
(() => {
  const bar = document.querySelector('.filter-bar');
  if (!bar) return;
  const btns = [...bar.querySelectorAll('[data-filter]')];
  const pakete = [...document.querySelectorAll('[data-paket]')];
  const zeilen = pakete.length ? [] : [...document.querySelectorAll('[data-kat]')];
  if (!pakete.length && !zeilen.length) return;
  const status = bar.querySelector('.filter-status');
  const einheit = bar.dataset.einheit || 'Einträge';
  const karte = bar.dataset.karte || 'article';
  const total = pakete.length
    ? pakete.reduce((n, p) => n + p.querySelectorAll(karte).length, 0)
    : zeilen.length;

  const apply = f => {
    btns.forEach(b => b.setAttribute('aria-pressed', b.dataset.filter === f ? 'true' : 'false'));
    let n = 0;
    if (pakete.length) {
      pakete.forEach(p => {
        const zeigen = f === 'all' || p.dataset.paket === f;
        p.hidden = !zeigen;
        if (zeigen) n += p.querySelectorAll(karte).length;
      });
      // Das erste sichtbare Paket bekommt keine Trennlinie über dem Kopf.
      pakete.forEach(p => p.classList.remove('erstes'));
      const first = pakete.find(p => !p.hidden);
      if (first) first.classList.add('erstes');
    } else {
      zeilen.forEach(z => {
        const zeigen = f === 'all' || z.dataset.kat === f;
        z.hidden = !zeigen;
        if (zeigen) n++;
      });
    }
    if (status) status.textContent = f === 'all' ? `${total} ${einheit}` : `${n} von ${total} ${einheit}`;
  };
  btns.forEach(b => b.addEventListener('click', () => apply(b.dataset.filter)));
  apply('all');

  const checkHash = () => {
    const id = location.hash && decodeURIComponent(location.hash.slice(1));
    const t = id && document.getElementById(id);
    if (!t) return;
    const p = t.closest('[data-paket], [data-kat]');
    if (p && p.hidden) apply('all');
    if (t.matches('details')) t.open = true;
    t.scrollIntoView();
  };
  window.addEventListener('hashchange', checkHash);
  if (location.hash) checkHash();

  // Alle Aufklapper auf einmal schließen: lange offene Seiten wieder ordnen.
  const zu = bar.querySelector('.alle-zu');
  const details = [...document.querySelectorAll('.aufklapp')];
  if (zu) {
    const sync = () => { zu.hidden = !details.some(d => d.open); };
    details.forEach(d => d.addEventListener('toggle', sync));
    zu.addEventListener('click', () => {
      details.forEach(d => { d.open = false; });
      bar.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    });
    sync();
  }
})();

/* ---------- 5. Beispiel kopieren ---------- */
(() => {
  document.querySelectorAll('.kopieren').forEach(btn => {
    const code = btn.closest('.aufklapp-inhalt').querySelector('.beispiel-code');
    if (!code) return;
    const label = btn.textContent;
    const live = btn.parentElement.querySelector('[aria-live]');
    const melden = text => { btn.textContent = text; if (live) live.textContent = text; };
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent);
        melden('Kopiert');
      } catch (e) {
        // Ohne Zugriff auf die Zwischenablage: Text markieren, Kopieren bleibt Handarbeit.
        const r = document.createRange(); r.selectNodeContents(code);
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
        melden('Markiert');
      }
      setTimeout(() => { btn.textContent = label; if (live) live.textContent = ''; }, 2200);
    });
  });
})();

/* ==========================================================================
   6. Die Klammer
   --------------------------------------------------------------------------
   Eine Wurzel, drei Zweige. Die Klammer wird nach dem Layout gezeichnet,
   damit ihre Arme auf den Überschriften der drei Einträge sitzen — bei jeder
   Textlänge und jeder Fensterbreite. Beim Überfahren eines Eintrags zeichnet
   sich sein Weg zur Wurzel nach. Unter 900px ist die Klammer ausgeblendet
   (CSS), dann zeichnet dieses Skript nichts.
   ========================================================================== */
(() => {
  const fig = document.querySelector('.bayes');
  if (!fig) return;
  const box = fig.querySelector('.bayes-brace');
  const svg = box && box.querySelector('svg');
  const aeste = [...fig.querySelectorAll('.bayes-aeste li')];
  if (!svg || aeste.length < 2) return;

  const NS = 'http://www.w3.org/2000/svg';
  const R = 9;                       // Eckenradius
  let wege = [];

  const mk = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  };

  const hub = fig.querySelector('.bayes-hub');

  function zeichnen() {
    if (hub) hub.style.transform = '';
    const b = box.getBoundingClientRect();
    if (!b.width || !b.height) return;
    svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
    svg.textContent = '';
    wege = [];

    const x0 = 6, xs = Math.round(b.width * 0.44), x1 = b.width - 8;
    const ys = aeste.map(li => {
      const r = (li.querySelector('h3') || li).getBoundingClientRect();
      return r.top - b.top + r.height / 2;
    });
    // Die Wurzel sitzt auf dem mittleren Arm (bei gerader Zahl: zwischen den
    // beiden mittleren). Der Begriff links wird auf diese Höhe geschoben, damit
    // Wurzel, Knoten und Wort eine Linie bilden, egal wie lang die Zweige sind.
    const m = ys.length >> 1;
    const yW = ys.length % 2 ? ys[m] : (ys[m - 1] + ys[m]) / 2;
    const text = fig.querySelector('.bayes-hub-text');
    if (hub && text) {
      const r = text.getBoundingClientRect();
      hub.style.transform = `translateY(${Math.round(yW - (r.top - b.top + r.height / 2))}px)`;
    }

    svg.appendChild(mk('path', { class: 'spine', d: `M ${xs} ${ys[0] + R} L ${xs} ${ys[ys.length - 1] - R}` }));
    svg.appendChild(mk('path', { class: 'spine', d: `M ${x0} ${yW} L ${xs} ${yW}` }));
    ys.forEach((y, i) => {
      let d;
      if (i === 0) d = `M ${x1} ${y} L ${xs + R} ${y} Q ${xs} ${y} ${xs} ${y + R}`;
      else if (i === ys.length - 1) d = `M ${x1} ${y} L ${xs + R} ${y} Q ${xs} ${y} ${xs} ${y - R}`;
      else d = `M ${x1} ${y} L ${xs} ${y}`;
      svg.appendChild(mk('path', { class: 'arm', d }));
    });

    ys.forEach((y) => {
      let d = `M ${x0} ${yW} L ${xs} ${yW}`;
      if (y < yW - 1) d += ` L ${xs} ${y + R} Q ${xs} ${y} ${xs + R} ${y} L ${x1} ${y}`;
      else if (y > yW + 1) d += ` L ${xs} ${y - R} Q ${xs} ${y} ${xs + R} ${y} L ${x1} ${y}`;
      else d += ` L ${x1} ${y}`;
      const weg = mk('path', { class: 'weg', d });
      // Ohne Übergang verstecken, sonst blitzt der Weg bei jedem Neuzeichnen auf.
      weg.style.transition = 'none';
      svg.appendChild(weg);
      const len = weg.getTotalLength();
      const off = len + 2;
      weg.dataset.off = off;
      weg.style.strokeDasharray = `${len} ${len + 4}`;
      weg.style.strokeDashoffset = off;
      weg.getBoundingClientRect();
      weg.style.transition = '';
      wege.push(weg);
    });

    svg.appendChild(mk('circle', { class: 'knot', cx: x0, cy: yW, r: 3.6 }));
  }

  aeste.forEach((li, i) => {
    const an = () => { fig.classList.add('is-lit'); if (wege[i]) wege[i].style.strokeDashoffset = 0; };
    const aus = () => {
      fig.classList.remove('is-lit');
      wege.forEach(w => { w.style.strokeDashoffset = w.dataset.off; });
    };
    li.addEventListener('pointerenter', an);
    li.addEventListener('pointerleave', aus);
  });

  zeichnen();
  window.addEventListener('resize', zeichnen);
  window.addEventListener('load', zeichnen);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(zeichnen);
})();

/* ---------- 5. Sprungmarke auf einen Aufklapper öffnet ihn (z. B. werke.html#probe) ----------
   Unabhängig vom Filter: werke.html hat keine Filterleiste mehr. */
(() => {
  if (document.querySelector('.filter-bar')) return; // dort erledigt das der Filter-Block
  const oeffnen = () => {
    const id = location.hash && decodeURIComponent(location.hash.slice(1));
    const t = id && document.getElementById(id);
    if (t && t.matches('details') && !t.open) { t.open = true; t.scrollIntoView(); }
  };
  window.addEventListener('hashchange', oeffnen);
  if (location.hash) oeffnen();
})();
