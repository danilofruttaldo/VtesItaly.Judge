# vtesItaly.Judge

Vademecum sanzioni VTES Italia — strumento consultabile da telefono per arbitri e giudici di tornei.

Sito statico (vanilla JS, GitHub Pages, PWA).

## Strumenti

Niente Node da installare su Windows. `prepara-strumenti.ps1` scarica il Node di `.nvmrc` (lì c'è solo la versione maggiore) in `C:\src\.strumenti\node-<n>`, la cartella condivisa da tutti i progetti in `C:\src`: senza permessi di amministratore, con controllo SHA-256, ARM64 nativo sul Surface. Per togliere tutto basta cancellare `.strumenti`.

```powershell
.\prepara-strumenti.ps1          # la prima volta, e dopo un cambio di .nvmrc (-Aggiorna scarica anche le patch nuove)
. .\prepara-strumenti.ps1        # come sopra, e mette quel Node per primo nel PATH della shell
npm ci
npm run dev
```

`-NodeArch x64` mette un Node x64 in `node-<n>-x64`, solo se un modulo nativo non esiste per ARM64.

In VS Code (`.vscode/`) il terminale integrato, la configurazione di avvio del dev server e i task (`strumenti: prepara`, `test`, ...) usano già `../.strumenti/node-<n>`.

La versione di Node si sceglie solo in `.nvmrc`: la CI la legge con `setup-node` (`node-version-file`), e le copie che la ripetono per forza (`engines` in `package.json`, i percorsi in `.vscode/`, i workflow) le controlla `tests/versions.test.mjs`, così un cambio dimenticato a metà fa fallire i test.

## Sviluppo locale

```bash
npm install
npm test            # unit + DOM smoke + schema gate + axe-core a11y
npm run lint        # eslint --max-warnings=0
npm run typecheck   # tsc --checkJs su core/app/sw + scripts/tests
npm run format      # prettier --write .
```

Per servire localmente:

```bash
npm run dev         # @web/dev-server su http://localhost:8766 (watch + live-reload + apre il browser)
```

⚠️ `engines` chiede la versione maggiore di `.nvmrc` (`@web/dev-server` 1.0 vuole almeno Node 22). ⚠️ Il dev server **non lo copre nessun gate** — non essendo in CI, va provato a mano dopo ogni suo aggiornamento, altrimenti si rompe e ce ne si accorge alla prima sessione di lavoro.

⚠️ Qui `typescript` sta sulla **7.x**, a differenza dei repo Astro (`vtesItaly.Site`, `danilofruttaldo.Site`, `Wow.Manager`) che restano bloccati alla 6: quelli passano da `astro check`, che con il compilatore nativo in Go non parte. Questo chiama `tsc` diretto, quindi il vincolo non lo tocca. Verificato che il typecheck sia vivo e non solo verde, iniettando due errori (`TS2345` su un argomento sbagliato e `TS18047` su un null): li becca entrambi.

Salvando un file la pagina si ricarica. Nel workspace condiviso
`vtesItaly.code-workspace` il profilo **Tutti i siti (dev)** (F5) avvia insieme
Draft + Site + Judge, ognuno nella sua Debug Console.

### Gate locale

`npm run ci:verify` esegue gli stessi gate della CI (`audit`, `lint`,
`format:check`, `typecheck`, `npm test`). Il pre-push globale lo lancia da solo
prima di ogni push; bypass con `SKIP_VERIFY=1 git push` solo in casi eccezionali.

## Sorgente dati

`data/vademecum.json` è la fonte canonica del vademecum (array di voci). Si edita
direttamente. Lo schema canonico è in [`data/vademecum.schema.json`](data/vademecum.schema.json) ed è validato
ad ogni `npm test` da [`tests/data.test.mjs`](tests/data.test.mjs) — voci malformate fanno fallire la CI.

Lo schema riflette la struttura della VEKN Tournament Conduct & Infraction Guide
(in vigore dal 7 agosto 2026; sostituisce la vecchia Judges' Guide): Definition,
Example(s), Philosophy, Penalty. Le label di sezione nella card riprendono letteralmente i
termini VEKN in inglese:

| Campo JSON    | UI label   | VEKN subsection | Note                                                  |
| ------------- | ---------- | --------------- | ----------------------------------------------------- |
| `description` | Definition | Definition      | Quando si verifica la fattispecie                     |
| `example`     | Example    | Example(s)      | Casistiche concrete a tavolino                        |
| `philosophy`  | Philosophy | Philosophy      | Razionale della regola                                |
| `sanction`    | _badge_    | Penalty (level) | Livello canonico (Caution / Warning / ...)            |
| `correzione`  | Penalty    | Penalty (prose) | Procedura correttiva contenuta nel subsection Penalty |

Schema per voce:

```json
{
  "category": "Categoria",
  "infraction": "Titolo dell'infrazione",
  "reference": "3.7",
  "sanction": "WARNING",
  "description": "Quando si verifica la fattispecie",
  "example": "Casistiche concrete separate da '; '",
  "philosophy": "Razionale della regola",
  "correzione": "Cosa deve fare il giudice oltre alla sanzione"
}
```

- `sanction` può essere singola (`CAUTION`, `WARNING`, `STANDINGS ADJUSTMENT`,
  `DISQUALIFICATION`), un range fra due sanzioni canoniche con separatore
  (es. `WARNING - DISQUALIFICATION`, espanso a tutti i gradini intermedi), o un
  placeholder (`???` da definire, `///` caso particolare, `""` non specificato).
  Game Loss e Disqualification without Prize non esistono più dalla guida 2026:
  `tests/data.test.mjs` fa fallire la CI se ricompaiono.
- `reference` accetta una sezione della guida (`3.7`, `3.1.2`, `4.12`), una coppia
  (`3.3 - 4.6`), vuoto o `///`. Ogni sezione citata deve esistere in
  `JUDGES_GUIDE_RULES` (gate in `tests/data.test.mjs`). Le sezioni citate nel testo
  (es. "VEKN 4.7") diventano pulsanti che aprono la regola.
- Il testo inglese delle 26 infrazioni (sezioni 2.1-4.12) sta in
  `assets/judges-guide-rules.mjs`, ricavato dalla pagina
  [vekn.net/judges-guide](https://www.vekn.net/judges-guide) del 15/12/2026. Se VEKN
  aggiorna la guida, va rigenerato insieme a `JUDGES_GUIDE_RULES` in `core.mjs`.
- `description`, `example`, `philosophy`, `correzione` sono tutti campi obbligatori
  ma possono essere stringhe vuote. Le sezioni Definition/Example/Philosophy
  rendono solo se popolate; **Penalty** è sempre rendered — quando `correzione`
  è vuota mostra "Nessuna azione specifica oltre alla sanzione".
- L'unicità della coppia `(category, infraction)` è gatewata in CI: i duplicati
  fanno fallire la build (slug DOM e deep-link diventerebbero ambigui).

A runtime, voci malformate vengono scartate con `console.warn` e la pagina
continua a funzionare; un payload del tutto invalido mostra un messaggio di
errore esplicito al posto del caricamento.

## Build & deploy

CI in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) esegue tre job per ogni push su `main` (o avvio manuale); `lighthouse` e `deploy` partono in parallelo dopo `ci`:

1. **ci** — `npm audit --audit-level=high`, lint, format check, typecheck (`strict: true` in `tsconfig.json` dal 2026-05-18), test (unit + DOM + schema + a11y),
   stamp sw, stage in `_site/`, minify, budget 10MB, upload di `_site/` come artifact di Pages (uno solo, condiviso dai due job seguenti)
2. **lighthouse** — report, non gate di deploy: accessibilità (≥ 0.9), best-practices (≥ 0.9), SEO (≥ 0.9) fanno fallire il job; performance (≥ 0.7) è un warning. Un solo run per pagina (throttling `provided`, punteggi stabili). Le regressioni a11y le blocca prima axe-core in `ci`; a Lighthouse resta il contrasto colori (jsdom non lo valuta), da correggere con un commit successivo.
3. **deploy** — dipende solo da `ci` e gira solo su `main`; pubblica su GitHub Pages l'artifact caricato da `ci`, senza riscaricarlo

Concurrency per job: `ci` e `lighthouse` annullano il run precedente sullo stesso ref, `deploy` (gruppo `pages-deploy`) non viene mai interrotto e quello più nuovo aspetta. Le Actions sono pinnate a SHA con la versione in commento: si aggiornano a mano.

`audit.yml` esegue ogni lunedì `npm audit --audit-level=high` sull'intero albero; gli aggiornamenti delle dipendenze si fanno a mano.

Dominio: [judge.vtesitaly.com](https://judge.vtesitaly.com/) (CNAME).

## Struttura

- `index.html`, `faq.html`, `judges.html`, `utili.html` + `assets/` — sorgenti del sito
- `assets/core.mjs` — logica pura DOM-free (testabile, type-checked) — vademecum **e** FAQ
- `assets/app.js` — bootstrap UI vademecum (eventi, render)
- `assets/shell.mjs` — shell condivisa da tutte le pagine: debounce, Ctrl+K/Esc, indicatore offline, stampa, registrazione SW e toast "Aggiornamento disponibile"
- `faq.html` + `assets/faq.js` — pagina FAQ card-centrica: per ogni carta, intestazione (nome) + immagine + testo verbatim + rulings ufficiali, e sotto un accordion di domande/risposte. Stesso shell cercabile (Ctrl+K, deep-link, offline) del vademecum
- `judges.html` + `assets/judges.js` — elenco dei judge VEKN italiani da `data/judges.json`, ordinabile per colonna
- `utili.html` + `assets/utili.js` — link alle risorse VEKN; lo script registra solo il SW
- `assets/stats.js` — contatore visite Matomo (cookieless, solo su `*.vtesitaly.com`)
- `data/vademecum.json` — sorgente dati vademecum
- `data/vademecum.schema.json` — schema canonico (JSON Schema Draft-07)
- `data/faq.json` — sorgente dati FAQ: array di gruppi `{title, faqs[]}` con opzionali `image`, `text`, `url` (vdb.im), `rulingsUrl` (rulings.krcg.org) e `rulings[]` (`{text, source, url}`)
- `assets/cards/` — immagini carta servite localmente (CSP `img-src 'self'`, funzionano offline)
- `data/faq.schema.json` — schema canonico FAQ (JSON Schema Draft-07)
- `sw.js` + `manifest.webmanifest` — PWA. `NETWORK_TIMEOUT_MS = 12000` sulla strategia network-first: 12 s tollera qualche retransmit TCP su wifi torneo congestionato prima di fallback su cache, senza far percepire il sito "appeso" a tempo indefinito
- `scripts/` — staging, stamp-sw, minify, test runner, `fetch-judges.mjs` (scraper vtesexams.com)
  - `stamp-updated.mjs` — scrive in `<time id="updated">` la data dell'ultimo commit di `data/vademecum.json` (chiamato da `stage-site.mjs`)
- `.github/workflows/` — `deploy.yml` (ci, poi lighthouse e deploy in parallelo), `refresh-judges.yml` (scrape giornaliero di `data/judges.json`), `audit.yml` (`npm audit` settimanale)
- `tests/`
  - `core.test.mjs` — moduli puri in `assets/core.mjs` (norm, escapeHtml, matchSearch, parseReference, parseSanction, highlightHtml — coperti edge case su match overlap, query lunghe e accent-folding multi-parola)
  - `data.test.mjs` — gate schema su `data/vademecum.json`, `data/judges.json` e `data/faq.json` (validità, unicità coppie e slug)
  - `dom.test.mjs` — smoke test end-to-end del vademecum via jsdom (render, eventi, hash routing, error UX)
  - `faq-dom.test.mjs` — smoke test end-to-end della pagina FAQ via jsdom (render, raggruppamento, ricerca, deep-link, error UX)
  - `a11y.test.mjs` — axe-core su DOM idratato (gate critical/serious WCAG 2.1 A/AA, escluso color-contrast che jsdom non valuta)
- `tsconfig.json` — `checkJs` su tutto il codice JS

## Licenza

[MIT](LICENSE) — © 2026 VTES Italy.
