// Mobile-Menü
const toggle = document.querySelector('.nav-toggle');
const links = document.querySelector('.nav-links');
if (toggle && links) {
  toggle.addEventListener('click', () => {
    const open = links.classList.toggle('open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  links.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
    links.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }));
}

// Werke-Filter (nur auf der Werke-Seite vorhanden)
const filterButtons = document.querySelectorAll('[data-filter]');
const cards = document.querySelectorAll('[data-kind]');
filterButtons.forEach(btn => btn.addEventListener('click', () => {
  const f = btn.dataset.filter;
  filterButtons.forEach(x => x.classList.toggle('is-active', x === btn));
  cards.forEach(c => {
    c.style.display = (f === 'all' || c.dataset.kind.split(' ').includes(f)) ? '' : 'none';
  });
}));
