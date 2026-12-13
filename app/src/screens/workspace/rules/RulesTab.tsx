// Rules: the Standing Rules of a Project and its Locked Set. The AI may propose either; only a person confirms,
// locks or unlocks. The Locked Set editor opens as a sheet (?locked-set=edit); the session briefing sits below.

import { useCallback, useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ListChecks, Lock, LockOpen, Plus, Sparkles } from 'lucide-react';
import type { LockedSet, LockedSetProposal, StandingRule } from '../../../guard/types';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { plural } from '../../../lib/format';
import { useProject } from '../../../shell/WorkspaceLayout';
import { archivedSentence } from '../../../guard/labels';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  KeyValue,
  Notice,
  RoleTag,
  Screen,
  SectionLabel,
  TextArea,
  When,
  useToast,
} from '../../../components';
import { LockedSetEditor } from './LockedSetEditor';
import { Briefing } from './Briefing';
import './RulesTab.css';

function ProposedRule({ rule }: { rule: StandingRule }) {
  const toast = useToast();
  const confirm = useGuardAction((g) => g.rules.confirm(rule.id));
  const dismiss = useGuardAction((g) => g.rules.dismiss(rule.id));
  const project = useProject();
  const archived = project.archived ? archivedSentence(project.name) : null;
  return (
    <li className="rule-proposal" data-rule-id={rule.id}>
      <p className="rule-proposal__text">{rule.text}</p>
      <div className="rule-proposal__by">
        <span className="tone-muted">Proposed by</span>
        {rule.proposedBy && <RoleTag role={rule.proposedBy} />}
        <When iso={rule.at} className="tone-muted" />
      </div>
      {rule.basis && <p className="rule-proposal__basis">{rule.basis}</p>}
      <div className="rule-proposal__actions">
        <Button
          size="sm"
          variant="primary"
          pending={confirm.pending}
          disabled={dismiss.pending}
          disabledReason={archived}
          onClick={async () => {
            if (await confirm.run()) toast.show('Standing Rule confirmed. It now holds for the whole Project.', 'ok');
          }}
        >
          Confirm
        </Button>
        <Button
          size="sm"
          variant="ghost"
          pending={dismiss.pending}
          disabled={confirm.pending}
          disabledReason={archived}
          onClick={async () => {
            await dismiss.run();
          }}
        >
          Dismiss
        </Button>
      </div>
      {(confirm.error || dismiss.error) && <p className="tone-danger rules-error">{(confirm.error ?? dismiss.error)?.message}</p>}
    </li>
  );
}

function StandingRules({ projectId, rules }: { projectId: string; rules: StandingRule[] }) {
  const project = useProject();
  // An archived Project takes no Standing Rule change: the Guard refuses it, so the controls say why.
  const archived = project.archived ? archivedSentence(project.name) : null;
  const toast = useToast();
  const proposedId = useId();
  const confirmedId = useId();
  const proposed = rules.filter((r) => r.state === 'proposed');
  const confirmed = rules.filter((r) => r.state === 'confirmed');

  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [retiring, setRetiring] = useState<StandingRule | null>(null);

  const add = useGuardAction((g, text: string) => g.rules.add(projectId, text));
  const retire = useGuardAction((g, id: string) => g.rules.retire(id));

  const submit = async () => {
    const text = draft.trim();
    if (!text) {
      setDraftError('Write the rule first.');
      return;
    }
    const rule = await add.run(text);
    if (!rule) return;
    setDraft('');
    setDraftError(null);
    setAdding(false);
    toast.show('Standing Rule added.', 'ok');
  };

  return (
    <section className="rules-section" aria-labelledby={`${proposedId}-title`}>
      <SectionLabel id={`${proposedId}-title`} aside={<span className="num">{confirmed.length} confirmed</span>}>
        Standing Rules
      </SectionLabel>
      <p className="rules-section__intro">A Standing Rule holds for the whole Project. The AI may propose one; only a person confirms it.</p>

      {proposed.length > 0 && (
        <section className="rules-group" aria-labelledby={proposedId}>
          <h3 className="rules-group__title" id={proposedId}>
            <Sparkles size={14} strokeWidth={1.75} aria-hidden />
            Proposed by the AI
            <span className="rules-group__count num">{proposed.length}</span>
          </h3>
          <ul className="rule-proposals">
            {proposed.map((rule) => (
              <ProposedRule key={rule.id} rule={rule} />
            ))}
          </ul>
        </section>
      )}

      <section className="rules-group" aria-labelledby={confirmedId}>
        <h3 className="rules-group__title" id={confirmedId}>
          Confirmed
          <span className="rules-group__count num">{confirmed.length}</span>
        </h3>
        {confirmed.length === 0 ? (
          <p className="tone-muted rules-empty">No confirmed Standing Rules yet.</p>
        ) : (
          <ol className="rule-list">
            {confirmed.map((rule, i) => (
              <li key={rule.id} className="rule-list__item" data-rule-id={rule.id}>
                <span className="rule-list__n num" aria-hidden>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="rule-list__body">
                  <p className="rule-list__text">{rule.text}</p>
                  <p className="rule-list__by">
                    Confirmed by {rule.confirmedBy ?? 'a person'} · <When iso={rule.at} />
                  </p>
                </div>
                <Button size="sm" variant="ghost" className="rule-list__retire" disabledReason={archived} onClick={() => setRetiring(rule)}>
                  Retire
                </Button>
              </li>
            ))}
          </ol>
        )}

        {adding ? (
          <div className="rule-add">
            <TextArea
              label="New Standing Rule"
              value={draft}
              onChange={(value) => {
                setDraft(value);
                if (draftError && value.trim()) setDraftError(null);
              }}
              error={draftError ?? add.error?.message}
              rows={2}
              placeholder="For example: Every interior camera is rendered at 4K."
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void submit();
                }
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setAdding(false);
                }
              }}
            />
            <div className="rule-add__actions">
              <Button size="sm" variant="primary" pending={add.pending} onClick={submit}>
                Add
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setAdding(false);
                  setDraft('');
                  setDraftError(null);
                  add.clearError();
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <Button size="sm" variant="secondary" icon={Plus} disabledReason={archived} onClick={() => setAdding(true)}>
              Add a Standing Rule
            </Button>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={retiring !== null}
        title="Retire this Standing Rule?"
        body={
          retiring && (
            <div className="rules-confirm">
              <p className="rules-confirm__quote">{retiring.text}</p>
              <p>It will no longer hold for this Project. History keeps the record that it was retired.</p>
            </div>
          )
        }
        confirmLabel="Retire"
        tone="danger"
        pending={retire.pending}
        onConfirm={async () => {
          if (!retiring) return;
          await retire.run(retiring.id);
          setRetiring(null);
          toast.show('Standing Rule retired.', 'ok');
        }}
        onCancel={() => setRetiring(null)}
      />
    </section>
  );
}

function LockProposal({ proposal }: { proposal: LockedSetProposal }) {
  const toast = useToast();
  const accept = useGuardAction((g) => g.lockedSet.acceptProposal(proposal.id));
  const dismiss = useGuardAction((g) => g.lockedSet.dismissProposal(proposal.id));
  const project = useProject();
  const names = proposal.objectNames.slice(0, 4);
  const more = proposal.count - names.length;
  return (
    <li className="lock-proposal" data-proposal-id={proposal.id}>
      <div className="lock-proposal__head">
        <span className="lock-proposal__count num">{plural(proposal.count, 'object')}</span>
        <RoleTag role={proposal.proposedBy} />
        <When iso={proposal.proposedAt} className="tone-muted" />
      </div>
      <p className="lock-proposal__reason">{proposal.reason}</p>
      {names.length > 0 && (
        <p className="lock-proposal__names">
          {names.join(', ')}
          {more > 0 && <span className="tone-muted"> and {more} more</span>}
        </p>
      )}
      <div className="rule-proposal__actions">
        <Button
          size="sm"
          variant="primary"
          icon={Lock}
          pending={accept.pending}
          disabled={dismiss.pending}
          disabledReason={project.archived ? archivedSentence(project.name) : null}
          onClick={async () => {
            if (await accept.run()) toast.show(`${plural(proposal.count, 'object')} added to the Locked Set.`, 'ok');
          }}
        >
          Lock these objects
        </Button>
        <Button
          size="sm"
          variant="ghost"
          pending={dismiss.pending}
          disabled={accept.pending}
          disabledReason={project.archived ? archivedSentence(project.name) : null}
          onClick={() => dismiss.run()}
        >
          Dismiss
        </Button>
      </div>
    </li>
  );
}

const EXAMPLES_SHOWN = 6;

function LockedSetSection({
  projectId,
  hasScene,
  lockedSet,
  onEdit,
}: {
  projectId: string;
  hasScene: boolean;
  lockedSet: LockedSet | undefined;
  onEdit: () => void;
}) {
  const toast = useToast();
  const titleId = useId();
  const project = useProject();
  // An archived Project takes no Locked Set edit: the Guard refuses it, so the controls say why.
  const archived = project.archived ? archivedSentence(project.name) : null;
  const [unlocking, setUnlocking] = useState<{ objectId: string; name: string } | null>(null);
  const unlock = useGuardAction((g, objectId: string) => g.lockedSet.unlock(projectId, [objectId]));
  const lock = useGuardAction((g, objectId: string) => g.lockedSet.lock(projectId, [objectId]));
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  return (
    <section className="rules-section" aria-labelledby={titleId}>
      <SectionLabel id={titleId}>Locked Set</SectionLabel>
      {!hasScene || !lockedSet ? (
        <EmptyState icon={Lock} title="No Attached Scene yet. The Locked Set is named once a scene is attached." />
      ) : (
        <>
          <div className="locked-set__lead">
            <p className="locked-set__count num" data-testid="locked-set-count">
              {plural(lockedSet.count, 'object')}
            </p>
            <p className="locked-set__sentence">
              No instruction can reshape, move or remove these until a person unlocks them. A material on a locked object is an ordinary
              Change.
            </p>
          </div>
          <KeyValue
            rows={[
              { label: 'Named by', value: lockedSet.namedBy },
              { label: 'Last checked', value: <When iso={lockedSet.lastCheckedAt} /> },
              {
                label: 'Last check result',
                value:
                  lockedSet.lastCheckResult === 'unchanged' ? (
                    'Unchanged since it was named'
                  ) : (
                    <span className="tone-warning">Differs from its fingerprint</span>
                  ),
              },
            ]}
          />
          <div className="locked-set__edit">
            <Button size="sm" variant="secondary" icon={ListChecks} onClick={onEdit}>
              Edit the Locked Set
            </Button>
            <span className="tone-muted">Every object in pages: search, lock or unlock many, check now.</span>
          </div>

          <section className="rules-group" aria-label="Examples">
            <h3 className="rules-group__title">Examples</h3>
            {lockedSet.examples.length === 0 ? (
              <p className="tone-muted rules-empty">No named objects to show.</p>
            ) : (
              <ul className="object-list">
                {(showAll ? lockedSet.examples : lockedSet.examples.slice(0, EXAMPLES_SHOWN)).map((object) => (
                  <li key={object.objectId} className="object-list__item" data-object-id={object.objectId}>
                    <Lock size={13} strokeWidth={1.75} aria-hidden className="object-list__icon" />
                    <span className="object-list__name">{object.name}</span>
                    <span className="object-list__layer">{object.layer}</span>
                    <Button size="sm" variant="ghost" disabledReason={archived} onClick={() => setUnlocking({ objectId: object.objectId, name: object.name })}>
                      Unlock
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {lockedSet.examples.length > EXAMPLES_SHOWN && (
              <div>
                <Button size="sm" variant="ghost" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                  {showAll ? 'Show fewer' : `Show all ${lockedSet.examples.length} examples`}
                </Button>
              </div>
            )}
          </section>

          {lockedSet.unlockedRecently.length > 0 && (
            <section className="rules-group" aria-label="Recently unlocked">
              <h3 className="rules-group__title">Recently unlocked</h3>
              <ul className="object-list">
                {lockedSet.unlockedRecently.map((object) => (
                  <li key={object.objectId} className="object-list__item" data-object-id={object.objectId}>
                    <LockOpen size={13} strokeWidth={1.75} aria-hidden className="object-list__icon tone-warning" />
                    <span className="object-list__name">{object.name}</span>
                    <span className="object-list__layer">{object.layer}</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      pending={lock.pending && lockingId === object.objectId}
                      disabledReason={archived}
                      onClick={async () => {
                        setLockingId(object.objectId);
                        if (await lock.run(object.objectId)) toast.show(`${object.name} is locked again.`, 'ok');
                        setLockingId(null);
                      }}
                    >
                      Lock again
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {lockedSet.proposals.length > 0 && (
            <section className="rules-group" aria-label="Locked Set proposals">
              <h3 className="rules-group__title">
                <Sparkles size={14} strokeWidth={1.75} aria-hidden />
                Proposed by the AI
                <span className="rules-group__count num">{lockedSet.proposals.length}</span>
              </h3>
              <ul className="rule-proposals">
                {lockedSet.proposals.map((proposal) => (
                  <LockProposal key={proposal.id} proposal={proposal} />
                ))}
              </ul>
              <p className="rules-group__note">The AI may propose additions. Only a person locks or unlocks.</p>
            </section>
          )}

          {(unlock.error || lock.error) && <Notice tone="danger">{(unlock.error ?? lock.error)?.message}</Notice>}
        </>
      )}

      <ConfirmDialog
        open={unlocking !== null}
        title={unlocking ? `Unlock ${unlocking.name}?` : 'Unlock'}
        body="The AI will then be able to ask to move, reshape or remove it."
        confirmLabel="Unlock"
        pending={unlock.pending}
        onConfirm={async () => {
          if (!unlocking) return;
          const done = await unlock.run(unlocking.objectId);
          setUnlocking(null);
          if (done) toast.show(`${unlocking.name} is unlocked.`, 'ok');
        }}
        onCancel={() => setUnlocking(null)}
      />
    </section>
  );
}

export function RulesTab() {
  const project = useProject();
  const hasScene = project.attachedScene !== null;
  const rules = useGuardQuery((g) => g.rules.list(project.id), [project.id], ['rules']);
  const lockedSet = useGuardQuery((g) => (hasScene ? g.lockedSet.get(project.id) : Promise.resolve(undefined)), [project.id, hasScene], ['locked-set']);

  const [params, setParams] = useSearchParams();
  const editing = params.get('locked-set') === 'edit';
  const setEditing = useCallback(
    (on: boolean) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (on) next.set('locked-set', 'edit');
          else next.delete('locked-set');
          return next;
        },
        { replace: !on },
      ),
    [setParams],
  );
  const closeEditor = useCallback(() => setEditing(false), [setEditing]);

  const firstLoad = rules.data === undefined || (hasScene && lockedSet.data === undefined);
  const state = rules.state === 'error' || lockedSet.state === 'error' ? 'error' : firstLoad ? 'loading' : 'ready';

  return (
    <Screen id="rules" state={state} error={rules.error ?? lockedSet.error}>
      <div className="rules">
        <StandingRules projectId={project.id} rules={rules.data ?? []} />
        <LockedSetSection projectId={project.id} hasScene={hasScene} lockedSet={lockedSet.data} onEdit={() => setEditing(true)} />
        <div className="rules__briefing">
          <Briefing project={project} />
        </div>
      </div>
      <LockedSetEditor project={project} open={editing} onClose={closeEditor} />
    </Screen>
  );
}
