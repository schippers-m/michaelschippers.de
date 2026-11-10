# Livegang michaelschippers.de

Stand 10.11.2026. Der Zweig `livegang` ist fertig und liegt nur lokal.
`main` ist unverändert, auch auf GitHub (zuletzt gepusht am 23.09.).
`livegang` setzt direkt auf `main` auf; der Push ist ein reiner Fast-Forward,
es gibt nichts zusammenzuführen.

Lage vorher: Pages ist im Repo abgeschaltet, deshalb meldet http „Site not found“
und https scheitert am Zertifikat. Die DNS-Einträge stimmen bereits:
`michaelschippers.de` zeigt auf 185.199.108.153 und 2606:50c0:8000::153,
`www` ist ein CNAME auf `schippers-m.github.io`.

## Was im Zweig steckt

- der ganze Stand von `mittlere-darstellung`: Graustufen, EB Garamond, Höhenlinien-Porträt
- die offene Zeile auf der Startseite: „Aufsätze u. a. in Mind, BJPS und Synthese“
- Link-Fix aus `werkzeug-bilder-hell` (b4fe2f0): 23 Links auf `spatims.github.io/lern-werkzeuge`
- SEO: canonical, OpenGraph mit Vorschaubild `assets/og-michael-schippers.png`, JSON-LD
  (Person auf der Startseite, Article auf den Beiträgen), sitemap.xml mit lastmod aus git
- Schriften der Beiträge auf `font-display: swap`, Buchcover in 380 px als WebP und JPG,
  korrigierte Überschriftenstufen, Waage auf dem Handy ohne Überstand

## 0 · Vorher kurz entscheiden (optional, aber wichtig)

Das Repo ist öffentlich, und GitHub Pages liefert jede Datei aus, die im Zweig liegt.
Ab dem Push wären deshalb auch diese internen Notizen öffentlich abrufbar:

- `OPUS-GRUNDREVISION-2026-10-28.md`
- `REDAKTIONSBERICHT-FABLE-2026-10-28.md`
- diese Datei, `LIVEGANG.md` (ist harmlos)

Wenn sie nicht ins Netz sollen, nimmst du sie vor dem Push aus dem Repo heraus. Die Dateien
bleiben dabei auf deiner Platte liegen:

```bash
cd ~/michaelschippers.de
git rm --cached OPUS-GRUNDREVISION-2026-10-28.md REDAKTIONSBERICHT-FABLE-2026-10-28.md LIVEGANG.md
printf '\nOPUS-GRUNDREVISION-*.md\nREDAKTIONSBERICHT-*.md\nLIVEGANG.md\n' >> .gitignore
git commit -am "Interne Notizen nicht ausliefern"
```

In der Git-Geschichte bleiben sie trotzdem sichtbar. Das ist unkritisch, solange nichts
Vertrauliches darin steht.

## 1 · Handgriff eins: Push als schippers-m

Das Repo gehört `schippers-m`. Angemeldet ist im Moment nur `spatims`, und `spatims` hat auf
dieses Repo nur Leserechte. Git holt die Zugangsdaten über `gh`
(`credential.helper = gh auth git-credential`) und benutzt dabei das gerade aktive Konto.

```bash
# einmalig: schippers-m als zweites Konto hinzufügen (spatims bleibt angemeldet)
gh auth login --hostname github.com --git-protocol https --web
#   → im Browser als schippers-m anmelden

# auf schippers-m umschalten und prüfen
gh auth switch --hostname github.com --user schippers-m
gh auth status            # „Active account: true“ muss bei schippers-m stehen

# pushen (Fast-Forward von main auf livegang)
cd ~/michaelschippers.de
git push origin livegang:main

# zurück auf das Alltagskonto
gh auth switch --hostname github.com --user spatims
```

Es geht auch mit einem lokalen Merge, das Ergebnis ist dasselbe:
`git switch main && git merge --ff-only livegang && git push origin main`.

## 2 · Handgriff zwei: Pages einschalten

GitHub → `schippers-m/michaelschippers.de` → **Settings → Pages**

1. *Build and deployment* → Source: **Deploy from a branch**, Branch: **main**, Ordner **/ (root)** → Save
2. *Custom domain*: **michaelschippers.de** → Save. Die Datei `CNAME` im Repo enthält die Domain schon.
   Der DNS-Check sollte grün werden.
3. **Enforce HTTPS** anhaken, sobald GitHub das Zertifikat ausgestellt hat. Das dauert meist
   ein paar Minuten, manchmal bis zu einer Stunde. Solange das Häkchen ausgegraut ist,
   wartest du einfach.

Alternativ geht das im Terminal, solange schippers-m aktiv ist:

```bash
gh api -X POST repos/schippers-m/michaelschippers.de/pages -f "source[branch]=main" -f "source[path]=/"
gh api -X PUT  repos/schippers-m/michaelschippers.de/pages -f cname=michaelschippers.de
# später, nach Ausstellung des Zertifikats:
gh api -X PUT  repos/schippers-m/michaelschippers.de/pages -F https_enforced=true
```

Empfehlung, aber nicht nötig: GitHub nennt für die Hauptdomain vier A-Einträge
(185.199.108.153, .109, .110, .111) und vier AAAA-Einträge (2606:50c0:8000::153 bis
8003::153). Eingetragen ist jeweils nur der erste. Das funktioniert, mit allen vier ist es
aber ausfallsicherer.

## 3 · Danach prüfen

```bash
gh api repos/schippers-m/michaelschippers.de/pages --jq '{status, cname, https_enforced, html_url}'
gh api repos/schippers-m/michaelschippers.de/pages/builds/latest --jq '{status, error: .error.message}'

curl -sI http://michaelschippers.de/        | head -3   # erst 200, nach „Enforce HTTPS“ 301 auf https
curl -sI https://michaelschippers.de/       | head -3   # HTTP/2 200
curl -sI https://www.michaelschippers.de/   | head -3   # 301 auf https://michaelschippers.de/
curl -sI https://michaelschippers.de/sitemap.xml                    | head -1
curl -sI https://michaelschippers.de/assets/og-michael-schippers.png | head -1
curl -sI https://michaelschippers.de/beitraege/macht-ki-uns-duemmer.html | head -1
curl -s  https://michaelschippers.de/ | grep -c 'EB Garamond\|og:image'   # > 0: neuer Stand ist live
```

Danach in der Google Search Console die Sitemap `https://michaelschippers.de/sitemap.xml`
einreichen. Die Verifizierung per Meta-Tag steht schon auf der Startseite. Die Vorschau
beim Teilen kannst du mit dem Facebook Sharing Debugger oder dem LinkedIn Post Inspector
ansehen.

## Offen, entscheidest du

- **Fraunces in den Beiträgen.** Die fünf Beiträge setzen Titel und Signatur in Fraunces,
  Auszeichnungen in IBM Plex Mono, den Fließtext in Newsreader. Die Hauptseiten sind dagegen
  ganz auf EB Garamond umgestellt. Ich habe daran nichts geändert.
- **Drei unbenutzte Schriftdateien** (per grep geprüft, nirgends referenziert):
  `fonts/newsreader-latin-wght-normal.woff2` und `fonts/newsreader-latin-wght-italic.woff2`
  sind byteidentisch mit `sw-minimal-newsreader-{normal,italic}.woff2`;
  `fonts/schibsted-grotesk-latin-wght-normal.woff2` ist ungenutzt. Zusammen sind es 123 KB.
  Sie werden nur ausgeliefert, wenn jemand sie direkt aufruft. Sie liegen noch alle im Repo.
- **`fonts/inter-latin-wght-normal.woff2`** wird nur noch vom Arbeitsblatt
  `uebersichten/fehlersuche-arbeitsblatt.html` benutzt.
- **Zwei Commits aus `werkzeug-bilder-hell` habe ich nicht übernommen:**
  95e2b94 tauscht die Vorschaubilder auf werke.html gegen helle Fassungen. Die Seite steht
  aber auf dunklem Grund, und der dunkle Bildstand passt dazu. be9f044 ist eine
  Justierhilfe (`?justieren`) mit einem älteren Waage-Layout, das `mittlere-darstellung`
  inzwischen anders gelöst hat. Beide Commits liegen weiter im Zweig.
- **Druck der Beiträge.** Mit `swap` statt `block` erscheint der Text sofort. Wer vor dem
  Laden der Schriften druckt, bekommt allerdings Ersatzschriften. Über den Druckknopf nach dem
  Laden der Seite passiert das praktisch nicht.

## Nachpflege

- lastmod in sitemap.xml: Datum der letzten inhaltlichen Änderung der Datei laut git
  (`git log -1 --format=%as -- DATEI`). Reine Technik-Commits vom 10.11. (SEO, Schriften,
  Überschriften) zählen nicht. Nach neuen Inhalten das Datum von Hand nachziehen.
- Ein neuer Beitrag braucht dieselben Kopfzeilen wie die vorhandenen: canonical, og:*,
  JSON-LD Article mit `datePublished` = Datum auf perspektiven.html. Außerdem einen Eintrag
  in sitemap.xml.
- Quelle des Vorschaubilds: `~/Claude/homepage-og/og.html`, gerendert mit `og.mjs`
  (Playwright) und danach in Graustufen gewandelt.
