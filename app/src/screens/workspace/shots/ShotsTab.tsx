import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Camera, MessageSquare, MessageSquarePlus } from 'lucide-react';
import type { Shot } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { plural } from '../../../lib/format';
import { Button, Card, EmptyState, Picture, Screen, SegmentedControl, StatusDot, When, useToast } from '../../../components';
import { ShotSheet } from './ShotSheet';
import { NotesSheet } from './NotesSheet';
import { SetConsistencyView } from './SetConsistencyView';
import { ledgerText, openNoteCount, openNotesText, statusText, statusTone, type ShotStatus } from './shotText';
import './ShotsTab.css';
import { archivedReason } from '../../../guard/labels';

type Filter = 'all' | ShotStatus;
type View = 'book' | 'consistency';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'approved', label: 'Approved' },
];

const VIEWS: { value: View; label: string }[] = [
  { value: 'book', label: 'Shot book' },
  { value: 'consistency', label: 'Set consistency' },
];

/**
 * The shot book: one card per camera, its latest render, its client notes and what it cost.
 * `?set=consistency` shows the set view instead; `?notes=intake` opens the client-notes sheet; `?shot=<id>` a shot.
 */
export function ShotsTab() {
  const project = useProject();
  const toast = useToast();
  const shots = useGuardQuery((g) => g.shots.list(project.id), [project.id], ['shots']);
  const [filter, setFilter] = useState<Filter>('all');
  const [params, setParams] = useSearchParams();
  const openId = params.get('shot');
  const notesParam = params.get('notes');
  const viewParam = params.get('set');
  const view: View = viewParam === 'consistency' ? 'consistency' : 'book';

  const list = useMemo(() => shots.data ?? [], [shots.data]);
  const visible = filter === 'all' ? list : list.filter((s) => s.status === filter);
  const approved = list.filter((s) => s.status === 'approved').length;
  const openNotes = list.reduce((sum, s) => sum + openNoteCount(s), 0);
  const selected = openId ? (list.find((s) => s.id === openId) ?? null) : null;
  const attached = project.attachedScene?.fileName ?? null;

  const setSearch = (name: string, value: string | null) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(name, value);
        else next.delete(name);
        return next;
      },
      { replace: true },
    );
  };
  const openShot = (id: string | null) => setSearch('shot', id);

  // A parameter naming something this tab does not know: say so once and remove it.
  const unknown =
    notesParam !== null && notesParam !== 'intake'
      ? { name: 'notes', text: 'That is not a sheet of the Shots tab.' }
      : viewParam !== null && viewParam !== 'consistency'
        ? { name: 'set', text: 'That is not a view of the Shots tab.' }
        : openId !== null && shots.data !== undefined && selected === null
          ? { name: 'shot', text: 'That camera is not in this shot book.' }
          : null;
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!unknown) {
      reported.current = null;
      return;
    }
    if (reported.current === unknown.name) return;
    reported.current = unknown.name;
    toast.show(unknown.text, 'danger');
    setSearch(unknown.name, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unknown?.name]);

  // The set view loads on its own, so its loading and error states are its own.
  const state = view === 'consistency' || shots.data ? 'ready' : shots.state;

  return (
    <>
      <Screen id="shots" state={state} error={shots.error}>
        <div className="shots-toolbar">
          <div className="shots-toolbar__group">
            <SegmentedControl
              label="Shot book or set consistency"
              options={VIEWS}
              value={view}
              onChange={(next) => setSearch('set', next === 'consistency' ? 'consistency' : null)}
            />
            {view === 'book' && <SegmentedControl label="Status" options={FILTERS} value={filter} onChange={setFilter} />}
          </div>
          <div className="shots-toolbar__group">
            {shots.data && (
              <p className="shots-toolbar__count" data-testid="shots-count">
                {plural(list.length, 'camera')} · {approved} approved · {plural(openNotes, 'open client note')}
              </p>
            )}
            <Button icon={MessageSquarePlus} disabledReason={archivedReason(project)} onClick={() => setSearch('notes', 'intake')}>
              Add client notes
            </Button>
          </div>
        </div>

        {view === 'consistency' ? (
          <SetConsistencyView project={project} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Camera}
            size="sm"
            title={list.length === 0 ? 'No cameras in this shot book yet' : `No ${statusText[filter as ShotStatus].toLowerCase()} shots`}
            text={list.length === 0 ? 'Each camera in the Attached Scene gets a card here once it has been rendered.' : 'Choose All to see every camera.'}
          />
        ) : (
          <ul className="shots-grid" aria-label="Shots">
            {visible.map((shot) => (
              <li key={shot.id}>
                <ShotCard shot={shot} attached={attached} onOpen={() => openShot(shot.id)} />
              </li>
            ))}
          </ul>
        )}

        {selected && <ShotSheet shot={selected} attached={attached} onClose={() => openShot(null)} />}
      </Screen>
      {notesParam === 'intake' && <NotesSheet project={project} onClose={() => setSearch('notes', null)} />}
    </>
  );
}

function ShotCard({ shot, attached, onOpen }: { shot: Shot; attached: string | null; onOpen: () => void }) {
  const open = openNoteCount(shot);
  const stale = attached !== null && shot.renderedFromScene !== attached;
  return (
    <Card padding="none" interactive className="shot-card" data-shot={shot.id} data-status={shot.status}>
      <Picture media={shot.latestRender} ratio="16/9" placeholderLabel={`No render of ${shot.camera} yet`} />
      <div className="shot-card__body">
        <div className="shot-card__head">
          <h3 className="shot-card__camera">
            <button type="button" className="shot-card__open" onClick={onOpen}>
              {shot.camera}
            </button>
          </h3>
          <StatusDot tone={statusTone[shot.status]} label={statusText[shot.status]} />
        </div>
        <p className="shot-card__scene">
          <span>Rendered from {shot.renderedFromScene}</span>
          <span className="shot-card__sep" aria-hidden>
            ·
          </span>
          <When iso={shot.renderedAt} />
        </p>
        {stale && <p className="shot-card__stale">{`The scene is now ${attached}`}</p>}
        <div className="shot-card__foot">
          <span className={['shot-card__notes', open > 0 ? 'has-open' : ''].filter(Boolean).join(' ')}>
            <MessageSquare size={13} strokeWidth={1.75} aria-hidden />
            {openNotesText(open)}
          </span>
          <span className="shot-card__ledger num" title="AI spend · render hours · revision rounds">
            {ledgerText(shot)}
          </span>
        </div>
      </div>
    </Card>
  );
}
