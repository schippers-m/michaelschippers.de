# michaelschippers.de

Statische Homepage von Michael Schippers — KI-Werkzeuge aus dem Klassenzimmer.
Gehostet über **GitHub Pages**, Domain `michaelschippers.de` (siehe `CNAME`).

## Aufbau
- Reines HTML/CSS/JS, keine Build-Tools, **keine externen Requests** (DSGVO).
- Schriften self-hosted unter `fonts/`.
- Seiten: `index.html`, `werke.html`, `perspektiven.html`, `forschung.html`,
  `prompts.html`, `coherence-lab.html`, `beitraege/*`, `impressum.html`, `datenschutz.html`.

## Veröffentlichen
Änderungen committen und pushen — GitHub Pages baut automatisch neu:

```
git add -A && git commit -m "…" && git push
```

(oder das Helfer-Skript `../publish.sh "Commit-Text"` im Projektordner.)

## Nicht im Repo
`_alt/` (Archiv) und interne Konzeptnotizen sind via `.gitignore` ausgeschlossen.
