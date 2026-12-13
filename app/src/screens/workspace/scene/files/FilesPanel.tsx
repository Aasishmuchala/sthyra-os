// Scene, Files: every file the Attached Scene depends on, which are missing, and relinking them as one Change.

import { useState } from 'react';
import { Link } from 'react-router';
import { FileSearch, Link2, Unplug } from 'lucide-react';
import type { Project, Refusal, SceneDependency } from '../../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../../guard/react';
import { formatBytes, formatCount, plural } from '../../../../lib/format';
import {
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Notice,
  QueryBoundary,
  Sheet,
  Skeleton,
  StatusDot,
  Switch,
  TextField,
  useToast,
  type DataTableColumn,
  useMaxBlocked,
} from '../../../../components';
import { RELINK_LEAD, dependencyStateLabels, dependencyTypeLabels } from '../health/sceneText';
import './Files.css';

const STATE_TONES = { found: 'ok', missing: 'danger', 'drive-offline': 'warning' } as const;

function RelinkSheet({
  project,
  files,
  blocked,
  onClose,
  onWaiting,
}: {
  project: Project;
  files: SceneDependency[];
  blocked: string | null | undefined;
  onClose: () => void;
  onWaiting: (changeId: string, count: number) => void;
}) {
  const [paths, setPaths] = useState<Record<string, string>>(() =>
    Object.fromEntries(files.map((f) => [f.id, f.suggestedPath ?? ''])),
  );
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const relink = useGuardAction((g) =>
    g.scene.relink(
      project.id,
      files.map((f) => ({ id: f.id, newPath: paths[f.id] ?? '' })),
    ),
  );
  const empty = files.find((f) => !(paths[f.id] ?? '').trim());

  const submit = async () => {
    setRefusal(null);
    const outcome = await relink.run();
    if (!outcome) return;
    if (outcome.status === 'refused') setRefusal(outcome.refusal);
    else if (outcome.status === 'awaiting-decision' || outcome.status === 'applied-under-standing-approval') onWaiting(outcome.changeId, files.length);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={files.length === 1 ? `Relink ${files[0].fileName}` : `Relink ${files.length} files`}
      label="Files"
      width={600}
      dataSheet="relink"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Link2}
            pending={relink.pending}
            disabledReason={blocked ?? (empty ? `Type the new path for ${empty.fileName}.` : null)}
            onClick={submit}
          >
            Relink
          </Button>
        </>
      }
    >
      <div className="relink">
        <p className="relink__lead">{RELINK_LEAD} You approve it in Chat before anything in the scene changes.</p>
        <ol className="relink__list">
          {files.map((file) => (
            <li key={file.id} className="relink__item" data-dependency-id={file.id}>
              <p className="relink__file">{file.fileName}</p>
              <p className="relink__old">
                <span className="label">Now</span>
                <span className="relink__path">{file.path}</span>
              </p>
              <TextField
                label={`New path for ${file.fileName}`}
                size="sm"
                value={paths[file.id] ?? ''}
                onChange={(value) => setPaths((prev) => ({ ...prev, [file.id]: value }))}
                hint={file.suggestedPath && paths[file.id] === file.suggestedPath ? 'Found by the Guard in the Project folder.' : undefined}
                className="relink__new"
              />
            </li>
          ))}
        </ol>
        {refusal && (
          <Notice tone="danger" title="Refused by the Guard">
            {refusal.reason}
          </Notice>
        )}
        {relink.error && <Notice tone="danger">{relink.error.message}</Notice>}
      </div>
    </Sheet>
  );
}

function DependencyTable({
  project,
  files,
  blocked,
}: {
  project: Project;
  files: SceneDependency[];
  blocked: string | null | undefined;
}) {
  const toast = useToast();
  const [missingOnly, setMissingOnly] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [relinking, setRelinking] = useState<SceneDependency[] | null>(null);
  const [waiting, setWaiting] = useState<{ changeId: string; count: number } | null>(null);

  const missing = files.filter((f) => f.state === 'missing');
  const offline = files.filter((f) => f.state === 'drive-offline');
  const rows = missingOnly ? missing : files;
  const chosen = missing.filter((f) => ticked.has(f.id));

  const toggle = (id: string, on: boolean) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const columns: DataTableColumn<SceneDependency>[] = [
    {
      key: 'pick',
      header: <span className="sr-only">Choose</span>,
      width: 36,
      render: (f) =>
        f.state === 'missing' ? (
          <Checkbox
            label={<span className="sr-only">Choose {f.fileName}</span>}
            checked={ticked.has(f.id)}
            onChange={(on) => toggle(f.id, on)}
          />
        ) : null,
    },
    {
      key: 'file',
      header: 'File',
      render: (f) => (
        <div className="dep-file">
          <span className="dep-file__name">{f.fileName}</span>
          <span className="dep-file__path">{f.path}</span>
        </div>
      ),
    },
    { key: 'type', header: 'Type', width: 104, render: (f) => dependencyTypeLabels[f.type] },
    {
      key: 'state',
      header: 'State',
      width: 124,
      render: (f) => <StatusDot tone={STATE_TONES[f.state]} label={dependencyStateLabels[f.state]} />,
    },
    { key: 'used', header: 'Used by', width: 84, align: 'right', render: (f) => <span className="num">{formatCount(f.usedBy)}</span> },
    {
      key: 'size',
      header: 'Size',
      width: 80,
      align: 'right',
      render: (f) => <span className="num">{f.sizeBytes === null ? <span className="tone-muted">Unknown</span> : formatBytes(f.sizeBytes)}</span>,
    },
  ];

  return (
    <>
      <p className="files-summary num" data-testid="files-summary">
        {plural(files.length, 'file')} · {missing.length} missing
        {offline.length > 0 && ` · ${offline.length} on a drive that is offline`}
      </p>

      {waiting && (
        <Notice
          tone="info"
          title={waiting.count === 1 ? 'The relink is waiting for your approval' : `The relink of ${waiting.count} files is waiting for your approval`}
          actions={
            <Link className="text-link" to={`/projects/${project.id}/chat?change=${waiting.changeId}`}>
              Review the Change
            </Link>
          }
        >
          Nothing in the scene changes until you approve it in Chat.
        </Notice>
      )}

      <div className="files-bar">
        <Switch label="Missing only" checked={missingOnly} onChange={setMissingOnly} />
        <Button
          variant="secondary"
          icon={Link2}
          disabledReason={blocked ?? (missing.length === 0 ? 'Nothing is missing.' : chosen.length === 0 ? 'Tick the missing files to relink.' : null)}
          onClick={() => setRelinking(chosen)}
        >
          {chosen.length > 1 ? `Relink ${chosen.length} files` : 'Relink'}
        </Button>
      </div>

      <DataTable
        caption={`Files ${project.attachedScene?.fileName ?? 'the scene'} depends on`}
        columns={columns}
        rows={rows}
        rowKey={(f) => f.id}
        density="compact"
        empty={<span className="tone-muted">Nothing is missing.</span>}
        className="files-table"
      />

      {relinking && (
        <RelinkSheet
          project={project}
          files={relinking}
          blocked={blocked}
          onClose={() => setRelinking(null)}
          onWaiting={(changeId, count) => {
            setRelinking(null);
            setTicked(new Set());
            setWaiting({ changeId, count });
            toast.show('The relink is waiting for your approval in Chat.', 'ok');
          }}
        />
      )}
    </>
  );
}

export function FilesPanel({ project }: { project: Project }) {
  const hasScene = project.attachedScene !== null;
  const blocked = useMaxBlocked(project);
  const deps = useGuardQuery((g) => g.scene.dependencies(project.id), [project.id], ['scene', 'changes']);

  return (
    <div className="files">
      <p className="files__lead">{RELINK_LEAD}</p>
      {!hasScene ? (
        <EmptyState
          icon={Unplug}
          title="No Attached Scene yet"
          text="Attach an open 3ds Max scene from the Max panel in Chat. Then every file it depends on is listed here."
          action={
            <Link className="text-link" to={`/projects/${project.id}/chat?max=attach`}>
              Attach an open scene
            </Link>
          }
        />
      ) : (
        <QueryBoundary query={deps} label="Loading the files the scene depends on" skeleton={<Skeleton lines={6} />}>
          {(files) =>
            files.length === 0 ? (
              <EmptyState
                icon={FileSearch}
                title="No files listed for this scene yet"
                text={`When the Guard reads ${project.attachedScene!.fileName}, every texture, proxy, linked scene, HDRI and IES file it uses is listed here, with any that are missing.`}
              />
            ) : (
              <DependencyTable project={project} files={files} blocked={blocked} />
            )
          }
        </QueryBoundary>
      )}
    </div>
  );
}
