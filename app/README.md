# Sthyra OS: the front end

The screens of the future Sthyra OS desktop app, running in a browser on **sample data**.
Nothing here talks to 3ds Max. Every screen is written against the typed Guard interface
(`src/guard/client.ts`), so it can later connect to the real Guard without being rewritten.

## Run it

```
cd app
npm install
npm run dev        # http://localhost:4310 (or the "sthyra-os" launch configuration)
npm run typecheck
npm run build
npm test
```

Useful addresses: `#/projects`, `#/projects/veranza/chat`, `#/projects/veranza/chat?change=chg-0147`,
`#/kit` (every shared component in its states; switch the theme there to check both).

## What is sample

- `src/guard/sample/` is an in-memory sample Guard: four Projects (Trifecta Veranza, Alder Court,
  Birchfield House as an NDA Project, Cedar Row with no Attached Scene), three Seats (Meera, Dev, Anika),
  their chat, Changes, History, Standing Rules, Locked Set, shots, pictures, render jobs, Library, Hub and Settings.
  Timestamps are offsets from the moment the app opens. Reloading the page starts again from the seed.
- The rules it applies (levels, Locked Set, approvals, Standing Approvals, the monthly cap, NDA) follow the plan's
  section C9 and are tested in `src/guard/sample/guard.vectors.test.ts`.
- Pictures come from `public/sample-media/` (git-ignored: they never enter the repository). After a fresh clone,
  rebuild them once with `scripts/make-sample-media.sh` (needs ImageMagick 7 and the demo render set kept with
  Sthyra Studios; pass another seed folder as the first argument). Until then each picture shows a neutral placeholder.
- The top bar always says "Sample data · not connected to 3ds Max".

Screens import the Guard only through `useGuard`, `useGuardQuery` and `useGuardAction` (`src/guard/react.tsx`),
never from `src/guard/sample/`. `src/test/conventions.test.ts` enforces this and the other house rules.
