# Homepage · Sichtung vor Live-Gang

Stand **27.09.2026**. Aktueller Branch: **`perspektiven-ueberarbeitung`** (3 Commits vor `main`). Live-Gang nur durch Michael.

## Branch-Kette (älteste → neueste)

| Commit | Branch-Ursprung | Inhalt |
|--------|-----------------|--------|
| `712ed26` | `arbeitsblatt-fehlersuche-neu` | Fehlersuche-Arbeitsblatt: Graustufen, ReMa-Motiv, Source Serif statt Fraunces |
| `b14eb45` | `werke-aktualisierung` | `werke.html`: Mathe-Werkzeuge-Kachel, **„erprobt“-Behauptungen entfernt**, Texte kürzer |
| `7b37f17` | `perspektiven-ueberarbeitung` | Alle 5 Perspektiven-Beiträge: Fakten, weniger Gedankenstriche/Antithesen |
| `0aa83fa` | `perspektiven-ueberarbeitung` | Start, Forschung, Operatoren, Prompts entschlackt; **Symmetrie-Labor entfernt** (839 Zeilen) |

**Diff gesamt:** 18 Dateien, +440 / −1311 Zeilen.

## Was du prüfen solltest

1. **Wahrheitsgehalt:** Keine „im Unterricht erprobt“-Claims mehr auf Start/Werke (bewusst gestrichen). Stimmt der Ersatztext („entstanden aus dem eigenen Unterricht“)?
2. **Forschung:** Coherence Lab / Kompendium — weniger Marketing, mehr sachlich. Passt der Ton?
3. **Perspektiven:** fünf HTML-Beiträge — Stichprobe auf verbleibende Überzeichnung.
4. **Fehlersuche-Arbeitsblatt:** Druck/PDF aus Browser (A4, Hintergrund).
5. **Symmetrie-Labor weg:** Link tot? `werke.html` verweist nur noch auf externes GitHub Pages?

## Merge-Empfehlung (technisch)

```bash
cd ~/michaelschippers.de
git checkout main
git merge perspektiven-ueberarbeitung   # nach deiner Sichtung
# Deploy wie gewohnt (nur Michael)
```

**Nicht enthalten:** uncommittete Änderungen in anderen Repos. **Offen laut Memory:** Live-Gang und finale Freigabe.

## Risiken / Hinweise

- Meta-Descriptions und OG-Tags wurden mit angepasst (Forschung).
- Fonts: Fraunces/Inter im Arbeitsblatt durch Source Serif 4 ersetzt; Rest der Site unverändert an Typo gebunden.
