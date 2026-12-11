// History: the append-only record the Guard writes. A timeline grouped by day, newest first.
// What was kept, reversed and refused reads at a glance; a kept Change can be reversed from its row.

import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Ban, History, Lock, Package, X } from 'lucide-react';
import type { Change, HistoryEntry, HistoryKind, HistoryQuery, RoleId } from '../../../guard/types';
import { GuardError } from '../../../guard/types';
import { useGuard, useGuardQuery } from '../../../guard/react';
import { archivedSentence, historyKindLabels, roleLabels, roleOrder } from '../../../guard/labels';
import { dayLabel, formatTime } from '../../../lib/format';
import { useProject } from '../../../shell/WorkspaceLayout';
import {
  Button,
  ChangeStateTag,
  ConfirmDialog,
  EmptyState,
  LevelTag,
  Money,
  RoleTag,
  Screen,
  SearchField,
  SegmentedControl,
  Select,
  Tag,
  useToast,
} from '../../../components';
import './HistoryTab.css';

type Show = 'all' | 'changes' | 'decisions' | 'refusals' | 'spend' | 'rules' | 'recovery' | 'project';

const SHOW_OPTIONS: { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'changes', label: 'Changes' },
  { value: 'decisions', label: 'Decisions' },
  { value: 'refusals', label: 'Refusals' },
  { value: 'spend', label: 'Spend' },
  { value: 'rules', label: 'Rules' },
  { value: 'recovery', label: 'Recovery Points' },
  { value: 'project', label: 'Project' },
];

const SHOW_KINDS: Record<Show, HistoryKind[] | undefined> = {
  all: undefined,
  changes: ['change-record', 'kept', 'reversed'],
  decisions: ['approval', 'rejection', 'standing-approval'],
  refusals: ['refusal'],
  spend: ['quote', 'spend'],
  rules: ['rule', 'locked-set'],
  recovery: ['recovery-point', 'session'],
  project: ['project', 'delivery'],
};

function groupByDay(entries: HistoryEntry[], now: Date): { label: string; entries: HistoryEntry[] }[] {
  const groups: { label: string; entries: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const label = dayLabel(entry.at, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
}

/** The kind, drawn so outcomes stand out: kept and reversed as Change state tags, refusals in danger. */
function KindMark({ kind }: { kind: HistoryKind }) {
  if (kind === 'kept' || kind === 'reversed') return <ChangeStateTag state={kind} />;
  if (kind === 'refusal')
    return (
      <Tag tone="danger" icon={Ban}>
        {historyKindLabels.refusal}
      </Tag>
    );
  if (kind === 'rejection') return <Tag icon={X}>{historyKindLabels.rejection}</Tag>;
  if (kind === 'locked-set') return <Tag icon={Lock}>{historyKindLabels['locked-set']}</Tag>;
  if (kind === 'recovery-point') return <Tag icon={History}>{historyKindLabels['recovery-point']}</Tag>;
  if (kind === 'delivery') return <Tag icon={Package}>{historyKindLabels.delivery}</Tag>;
  return <span className="history-row__kind-text">{historyKindLabels[kind]}</span>;
}

interface RowProps {
  entry: HistoryEntry;
  projectId: string;
  /** Set in an archived Project: Reverse is refused there, so it says why. */
  archivedReason: string | null;
  change: Change | undefined;
  pending: boolean;
  /** Another Reverse is in flight: every other Reverse button waits. */
  locked: boolean;
  onReverse: (change: Change) => void;
}

function HistoryRow({ entry, projectId, archivedReason, change, pending, locked, onReverse }: RowProps) {
  const canAct = entry.kind === 'kept' && change?.state === 'kept';
  return (
    <li className={`history-row history-row--${entry.kind}`} data-history-id={entry.id} data-kind={entry.kind} data-change-id={entry.changeId ?? undefined}>
      <time className="history-row__time" dateTime={entry.at}>
        {formatTime(entry.at)}
      </time>
      <span className="history-row__dot" aria-hidden />
      <div className="history-row__main">
        <div className="history-row__head">
          <span className="history-row__kind">
            <KindMark kind={entry.kind} />
          </span>
          <p className="history-row__summary">{entry.summary}</p>
        </div>
        <div className="history-row__meta">
          {entry.person && <span className="history-row__person">{entry.person}</span>}
          {entry.role && <RoleTag role={entry.role} />}
          {entry.level && <LevelTag level={entry.level} />}
          {entry.costCents > 0 && <Money cents={entry.costCents} className="history-row__cost" />}
          {entry.changeId && (
            <Link className="history-row__change text-link num" to={`/projects/${projectId}/chat?change=${entry.changeId}`}>
              {entry.changeId}
            </Link>
          )}
        </div>
      </div>
      <div className="history-row__action">
        {canAct &&
          change &&
          (change.reversible ? (
            <Button
              size="sm"
              variant="secondary"
              pending={pending}
              disabled={locked && !pending}
              disabledReason={archivedReason}
              onClick={() => onReverse(change)}
            >
              Reverse
            </Button>
          ) : change.notReversibleReason ? (
            <p className="history-row__reason">{change.notReversibleReason}</p>
          ) : null)}
      </div>
    </li>
  );
}

export function HistoryTab() {
  const project = useProject();
  const guard = useGuard();
  const toast = useToast();

  const [text, setText] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [role, setRole] = useState<RoleId | ''>('');
  const [person, setPerson] = useState('');

  const query: HistoryQuery = useMemo(
    () => ({
      text: text.trim() || undefined,
      kinds: SHOW_KINDS[show],
      role: role || undefined,
      person: person || undefined,
    }),
    [text, show, role, person],
  );

  const history = useGuardQuery((g) => g.history.list(project.id, query), [project.id, query], ['history']);
  const everything = useGuardQuery((g) => g.history.list(project.id), [project.id], ['history']);
  const changes = useGuardQuery((g) => g.changes.list(project.id), [project.id], ['changes']);

  const [pendingId, setPendingId] = useState<string | null>(null);
  const [differing, setDiffering] = useState<{ change: Change; objectNames: string[] } | null>(null);

  const changeById = useMemo(() => new Map((changes.data ?? []).map((c) => [c.id, c])), [changes.data]);

  const people = useMemo(() => {
    const names = new Set<string>();
    for (const e of everything.data ?? []) if (e.person) names.add(e.person);
    return [...names].sort();
  }, [everything.data]);

  const roles = useMemo(() => {
    const seen = new Set((everything.data ?? []).map((e) => e.role).filter(Boolean));
    return roleOrder.filter((r) => seen.has(r));
  }, [everything.data]);

  const reverse = async (change: Change, confirmDiffering = false) => {
    setPendingId(change.id);
    try {
      await guard.decisions.reverse(change.id, confirmDiffering ? { confirmDiffering: true } : undefined);
      setDiffering(null);
      toast.show('Reversed. The previous values are back.', 'ok');
    } catch (reason) {
      if (reason instanceof GuardError && reason.code === 'objects-differ') {
        const details = reason.details as { objectNames?: string[] } | undefined;
        setDiffering({ change, objectNames: details?.objectNames ?? [] });
      } else {
        setDiffering(null);
        toast.show(reason instanceof Error ? reason.message : 'The Change could not be reversed.', 'danger');
      }
    } finally {
      setPendingId(null);
    }
  };

  const firstLoad = history.data === undefined || changes.data === undefined;
  const state = history.state === 'error' || changes.state === 'error' ? 'error' : firstLoad ? 'loading' : 'ready';
  const entries = history.data ?? [];
  const groups = groupByDay(entries, guard.now());
  const filtered = Boolean(query.text || query.kinds || query.role || query.person);

  const clearFilters = () => {
    setText('');
    setShow('all');
    setRole('');
    setPerson('');
  };

  return (
    <Screen id="history" state={state} error={history.error ?? changes.error}>
      <div className="history">
        <div className="history__toolbar" role="group" aria-label="Filter History">
          <SearchField className="history__search" label="Search History" value={text} onChange={setText} />
          <SegmentedControl label="Show" options={SHOW_OPTIONS} value={show} onChange={setShow} />
          <div className="history__selects">
            <Select
              label="Role"
              hideLabel
              value={role}
              onChange={(value) => setRole(value as RoleId | '')}
              options={[{ value: '', label: 'Every Role' }, ...roles.map((r) => ({ value: r, label: roleLabels[r] }))]}
            />
            <Select
              label="Person"
              hideLabel
              value={person}
              onChange={setPerson}
              options={[{ value: '', label: 'Everyone' }, ...people.map((p) => ({ value: p, label: p }))]}
            />
          </div>
        </div>

        <div className="history__lead">
          <p className="history__written">
            <Lock size={13} strokeWidth={1.75} aria-hidden />
            History is written by the Guard. It cannot be edited.
          </p>
          <p className="history__count num" aria-live="polite">
            {entries.length === 1 ? '1 entry' : `${entries.length} entries`}
            {filtered ? ' match' : ''}
          </p>
        </div>

        {entries.length === 0 ? (
          <EmptyState
            title="Nothing in History matches."
            text="Try other words, or show everything."
            action={
              filtered ? (
                <Button size="sm" variant="secondary" onClick={clearFilters}>
                  Clear the filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="history__days">
            {groups.map((group) => (
              <section key={group.label} className="history-day" aria-label={group.label}>
                <h2 className="history-day__label label">{group.label}</h2>
                <ol className="history-day__list">
                  {group.entries.map((entry) => (
                    <HistoryRow
                      key={entry.id}
                      entry={entry}
                      projectId={project.id}
                      archivedReason={project.archived ? archivedSentence(project.name) : null}
                      change={entry.changeId ? changeById.get(entry.changeId) : undefined}
                      pending={pendingId !== null && pendingId === entry.changeId && differing === null}
                      locked={pendingId !== null}
                      onReverse={(change) => reverse(change)}
                    />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={differing !== null}
        title="Some objects changed since"
        body={
          differing && (
            <div className="history-differ">
              <p>
                These objects were changed again after {differing.change.id} was kept. Reversing puts back the values from before{' '}
                {differing.change.id} on every object, including these:
              </p>
              <ul className="history-differ__names">
                {differing.objectNames.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )
        }
        confirmLabel="Reverse anyway"
        cancelLabel="Cancel"
        pending={differing !== null && pendingId === differing.change.id}
        onConfirm={() => differing && reverse(differing.change, true)}
        onCancel={() => setDiffering(null)}
      />
    </Screen>
  );
}
