import { useState } from 'react';
import { FolderPlus, FolderTree } from 'lucide-react';
import type { LibraryFolder } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { formatCount } from '../../lib/format';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Notice,
  ProgressBar,
  QueryBoundary,
  Sheet,
  Skeleton,
  StatusDot,
  When,
  useToast,
} from '../../components';
import { FOLDERS_LINE, LINKABLE_PATHS, OFFLINE_SENTENCE, folderStateDot, storageLabels } from './sources/sourcesText';
import './sources/LibrarySources.css';

/** The folders the Library indexes where they are: on this workstation, the NAS or an external drive. */
export function FoldersView() {
  const toast = useToast();
  const folders = useGuardQuery((g) => g.library.folders(), [], ['library']);
  const unlink = useGuardAction(async (g, id: string) => {
    await g.library.unlinkFolder(id);
    return true;
  });
  const [linking, setLinking] = useState(false);
  const [confirming, setConfirming] = useState<LibraryFolder | null>(null);

  const confirmUnlink = async () => {
    if (!confirming) return;
    const done = await unlink.run(confirming.id);
    if (done) toast.show(`${confirming.label} is unlinked. No file was removed.`, 'info');
    setConfirming(null);
  };

  return (
    <div className="library-folders">
      <div className="library-folders__head">
        <p className="library-folders__line">{FOLDERS_LINE}</p>
        <Button icon={FolderPlus} onClick={() => setLinking(true)}>
          Link a folder
        </Button>
      </div>

      {unlink.error && (
        <Notice tone="danger" title="The folder could not be unlinked">
          {unlink.error.message}
        </Notice>
      )}

      <QueryBoundary query={folders} label="Loading the linked folders" skeleton={<Skeleton lines={4} />}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              icon={FolderTree}
              title="No folders are linked"
              text="Link a folder and Sthyra OS indexes it where it is. Its materials and assets then appear in the Library."
              action={
                <Button size="sm" onClick={() => setLinking(true)}>
                  Link a folder
                </Button>
              }
            />
          ) : (
            <DataTable
              caption="Linked folders"
              rowKey={(f) => f.id}
              rows={rows}
              columns={[
                {
                  key: 'folder',
                  header: 'Folder',
                  render: (f) => (
                    <span className="library-folder">
                      <span className="library-folder__label">{f.label}</span>
                      <span className="library-folder__path">{f.path}</span>
                    </span>
                  ),
                },
                { key: 'storage', header: 'Stored on', width: 150, render: (f) => storageLabels[f.storage] },
                { key: 'state', header: 'State', width: 280, render: (f) => <FolderState folder={f} /> },
                {
                  key: 'actions',
                  header: <span className="sr-only">Actions</span>,
                  width: 96,
                  align: 'right',
                  render: (f) => (
                    <Button size="sm" variant="ghost" aria-label={`Unlink ${f.label}`} onClick={() => setConfirming(f)}>
                      Unlink
                    </Button>
                  ),
                },
              ]}
            />
          )
        }
      </QueryBoundary>

      {linking && <LinkFolderSheet linked={folders.data ?? []} onClose={() => setLinking(false)} />}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `Unlink ${confirming.label}?` : 'Unlink'}
        body={
          <>
No file is removed. The folder stays where it is; Sthyra OS only forgets the link.
          </>
        }
        confirmLabel="Unlink"
        pending={unlink.pending}
        onConfirm={() => void confirmUnlink()}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}

function FolderState({ folder }: { folder: LibraryFolder }) {
  const dot = folderStateDot[folder.state];
  if (folder.state === 'indexing') {
    return (
      <span className="library-folder__state">
        <StatusDot tone={dot.tone} label={dot.label} />
        <ProgressBar value={folder.progress} label={`Indexing ${folder.label}`} showValue />
      </span>
    );
  }
  if (folder.state === 'drive-offline') {
    return (
      <span className="library-folder__state">
        <StatusDot tone={dot.tone} label={dot.label} />
        <span className="library-folder__note">{OFFLINE_SENTENCE}</span>
      </span>
    );
  }
  return (
    <span className="library-folder__state">
      <StatusDot tone={dot.tone} label={`${dot.label} · ${formatCount(folder.itemCount)} items`} />
      {folder.indexedAt && (
        <span className="library-folder__note">
          Last indexed <When iso={folder.indexedAt} />
        </span>
      )}
    </span>
  );
}

function LinkFolderSheet({ linked, onClose }: { linked: LibraryFolder[]; onClose: () => void }) {
  const toast = useToast();
  const link = useGuardAction((g, path: string) => g.library.linkFolder(path));
  const choices = LINKABLE_PATHS.filter((p) => !linked.some((f) => f.path.toLowerCase() === p.toLowerCase()));
  const [chosen, setChosen] = useState<string | null>(null);

  const onLink = async () => {
    if (!chosen) return;
    const folder = await link.run(chosen);
    if (folder) {
      toast.show(`${folder.path} is linked. Indexing has started.`, 'ok');
      onClose();
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Link a folder"
      label="Library"
      side="right"
      width={520}
      dataSheet="link-folder"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" pending={link.pending} disabledReason={chosen ? null : 'Choose a folder first.'} onClick={() => void onLink()}>
            Link
          </Button>
        </>
      }
    >
      <div className="link-folder">
        <p>{FOLDERS_LINE}</p>
        <p className="link-folder__quiet">On sample data the folders are a fixed list. The desktop app opens the system's folder picker.</p>
        {choices.length === 0 ? (
          <EmptyState size="sm" icon={FolderTree} title="Every sample folder is linked" text="Unlink one to link it again." />
        ) : (
          <ul className="filing-files" role="radiogroup" aria-label="Folders to link">
            {choices.map((p) => (
              <li key={p}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={chosen === p}
                  className={['filing-file', chosen === p ? 'is-selected' : ''].filter(Boolean).join(' ')}
                  onClick={() => setChosen(p)}
                >
                  <span className="filing-file__name library-folder__path">{p}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {link.error && (
          <Notice tone="danger" title="The folder could not be linked">
            {link.error.message}
          </Notice>
        )}
      </div>
    </Sheet>
  );
}
