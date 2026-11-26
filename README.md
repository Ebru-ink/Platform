# ebru · Platform

The board itself: where a team's work is seen, proven and shared before anyone drowns.

**Private for now.** Live at [app.ebru.ink](https://app.ebru.ink).

## Run it

You need Node.js 22 or newer.

```bash
npm install
npm run dev            # http://localhost:5174
npm run build          # the finished board, in dist/
npm run engine:report  # what FairProof and FairGuard compute for the sample team
```

## Inside

| Folder | What it holds |
| --- | --- |
| `src/app` | The board: dashboard, board, proof, rubric, guard, report and Kalem |
| `src/engine` | FairProof, FairGuard and the rubric check, in plain TypeScript |
| `src/ink`, `src/cinema` | The marbling, painted live with WebGL2 |
| `src/kalem` | Kalem in 3D |
| `src/data` | Team Atlas, the fictional sample team |
| `src/brand` | Colours, type and the wordmark |

Everything runs in the browser. Nothing a team enters leaves it.

## Shared with the other repositories

This repository keeps the originals of the engine, the ink, the brand and the board. The website and both presentations keep copies of the parts they use, listed in their `shared.json`.

Change those files **here**, then bring the copies up to date from each sibling repository:

```bash
npm run sync              # shows what differs
npm run sync -- --write   # copies the originals
```

The four repositories sit side by side in one folder: `Ebru`, `Platform`, `Presentation` and `Kalem-Presentation`.

## Next

The same board on Android, iOS, Windows and macOS.

## Deploy

Appwrite Sites, project **Ebru**, site **ebru-platform**: a static upload of `dist/`.
