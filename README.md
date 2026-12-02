# umbria-coppadeiclub
Nuovo Sito Umbra Coppa dei Club

## Dati

Il prototipo legge i dati da `data/cdc-data.js`, generato da `scripts/sync-data.mjs` a partire dall'API pubblica del sito attuale (umbriacoppadeiclub.it): circoli, squadre, i 12 gironi con calendario e risultati, penalizzazioni, provvedimenti, rassegna stampa e ultimo video. Le classifiche sono calcolate nel browser con le stesse regole del sito ufficiale (4-0 → 3 pt, 3-1 → 2 pt, 2-2 → 1 pt, penalizzazioni sottratte).

- Aggiornamento manuale: `node scripts/sync-data.mjs` e poi `firebase deploy --only hosting`
- Aggiornamento automatico: `.github/workflows/sync-data.yml`, ogni lunedì alle 13:00 (ora italiana). Si può lanciare anche a mano da GitHub → Actions → "Aggiorna dati e pubblica" → Run workflow.
- Il workflow richiede il secret `FIREBASE_SERVICE_ACCOUNT_UMBRIA_COPPADEICLUB`, creato da `firebase init hosting:github`.
