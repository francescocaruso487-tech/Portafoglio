# Il mio portafoglio

App personale (PWA) per censire investimenti su più piattaforme, vedere scadenze e proiezioni nette, spostare soldi tra posizioni e ricevere avvisi a regole.

- Funziona offline e si installa dal browser (Chrome: menu ⋮ → Installa app).
- Nessun account, nessun server: i dati restano nel browser del dispositivo. Questo repository contiene solo il codice.
- Backup: dalla sezione Dati, "Scarica file di backup".

Strumento di calcolo personale, non è consulenza finanziaria.

## Automazione (GitHub Actions)

- `offerte.yml` (9:43 e 18:43, ora di Roma): legge le pagine ufficiali, aggiorna `offerte.json` e invia una notifica solo per i tassi lordi sopra 2,5% (titoli di Stato e buoni: sopra 3%) mai segnalati prima, o saliti. Le fonti sono in `automazione/fonti.js`, lo storico delle notifiche in `automazione/stato.json`.
- `promemoria.yml`: spese ogni sera alle 21:17, stipendio il 10 alle 9:41.
- Serve il secret `PUSH_CONFIG`, generato dall'app (Dati → Notifiche). Test: `node automazione/test.js`.
- `prezzi.yml` (giorni feriali, ogni 2 ore circa, e subito quando l'app pubblica i codici): legge i prezzi di ETF e azioni da Yahoo Finance e scrive `prezzi.json`. L'app pubblica solo i codici (ticker o ISIN) in una segnalazione "titoli", senza quantità né importi. Prova senza salvare: avvia il workflow a mano con dei codici.
