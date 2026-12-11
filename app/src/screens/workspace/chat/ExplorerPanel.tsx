// Project Explorer: the Project folder's scenes, references and outputs, by folder or by type, with a preview of the
// selected file. Views only: files stay where they are.

import { useState } from 'react';
import { Link } from 'react-router';
import { DraftingCompass, FileBox, FileImage, FileText, Film, FolderOpen, MonitorUp, X, type LucideIcon } from 'lucide-react';
import type { ExplorerItem, MaxStatus, Project } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { formatBytes, plural } from '../../../lib/format';
import { usePersistentState } from '../../../lib/usePersistentState';
import {
  Button,
  EmptyState,
  IconButton,
  KeyValue,
  OutputLabelTag,
  Panel,
  Picture,
  QueryBoundary,
  SegmentedControl,
  Skeleton,
  Tag,
  useToast,
  When,
} from '../../../components';
import { filesAddress } from './max/addresses';

type ExplorerView = 'folder' | 'type';

const SECTIONS: { id: ExplorerItem['section']; title: string }[] = [
  { id: 'scenes', title: 'Scenes' },
  { id: 'references', title: 'References' },
  { id: 'outputs', title: 'Outputs' },
];

/** The by-type groups, in this order. */
const TYPES: { id: ExplorerItem['type']; title: string }[] = [
  { id: 'max', title: '3ds Max scenes' },
  { id: 'image', title: 'Pictures' },
  { id: 'exr', title: 'EXR renders' },
  { id: 'pdf', title: 'PDF' },
  { id: 'video', title: 'Video' },
  { id: 'dwg', title: 'DWG' },
];

const TYPE_ICONS: Record<ExplorerItem['type'], LucideIcon> = {
  max: FileBox,
  image: FileImage,
  exr: FileImage,
  pdf: FileText,
  video: Film,
  dwg: DraftingCompass,
};

const TYPE_NAMES: Record<ExplorerItem['type'], string> = {
  max: '3ds Max scene',
  image: 'Picture',
  exr: 'EXR render',
  pdf: 'PDF document',
  video: 'Video',
  dwg: 'DWG drawing',
};

function Thumb({ item }: { item: ExplorerItem }) {
  if (item.media) {
    return (
      <span className="explorer__thumb">
        <Picture media={item.media} ratio="4/3" placeholderLabel="" />
      </span>
    );
  }
  const Icon = TYPE_ICONS[item.type];
  return (
    <span className="explorer__thumb explorer__thumb--icon" aria-hidden>
      <Icon size={15} strokeWidth={1.5} />
    </span>
  );
}

function Row({ item, project, selected, onSelect }: { item: ExplorerItem; project: Project; selected: boolean; onSelect: () => void }) {
  return (
    <li className="explorer__item" data-item-id={item.id}>
      <button
        type="button"
        className={['explorer__row', selected ? 'is-selected' : ''].filter(Boolean).join(' ')}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <Thumb item={item} />
        <span className="explorer__row-text">
          <span className="explorer__name" title={item.name}>
            {item.name}
          </span>
          <span className="explorer__meta">
            <span className="num">{formatBytes(item.sizeBytes)}</span>
            <span aria-hidden>·</span>
            <When iso={item.modifiedAt} />
          </span>
        </span>
        {item.isAttached && (
          <Tag className="explorer__tag explorer__tag--attached tag-compact" tone="accent">
            Attached
          </Tag>
        )}
        {item.outputLabel && (
          <span className="explorer__tag tag-compact">
            <OutputLabelTag label={item.outputLabel} />
          </span>
        )}
      </button>
      {item.missingFiles ? (
        <Link className="explorer__missing tone-warning" to={filesAddress(project.id)} aria-label={`${plural(item.missingFiles, 'file')} missing: see Files on Scene`}>
          {item.missingFiles} missing
        </Link>
      ) : null}
    </li>
  );
}

/** "Open in 3ds Max" for a scene that is in no 3ds Max window (it starts 3ds Max when it is closed). It attaches nothing. */
function OpenInMax({ item, project, status }: { item: ExplorerItem; project: Project; status: MaxStatus | undefined }) {
  const toast = useToast();
  const launch = useGuardAction((g) => g.max.launch(project.id, item.id));
  if (item.type !== 'max' || !status) return null;
  if (status.instances.some((w) => w.fileName === item.name)) {
    return <p className="explorer__open-note">Open in a 3ds Max window.</p>;
  }
  const open = async () => {
    const window = await launch.run();
    if (window) toast.show(`${item.name} is open in 3ds Max. It is not attached.`, 'ok');
  };
  return (
    <div className="explorer__open">
      <Button
        size="sm"
        icon={MonitorUp}
        onClick={open}
        pending={launch.pending}
      >
        Open in 3ds Max
      </Button>
      {launch.error && <p className="explorer__open-note tone-danger">{launch.error.message}</p>}
    </div>
  );
}

function Preview({ item, project, status, onClose }: { item: ExplorerItem; project: Project; status: MaxStatus | undefined; onClose: () => void }) {
  const Icon = TYPE_ICONS[item.type];
  return (
    <div className="explorer__preview" aria-label={`Preview of ${item.name}`} role="region">
      <div className="explorer__preview-head">
        <span className="explorer__preview-name" title={item.name}>
          {item.name}
        </span>
        <IconButton size="sm" label="Close preview" icon={X} onClick={onClose} />
      </div>
      {item.media ? (
        <div className="explorer__preview-picture">
          <Picture media={item.media} ratio="4/3" />
        </div>
      ) : (
        <div className="explorer__preview-icon">
          <Icon size={22} strokeWidth={1.25} aria-hidden />
          <span>{item.type === 'max' ? 'Thumbnail embedded in the scene' : 'No preview for this file'}</span>
        </div>
      )}
      <OpenInMax key={item.id} item={item} project={project} status={status} />
      <KeyValue
        layout="stacked"
        className="explorer__kv"
        rows={[
          { label: 'Path', value: item.path },
          { label: 'Type', value: TYPE_NAMES[item.type] },
          ...(item.outputLabel ? [{ label: 'Output', value: <OutputLabelTag label={item.outputLabel} /> }] : []),
          { label: 'Size', value: <span className="num">{formatBytes(item.sizeBytes)}</span> },
          { label: 'Modified', value: <When iso={item.modifiedAt} /> },
          ...(item.missingFiles
            ? [
                {
                  label: 'Missing',
                  value: (
                    <Link className="text-link" to={filesAddress(project.id)}>
                      {plural(item.missingFiles, 'file')}: see Files
                    </Link>
                  ),
                },
              ]
            : []),
          ...(item.note ? [{ label: 'Note', value: item.note }] : []),
        ]}
      />
    </div>
  );
}

export function ExplorerPanel({ project }: { project: Project }) {
  const items = useGuardQuery((g) => g.explorer.list(project.id), [project.id], ['explorer']);
  const status = useGuardQuery((g) => g.max.status(project.id), [project.id], ['max', 'projects']);
  const [view, setView] = usePersistentState<ExplorerView>('sthyra-os.chat.explorer-view', 'folder');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = items.data?.filter((i) => i.projectId === project.id) ?? [];
  const selected = list.find((i) => i.id === selectedId) ?? null;
  const maxStatus = status.data?.projectId === project.id ? status.data : undefined;

  const groups =
    view === 'type'
      ? TYPES.map((t) => ({ id: t.id, title: t.title, rows: list.filter((i) => i.type === t.id) })).filter((g) => g.rows.length > 0)
      : SECTIONS.map((s) => ({ id: s.id, title: s.title, rows: list.filter((i) => i.section === s.id) }));

  return (
    <div className="explorer">
      <div className="explorer__view">
        <SegmentedControl<ExplorerView>
          label="Explorer view"
          size="sm"
          options={[
            { value: 'folder', label: 'By folder' },
            { value: 'type', label: 'By type' },
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      <div className="explorer__sections">
        <QueryBoundary query={items} label="Loading the Project Explorer" skeleton={<Skeleton lines={6} />}>
          {() =>
            list.length === 0 ? (
              <EmptyState
                size="sm"
                icon={FolderOpen}
                title="Nothing in the Project folder yet"
                text="Scenes, references and outputs saved in the Project folder appear here."
              />
            ) : (
              <>
                {view === 'type' && <p className="explorer__note">Views only. Files stay where they are.</p>}
                {groups.map((group) => (
                  <Panel key={`${view}-${group.id}`} title={group.title} count={group.rows.length} collapsible className="explorer__section">
                    {group.id === 'references' && project.setting === 'nda' && (
                      <p className="explorer__note">Pictures stay on this workstation.</p>
                    )}
                    {group.rows.length === 0 ? (
                      <p className="explorer__empty">Nothing here yet.</p>
                    ) : (
                      <ul className="explorer__list" aria-label={group.title}>
                        {group.rows.map((item) => (
                          <Row
                            key={item.id}
                            item={item}
                            project={project}
                            selected={item.id === selectedId}
                            onSelect={() => setSelectedId(item.id === selectedId ? null : item.id)}
                          />
                        ))}
                      </ul>
                    )}
                  </Panel>
                ))}
              </>
            )
          }
        </QueryBoundary>
      </div>
      {selected && <Preview item={selected} project={project} status={maxStatus} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
