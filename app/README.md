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

## What is new

Every tab of a Project now has its screens, all on sample data:

- **First run** (`#/welcome`): six set-up steps; "Run set-up again" in Settings opens it again.
- **Chat**: the 3ds Max panel (Attached Scene, Switch, session, Standing Approvals, Tasks), the Project Explorer,
  Free Script approval with its four strict steps and after-check, proposals (lighting, cameras, planting,
  components), "More sample requests", and `?quote=<id>` to point at a Quote card.
- **Scene**: Health (scene health, pre-render, studio standards), Files and relinking, Versions and "What changed",
  Recovery Points and restoring, Set Aside, Drawings.
- **Rules**: the Locked Set editor (`?locked-set=edit`) and what the AI is told at the start of a session.
- **Shots**: client notes intake, render review, set consistency. **Pictures**: Make a picture (Finish or Concept),
  a flagged Finish kept as a Concept. **Film**: separate apps, clips, storyboard, camera path checks.
- **Render**: Render cameras (check, machines, submit), a job's attempts, outputs side by side, settings advice, Vantage.
- **Delivery**: Desk's deadlines, client review, the delivery pack, archive and bring back.
- **Library**: Sources, a pasted link, By Hand filing, the Holding Folder, linked folders, item facts, Licence Notes,
  "Use in a scene". **Hub**: Extension, Connector and SDK sheets. **Workflows**: saved Workflows, runs, "Write a Workflow".
- **Settings**: keys, Roles, studio standards, About. **Projects**: Project settings, archived Projects
  (`#/projects?show=archived`), duplicate, bring in an existing folder.

An archived Project accepts no work until it is brought back: every control that asks for work is disabled there and
says so, and reading, ending the session, detaching, cancelling a render, duplicating and bringing it back still work.

Linkable folders are a fixed sample list (`src/screens/projects/projectText.ts`); there is no folder picker yet.
After "Duplicate", the sheet shows an "Open <name>" notice, because a toast cannot hold a link.

## Sample switches

Put them in the address **before the hash**, for example `http://127.0.0.1:4310/?fail=scene#/projects/veranza/scene`.
Reloading without them goes back to the normal sample.

| Switch | What it does |
|---|---|
| `?fail=<area>,<area>` | Those parts of the sample Guard do not answer, so their screens show the error state. Areas include `scene`, `recovery`, `workflows`, `library`, `delivery`, `hub`, `settings`, `projects`, `shots`. `projects` fails the whole workspace; `scene` also fails the delivery pack section; `shots` also fails Render's outputs (they are read from shot renders). |
| `?slow=1` | Every answer takes ten minutes, so every screen stays in its loading state. |
| `?first-run=1` | Starts with set-up not done: every route lands on `#/welcome`, and the key and folders steps are still to do. |

## The "Sample states" panel

In Chat's right column, "Sample states" (marked Sample) changes what the sample 3ds Max is doing: busy, dialog
waiting, not responding, not connected, 3ds Max running or not, and another Seat having the scene open. Use it to see
how every screen reads when 3ds Max is not free. "Open in 3ds Max" in the Project Explorer starts 3ds Max again when
it is not running. None of this exists in the real app.

## The layout check

`scripts/layout-check.mjs` opens each route in headless Chrome at each width and theme, waits until the screen has
settled (no skeleton, no picture still loading, no sheet still sliding in; "did not settle" after 15 seconds), and fails
a capture when the page scrolls sideways or anything reaches past the right edge. `scripts/capture-routes.txt` is the
capture list: one route per line, a sample switch before the hash where needed, and `expect=loading` or
`expect=error` for the loading and error captures.

```
npm run dev
node scripts/layout-check.mjs --base http://127.0.0.1:4310 --routes @scripts/capture-routes.txt \
  --widths 1024,1440 --themes light,dark --out dist/captures
```

The last line reads `layout-check: <n> captures, <m> failed`. Look at the pictures in `dist/captures` as well: a
passing measurement does not mean a screen reads well.
