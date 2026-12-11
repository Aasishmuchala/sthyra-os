// The Locked Set editor (?locked-set=edit): every object of the Attached Scene in pages, by layer, searched and
// filtered; lock or unlock many; lock the selection; check now. Only a person locks or unlocks.

import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Lock, LockOpen, MousePointerSquareDashed, ScanSearch, Unplug } from 'lucide-react';
import type { LockedSetCheck, ObjectPage, Project, SceneObjectRow } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { archivedSentence } from '../../../guard/labels';
import { formatCount, plural } from '../../../lib/format';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Notice,
  QueryBoundary,
  SearchField,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  StatusDot,
  Tag,
  When,
  useToast,
  type DataTableColumn,
  useMaxFree,
} from '../../../components';
import './LockedSetEditor.css';

export const ONLY_A_PERSON = 'Only a person locks or unlocks. The AI may propose.';
const PAGE = 50;

type Show = 'all' | 'locked' | 'unlocked' | 'selected';

const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'locked', label: 'Locked' },
  { value: 'unlocked', label: 'Not locked' },
  { value: 'selected', label: 'Selected in 3ds Max' },
];

const KIND_TEXT: Record<SceneObjectRow['kind'], string> = { geometry: 'Geometry', light: 'Light', camera: 'Camera', helper: 'Helper' };
const ORIGIN_TEXT: Record<SceneObjectRow['origin'], string | null> = { modelled: null, 'cad-import': 'CAD import', 'merged-asset': 'Merged asset' };

/** The words the Rules tab uses when a person unlocks. */
function unlockTitle(rows: SceneObjectRow[]): string {
  return rows.length === 1 ? `Unlock ${rows[0].name}?` : `Unlock ${plural(rows.length, 'object')}?`;
}

function CheckResult({
  project,
  check,
  lastCheckedAt,
  lastResult,
  blocked,
  onRefingerprint,
}: {
  project: Project;
  check: LockedSetCheck | null;
  lastCheckedAt: string | undefined;
  lastResult: 'unchanged' | 'differs' | undefined;
  blocked: string | null | undefined;
  onRefingerprint: (check: LockedSetCheck) => void;
}) {
  if (!check) {
    if (!lastCheckedAt) return null;
    return (
      <p className="ls-check__last">
        Last checked <When iso={lastCheckedAt} />: {lastResult === 'differs' ? <span className="tone-warning">differs</span> : 'unchanged'}.
      </p>
    );
  }
  if (check.result === 'unchanged') {
    return (
      <p className="ls-check__result" role="status" data-testid="locked-set-check">
        <StatusDot tone="ok" label={`Unchanged. ${formatCount(check.objectsChecked)} objects checked in ${check.seconds} s.`} />
      </p>
    );
  }
  return (
    <Notice
      tone="warning"
      title={`The Locked Set differs: ${plural(check.differing.length, 'object')}`}
      testId="locked-set-check"
      actions={
        <div className="ls-check__actions">
          <Button size="sm" variant="secondary" disabled={blocked === undefined} disabledReason={blocked ?? null} onClick={() => onRefingerprint(check)}>
            Take the present state as locked
          </Button>
          <Link className="text-link" to={`/projects/${project.id}/scene?view=recovery`}>
            Recovery Points
          </Link>
        </div>
      }
    >
      <ul className="ls-check__differing">
        {check.differing.map((d) => (
          <li key={d.objectId}>
            <span className="ls-mono">{d.objectName}</span>: {d.what}
          </li>
        ))}
      </ul>
      <p>
        Checked {formatCount(check.objectsChecked)} objects in {check.seconds} s. If the difference was not meant, restore a Recovery Point instead.
      </p>
    </Notice>
  );
}

function Layers({
  page,
  layer,
  onLayer,
  onLockLayer,
  lockingLayer,
  archived,
}: {
  page: ObjectPage;
  layer: string;
  onLayer: (layer: string) => void;
  onLockLayer: (layer: string) => void;
  lockingLayer: string | null;
  /** Why nothing can be locked: the Project is archived. */
  archived: string | null;
}) {
  const titleId = useId();
  return (
    <section className="ls-layers" aria-labelledby={titleId}>
      <h3 className="ls-layers__title label" id={titleId}>
        Layers <span className="num">{page.layers.length}</span>
      </h3>
      <ul className="ls-layers__list">
        {page.layers.map((l) => {
          const all = l.locked === l.total;
          return (
            <li key={l.name} className={['ls-layer', layer === l.name ? 'is-current' : ''].filter(Boolean).join(' ')} data-layer={l.name}>
              <button
                type="button"
                className="ls-layer__name"
                aria-pressed={layer === l.name}
                title={layer === l.name ? 'Show every layer' : `Show only ${l.name}`}
                onClick={() => onLayer(layer === l.name ? '' : l.name)}
              >
                <span className="ls-mono">{l.name}</span>
                <span className="ls-layer__counts num">
                  {formatCount(l.locked)} of {formatCount(l.total)} locked
                </span>
              </button>
              {all ? (
                <span className="ls-layer__all">
                  <Lock size={12} strokeWidth={1.75} aria-hidden /> All locked
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Lock}
                  pending={lockingLayer === l.name}
                  aria-label={`Lock this layer: ${l.name}`}
                  disabledReason={archived}
                  onClick={() => onLockLayer(l.name)}
                >
                  Lock this layer
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LockedSetEditor({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const hasScene = project.attachedScene !== null;
  const [text, setText] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [layer, setLayer] = useState('');
  const [offset, setOffset] = useState(0);
  const [ticked, setTicked] = useState<Map<string, SceneObjectRow>>(new Map());
  const [unlocking, setUnlocking] = useState<SceneObjectRow[] | null>(null);
  const [check, setCheck] = useState<LockedSetCheck | null>(null);
  const [refingerprinting, setRefingerprinting] = useState<LockedSetCheck | null>(null);
  const [lockingLayer, setLockingLayer] = useState<string | null>(null);
  const firstId = useId();
  const lastId = useId();

  const query = useMemo(
    () => ({
      text: text.trim() || undefined,
      layer: layer || undefined,
      locked: show === 'locked' ? true : show === 'unlocked' ? false : undefined,
      selectedOnly: show === 'selected' || undefined,
      offset,
      limit: PAGE,
    }),
    [text, layer, show, offset],
  );
  const page = useGuardQuery((g) => (open ? g.scene.objects(project.id, query) : Promise.resolve(undefined)), [open, project.id, query], ['scene', 'locked-set']);
  const lockedSet = useGuardQuery((g) => (open && hasScene ? g.lockedSet.get(project.id) : Promise.resolve(null)), [open, project.id, hasScene], ['locked-set']);
  const { blocked, status } = useMaxFree(project);
  const selectionCount = status?.selection.count ?? 0;
  // An archived Project takes no Locked Set edit: the Guard refuses it, so the controls say why.
  const archived = project.archived ? archivedSentence(project.name) : null;

  const lock = useGuardAction((g, ids: string[]) => g.lockedSet.lock(project.id, ids));
  const unlock = useGuardAction((g, ids: string[]) => g.lockedSet.unlock(project.id, ids));
  const lockLayer = useGuardAction((g, name: string) => g.lockedSet.lockLayer(project.id, name));
  const lockSelection = useGuardAction((g) => g.lockedSet.lockSelection(project.id));
  const runCheck = useGuardAction((g) => g.lockedSet.check(project.id));
  const refingerprint = useGuardAction((g, ids: string[]) => g.lockedSet.refingerprint(project.id, ids, { confirm: true }));
  const actionError = lock.error ?? unlock.error ?? lockLayer.error ?? lockSelection.error ?? runCheck.error ?? refingerprint.error;

  // A fresh editor each time it opens.
  useEffect(() => {
    if (open) return;
    setText('');
    setShow('all');
    setLayer('');
    setOffset(0);
    setTicked(new Map());
    setCheck(null);
  }, [open]);

  const filter = <T,>(set: (v: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };

  const tickedRows = [...ticked.values()];
  const lockable = tickedRows.filter((r) => !r.locked);
  const unlockable = tickedRows.filter((r) => r.locked);

  const tick = (row: SceneObjectRow, on: boolean) =>
    setTicked((prev) => {
      const next = new Map(prev);
      if (on) next.set(row.objectId, row);
      else next.delete(row.objectId);
      return next;
    });

  const tickPage = (rows: SceneObjectRow[], on: boolean) =>
    setTicked((prev) => {
      const next = new Map(prev);
      for (const row of rows) {
        if (on) next.set(row.objectId, row);
        else next.delete(row.objectId);
      }
      return next;
    });

  const doLock = async () => {
    const done = await lock.run(lockable.map((r) => r.objectId));
    if (!done) return;
    toast.show(`${plural(lockable.length, 'object')} added to the Locked Set.`, 'ok');
    setTicked(new Map());
  };

  const columns = (rows: SceneObjectRow[]): DataTableColumn<SceneObjectRow>[] => {
    const allTicked = rows.length > 0 && rows.every((r) => ticked.has(r.objectId));
    return [
      {
        key: 'tick',
        width: 36,
        header: (
          <Checkbox
            label={<span className="sr-only">Tick every object on this page</span>}
            checked={allTicked}
            onChange={(on) => tickPage(rows, on)}
          />
        ),
        render: (r) => <Checkbox label={<span className="sr-only">Tick {r.name}</span>} checked={ticked.has(r.objectId)} onChange={(on) => tick(r, on)} />,
      },
      {
        key: 'name',
        header: 'Name',
        render: (r) => (
          <span className="ls-name">
            <span className="ls-mono ls-cell">{r.name}</span>
            {r.setAside && <Tag>Set aside</Tag>}
          </span>
        ),
      },
      { key: 'layer', header: 'Layer', render: (r) => <span className="ls-mono ls-cell tone-muted">{r.layer}</span> },
      { key: 'kind', header: 'Kind', render: (r) => KIND_TEXT[r.kind] },
      {
        key: 'lock',
        header: 'Locked Set',
        render: (r) =>
          r.locked ? (
            <span className="ls-lock">
              <Lock size={13} strokeWidth={1.75} aria-hidden /> Locked
            </span>
          ) : (
            <span className="ls-lock tone-muted">
              <LockOpen size={13} strokeWidth={1.75} aria-hidden /> Not locked
            </span>
          ),
      },
      {
        key: 'material',
        header: 'Material',
        render: (r) => (
          <span className="ls-mono ls-cell ls-cell--material" title={r.material ?? undefined}>
            {r.material ?? '—'}
          </span>
        ),
      },
      { key: 'origin', header: 'From', render: (r) => (ORIGIN_TEXT[r.origin] ? <Tag>{ORIGIN_TEXT[r.origin]}</Tag> : <span className="tone-muted">Modelled</span>) },
    ];
  };

  const ready = page.data ?? undefined;

  return (
    <Sheet open={open} onClose={onClose} dataSheet="locked-set-editor" width="min(1120px, 100%)" label="Rules" title="Edit the Locked Set">
      <QueryBoundary query={{ ...page, data: ready }} label="Loading the scene's objects" skeleton={<Skeleton lines={10} />}>
        {(p) =>
          !hasScene ? (
            <EmptyState
              icon={Unplug}
              title="No Attached Scene yet"
              text="The Locked Set is named once a scene is attached. Its objects are listed here, in pages."
              action={
                <Link className="text-link" to={`/projects/${project.id}/chat?max=attach`}>
                  Attach an open scene
                </Link>
              }
            />
          ) : (
            <div className="ls-editor">
              <div className="ls-editor__lead">
                <div className="ls-editor__intro">
                  <p className="ls-editor__count num" data-testid="editor-locked-count">
                    {lockedSet.data ? `${formatCount(lockedSet.data.count)} locked` : ' '}
                    <span className="tone-muted"> of {formatCount(p.layers.reduce((n, l) => n + l.total, 0))} objects</span>
                  </p>
                  <p className="ls-editor__line">{ONLY_A_PERSON}</p>
                </div>
                <div className="ls-check">
                  <Button
                    variant="secondary"
                    icon={ScanSearch}
                    pending={runCheck.pending}
                    disabled={blocked === undefined}
                    disabledReason={blocked ?? null}
                    onClick={async () => {
                      const result = await runCheck.run();
                      if (result) setCheck(result);
                    }}
                  >
                    Check now
                  </Button>
                </div>
              </div>

              <CheckResult
                project={project}
                check={check}
                lastCheckedAt={lockedSet.data?.lastCheckedAt}
                lastResult={lockedSet.data?.lastCheckResult}
                blocked={blocked}
                onRefingerprint={setRefingerprinting}
              />
              {p.partialNote && <Notice tone="info">{p.partialNote}</Notice>}
              {actionError && <Notice tone="danger">{actionError.message}</Notice>}

              <div className="ls-editor__grid">
                <Layers
                  page={p}
                  layer={layer}
                  onLayer={filter(setLayer)}
                  lockingLayer={lockingLayer}
                  archived={archived}
                  onLockLayer={async (name) => {
                    setLockingLayer(name);
                    const before = p.layers.find((l) => l.name === name);
                    const done = await lockLayer.run(name);
                    setLockingLayer(null);
                    if (done && before) toast.show(`${plural(before.total - before.locked, 'object')} on ${name} added to the Locked Set.`, 'ok');
                  }}
                />

                <div className="ls-objects">
                  <div className="ls-objects__filters" role="group" aria-label="Find objects">
                    <SearchField className="ls-objects__search" label="Search objects" value={text} onChange={filter(setText)} />
                    <SegmentedControl label="Show" size="sm" options={SHOW_OPTIONS} value={show} onChange={filter(setShow)} />
                    <Select
                      label="Layer"
                      hideLabel
                      size="sm"
                      value={layer}
                      onChange={filter(setLayer)}
                      options={[{ value: '', label: 'Every layer' }, ...p.layers.map((l) => ({ value: l.name, label: l.name }))]}
                    />
                  </div>

                  <div className="ls-objects__actions">
                    {ticked.size === 0 ? (
                      <p className="ls-objects__hint">Tick objects to lock or unlock them.</p>
                    ) : (
                      <>
                        <span className="ls-objects__ticked num">{plural(ticked.size, 'object')} ticked</span>
                        <Button
                          size="sm"
                          variant="primary"
                          icon={Lock}
                          pending={lock.pending}
                          disabledReason={archived ?? (lockable.length === 0 ? 'Every ticked object is locked.' : null)}
                          onClick={doLock}
                        >
                          Lock {formatCount(lockable.length)}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={LockOpen}
                          disabledReason={archived ?? (unlockable.length === 0 ? 'No ticked object is locked.' : null)}
                          onClick={() => setUnlocking(unlockable)}
                        >
                          Unlock {formatCount(unlockable.length)}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setTicked(new Map())}>
                          Clear the ticks
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={MousePointerSquareDashed}
                      className="ls-objects__selection"
                      pending={lockSelection.pending}
                      disabledReason={archived ?? (selectionCount === 0 ? 'Nothing is selected in 3ds Max.' : null)}
                      onClick={async () => {
                        const done = await lockSelection.run();
                        if (done) toast.show(`The selection (${plural(selectionCount, 'object')}) is in the Locked Set.`, 'ok');
                      }}
                    >
                      Lock the selection ({formatCount(selectionCount)})
                    </Button>
                  </div>

                  <DataTable
                    caption={`Objects in ${project.attachedScene?.fileName ?? project.name}`}
                    columns={columns(p.rows)}
                    rows={p.rows}
                    rowKey={(r) => r.objectId}
                    density="compact"
                    rowMuted={(r) => r.setAside}
                    empty={<span className="tone-muted">No object matches. Try other words or another filter.</span>}
                  />

                  <div className="ls-pager">
                    <p className="ls-pager__showing num" aria-live="polite" data-testid="pager">
                      {p.total === 0
                        ? 'Showing 0 of 0'
                        : `Showing ${formatCount(p.offset + 1)} to ${formatCount(Math.min(p.offset + p.rows.length, p.total))} of ${formatCount(p.total)}`}
                    </p>
                    <span className="sr-only" id={firstId}>
                      This is the first page.
                    </span>
                    <span className="sr-only" id={lastId}>
                      This is the last page.
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={p.offset === 0}
                      aria-describedby={p.offset === 0 ? firstId : undefined}
                      onClick={() => setOffset(Math.max(0, p.offset - PAGE))}
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={p.offset + PAGE >= p.total}
                      aria-describedby={p.offset + PAGE >= p.total ? lastId : undefined}
                      onClick={() => setOffset(p.offset + PAGE)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )
        }
      </QueryBoundary>

      <ConfirmDialog
        open={unlocking !== null}
        title={unlocking ? unlockTitle(unlocking) : 'Unlock'}
        body={
          unlocking && (
            <div className="ls-confirm">
              <p>The AI will then be able to ask to move, reshape or remove {unlocking.length === 1 ? 'it' : 'them'}.</p>
              {unlocking.length > 1 && (
                <p className="ls-mono tone-muted">
                  {unlocking
                    .slice(0, 5)
                    .map((r) => r.name)
                    .join(', ')}
                  {unlocking.length > 5 ? ` and ${formatCount(unlocking.length - 5)} more` : ''}
                </p>
              )}
            </div>
          )
        }
        confirmLabel="Unlock"
        pending={unlock.pending}
        onConfirm={async () => {
          if (!unlocking) return;
          const done = await unlock.run(unlocking.map((r) => r.objectId));
          const n = unlocking.length;
          setUnlocking(null);
          if (done) {
            toast.show(`${plural(n, 'object')} unlocked.`, 'ok');
            setTicked(new Map());
          }
        }}
        onCancel={() => setUnlocking(null)}
      />

      <ConfirmDialog
        open={refingerprinting !== null}
        title="Take the present state as locked?"
        body={
          refingerprinting && (
            <div className="ls-confirm">
              <p>
                Sthyra OS will treat how {refingerprinting.differing.map((d) => d.objectName).join(', ')}{' '}
                {refingerprinting.differing.length === 1 ? 'is' : 'are'} now as the locked state. The next check compares against it.
              </p>
              <p className="tone-muted">If the difference was not meant, cancel and restore a Recovery Point instead.</p>
            </div>
          )
        }
        confirmLabel="Take it as locked"
        pending={refingerprint.pending}
        onConfirm={async () => {
          if (!refingerprinting) return;
          const done = await refingerprint.run(refingerprinting.differing.map((d) => d.objectId));
          setRefingerprinting(null);
          if (!done) return;
          toast.show('The present state is now the locked state.', 'ok');
          const again = await runCheck.run();
          if (again) setCheck(again);
        }}
        onCancel={() => setRefingerprinting(null)}
      />
    </Sheet>
  );
}
