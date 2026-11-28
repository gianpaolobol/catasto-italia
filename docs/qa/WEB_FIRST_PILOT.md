# [Codex] Web-first — P0 di collaudo, 2026-11-28
Decisione del titolare: app reale utilizzabile dal browser, poi iOS/Android, con motore comune. Non equivale a sbloccare il gate #77. Non pubblicare il server loopback: mantiene il rifiuto di host/origini esterne.

## Lotto implementato su branch, non ancora collaudato
- Dispatcher condiviso senza nuove regole catastali; UI esistente, tre chiamate fetch instradate dal trasporto esplicito.
- Target statico: stessi endpoint diagnostici eseguiti nel Web Worker, nessun POST dei dati verso un server, nessun fallback HTTP, niente telemetria. Bundle locale con dipendenze pin; JSON normativi e schema incorporati, SHA-256 e Buffer adattati solo al browser. Manifest, icona e cache di sole risorse statiche; nessuna pratica persistita. Conservare download/ripristino JSON/ZIP.
- Limite: solo sintetico. OCR nativo, DOCFA, SISTER, SPID, classamento vigente, sync multi-device e dati reali restano gate separati. Nessun deploy.

## Gate prima della prima URL
1. Clone esatto, generare package-lock.json in apps/web, verificare dipendenze/licenze/audit; npm ci; test locali completi, inclusi test di parità dispatcher e SHA-256. Non confondere test predisposti ed eseguiti.
2. Una build web locale dopo test preparatori; nessun import Node residuo, nessuna chiamata di rete per i dati, CSP, rapporti e ZIP byte-identici al desktop. Eseguire 6 flussi completi, corpus 108+108 nel browser, errori e timeout, input/archivi invalidi, offline e aggiornamento senza versioni miste. Verificare Safari/WebKit, Chromium e Firefox, poi iPhone/Android fisici (inclusi installazione e download/ripristino). Aggiungere e verificare icone native/PNG se richieste.
3. Freeze SHA, lock, hash output, revisione indipendente se disponibile, backup intatti. Hosting statico HTTPS solo con costo zero verificato e diritto d'uso compatibile con licenza proprietaria; nessun deploy duplicato. Prima di comunicare URL verificare accessibilità e flusso reale.
4. Dopo collaudo web: wrapper iOS/Android con medesimo motore, integrazioni OS, build finali per piattaforma e store gate. Per dati reali, privacy/sicurezza, controllo accessi e storage/cancellazione, isolamento e hosting headers prima di abilitare importazione; DOCFA Windows resta distinto.

## Evidenze e limiti
PR #86 integrata dopo 4 job già positivi. Clone runtime bloccato da DNS; lockfile, build e test integrati non eseguiti. Revisione sequenziale della trasformazione; nessun nuovo criterio normativo. Registro centrale mappa/diario 404. Nessuna modifica licenza o backup. V1.0 non validata.
