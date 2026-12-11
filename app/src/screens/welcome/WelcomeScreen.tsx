// First run (`/welcome`, `?step=`): six steps that set up this Seat. Anything skipped can be done later in Settings.
// The key step opens the Guard's key dialog (`?key=`), beside the Screen, as Settings does.

import { useCallback, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, Check, FolderOpen, KeyRound } from 'lucide-react';
import type { ProjectSetting, SetupStatus, SetupStepId } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { folderStorageLabels, libraryFolderStateLabels, settingLabels, settingSentences, setupStepLabels } from '../../guard/labels';
import {
  Button,
  KeyValue,
  Notice,
  QueryBoundary,
  Screen,
  SegmentedControl,
  Skeleton,
  Steps,
  Tag,
  TextField,
  type TagProps,
} from '../../components';
import { KeyDialog } from '../settings/KeyDialog';
import { CONVERSATION_KEY_ID, KEY_SKIP_SENTENCE } from '../settings/settingsText';
import { FROM_SET_UP } from './welcomeText';
import './WelcomeScreen.css';

type Step = SetupStatus['steps'][number];

const ORDER: SetupStepId[] = ['seat', 'guard', 'max', 'key', 'folders', 'defaults'];
const STEP_LIST = ORDER.map((id) => ({ id, label: setupStepLabels[id] }));

const stateText: Record<Step['state'], { label: string; tone: TagProps['tone'] }> = {
  done: { label: 'Done', tone: 'ok' },
  'to-do': { label: 'To do', tone: 'neutral' },
  skipped: { label: 'Skipped for now', tone: 'warning' },
};

const settingOptions = (['cloud-allowed', 'nda'] as ProjectSetting[]).map((value) => ({ value, label: settingLabels[value] }));

export function WelcomeScreen() {
  const [params, setParams] = useSearchParams();
  const status = useGuardQuery((g) => g.setup.status(), [], ['setup', 'settings', 'hub', 'library', 'max']);
  const keyId = params.get('key');

  const setParam = useCallback(
    (name: 'step' | 'key', value: string | null) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (value === null) out.delete(name);
          else out.set(name, value);
          return out;
        },
        { replace: name === 'key' && value === null },
      ),
    [setParams],
  );
  const closeKey = useCallback(() => setParam('key', null), [setParam]);

  const data = status.data;
  const stepParam = params.get('step');
  const current: SetupStepId =
    stepParam && (ORDER as string[]).includes(stepParam)
      ? (stepParam as SetupStepId)
      : (data?.steps.find((s) => s.state === 'to-do')?.id ?? 'seat');

  return (
    <>
      <Screen
        id="welcome"
        state={data ? 'ready' : status.state}
        error={status.error}
        width="reading"
        title="Set up this Seat"
        description="Six steps. Anything you skip for now can be done later in Settings."
      >
        {data && (
          <div className="welcome">
            <Steps label="Set-up steps" steps={STEP_LIST} current={current} />
            <StepCard
              key={current}
              status={data}
              stepId={current}
              goTo={(id) => setParam('step', id)}
              openKey={() => setParam('key', CONVERSATION_KEY_ID)}
            />
          </div>
        )}
      </Screen>
      {keyId && <KeyDialog key={keyId} keyId={keyId} onClose={closeKey} />}
    </>
  );
}

interface StepCardProps {
  status: SetupStatus;
  stepId: SetupStepId;
  goTo: (id: SetupStepId) => void;
  openKey: () => void;
}

function StepCard({ status, stepId, goTo, openKey }: StepCardProps) {
  const index = ORDER.indexOf(stepId);
  const step = status.steps.find((s) => s.id === stepId) ?? { id: stepId, state: 'to-do' as const, detail: '' };
  const next = ORDER[index + 1] as SetupStepId | undefined;
  const previous = index > 0 ? ORDER[index - 1] : null;
  const skip = useGuardAction((g, id: SetupStepId) => g.setup.skip(id));
  const skippable = stepId === 'max' || stepId === 'key' || stepId === 'folders';

  const back = previous && (
    <Button variant="ghost" icon={ArrowLeft} onClick={() => goTo(previous)}>
      Back
    </Button>
  );
  const onward = next && (
    <Button variant={step.state === 'to-do' ? 'secondary' : 'primary'} onClick={() => goTo(next)}>
      Continue
    </Button>
  );
  const skipButton = skippable && step.state === 'to-do' && (
    <Button
      variant="secondary"
      pending={skip.pending}
      onClick={async () => {
        if ((await skip.run(stepId)) && next) goTo(next);
      }}
    >
      Skip for now
    </Button>
  );

  let body: ReactNode;
  let actions: ReactNode = (
    <>
      {skipButton}
      {onward}
    </>
  );
  switch (stepId) {
    case 'seat':
      body = <SeatStep status={status} onSaved={() => next && goTo(next)} />;
      actions = null;
      break;
    case 'guard':
      body = <GuardStep step={step} />;
      break;
    case 'max':
      body = <MaxStep step={step} />;
      break;
    case 'key':
      body = <KeyStep step={step} openKey={openKey} />;
      break;
    case 'folders':
      body = <FoldersStep step={step} />;
      break;
    case 'defaults':
      body = <DefaultsStep step={step} status={status} />;
      actions = null;
      break;
  }

  const tag = stateText[step.state];
  return (
    <section className="welcome-step" aria-labelledby="welcome-step-title" data-step={stepId}>
      <header className="welcome-step__header">
        <div className="welcome-step__titles">
          <span className="label welcome-step__count">
            Step {index + 1} of {ORDER.length}
          </span>
          <h2 className="welcome-step__title" id="welcome-step-title">
            {setupStepLabels[stepId]}
          </h2>
        </div>
        <Tag tone={tag.tone} icon={step.state === 'done' ? Check : undefined} data-step-state={step.state}>
          {tag.label}
        </Tag>
      </header>
      <div className="welcome-step__body">{body}</div>
      {skip.error && <Notice tone="danger">{skip.error.message}</Notice>}
      {(back || actions) && (
        <footer className="welcome-step__footer">
          <div>{back}</div>
          <div className="welcome-step__actions">{actions}</div>
        </footer>
      )}
    </section>
  );
}

function SeatStep({ status, onSaved }: { status: SetupStatus; onSaved: () => void }) {
  const [person, setPerson] = useState(status.seat?.person.name ?? '');
  const [workstation, setWorkstation] = useState(status.seat?.workstation ?? '');
  const name = useGuardAction((g, personName: string, station: string) => g.setup.nameSeat({ personName, workstation: station }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await name.run(person, workstation)) onSaved();
  };

  return (
    <form className="welcome-form" onSubmit={(event) => void submit(event)} aria-label="Name this Seat">
      <p className="welcome-step__text">A Seat is one person on one workstation. The name is shown in the top bar and on everything this Seat asks for.</p>
      <div className="welcome-form__row">
        <TextField label="Person" value={person} onChange={setPerson} autoComplete="off" />
        <TextField label="Workstation" value={workstation} onChange={setWorkstation} autoComplete="off" />
      </div>
      {name.error && <Notice tone="danger">{name.error.message}</Notice>}
      <div className="welcome-form__submit">
        <Button type="submit" variant="primary" pending={name.pending}>
          Save and continue
        </Button>
      </div>
    </form>
  );
}

function GuardStep({ step }: { step: Step }) {
  const about = useGuardQuery((g) => g.settings.about(), [], ['settings']);
  return (
    <>
      <p className="welcome-step__text">Every action passes through the Guard before it reaches 3ds Max. It runs on this workstation.</p>
      <QueryBoundary query={about} label="Loading the Guard's details" skeleton={<Skeleton lines={3} />}>
        {(facts) => (
          <KeyValue
            rows={[
              { label: 'State', value: step.state === 'done' ? 'Running' : 'Not running' },
              { label: 'Version', value: <span className="num">{facts.guardVersion}</span> },
              { label: 'Data folder', value: <span className="welcome-path">{facts.dataFolder}</span> },
            ]}
          />
        )}
      </QueryBoundary>
    </>
  );
}

function MaxStep({ step }: { step: Step }) {
  const found = step.state === 'done';
  return (
    <>
      <p className="welcome-step__text">{step.detail}</p>
      {found ? (
        <p className="welcome-step__note">Sthyra OS acts only in a scene you attach to a Project. Nothing is opened or changed now.</p>
      ) : (
        <Notice tone="info">Open 3ds Max on this workstation and come back to this step, or skip it for now and attach a scene later from a Project.</Notice>
      )}
    </>
  );
}

function KeyStep({ step, openKey }: { step: Step; openKey: () => void }) {
  const present = step.state === 'done';
  return (
    <>
      <p className="welcome-step__text">The conversation needs an Anthropic key. It is typed into the Guard&apos;s own dialog and kept in the Windows credential store.</p>
      <KeyValue rows={[{ label: 'Anthropic key', value: present ? 'Stored in Windows credential store' : <span className="tone-muted">Not set</span> }]} />
      <div className="welcome-step__inline">
        <Button icon={KeyRound} variant={present ? 'secondary' : 'primary'} onClick={openKey}>
          {present ? 'Replace the key' : 'Store the key'}
        </Button>
      </div>
      {!present && <p className="welcome-step__note">{KEY_SKIP_SENTENCE}</p>}
    </>
  );
}

function FoldersStep({ step }: { step: Step }) {
  const folders = useGuardQuery((g) => g.library.folders(), [], ['library']);
  return (
    <>
      <p className="welcome-step__text">{step.detail} The Library indexes linked folders where they are; nothing is copied.</p>
      <QueryBoundary query={folders} label="Loading the linked folders" skeleton={<Skeleton lines={3} />}>
        {(list) =>
          list.length === 0 ? null : (
            <ul className="welcome-folders">
              {list.map((folder) => (
                <li key={folder.id} className="welcome-folders__row">
                  <span className="welcome-folders__text">
                    <span>{folder.label}</span>
                    <span className="welcome-path">{folder.path}</span>
                  </span>
                  <span className="welcome-folders__facts">
                    {folderStorageLabels[folder.storage]} · {libraryFolderStateLabels[folder.state]}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </QueryBoundary>
      <div className="welcome-step__inline">
        <Link className="welcome-link" to="/library?view=folders" state={FROM_SET_UP}>
          <FolderOpen size={14} strokeWidth={1.75} aria-hidden />
          Open the Library&apos;s Folders
        </Link>
      </div>
    </>
  );
}

function DefaultsStep({ step, status }: { step: Step; status: SetupStatus }) {
  const navigate = useNavigate();
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const [setting, setSetting] = useState<ProjectSetting | null>(null);
  const [cap, setCap] = useState<string | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const confirm = useGuardAction(async (g, chosen: ProjectSetting, cents: number) => {
    await g.settings.setDefaultSetting(chosen);
    return g.settings.setDefaultCap(cents);
  });
  const finish = useGuardAction((g) => g.setup.finish());

  return (
    <QueryBoundary query={settings} label="Loading the defaults" skeleton={<Skeleton lines={4} />}>
      {(loaded) => {
        const chosen = setting ?? loaded.defaultSetting;
        const capText = cap ?? String(loaded.defaultCapCents / 100);
        const onConfirm = async (event: FormEvent) => {
          event.preventDefault();
          const trimmed = capText.trim().replace(/^\$/, '');
          const dollars = /^\d+(\.\d+)?$/.test(trimmed) ? Math.round(Number(trimmed)) : 0;
          if (dollars <= 0) {
            setCapError('Enter a whole number of dollars above 0.');
            return;
          }
          setCapError(null);
          if (await confirm.run(chosen, dollars * 100)) {
            setSetting(null);
            setCap(null);
          }
        };
        const onFinish = async () => {
          if (await finish.run()) navigate('/projects', { state: FROM_SET_UP });
        };
        const left = status.steps.filter((s) => s.state === 'to-do').length;
        return (
          <>
            <form className="welcome-form" onSubmit={(event) => void onConfirm(event)} aria-label="Choose the defaults">
              <p className="welcome-step__text">What every new Project starts with. Each Project can change both later.</p>
              <SegmentedControl label="New Projects start as" showLabel options={settingOptions} value={chosen} onChange={setSetting} />
              <p className="welcome-step__note">{settingSentences[chosen]}</p>
              <div className="welcome-form__cap">
                <TextField
                  label="Monthly cap for each new Project (USD)"
                  prefix="$"
                  inputMode="numeric"
                  value={capText}
                  error={capError}
                  onChange={(value) => {
                    setCap(value);
                    setCapError(null);
                  }}
                />
              </div>
              {confirm.error && <Notice tone="danger">{confirm.error.message}</Notice>}
              <div className="welcome-form__submit">
                <Button type="submit" variant={step.state === 'done' ? 'secondary' : 'primary'} pending={confirm.pending}>
                  {step.state === 'done' ? 'Confirm again' : 'Confirm the defaults'}
                </Button>
                {step.state === 'done' && <span className="welcome-step__note">{step.detail}</span>}
              </div>
            </form>
            <div className="welcome-finish">
              <p className="welcome-step__note">
                {left === 0 ? 'Every step is done or skipped for now.' : `${left} ${left === 1 ? 'step is' : 'steps are'} still to do.`}
              </p>
              <Button variant="primary" pending={finish.pending} onClick={() => void onFinish()}>
                Finish set-up
              </Button>
            </div>
            {finish.error && (
              <Notice tone="warning">{finish.error.message}</Notice>
            )}
          </>
        );
      }}
    </QueryBoundary>
  );
}
