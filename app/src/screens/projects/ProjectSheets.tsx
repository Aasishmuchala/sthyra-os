// The two ways a Project begins: a new one on a linked folder, or an existing folder brought in.

import { useEffect, useId, useState, type FormEvent } from 'react';
import { FileBox, FileImage, FolderOpen, Images, Lock } from 'lucide-react';
import type { FolderScan, ProjectSetting, SampleFolder } from '../../guard/types';
import { useGuard, useGuardAction, useGuardQuery } from '../../guard/react';
import { settingLabels, settingSentences } from '../../guard/labels';
import { formatCount, plural } from '../../lib/format';
import { Button, Notice, ProgressBar, Select, Sheet, Skeleton, TextField, useToast } from '../../components';

const SETTINGS: ProjectSetting[] = ['cloud-allowed', 'nda'];

/** Cloud Allowed or NDA, each with its one plain sentence. */
export function SettingChoice({ value, onChange }: { value: ProjectSetting; onChange: (value: ProjectSetting) => void }) {
  const name = useId();
  const labelId = useId();
  return (
    <fieldset className="setting-choice" aria-labelledby={labelId}>
      <legend className="field__label setting-choice__legend" id={labelId}>
        What may leave the studio
      </legend>
      <div className="setting-choice__options">
        {SETTINGS.map((setting) => {
          const checked = value === setting;
          return (
            <label key={setting} className={['setting-choice__option', checked ? 'is-checked' : ''].filter(Boolean).join(' ')}>
              <input
                type="radio"
                name={name}
                value={setting}
                checked={checked}
                onChange={() => onChange(setting)}
                className="setting-choice__input"
              />
              <span className="setting-choice__text">
                <span className="setting-choice__title">{settingLabels[setting]}</span>
                <span className="setting-choice__sentence">{settingSentences[setting]}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function centsToDollars(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/** "100" or "100.50" → cents; null when it is not a positive amount. */
export function dollarsToCents(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return cents > 0 ? cents : null;
}

const FOLDER_HINT = 'Sthyra OS links this folder. It never copies or moves files.';

export function NewProjectSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const folders = useGuardQuery((g) => g.projects.sampleFolders(), [], []);
  const create = useGuardAction((g, input: Parameters<typeof g.projects.create>[0]) => g.projects.create(input));

  const [name, setName] = useState('');
  const [setting, setSetting] = useState<ProjectSetting>('cloud-allowed');
  const [cap, setCap] = useState('');
  const [folder, setFolder] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [capError, setCapError] = useState<string | null>(null);

  // Each time the sheet opens it starts from the studio's defaults.
  useEffect(() => {
    if (!open) return;
    setName('');
    setNameError(null);
    setCapError(null);
    create.clearError();
    if (settings.data) {
      setSetting(settings.data.defaultSetting);
      setCap(centsToDollars(settings.data.defaultCapCents));
    }
    if (folders.data && folders.data.length > 0) setFolder(folders.data[0].path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, settings.data, folders.data]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = name.trim();
    const capCents = dollarsToCents(cap);
    setNameError(trimmed ? null : 'Give the Project a name.');
    setCapError(capCents ? null : 'Enter a monthly cap above $0.');
    if (!trimmed || !capCents) return;
    const project = await create.run({ name: trimmed, setting, capCents, folder });
    if (!project) return;
    onClose();
    toast.show(`${project.name} is ready. Its folder is linked, not copied.`, 'ok');
  };

  const ready = settings.data && folders.data;
  const formId = useId();

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New Project"
      side="center"
      width={520}
      dataSheet="new-project"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} pending={create.pending} disabled={!ready}>
            Create Project
          </Button>
        </>
      }
    >
      {!ready ? (
        <Skeleton lines={5} />
      ) : (
        <form id={formId} className="project-form" onSubmit={submit} noValidate>
          <TextField
            label="Name"
            value={name}
            onChange={(value) => {
              setName(value);
              if (nameError && value.trim()) setNameError(null);
            }}
            error={nameError}
            required
            autoComplete="off"
            data-autofocus
          />
          <SettingChoice value={setting} onChange={setSetting} />
          <TextField
            label="Monthly cap"
            prefix="$"
            inputMode="decimal"
            value={cap}
            onChange={(value) => {
              setCap(value);
              if (capError) setCapError(null);
            }}
            error={capError}
            hint="AI spend on this Project stops at the cap. A warning shows from 80%."
          />
          <Select
            label="Folder"
            value={folder}
            onChange={setFolder}
            options={folders.data!.map((f) => ({ value: f.path, label: f.path }))}
            hint={FOLDER_HINT}
          />
          {create.error && (
            <Notice tone="danger" title="The Project was not created">
              {create.error.message}
            </Notice>
          )}
        </form>
      )}
    </Sheet>
  );
}

function FoundList({ icon: Icon, title, items, empty }: { icon: typeof FileBox; title: string; items: string[]; empty: string }) {
  const shown = items.slice(0, 4);
  return (
    <div className="scan-list">
      <p className="scan-list__head">
        <Icon size={14} strokeWidth={1.75} aria-hidden />
        <span className="label">{title}</span>
        <span className="scan-list__count num">{formatCount(items.length)}</span>
      </p>
      {items.length === 0 ? (
        <p className="scan-list__empty">{empty}</p>
      ) : (
        <ul className="scan-list__items">
          {shown.map((item) => (
            <li key={item}>{item}</li>
          ))}
          {items.length > shown.length && <li className="tone-muted">and {items.length - shown.length} more</li>}
        </ul>
      )}
    </div>
  );
}

type BringInStep = 'choose' | 'scanning' | 'found';

export function BringInSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const guard = useGuard();
  const toast = useToast();
  const folders = useGuardQuery((g) => g.projects.sampleFolders(), [], []);
  const bringIn = useGuardAction((g, input: Parameters<typeof g.projects.bringIn>[0]) => g.projects.bringIn(input));

  const [step, setStep] = useState<BringInStep>('choose');
  const [folder, setFolder] = useState('');
  const [scan, setScan] = useState<FolderScan | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [setting, setSetting] = useState<ProjectSetting>('cloud-allowed');
  const folderGroup = useId();

  useEffect(() => {
    if (!open) return;
    setStep('choose');
    setScan(null);
    setScanError(null);
    setNameError(null);
    bringIn.clearError();
    if (folders.data && folders.data.length > 0) setFolder((current) => current || folders.data![0].path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, folders.data]);

  const runScan = async () => {
    setStep('scanning');
    setScanError(null);
    try {
      const result = await guard.projects.scanFolder(folder);
      setScan(result);
      setName(result.suggestedName);
      setStep('found');
    } catch (reason) {
      setScanError(reason instanceof Error ? reason.message : String(reason));
      setStep('choose');
    }
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Give the Project a name.');
      return;
    }
    const project = await bringIn.run({ folder, name: trimmed, setting });
    if (!project) return;
    onClose();
    toast.show(`${project.name} is brought in. Nothing was copied or moved.`, 'ok');
  };

  const chosen: SampleFolder | undefined = folders.data?.find((f) => f.path === folder);
  const formId = useId();

  const footer =
    step === 'found' ? (
      <>
        <Button variant="secondary" onClick={() => setStep('choose')}>
          Choose another folder
        </Button>
        <Button variant="primary" type="submit" form={formId} pending={bringIn.pending}>
          Bring in
        </Button>
      </>
    ) : (
      <>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={runScan} pending={step === 'scanning'} disabledReason={folder ? null : 'Choose a folder first.'}>
          Scan
        </Button>
      </>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Bring in an existing folder"
      side="center"
      width={600}
      dataSheet="bring-in"
      footer={footer}
    >
      <ol className="bring-in__steps" aria-label="Steps">
        {(['Choose a folder', 'Scan it', 'Name the Project'] as const).map((label, i) => {
          const index = step === 'choose' ? 0 : step === 'scanning' ? 1 : 2;
          return (
            <li key={label} className={['bring-in__step', i === index ? 'is-current' : '', i < index ? 'is-done' : ''].filter(Boolean).join(' ')} aria-current={i === index ? 'step' : undefined}>
              <span className="bring-in__step-n num">{i + 1}</span>
              {label}
            </li>
          );
        })}
      </ol>

      {step !== 'found' && (
        <div className="project-form">
          {!folders.data ? (
            <Skeleton lines={3} />
          ) : (
            <fieldset className="folder-choice" aria-labelledby={`${folderGroup}-label`}>
              <legend className="field__label" id={`${folderGroup}-label`}>
                Folder
              </legend>
              <div className="folder-choice__options">
                {folders.data.map((f) => (
                  <label key={f.path} className={['folder-choice__option', folder === f.path ? 'is-checked' : ''].filter(Boolean).join(' ')}>
                    <input
                      type="radio"
                      name={folderGroup}
                      value={f.path}
                      checked={folder === f.path}
                      disabled={step === 'scanning'}
                      onChange={() => setFolder(f.path)}
                    />
                    <FolderOpen size={16} strokeWidth={1.5} aria-hidden className="folder-choice__icon" />
                    <span className="folder-choice__text">
                      <span className="folder-choice__name">{f.label}</span>
                      <span className="folder-choice__path">{f.path}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="field__hint">{FOLDER_HINT}</p>
            </fieldset>
          )}
          {step === 'scanning' && <ProgressBar value={null} label={`Scanning ${chosen?.label ?? 'the folder'}`} />}
          {scanError && (
            <Notice tone="danger" title="The folder could not be scanned">
              {scanError}
            </Notice>
          )}
        </div>
      )}

      {step === 'found' && scan && (
        <form id={formId} className="project-form" onSubmit={submit} noValidate>
          <div className="bring-in__found" aria-label="What was found">
            <p className="bring-in__folder">
              Found in <span className="bring-in__path">{scan.folder}</span>
            </p>
            <div className="scan-lists">
              <FoundList icon={FileBox} title="Scenes" items={scan.scenes} empty="No 3ds Max scenes." />
              <FoundList icon={FileImage} title="References" items={scan.references} empty="No references." />
              <FoundList icon={Images} title="Outputs" items={scan.outputs} empty="No outputs yet." />
            </div>
            <div className="bring-in__locked">
              <p className="scan-list__head">
                <Lock size={14} strokeWidth={1.75} aria-hidden />
                <span className="label">Proposed Locked Set</span>
              </p>
              {scan.proposedLockedSet ? (
                <>
                  <p>
                    <span className="num">{plural(scan.proposedLockedSet.count, 'object')}</span> look like the building, such as{' '}
                    {scan.proposedLockedSet.examples.join(', ')}.
                  </p>
                  <p className="tone-muted">Nothing is locked until you confirm it in Rules.</p>
                </>
              ) : (
                <p className="tone-muted">No scene to read yet, so nothing is proposed. The Locked Set is named once a scene is attached.</p>
              )}
            </div>
            {scan.unknownSourceAssets > 0 && (
              <p className="bring-in__unknown tone-warning">
                {formatCount(scan.unknownSourceAssets)} existing assets will be marked source unknown
              </p>
            )}
          </div>
          <TextField
            label="Name"
            value={name}
            onChange={(value) => {
              setName(value);
              if (nameError && value.trim()) setNameError(null);
            }}
            error={nameError}
            required
            autoComplete="off"
          />
          <SettingChoice value={setting} onChange={setSetting} />
          {bringIn.error && (
            <Notice tone="danger" title="The folder was not brought in">
              {bringIn.error.message}
            </Notice>
          )}
        </form>
      )}
    </Sheet>
  );
}
