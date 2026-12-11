// Project settings: name and cap, what may leave the studio, linked folders, the Desk link, and duplicate.
// Changing the setting always asks first and says what follows. Archiving lives on the Delivery tab.

import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Copy, FolderPlus, HardDrive, Link2, Server, Usb } from 'lucide-react';
import type { Project, ProjectFolder, ProjectSetting } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { folderStorageLabels, projectFolderStateLabels, settingLabels } from '../../guard/labels';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  KeyValue,
  Notice,
  QueryBoundary,
  Select,
  Sheet,
  Skeleton,
  StatusDot,
  TextField,
  When,
  useToast,
} from '../../components';
import { SettingChoice, centsToDollars, dollarsToCents } from './ProjectSheets';
import {
  ARCHIVE_LIBRARY_SENTENCE,
  DUPLICATE_SENTENCE,
  LINKABLE_FOLDERS,
  OWN_FOLDER_REASON,
  SAMPLE_FOLDERS_LINE,
  TO_CLOUD_SENTENCE,
  UNLINK_SENTENCE,
  toNdaSentence,
} from './projectText';
import './ProjectsScreen.css';
import './ProjectSettings.css';

const storageIcon = { workstation: HardDrive, nas: Server, 'external-drive': Usb } as const;

function SettingsSection({ title, name, children }: { title: string; name: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="project-settings__section" aria-labelledby={headingId} data-section={name}>
      <h3 id={headingId} className="project-settings__heading">
        {title}
      </h3>
      {children}
    </section>
  );
}

export function ProjectSettingsSheet({ project, onClose }: { project: Project; onClose: () => void }) {
  return (
    <Sheet
      open
      onClose={onClose}
      title="Project settings"
      label={project.name}
      width={600}
      dataSheet="project-settings"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="project-settings">
        <NameAndCap project={project} />
        <SettingSection project={project} />
        <FoldersSection project={project} />
        <DeskSection project={project} />
        <DuplicateSection project={project} />
        <SettingsSection title="Archive" name="archive">
          <p className="project-settings__line">
            {project.archived ? (
              <>
                Archived <When iso={project.archivedAt ?? project.lastActivityAt} />. Bring it back from the Delivery tab.
              </>
            ) : (
              'Archive this Project from its Delivery tab once nothing waits for a decision.'
            )}{' '}
            {ARCHIVE_LIBRARY_SENTENCE}
          </p>
          <Link className="text-link" to={`/projects/${project.id}/delivery`}>
            {project.archived ? 'Bring it back in Delivery' : 'Archive in Delivery'}
          </Link>
        </SettingsSection>
      </div>
    </Sheet>
  );
}

// Name and monthly cap

function NameAndCap({ project }: { project: Project }) {
  const toast = useToast();
  const update = useGuardAction((g, input: { name: string; capCents: number }) => g.projects.update(project.id, input));
  const [name, setName] = useState(project.name);
  const [cap, setCap] = useState(centsToDollars(project.capCents));
  const [nameError, setNameError] = useState<string | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const formId = useId();

  // Follow the Guard after a save, or when another screen renames the Project.
  useEffect(() => {
    setName(project.name);
    setCap(centsToDollars(project.capCents));
  }, [project.name, project.capCents]);

  const capCents = dollarsToCents(cap);
  const unchanged = name.trim() === project.name && capCents === project.capCents;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    setNameError(trimmed ? null : 'Give the Project a name.');
    setCapError(capCents ? null : 'Enter a monthly cap above $0.');
    if (!trimmed || !capCents) return;
    const saved = await update.run({ name: trimmed, capCents });
    if (saved) toast.show(`Saved. ${saved.name} has a monthly cap of $${centsToDollars(saved.capCents)}.`, 'ok');
  };

  return (
    <SettingsSection title="Name and monthly cap" name="name">
      <form id={formId} className="project-settings__form" onSubmit={submit} noValidate>
        <TextField label="Name" value={name} onChange={setName} error={nameError} autoComplete="off" required />
        <TextField
          label="Monthly cap"
          value={cap}
          onChange={setCap}
          error={capError}
          prefix="$"
          inputMode="decimal"
          hint="Paid steps stop at this amount each month."
          className="project-settings__cap"
        />
        {update.error && <Notice tone="danger">{update.error.message}</Notice>}
        <div className="project-settings__actions">
          <Button type="submit" size="sm" pending={update.pending} disabledReason={unchanged ? 'Nothing has changed yet.' : null}>
            Save name and cap
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}

// What may leave the studio

function SettingSection({ project }: { project: Project }) {
  const toast = useToast();
  const [asked, setAsked] = useState<ProjectSetting | null>(null);
  const conversation = useGuardQuery((g) => g.conversation.get(project.id), [project.id], ['conversation']);
  const connectors = useGuardQuery((g) => g.hub.connectors(), [], ['hub']);
  const update = useGuardAction((g, setting: ProjectSetting) =>
    g.projects.update(project.id, { setting, confirmSettingChange: true }),
  );

  // The Quotes that becoming NDA would decline: waiting, through a Connector an NDA Project may not use.
  const waiting =
    conversation.data && connectors.data
      ? Object.values(conversation.data.quotes).filter(
          (q) => q.state === 'awaiting' && !connectors.data!.find((c) => c.id === q.connectorId)?.availableOnNda,
        ).length
      : null;

  const confirm = async () => {
    if (!asked) return;
    const saved = await update.run(asked);
    if (!saved) return;
    setAsked(null);
    toast.show(`${saved.name} is now ${settingLabels[saved.setting]}.`, 'ok');
  };

  return (
    <SettingsSection title="Setting" name="setting">
      <SettingChoice
        value={project.setting}
        onChange={(setting) => {
          if (setting === project.setting) return;
          update.clearError();
          setAsked(setting);
        }}
      />
      <ConfirmDialog
        open={asked !== null}
        title={asked === 'nda' ? `Make ${project.name} NDA?` : `Make ${project.name} Cloud Allowed?`}
        confirmLabel={asked === 'nda' ? 'Make it NDA' : 'Make it Cloud Allowed'}
        pending={update.pending}
        onCancel={() => setAsked(null)}
        onConfirm={confirm}
        body={
          <div className="project-settings__confirm" data-testid="setting-confirm">
            {asked === 'nda' ? (
              waiting === null ? (
                <Skeleton lines={2} />
              ) : (
                <p>{toNdaSentence(waiting)}</p>
              )
            ) : (
              <p>{TO_CLOUD_SENTENCE}</p>
            )}
            {update.error && <Notice tone="danger">{update.error.message}</Notice>}
          </div>
        }
      />
    </SettingsSection>
  );
}

// Linked folders

function FoldersSection({ project }: { project: Project }) {
  const toast = useToast();
  const folders = useGuardQuery((g) => g.projects.folders(project.id), [project.id], ['projects']);
  const link = useGuardAction((g, path: string) => g.projects.linkFolder(project.id, path));
  const unlink = useGuardAction((g, path: string) => g.projects.unlinkFolder(project.id, path));
  const [asked, setAsked] = useState<ProjectFolder | null>(null);
  const [chosen, setChosen] = useState('');

  const linked = new Set((folders.data ?? []).map((f) => f.path.toLowerCase()));
  const linkable = LINKABLE_FOLDERS.filter((p) => !linked.has(p.toLowerCase()));
  const value = linkable.includes(chosen) ? chosen : (linkable[0] ?? '');

  const doLink = async () => {
    const list = await link.run(value);
    if (list) toast.show(`Linked ${value}. Nothing was copied.`, 'ok');
  };

  const doUnlink = async () => {
    if (!asked) return;
    const list = await unlink.run(asked.path);
    if (!list) return;
    toast.show(`Unlinked ${asked.label}. ${UNLINK_SENTENCE}`, 'ok');
    setAsked(null);
  };

  return (
    <SettingsSection title="Linked folders" name="folders">
      <QueryBoundary query={folders} label="Loading the linked folders" skeleton={<Skeleton lines={3} />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState size="sm" icon={FolderPlus} title="No folders linked" text="Link a folder below. Sthyra OS reads it where it is." />
          ) : (
            <ul className="project-folders" aria-label="Linked folders">
              {list.map((folder) => {
                const Icon = storageIcon[folder.storage];
                const own = folder.path.toLowerCase() === project.folder.toLowerCase();
                const offline = folder.state === 'drive-offline';
                return (
                  <li key={folder.path} className="project-folder" data-folder-state={folder.state}>
                    <Icon size={16} strokeWidth={1.75} aria-hidden className="project-folder__icon" />
                    <div className="project-folder__text">
                      <span className="project-folder__label">
                        {folder.label}
                        <span className="project-folder__storage">{folderStorageLabels[folder.storage]}</span>
                      </span>
                      <span className="project-folder__path" title={folder.path}>
                        {folder.path}
                      </span>
                      {offline && (
                        <span className="project-folder__note">The drive is not connected. Nothing is missing: plug it in and the folder reads again.</span>
                      )}
                    </div>
                    <StatusDot tone={offline ? 'warning' : 'ok'} label={projectFolderStateLabels[folder.state]} />
                    {own ? (
                      <span className="project-folder__own">{OWN_FOLDER_REASON}</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          unlink.clearError();
                          setAsked(folder);
                        }}
                        aria-label={`Unlink ${folder.label}`}
                      >
                        Unlink
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryBoundary>
      <div className="project-settings__link-row">
        <Select
          label="Folder to link"
          size="sm"
          value={value}
          onChange={setChosen}
          options={linkable.length === 0 ? [{ value: '', label: 'Every sample folder is linked' }] : linkable.map((p) => ({ value: p, label: p }))}
          className="project-settings__link-select"
          disabled={linkable.length === 0}
        />
        <Button
          size="sm"
          icon={Link2}
          pending={link.pending}
          disabledReason={!folders.data ? 'Wait for the linked folders to load.' : linkable.length === 0 ? 'Every sample folder is already linked.' : null}
          onClick={doLink}
        >
          Link a folder
        </Button>
      </div>
      <p className="project-settings__aside">{SAMPLE_FOLDERS_LINE}</p>
      {link.error && <Notice tone="danger">{link.error.message}</Notice>}
      <ConfirmDialog
        open={asked !== null}
        title={asked ? `Unlink ${asked.label}?` : 'Unlink'}
        confirmLabel="Unlink"
        pending={unlink.pending}
        onCancel={() => setAsked(null)}
        onConfirm={doUnlink}
        body={
          <>
            <p className="project-settings__path-line">{asked?.path}</p>
            <p>{UNLINK_SENTENCE} Sthyra OS only stops reading it for this Project.</p>
            {unlink.error && <Notice tone="danger">{unlink.error.message}</Notice>}
          </>
        }
      />
    </SettingsSection>
  );
}

// Sthyra Desk

function DeskSection({ project }: { project: Project }) {
  const desk = useGuardQuery((g) => g.projects.desk(project.id), [project.id], ['projects']);
  return (
    <SettingsSection title="Sthyra Desk" name="desk">
      <QueryBoundary query={desk} label="Reading Sthyra Desk" skeleton={<Skeleton lines={2} />}>
        {(view) =>
          view.linked ? (
            <>
              <KeyValue
                rows={[
                  { label: 'Linked to', value: view.deskProjectName },
                  { label: 'Read', value: <When iso={view.readAt} /> },
                ]}
              />
              <p className="project-settings__aside">
                Sthyra OS reads Desk and never writes to it. Deadlines and tasks are on the{' '}
                <Link className="text-link" to={`/projects/${project.id}/delivery`}>
                  Delivery tab
                </Link>
                .
              </p>
            </>
          ) : (
            <EmptyState
              size="sm"
              icon={Link2}
              title="Not linked to Sthyra Desk"
              text="A Project is linked from Sthyra Desk. Its deadlines and tasks then appear on the Delivery tab, read-only."
            />
          )
        }
      </QueryBoundary>
    </SettingsSection>
  );
}

// Duplicate

function DuplicateSection({ project }: { project: Project }) {
  const toast = useToast();
  const duplicate = useGuardAction((g, name: string) => g.projects.duplicate(project.id, name));
  const [name, setName] = useState(`${project.name} copy`);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Project | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    setError(trimmed ? null : 'Give the copy a name.');
    if (!trimmed) return;
    const copy = await duplicate.run(trimmed);
    if (!copy) return;
    setMade(copy);
    toast.show(`${copy.name} is ready. Settings, Standing Rules and folder links were copied. No file was.`, 'ok');
  };

  return (
    <SettingsSection title="Duplicate this Project" name="duplicate">
      <p className="project-settings__line">{DUPLICATE_SENTENCE}</p>
      <form className="project-settings__duplicate" onSubmit={submit} noValidate>
        <TextField label="Name of the copy" value={name} onChange={setName} error={error} autoComplete="off" className="project-settings__copy-name" />
        <Button type="submit" size="sm" icon={Copy} pending={duplicate.pending}>
          Duplicate this Project
        </Button>
      </form>
      {duplicate.error && <Notice tone="danger">{duplicate.error.message}</Notice>}
      {made && (
        <Notice tone="info" testId="duplicate-made">
          {made.name} is ready, with no Attached Scene and no spend.{' '}
          <Link className="text-link" to={`/projects/${made.id}/chat`}>
            Open {made.name}
          </Link>
        </Notice>
      )}
    </SettingsSection>
  );
}
