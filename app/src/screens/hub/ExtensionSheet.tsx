// One Extension: its commands, what it needs and whether each need is met, which Roles may call it, its settings,
// what it sends out and where its key is kept, its recent runs (a failed one opens to its error, the after-check's
// verdict and its Change), and its documentation. Replaces the expanding row the list had.

import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, CircleAlert } from 'lucide-react';
import type { ExtensionDetail, ExtensionRun, ExtensionSetting } from '../../guard/types';
import { changeKindLabels } from '../../guard/labels';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import {
  Button,
  LevelTag,
  Notice,
  QueryBoundary,
  RoleTag,
  SectionLabel,
  Select,
  Sheet,
  Skeleton,
  StatusDot,
  Switch,
  Tag,
  TextField,
  When,
  useUnknownId,
} from '../../components';
import { ChangeLink, useExtensionSwitch } from './ExtensionSwitch';
import { UNKNOWN_EXTENSION, waitingSentence } from './hubText';

interface ExtensionSheetProps {
  extensionId: string;
  onClose: () => void;
}

export function ExtensionSheet({ extensionId, onClose }: ExtensionSheetProps) {
  const query = useGuardQuery((g) => g.hub.extension(extensionId), [extensionId], ['hub', 'changes', 'max']);
  const extension = query.data && query.data.id === extensionId ? query.data : undefined;
  const unknown = useUnknownId(extensionId, query, UNKNOWN_EXTENSION, onClose);
  if (unknown) return null;

  return (
    <Sheet
      open
      onClose={onClose}
      title={extension?.name ?? 'Extension'}
      label={extension ? `Extension · version ${extension.version}` : 'Extension'}
      side="right"
      width={640}
      dataSheet="extension"
    >
      <QueryBoundary query={{ ...query, data: extension }} label="Loading the Extension" skeleton={<SheetSkeleton />}>
        {(detail) => <ExtensionBody extension={detail} />}
      </QueryBoundary>
    </Sheet>
  );
}

export function SheetSkeleton() {
  return (
    <div className="hub-sheet">
      <Skeleton lines={2} />
      <Skeleton height={120} />
      <Skeleton lines={4} />
    </div>
  );
}

function ExtensionBody({ extension }: { extension: ExtensionDetail }) {
  const switcher = useExtensionSwitch();
  const unmet = extension.needsDetail.filter((n) => !n.met);

  return (
    <div className="hub-sheet">
      <div className="hub-sheet__lead">
        <p className="hub-sheet__summary">{extension.summary}</p>
        <Switch
          label={`${extension.name} on`}
          checked={extension.enabled}
          pending={switcher.pendingId === extension.id}
          description={extension.enabled ? 'Roles may call its commands.' : 'Off. No Role can call it.'}
          onChange={(checked) => void switcher.request(extension.id, extension.name, checked, extension.waitingChanges)}
        />
        {switcher.error && (
          <p className="tone-danger hub-sheet__error" role="alert">
            {switcher.error.message}
          </p>
        )}
        {extension.waitingChanges.length > 0 && (
          <Notice tone="warning" title={waitingSentence(extension.waitingChanges.length)}>
            <ul className="hub-confirm__list">
              {extension.waitingChanges.map((c) => (
                <li key={c.id}>
                  <ChangeLink changeId={c.id} /> {c.title}
                </li>
              ))}
            </ul>
          </Notice>
        )}
      </div>

      <section className="hub-sheet__section" aria-label="Commands">
        <SectionLabel as="h3">Commands</SectionLabel>
        <ul className="hub-sheet__commands">
          {extension.commands.map((command) => {
            const detail = extension.commandDetail[command.id];
            return (
              <li key={command.id} className="hub-command" data-command={command.id}>
                <div className="hub-command__head">
                  <span className="hub-command__name num">{command.name}</span>
                  <LevelTag level={command.level} />
                  {command.paid && <Tag tone="warning">Paid step</Tag>}
                  {detail?.longRunning && <Tag>Long-running</Tag>}
                </div>
                <p className="hub-command__text">{command.description}</p>
                <dl className="hub-command__facts">
                  {command.level === 'change' && command.changeKind && (
                    <div>
                      <dt>Alters</dt>
                      <dd>{changeKindLabels[command.changeKind]}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Takes</dt>
                    <dd>
                      {detail && detail.inputs.length > 0
                        ? detail.inputs.map((i) => `${i.name} (${i.kind}${i.required ? '' : ', optional'})`).join(', ')
                        : 'Nothing'}
                    </dd>
                  </div>
                  <div>
                    <dt>Returns</dt>
                    <dd>{detail?.returns ?? 'Rows a person can read.'}</dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="hub-sheet__section" aria-label="What it needs">
        <SectionLabel
          as="h3"
          aside={unmet.length > 0 ? <Tag tone="warning">{unmet.length === 1 ? '1 need not met' : `${unmet.length} needs not met`}</Tag> : <Tag tone="ok">All met</Tag>}
        >
          What it needs
        </SectionLabel>
        {extension.needsDetail.length === 0 ? (
          <p className="hub-sheet__muted">Nothing beyond Sthyra OS.</p>
        ) : (
          <ul className="hub-needs">
            {extension.needsDetail.map((need) => (
              <li key={need.name} className="hub-needs__row">
                {need.met ? (
                  <CheckCircle2 className="hub-needs__icon hub-needs__icon--ok" size={15} strokeWidth={1.75} aria-hidden />
                ) : (
                  <CircleAlert className="hub-needs__icon hub-needs__icon--warn" size={15} strokeWidth={1.75} aria-hidden />
                )}
                <span className="hub-needs__name">{need.name}</span>
                <span className="hub-needs__found">
                  {need.met ? `Found ${need.found}` : `Wants ${need.wants}. ${need.found ? `Found ${need.found}` : 'Not found'}`}
                  <span className="sr-only">{need.met ? ', met' : ', not met'}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hub-sheet__section" aria-label="Who may call it">
        <SectionLabel as="h3">Who may call it</SectionLabel>
        {extension.roles.length === 0 ? (
          <p className="hub-sheet__muted">No Role calls it yet.</p>
        ) : (
          <ul className="hub-sheet__tags">
            {extension.roles.map((role) => (
              <li key={role}>
                <RoleTag role={role} />
              </li>
            ))}
          </ul>
        )}
        <p className="hub-sheet__muted">Each call still passes the Guard at the Role's ceiling.</p>
      </section>

      <section className="hub-sheet__section" aria-label="Settings">
        <SectionLabel as="h3">Settings</SectionLabel>
        {extension.settings.length === 0 ? (
          <p className="hub-sheet__muted">It has no settings.</p>
        ) : (
          <div className="hub-settings">
            {extension.settings.map((setting) => (
              <SettingField key={setting.id} extensionId={extension.id} setting={setting} />
            ))}
          </div>
        )}
      </section>

      <section className="hub-sheet__section" aria-label="What it sends out">
        <SectionLabel as="h3">What it sends out</SectionLabel>
        <dl className="hub-facts">
          <div className="hub-facts__row">
            <dt>Sends out</dt>
            <dd>{extension.dataLeaving}</dd>
          </div>
          <div className="hub-facts__row">
            <dt>Outside services</dt>
            <dd>{extension.outsideServices.length > 0 ? extension.outsideServices.join(', ') : 'None'}</dd>
          </div>
          <div className="hub-facts__row">
            <dt>Its key</dt>
            <dd>{extension.keyKeptIn}</dd>
          </div>
        </dl>
      </section>

      <section className="hub-sheet__section" aria-label="Recent runs">
        <SectionLabel as="h3">Recent runs</SectionLabel>
        {extension.recentRuns.length === 0 ? (
          <p className="hub-sheet__muted">No runs yet. Each run is listed here with its outcome.</p>
        ) : (
          <ul className="hub-runs-list">
            {extension.recentRuns.map((run) => (
              <RunRow key={run.id} run={run} detail={extension.runDetail[run.id]} />
            ))}
          </ul>
        )}
      </section>

      <section className="hub-sheet__section" aria-label="Documentation">
        <SectionLabel as="h3">Documentation</SectionLabel>
        <div className="hub-doc">
          {extension.documentation.map((part) => (
            <div key={part.heading} className="hub-doc__part">
              <h4 className="hub-doc__heading">{part.heading}</h4>
              <p className="hub-doc__body">{part.body}</p>
            </div>
          ))}
        </div>
      </section>

      {switcher.dialog}
    </div>
  );
}

function RunRow({ run, detail }: { run: ExtensionRun; detail: ExtensionDetail['runDetail'][string] | undefined }) {
  const failed = run.outcome === 'failed';
  const [open, setOpen] = useState(false);
  return (
    <li className={`hub-run${failed ? ' hub-run--failed' : ''}`} data-run={run.id}>
      <div className="hub-run__row">
        <When iso={run.at} className="hub-run__when" />
        <span className="hub-run__command num">{run.commandName}</span>
        <span className="hub-run__project">{run.projectName}</span>
        <StatusDot tone={failed ? 'danger' : 'ok'} label={failed ? 'Failed' : 'Succeeded'} />
        <span className="hub-run__duration num">{run.durationSec} s</span>
        {failed ? (
          <Button
            variant="ghost"
            size="sm"
            icon={open ? ChevronDown : ChevronRight}
            aria-expanded={open}
            aria-label={`What happened in ${run.commandName}, ${run.projectName}`}
            onClick={() => setOpen((v) => !v)}
          >
            What happened
          </Button>
        ) : (
          <span />
        )}
      </div>
      {failed && open && (
        <dl className="hub-run__detail">
          <div className="hub-facts__row">
            <dt>Error</dt>
            <dd>{detail?.error ?? run.message ?? 'No message.'}</dd>
          </div>
          <div className="hub-facts__row">
            <dt>After-check</dt>
            <dd>
              {detail?.afterCheck === 'changed-more-than-declared'
                ? 'It changed more than it declared.'
                : detail?.afterCheck === 'matches'
                  ? 'What changed matches what it declared.'
                  : 'No after-check: nothing was applied.'}
            </dd>
          </div>
          <div className="hub-facts__row">
            <dt>In the scene</dt>
            <dd>{detail?.undone ? 'The Guard undid the step. Nothing is different in the scene.' : 'Nothing was applied.'}</dd>
          </div>
          {detail?.changeId && (
            <div className="hub-facts__row">
              <dt>Its Change</dt>
              <dd>
                <ChangeLink changeId={detail.changeId}>{`Open ${detail.changeId} in Chat`}</ChangeLink>
              </dd>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}

function SettingField({ extensionId, setting }: { extensionId: string; setting: ExtensionSetting }) {
  const save = useGuardAction((g, value: string | boolean) => g.hub.setExtensionSetting(extensionId, setting.id, value));
  const [text, setText] = useState(String(setting.value));
  const error = save.error?.message;

  if (setting.kind === 'switch') {
    return (
      <div className="hub-setting">
        <Switch
          label={setting.label}
          checked={setting.value === true}
          pending={save.pending}
          description={setting.description}
          onChange={(checked) => void save.run(checked)}
        />
        {error && <p className="tone-danger hub-sheet__error">{error}</p>}
      </div>
    );
  }
  if (setting.kind === 'choice') {
    return (
      <div className="hub-setting">
        <Select
          label={setting.label}
          value={String(setting.value)}
          hint={setting.description}
          error={error}
          options={(setting.options ?? []).map((o) => ({ value: o, label: o }))}
          onChange={(value) => void save.run(value)}
        />
      </div>
    );
  }
  const changed = text.trim() !== String(setting.value);
  return (
    <div className="hub-setting hub-setting--text">
      <TextField label={setting.label} value={text} onChange={setText} hint={setting.description} error={error} />
      <Button
        variant="secondary"
        size="sm"
        pending={save.pending}
        disabledReason={changed ? null : 'Nothing has changed.'}
        onClick={() => void save.run(text)}
      >
        Save
      </Button>
    </div>
  );
}
