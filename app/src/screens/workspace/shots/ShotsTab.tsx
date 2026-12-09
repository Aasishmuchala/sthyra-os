import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Camera, MessageSquare } from 'lucide-react';
import type { Shot } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { plural } from '../../../lib/format';
import { Card, EmptyState, Picture, Screen, SegmentedControl, StatusDot, When } from '../../../components';
import { ShotSheet } from './ShotSheet';
import { ledgerText, openNoteCount, openNotesText, statusText, statusTone, type ShotStatus } from './shotText';
import './ShotsTab.css';

type Filter = 'all' | ShotStatus;

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'approved', label: 'Approved' },
];

/** The shot book: one card per camera, its latest render, its client notes and what it cost. */
export function ShotsTab() {
  const project = useProject();
  const shots = useGuardQuery((g) => g.shots.list(project.id), [project.id], ['shots']);
  const [filter, setFilter] = useState<Filter>('all');
  const [params, setParams] = useSearchParams();
  const openId = params.get('shot');

  const list = useMemo(() => shots.data ?? [], [shots.data]);
  const visible = filter === 'all' ? list : list.filter((s) => s.status === filter);
  const approved = list.filter((s) => s.status === 'approved').length;
  const openNotes = list.reduce((sum, s) => sum + openNoteCount(s), 0);
  const selected = openId ? (list.find((s) => s.id === openId) ?? null) : null;
  const attached = project.attachedScene?.fileName ?? null;

  const openShot = (id: string | null) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('shot', id);
        else next.delete('shot');
        return next;
      },
      { replace: true },
    );
  };

  const state = shots.data ? 'ready' : shots.state;

  return (
    <Screen id="shots" state={state} error={shots.error}>
      <div className="shots-toolbar">
        <SegmentedControl label="Status" options={FILTERS} value={filter} onChange={setFilter} />
        <p className="shots-toolbar__count" data-testid="shots-count">
          {plural(list.length, 'camera')} · {approved} approved · {plural(openNotes, 'open client note')}
        </p>
      </div>

      {visible.length === 0 ? (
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
