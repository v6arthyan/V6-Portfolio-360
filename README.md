# V6 Portfolio 360

Interactive review prototype for V6 Arthgyan LLP. Next.js App Router, React, strict TypeScript, Mantine and Lucide. Use Node 24 and npm.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For production-mode testing run npm run build followed by npm start. Run npm run typecheck for static checks.

## Demo walkthrough

1. Choose New review, a fictional client and CAS or Investwell Mint. Confirm the sample holdings.
2. Inspect overlap, move the equity-to-debt slider and prepare a report. Choose sections and print to PDF.
3. Finalise to schedule the next meeting. Change the date or mark the action complete.
4. Switch to Management to filter branches and edit sample scheme classifications. Super Admin adds an access preview.

## Boundaries

Public demo source. Never commit credentials, statements or real investor records. The role picker simulates views and provides no access control. Records and ratings persist only in this browser. Clear site data to reset them. One editable review per fictional client.

No live file ingestion, market feeds, orders, Google login or secure database. All scores, overlap, returns and sample SIF exposures are fixtures. The slider recalculates product allocations and transfer values only. Tax and load estimates are excluded. Production integration follows design approval.
