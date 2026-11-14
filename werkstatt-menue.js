/*! Werkstätten: gemeinsames Exportmenü (Grafik-, Formel-, Klarblatt-Werkstatt)
 *
 * Ersetzt die Auswahlliste „Weitere Exporte …“ durch ein Menü aus Knöpfen.
 * Grund: Eine <select>-Liste löst ihre Aktion bei jeder Wertänderung aus, auch
 * beim Blättern mit den Pfeiltasten. Das Menü löst erst beim Klick bzw. Enter aus.
 *
 * Die Liste bleibt unsichtbar im Dokument und ist weiterhin die einzige Quelle:
 * Die Werkstatt-Skripte lauschen auf ihr „change“, blenden Optionen je Reiter
 * aus (hidden/disabled) – das Menü liest sie bei jedem Öffnen neu.
 *
 * Optionen mit data-werkstatt gehören zur (noch nicht öffentlichen)
 * Material-Werkstatt. Sie erscheinen nur, wenn die Werkstatt dort gebraucht
 * wird: als Picker geöffnet (?picker=1), lokal über file: oder mit ?werkstatt=1.
 */
(function () {
  "use strict";

  var params = new URLSearchParams(location.search);
  var werkstattModus =
    params.get("picker") === "1" ||
    params.get("werkstatt") === "1" ||
    location.protocol === "file:";

  function sichtbar(opt) {
    if (!opt.value || opt.hidden || opt.disabled) return false;
    if (opt.hasAttribute("data-werkstatt") && !werkstattModus) return false;
    return true;
  }

  function baue(select, idx) {
    var titel = (select.options[0] && select.options[0].textContent || "Weitere Exporte").replace(/\s*…\s*$/, "");
    var wrap = document.createElement("div");
    wrap.className = "gw-menu";

    var knopf = document.createElement("button");
    knopf.type = "button";
    knopf.className = "gw-btn gw-menu-knopf";
    knopf.setAttribute("aria-haspopup", "menu");
    knopf.setAttribute("aria-expanded", "false");
    var listeId = "gw-menu-" + idx;
    knopf.setAttribute("aria-controls", listeId);
    knopf.innerHTML = '<span></span><span class="gw-menu-pfeil" aria-hidden="true">▾</span>';
    knopf.firstChild.textContent = titel;

    var liste = document.createElement("div");
    liste.className = "gw-menu-liste";
    liste.id = listeId;
    liste.setAttribute("role", "menu");
    liste.setAttribute("aria-label", titel);
    liste.hidden = true;

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(knopf);
    wrap.appendChild(liste);
    // Liste bleibt im DOM (die Werkstatt-Skripte halten eine Referenz), nur unsichtbar.
    select.hidden = true;
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");

    function eintraege() {
      return Array.prototype.slice.call(liste.querySelectorAll('[role="menuitem"]'));
    }

    function fuelle() {
      liste.innerHTML = "";
      Array.prototype.forEach.call(select.children, function (kind) {
        var opts = kind.tagName === "OPTGROUP" ? Array.prototype.slice.call(kind.children) : [kind];
        opts = opts.filter(sichtbar);
        if (!opts.length) return;
        if (kind.tagName === "OPTGROUP") {
          var kopf = document.createElement("div");
          kopf.className = "gw-menu-gruppe";
          kopf.setAttribute("role", "presentation");
          kopf.textContent = kind.label;
          liste.appendChild(kopf);
        }
        opts.forEach(function (opt) {
          var b = document.createElement("button");
          b.type = "button";
          b.setAttribute("role", "menuitem");
          b.tabIndex = -1;
          b.textContent = opt.textContent;
          b.dataset.wert = opt.value;
          liste.appendChild(b);
        });
      });
    }

    function oeffne(fokusLetzter) {
      fuelle();
      liste.hidden = false;
      knopf.setAttribute("aria-expanded", "true");
      var e = eintraege();
      if (e.length) (fokusLetzter ? e[e.length - 1] : e[0]).focus();
    }

    function schliesse(fokusZurueck) {
      if (liste.hidden) return;
      liste.hidden = true;
      knopf.setAttribute("aria-expanded", "false");
      if (fokusZurueck) knopf.focus();
    }

    function waehle(wert) {
      schliesse(true);
      select.value = wert;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      select.value = "";
    }

    knopf.addEventListener("click", function () {
      if (liste.hidden) oeffne(false); else schliesse(false);
    });
    knopf.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowDown") { ev.preventDefault(); oeffne(false); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); oeffne(true); }
    });
    liste.addEventListener("click", function (ev) {
      var b = ev.target.closest('[role="menuitem"]');
      if (b) waehle(b.dataset.wert);
    });
    liste.addEventListener("keydown", function (ev) {
      var e = eintraege();
      var i = e.indexOf(document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); e[(i + 1) % e.length].focus(); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); e[(i - 1 + e.length) % e.length].focus(); }
      else if (ev.key === "Home") { ev.preventDefault(); e[0].focus(); }
      else if (ev.key === "End") { ev.preventDefault(); e[e.length - 1].focus(); }
      else if (ev.key === "Escape") { ev.preventDefault(); schliesse(true); }
      else if (ev.key === "Tab") { schliesse(false); }
    });
    document.addEventListener("click", function (ev) {
      if (!wrap.contains(ev.target)) schliesse(false);
    });
  }

  function start() {
    Array.prototype.forEach.call(document.querySelectorAll("select.gw-export-select"), baue);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
