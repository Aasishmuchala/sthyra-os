// Scene, Versions: the numbered files of the scene, newest first. Save as a new version (always a new file), or
// tick two and see what changed between them (?from=&to=).

import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FilePlus2, GitCompare, Layers } from 'lucide-react';
import type { Project, SceneVersion } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { formatBytes, formatDateTime } from '../../../../lib/format';
import {
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Notice,
  QueryBoundary,
  Sheet,
  Skeleton,
  Tag,
  TextField,
  When,
  useToast,
  type DataTableColumn,
  useMaxFree,
} from '../../../../components';
import { CompareSheet } from './CompareSheet';
import '../recovery/sceneViews.css';

export const NEVER_OVER = 'Always a new numbered file. Sthyra OS never saves over a scene.';

function SaveSheet({
  project,
  open,
  blocked,
  onClose,
}: {
  project: Project;
  open: boolean;
  blocked: string | null | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const save = useGuardAction((g, text: string) => g.scene.saveAsVersion(project.id, text || undefined));
  const close = () => {
    setNote('');
    save.clearError();
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      side="center"
      width={480}
      dataSheet="save-version"
      title="Save as a new version"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            pending={save.pending}
            disabled={blocked === undefined}
            disabledReason={blocked ?? null}
            onClick={async () => {
              const saved = await save.run(note.trim());
              if (!saved) return;
              toast.show(`Saved ${saved.fileName}. It is now the Attached Scene.`, 'ok');
              close();
            }}
          >
            Save the new version
          </Button>
        </>
      }
    >
      <div className="scene-views">
        <p className="scene-views__line">{NEVER_OVER}</p>
        {project.attachedScene && (
          <p className="scene-views__note">
            Saved from <span className="scene-views__file">{project.attachedScene.fileName}</span>. The new file becomes the Attached Scene.
          </p>
        )}
        <TextField label="Note (optional)" value={note} onChange={setNote} placeholder="For example: before the canopy change" data-autofocus />
        {save.error && <Notice tone="danger">{save.error.message}</Notice>}
      </div>
    </Sheet>
  );
}

export function VersionsPanel({ project }: { project: Project }) {
  const [params, setParams] = useSearchParams();
  const fromId = params.get('from');
  const toId = params.get('to');
  const versions = useGuardQuery((g) => g.scene.versions(project.id), [project.id], ['scene', 'projects']);
  const { blocked } = useMaxFree(project);
  const [ticked, setTicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const setPair = useCallback(
    (pair: [string, string] | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (pair) {
            next.set('from', pair[0]);
            next.set('to', pair[1]);
          } else {
            next.delete('from');
            next.delete('to');
          }
          return next;
        },
        { replace: pair === null },
      ),
    [setParams],
  );
  const closeCompare = useCallback(() => setPair(null), [setPair]);

  const toggle = (id: string, on: boolean) =>
    // Ticking a third keeps the two most recent ticks.
    setTicked((prev) => (on ? [...prev.filter((x) => x !== id), id].slice(-2) : prev.filter((x) => x !== id)));

  const compareTicked = (list: SceneVersion[]) => {
    const chosen = list.filter((v) => ticked.includes(v.id)).sort((a, b) => a.version - b.version);
    if (chosen.length === 2) setPair([chosen[0].id, chosen[1].id]);
  };

  const columns: DataTableColumn<SceneVersion>[] = [
    {
      key: 'tick',
      header: <span className="sr-only">Choose</span>,
      width: 36,
      render: (v) => (
        <Checkbox label={<span className="sr-only">Choose v{v.version}</span>} checked={ticked.includes(v.id)} onChange={(on) => toggle(v.id, on)} />
      ),
    },
    {
      key: 'version',
      header: 'Version',
      render: (v) => (
        <span className="scene-views__version">
          <span className="num">v{v.version}</span>
          {v.isAttached && <Tag tone="accent">Attached</Tag>}
        </span>
      ),
    },
    { key: 'file', header: 'File', render: (v) => <span className="scene-views__file">{v.fileName}</span> },
    {
      key: 'saved',
      header: 'Saved',
      render: (v) => (
        <div className="scene-views__stack">
          <span title={formatDateTime(v.savedAt)}>
            <When iso={v.savedAt} />
          </span>
          <span className="scene-views__sub">{v.savedBy}</span>
        </div>
      ),
    },
    { key: 'size', header: 'Size', align: 'right', render: (v) => <span className="num">{formatBytes(v.sizeBytes)}</span> },
    { key: 'note', header: 'Note', render: (v) => <span className="scene-views__note-cell">{v.note || '—'}</span> },
  ];

  return (
    <div className="scene-views" data-view="versions">
      <div className="scene-views__lead">
        <div className="scene-views__intro">
          <p className="scene-views__line">{NEVER_OVER}</p>
          <p className="scene-views__note">Tick two versions to see what changed between them.</p>
        </div>
        <Button variant="primary" icon={FilePlus2} disabled={blocked === undefined} disabledReason={blocked ?? null} onClick={() => setSaving(true)}>
          Save as a new version
        </Button>
      </div>

      <QueryBoundary query={versions} label="Loading versions" skeleton={<Skeleton lines={5} />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="No versions yet"
              text="Each numbered file of the scene appears here once it is saved. Attach a scene, then save it as a new version."
            />
          ) : (
            <>
              <div className="scene-views__toolbar">
                <p className="scene-views__count num" aria-live="polite">
                  {ticked.length === 0 ? `${list.length} versions` : `${ticked.length} of 2 ticked`}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={GitCompare}
                  disabledReason={ticked.length === 2 ? null : 'Tick two versions.'}
                  onClick={() => compareTicked(list)}
                >
                  What changed
                </Button>
              </div>
              <DataTable
                caption={`Versions of ${project.name}'s scene, newest first`}
                columns={columns}
                rows={list}
                rowKey={(v) => v.id}
                density="compact"
              />
            </>
          )
        }
      </QueryBoundary>

      <SaveSheet project={project} open={saving} blocked={blocked} onClose={() => setSaving(false)} />
      <CompareSheet project={project} fromId={fromId} toId={toId} versions={versions.data} onClose={closeCompare} />
    </div>
  );
}
