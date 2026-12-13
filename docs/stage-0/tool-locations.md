# Stage 0: where each tool's code is

Status: checked on 2026-12-09 from the Mac, against GitHub's own records. Nothing here was run in 3ds Max.

This is step 2 of Stage 0 in the [roadmap](../plan/04-roadmap.md): "Collect the tools onto the workstation. Eight are on GitHub. MaxFarm and STAFFAGE were not found on the Mac or on GitHub and must be located. For each, confirm GitHub holds the latest work."

## What was found

1. **Thirteen repositories on GitHub**, not eight. They hold eleven tools that work with 3ds Max or Vantage, one app (Render to Film), and one older copy of a tool (MaxGaffer appears twice). All thirteen are public.
2. **MaxFarm and STAFFAGE are recoverable.** Neither is on GitHub, and both Desktop folders are gone. But this Mac still holds the Claude Code session records from the days they were written, and those records contain most of each tool's files in full. Nothing has been rebuilt yet. See [the two missing tools](#the-two-missing-tools).
3. **Whether GitHub holds the latest work cannot be confirmed from the Mac**, because every Desktop tool folder is gone, so there is nothing local to compare against. One repository's own history says newer work once sat uncommitted on a Windows machine. The check has to happen on the workstation. See [confirming GitHub is the latest](#confirming-github-is-the-latest).

## The tools on GitHub

All under your account, `Aasishmuchala`. "Version in code" is what the files state, which is not always what the last commit message says.

| Tool | Repository | Branch | Last commit | Version in code | Commits |
|---|---|---|---|---|---|
| MatForge | `material-creation-3dsMax` | main | `84c557af4a`, 2026-11-16 | 0.1.0 (packaging); README says "MatForge v1" | 16 |
| MaxGaffer, current line | `MXLT` | main | `4bd5ad9f3e`, 2026-08-01 | 0.11.0 | 112 |
| MaxGaffer, older line | `3DSL` | main | `1f965f233c`, 2026-07-19 | 0.9.4 | 28 |
| MaxSlim | `maxslim` | main | `2a785f7ffe`, 2026-07-21 | 0.4.1 or 0.5.0 (see below) | 13 |
| MaxRescue | `maxrescue` | main | `a5ca6930ec`, 2026-08-23 | 0.1.0 | 30 |
| MaxOptimizer | `3dsProxy` | main | `8ac076e73f`, 2026-07-16 | 0.2.0 | 24 |
| MaxDirector | `maxdirector` | main | `840e0a1054`, 2026-07-14 | 0.0.1 | 7 |
| PLATE | `plate` | main | `2e91f6c361`, 2026-10-19 | 0.0.1 | 24 |
| Light (was LightMatch) | `3dspluginlight` | main | `7781c8c7ef`, 2026-07-15 | 0.1.0 or 0.6.0 (see below) | 39 |
| ShotRunner | `vantagerenderings` | **master** | `1c4883ffcf`, 2026-07-29 | 1.0.0 | 12 |
| MaxRunway | `MaxRunway` | main | `450deb6801`, 2026-09-14 | 0.2.0, "experimental preview" | 1 |
| Township Splitter | `township-splitter` | main | `4c94f7d36e`, 2026-11-17 | release v1.0.0 | 2 |
| Render to Film (an app, not a Max tool) | `RENDERTOFILM` | main | `064aca1644`, 2026-11-02 | not read | 13 |

The roadmap's "eight" were the first eight that earlier notes named. The other five (`MXLT`, `3dspluginlight`, `vantagerenderings`, `MaxRunway`, `township-splitter`) turned up when the whole account was listed.

All thirteen are public. PLATE, MaxRescue and the others contain no credential values that the scout saw, but it did not search for them. If any of these should be private, change that on GitHub before box day.

### Three things that do not add up

**MaxGaffer is in two repositories, and `MXLT` is the one to use.** Both share the same first commit (`e828d1bd5a`, 2026-07-15) and the same package name. GitHub's comparison shows `MXLT` holds every one of `3DSL`'s 28 commits plus 84 more. `3DSL` stopped at 0.9.4 and talks only to the Omega gateway. `MXLT` went on to 0.11.0 and accepts other AI services. Treat `3DSL` as superseded. One stale detail: `MXLT`'s own `BOX-DAY.md` still refers to a 0.9.6 download.

**MaxSlim states three versions.** The code says 0.4.1 (`maxslim/__init__.py`). The packaging files say 0.5.0. The last commit message says v0.6.3. The commit messages describe real behaviour from v0.6.x, so the code is probably the newest and the version numbers were not updated. Settle it on the box by reading what the tool's own panel reports.

**Light states three versions.** `lightmatch_max/__init__.py` says 0.1.0, `pyproject.toml` says 0.6.0, and the README describes v0.7.

## Confirming GitHub is the latest

There is evidence that it has not always been. The last commit in `3DSL` says fixes measured on the box had been "stranded, uncommitted, in the sibling clone" on a Windows machine, and that commit ported them. Several repositories also name Windows folders that held working copies:

| Folder named in the repositories | Named by |
|---|---|
| `C:\Users\aasis\MXLT` | MaxGaffer's on-box report |
| `C:\Users\aasis\shotrunner` | ShotRunner's startup scripts |
| `C:\Users\aasis\lightmatch-max` | Light's smoke script |
| `C:\Users\user\3DSL` | MaxGaffer's last `3DSL` commit |
| `C:\Users\user\Documents\kimi\workspace\3DSL` | MaxGaffer's runner scripts |

So the first job on the workstation, before cloning anything fresh, is to look for existing copies and see whether any is ahead of GitHub. This lists every Git folder under the user profiles and on `D:`, with its remote, its branch, how many commits it has that GitHub does not, and how many files are changed but not committed. It reads only. It has not been run.

```powershell
$roots = 'C:\Users', 'D:\'
Get-ChildItem $roots -Directory -Recurse -Depth 4 -Force -Filter .git -ErrorAction SilentlyContinue |
  ForEach-Object {
    $repo = $_.Parent.FullName
    git -C $repo fetch --quiet 2>$null
    [pscustomobject]@{
      Folder   = $repo
      Remote   = git -C $repo remote get-url origin 2>$null
      Branch   = git -C $repo branch --show-current
      Unpushed = git -C $repo rev-list --count '@{u}..HEAD' 2>$null
      Changed  = (git -C $repo status --porcelain | Measure-Object).Count
    }
  } | Format-Table -AutoSize
```

Read the result this way:

- **Unpushed above 0, or Changed above 0:** that folder holds work GitHub does not. Do not delete it and do not clone over it. Commit and push it first, then update the table above.
- **No folder found for a tool:** GitHub is the only copy. Clone it and record the commit you cloned.
- **A tool folder that is not a Git folder:** compare its file dates with the last commit date in the table. Newer files mean newer work.

To clone the set into one place, at the commits recorded above:

```powershell
$dest = 'D:\sthyra-stage0\tools'
New-Item -ItemType Directory -Force $dest | Out-Null
$repos = 'material-creation-3dsMax','MXLT','maxslim','maxrescue','3dsProxy','maxdirector',
         'plate','3dspluginlight','vantagerenderings','MaxRunway','township-splitter'
foreach ($r in $repos) { git clone "https://github.com/Aasishmuchala/$r.git" "$dest\$r" }
foreach ($r in $repos) { "{0,-26} {1}" -f $r, (git -C "$dest\$r" rev-parse --short=10 HEAD) }
```

The last line prints the commit each clone is at. Each should match the table. `3DSL` and `RENDERTOFILM` are left out on purpose: the first is superseded, and the second is not a Max tool.

## The two missing tools

Neither MaxFarm nor STAFFAGE is on GitHub under any name (65 repositories checked), and `~/Desktop/maxfarm` and `~/Desktop/staffage` no longer exist. A search of the whole Mac by name found no folder, archive or bundle. No command that pushed or copied either tool anywhere appears in the records below.

What does exist is the record of the Claude Code sessions that wrote them. Each record keeps every file the session wrote, in full, and every later edit to those files.

| | MaxFarm | STAFFAGE |
|---|---|---|
| Where the record is | `~/.claude/projects/-Users-aasish-Desktop-maxfarm/` | `~/.claude/projects/-Users-aasish/a52f9697-2a35-4970-a410-b2875198be88.jsonl` |
| Size | 53 MB, 41 record files | 67.5 MB, 1 record file |
| When the files were written | 2026-11-20 | 2026-07-23 and 2026-07-24 |
| Files held in full | 78 | 103 |
| What they are | engine 24, the in-Max package 22, tests 22, planning notes 8, docs 1, shared contract 1 | `src` 92, docs 4, scripts 3, and `SPEC.md`, `README.md`, a task list and a workspace file |
| Files edited afterwards (the edits are recorded too) | 20 | 52 |
| Files edited but never held in full | `tests/fixtures/make_shot.py`, `plugin/maxfarm_max/coverage.py` | `package.json`, `.gitignore` |

What this means:

- **Most of each tool can be rebuilt** by replaying the record in order: write each file, then apply each edit.
- **It will not be complete.** The four files in the last row were created some other way, so the record has only later edits to them. Anything made by a command and never written as a file (generated files, pictures, the Git history) is not there at all.
- **A rebuilt copy is unproven until its own tests run.** Earlier notes say MaxFarm had 734 tests. The record holds 22 test files; running them is how to find out what is missing.
- **STAFFAGE work after 24 July 2026, if there was any, is not in this record.** Earlier notes put STAFFAGE at its first milestone, which fits.

**These records will not last for ever.** Claude Code clears old session records by itself. The oldest record on this Mac is from 2026-08-13, and I could not confirm when these two will go. Until the tools are rebuilt and pushed, keep a copy of both records somewhere safe:

```bash
mkdir -p ~/Documents/sthyra-tool-records && cp -R ~/.claude/projects/-Users-aasish-Desktop-maxfarm ~/Documents/sthyra-tool-records/maxfarm
```

```bash
cp ~/.claude/projects/-Users-aasish/a52f9697-2a35-4970-a410-b2875198be88.jsonl ~/Documents/sthyra-tool-records/staffage.jsonl
```

**Recommended next step:** rebuild both into new folders on the Mac from these records, run each one's tests, list exactly what is missing, and push each to its own private GitHub repository. That closes the roadmap's "whereabouts of MaxFarm and STAFFAGE" before box day. It has not been done; it was not part of this request.

One other place to look first: the workstation. If `maxfarm` or `staffage` turns up in the scan above, that copy is better than a rebuilt one.

## Still on the Mac

| What | Where | Use |
|---|---|---|
| An older MaxGaffer copy, v0.9.3 | `~/Documents/kimi/workspace/3DSL` | Older than GitHub. Ignore. |
| HyperMaterial, a separate V-Ray material tool (not MatForge) | `~/Documents/Codex/2026-11-11/hyper-reaslitic-3ds-max-material-creation` | Not on GitHub under any name found. Not part of the Stage 0 list unless you want it added. |
| Render to Film, with its desktop app | `~/Desktop/RENDERTOFILM` | Matches the GitHub repository. |

Every other `~/Desktop/<tool>` folder that older notes name is gone: `maxslim`, `maxrescue`, `3dsProxy`, `plate`, `material-creation-3dsMax`, `maxgaffer`, `maxdirector`, `RENDERAPP`, `maxfarm`, `staffage`.

## Outside services the tools expect

Box day goes faster if these are known before it starts. No key value is written here or anywhere in this repository; each tool names where its key goes.

| Tool | Outside service | Where its key goes |
|---|---|---|
| MaxGaffer (`MXLT`) | An AI service for matching. Omega is the default; Anthropic, OpenAI, a local service and an offline mode are also offered. | Pasted in the tool's Settings; kept in `%LOCALAPPDATA%\MaxGaffer\config.json` |
| MaxDirector | The Omega gateway, with its address fixed in the code | Pasted in the tool's panel |
| Light | The Omega gateway | Pasted once in the tool's dock; kept in `%LOCALAPPDATA%\LightMatchMax\config.json` |
| MatForge | fal, only for the "Best" quality setting | `FAL_KEY`, in `_keys.json` beside the tool or under `%APPDATA%\MatForge\` |
| MaxRunway | Runway (sign-in in the browser); optionally Omega Plus Vision | Windows Credential Manager |
| PLATE | Outside vendors, each on your own key. Not needed for its first check. | Not stated in what was read |
| MaxRescue, MaxSlim, MaxOptimizer, ShotRunner, Township Splitter | None | |

**Three tools depend on the Omega gateway** (MaxGaffer's older line, MaxDirector and Light). You removed that gateway from your own Claude Code setup on 2026-09-11. Whether its address still answers was not tested, because testing means calling an outside service with a key. If it is gone, the parts of those tools that need an AI service will fail on box day for that reason alone, and the result should say "blocked: no AI service" and not "fail". `MXLT` can be pointed at a different service; MaxDirector and Light cannot without a code change.

## How this was checked

- GitHub: the account's repository list, and each repository's default branch, last commit and version files, read with GitHub's command-line tool on 2026-12-09.
- Each repository's own install and first-check instructions: read by a Sonnet scout, file by file. Its findings are used in the [runbook](runbook.md).
- The Mac: folder checks, a search by name across the whole machine, and a scan of Claude Code's session records for files written under the two missing tools' folders.
- Not checked: the workstation, any other Windows machine, and any cloud drive that is not mounted on this Mac.
