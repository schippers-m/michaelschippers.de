/* ==========================================================================
   michaelschippers.de — Entwurf v2
   Kein Framework, keine externen Requests. Drei Dinge:
   1. Menü (mobil)   2. Randspalte (Fortschritt + aktiver Abschnitt)
   3. Das Messgerät auf der Startseite
   ========================================================================== */

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 1. Menü ---------- */
(() => {
  const toggle = document.querySelector('.menu-toggle');
  const menu = document.querySelector('.menu');
  if (!toggle || !menu) return;
  toggle.addEventListener('click', () => {
    const open = menu.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.textContent = open ? 'Schließen' : 'Menü';
  });
  menu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
    menu.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = 'Menü';
  }));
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

  const onScroll = () => {
    const h = document.documentElement.scrollHeight - window.innerHeight;
    const p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
    line.style.setProperty('--progress', (p * 100).toFixed(2) + '%');

    let active = targets[0];
    const probe = window.scrollY + window.innerHeight * 0.36;
    targets.forEach(t => { if (t.el.offsetTop <= probe) active = t; });
    targets.forEach(t => t.a.classList.toggle('is-active', t === active));

    // Steht die Randspalte gerade vor der Papierfläche, dreht sie die Farben um.
    const mid = window.innerHeight / 2;
    let onPaper = false;
    document.querySelectorAll('.invert').forEach(sec => {
      const r = sec.getBoundingClientRect();
      if (r.top < mid && r.bottom > mid) onPaper = true;
    });
    rail.classList.toggle('on-paper', onPaper);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
})();

/* ---------- Einblenden ---------- */
(() => {
  const items = document.querySelectorAll('.rise');
  if (!items.length) return;
  if (reduced || !('IntersectionObserver' in window)) {
    items.forEach(i => i.classList.add('is-in'));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });
  items.forEach(i => io.observe(i));
})();

/* ==========================================================================
   4. Die Bayes-Klammer
   --------------------------------------------------------------------------
   Drei Zweige, eine Wurzel. Die Klammer wird nach dem Layout gezeichnet,
   damit ihre Arme auf den Mitten der drei Einträge sitzen — bei jeder
   Textlänge und jeder Fensterbreite. Beim Überfahren eines Eintrags zeichnet
   sich sein Weg zur Wurzel nach: die Behauptung des Satzes daneben, sichtbar.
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

  function zeichnen() {
    const b = box.getBoundingClientRect();
    if (!b.width || !b.height) return;
    svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
    svg.textContent = '';
    wege = [];

    const x0 = 6, xs = Math.round(b.width * 0.44), x1 = b.width - 8;
    const ys = aeste.map(li => {
      const r = li.getBoundingClientRect();
      return r.top - b.top + r.height / 2;
    });
    const yW = (ys[0] + ys[ys.length - 1]) / 2;   // Höhe der Wurzel

    // --- ruhende Klammer ---
    svg.appendChild(mk('path', { class: 'spine', d: `M ${xs} ${ys[0] + R} L ${xs} ${ys[ys.length - 1] - R}` }));
    svg.appendChild(mk('path', { class: 'spine', d: `M ${x0} ${yW} L ${xs} ${yW}` }));
    ys.forEach((y, i) => {
      let d;
      if (i === 0) d = `M ${x1} ${y} L ${xs + R} ${y} Q ${xs} ${y} ${xs} ${y + R}`;
      else if (i === ys.length - 1) d = `M ${x1} ${y} L ${xs + R} ${y} Q ${xs} ${y} ${xs} ${y - R}`;
      else d = `M ${x1} ${y} L ${xs} ${y}`;
      svg.appendChild(mk('path', { class: 'arm', d }));
    });

    // --- ein Weg je Zweig: von der Wurzel bis zum Eintrag, zunächst ungezeichnet ---
    ys.forEach((y, i) => {
      const oben = y < yW, unten = y > yW;
      let d = `M ${x0} ${yW} L ${xs} ${yW}`;
      if (oben) d += ` L ${xs} ${y + R} Q ${xs} ${y} ${xs + R} ${y} L ${x1} ${y}`;
      else if (unten) d += ` L ${xs} ${y - R} Q ${xs} ${y} ${xs + R} ${y} L ${x1} ${y}`;
      else d = `M ${x0} ${yW} L ${x1} ${y}`;
      const weg = mk('path', { class: 'weg', d });
      svg.appendChild(weg);
      const len = weg.getTotalLength();
      weg.style.strokeDasharray = len;
      weg.style.strokeDashoffset = len;
      wege.push(weg);
    });

    svg.appendChild(mk('circle', { class: 'knot', cx: x0, cy: yW, r: 3.6 }));
  }

  // Überfahren: der Weg läuft von der Wurzel zum Zweig
  aeste.forEach((li, i) => {
    const an = () => { fig.classList.add('is-lit'); if (wege[i]) wege[i].style.strokeDashoffset = 0; };
    const aus = () => {
      fig.classList.remove('is-lit');
      wege.forEach(w => { w.style.strokeDashoffset = w.style.strokeDasharray; });
    };
    li.addEventListener('pointerenter', an);
    li.addEventListener('pointerleave', aus);
    li.addEventListener('focusin', an);
    li.addEventListener('focusout', aus);
  });

  zeichnen();
  window.addEventListener('resize', zeichnen);
  window.addEventListener('load', zeichnen);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(zeichnen);
})();
