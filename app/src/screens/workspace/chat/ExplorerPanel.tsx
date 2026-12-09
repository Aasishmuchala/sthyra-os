// Project Explorer: the Project folder's scenes, references and outputs, with a preview of the selected file.

import { useState } from 'react';
import { DraftingCompass, FileBox, FileImage, FileText, Film, X, type LucideIcon } from 'lucide-react';
import type { ExplorerItem, Project } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { formatBytes } from '../../../lib/format';
import { IconButton, KeyValue, OutputLabelTag, Panel, Picture, Skeleton, Tag, When } from '../../../components';

const SECTIONS: { id: ExplorerItem['section']; title: string }[] = [
  { id: 'scenes', title: 'Scenes' },
  { id: 'references', title: 'References' },
  { id: 'outputs', title: 'Outputs' },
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

function Row({ item, selected, onSelect }: { item: ExplorerItem; selected: boolean; onSelect: () => void }) {
  return (
    <li>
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
            {item.missingFiles ? <span className="tone-warning">{item.missingFiles} missing</span> : null}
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
    </li>
  );
}

function Preview({ item, onClose }: { item: ExplorerItem; onClose: () => void }) {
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
      <KeyValue
        layout="stacked"
        className="explorer__kv"
        rows={[
          { label: 'Path', value: item.path },
          { label: 'Type', value: TYPE_NAMES[item.type] },
          ...(item.outputLabel ? [{ label: 'Output', value: <OutputLabelTag label={item.outputLabel} /> }] : []),
          { label: 'Size', value: <span className="num">{formatBytes(item.sizeBytes)}</span> },
          { label: 'Modified', value: <When iso={item.modifiedAt} /> },
          ...(item.note ? [{ label: 'Note', value: item.note }] : []),
        ]}
      />
    </div>
  );
}

export function ExplorerPanel({ project }: { project: Project }) {
  const items = useGuardQuery((g) => g.explorer.list(project.id), [project.id], ['explorer']);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const list = items.data?.filter((i) => i.projectId === project.id) ?? [];
  const selected = list.find((i) => i.id === selectedId) ?? null;

  return (
    <div className="explorer">
      <div className="explorer__sections">
        {!items.data && <Skeleton lines={6} />}
        {items.data &&
          SECTIONS.map((section) => {
            const rows = list.filter((i) => i.section === section.id);
            return (
              <Panel key={section.id} title={section.title} count={rows.length} collapsible className="explorer__section">
                {section.id === 'references' && project.setting === 'nda' && (
                  <p className="explorer__note">Pictures stay on this workstation.</p>
                )}
                {rows.length === 0 ? (
                  <p className="explorer__empty">Nothing here yet.</p>
                ) : (
                  <ul className="explorer__list">
                    {rows.map((item) => (
                      <Row
                        key={item.id}
                        item={item}
                        selected={item.id === selectedId}
                        onSelect={() => setSelectedId(item.id === selectedId ? null : item.id)}
                      />
                    ))}
                  </ul>
                )}
              </Panel>
            );
          })}
      </div>
      {selected && <Preview item={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
