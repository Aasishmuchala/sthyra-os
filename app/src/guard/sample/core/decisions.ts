// A person's decisions: approve, reject, keep, reverse, and Quotes. Every check that guards a decision is made
// again on live state at the moment of the decision: 3ds Max, the Extension, the Locked Set, eligibility.

import type { GuardClient } from '../../client';
import { GuardError, type Change, type Person, type Quote, type Refusal, type StandingApproval } from '../../types';
import { applyStepLabels, changeKindLabels, strictApplyStepLabels } from '../../labels';
import { formatUsd } from '../../money';
import {
  capReason,
  changeActivityText,
  connectorUnavailableReason,
  connectorUsable,
  exceedsCap,
  extensionOffReason,
  fingerprintDifference,
  lockedSetReason,
  putBackText,
  ndaReason,
  scopeProperty,
  standingApprovalEligibility,
} from '../rules';
import { clone } from '../store';
import { lockedTargets, type Core } from '../kernel';
import { applyChange, goneReason, missingTargets, writeAll } from './apply';
import { dropPoint, prunePoints, requireSameScene, takePoint } from './recovery';
import { KEEP_DIFFERS_REASON, runFreeScript } from './freeScript';
import { projectArchivedReason } from './submit';

/** The Extension and command an action names, as the Hub has them now. */
function extensionOf(core: Core, action: string) {
  const dot = action.indexOf('.');
  const extension = dot > 0 ? core.state.extensions.find((e) => e.id === action.slice(0, dot)) : undefined;
  const known = extension?.commands.some((c) => c.id === action.slice(dot + 1)) ?? false;
  return { extension, usable: Boolean(extension && known && extension.enabled) };
}

export function createDecisions(core: Core): GuardClient['decisions'] {
  const { state, store } = core;

  function outcomeBlock(change: Change, verdict: 'kept' | 'reversed' | 'rejected', text: string): void {
    core.say(change.projectId, { kind: 'guard' }, [{ type: 'outcome', changeId: change.id, verdict, text }]);
  }

  /** Records a refusal of a decision on a Change and throws it. */
  function refuseDecision(change: Change, person: Person, code: 'extension-off' | 'locked-set', reason: string, objectNames: string[] = []): never {
    const refusal: Refusal = { code, reason, objectNames };
    core.recordRefusal(change.projectId, refusal, { person, role: change.role, level: 'change', changeId: change.id }, change.title);
    store.emit(['changes', 'conversation'], change.projectId);
    throw new GuardError(code, reason, objectNames.length ? { objectNames } : undefined);
  }

  /**
   * What must hold to write a Change, on live state: the Project is not archived, 3ds Max is free, the Change's scene
   * is the Attached Scene, the session is the one it was approved in and not interrupted, its Extension is switched
   * on, and no target is locked against what it writes.
   */
  function checkBeforeWrite(change: Change, person: Person, sessionId: string): void {
    const projectId = change.projectId;
    const project = core.requireNotArchived(projectId);
    core.requireMax(projectId);
    requireSameScene(core, projectId, change.id, change.sceneFileName);
    const gone = missingTargets(core, change);
    if (gone.length > 0) throw new GuardError('invalid-state', goneReason(gone), { objectNames: gone });
    const session = core.session(projectId);
    if (session.id !== sessionId) {
      throw new GuardError('invalid-state', `The session on ${project.name} ended before ${change.id} was written. Nothing was changed; decide on it again.`);
    }
    if (session.state !== 'active') {
      throw new GuardError('invalid-state', `The session on ${project.name} was interrupted. Resume it in the Max panel, then decide on ${change.id}.`);
    }
    if (change.requestKind === 'extension-command') {
      const { extension, usable } = extensionOf(core, change.action);
      if (!usable) {
        refuseDecision(change, person, 'extension-off', extensionOffReason(extension?.name ?? change.action));
      }
    }
    const locked = lockedTargets(core, change);
    if (locked.length > 0) refuseDecision(change, person, 'locked-set', lockedSetReason(locked), locked);
  }

  /**
   * A Change stopped before its write goes back to waiting for a decision: the Recovery Point its approval took is
   * removed, so the list is as it was, and History says it was not applied and why.
   */
  function putBack(change: Change, reason: string): void {
    if (change.recoveryPointId) dropPoint(core, change.recoveryPointId);
    change.state = 'awaiting-approval';
    change.applyProgress = null;
    change.approvalVia = null;
    change.decidedBy = null;
    change.decidedAt = null;
    change.recoveryPointId = null;
    store.appendHistory({
      projectId: change.projectId,
      kind: 'refusal',
      summary: putBackText(change.id, reason),
      person: core.person().name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    core.syncTasks(change);
    core.touch(change.projectId, changeActivityText(change));
    store.emit(['changes', 'conversation', 'tasks', 'history'], change.projectId);
    core.notifyChange(change);
  }

  async function approve(changeId: string, opts: { standingApproval?: boolean } = {}): Promise<Change> {
    await core.wait(core.latencyMs);
    const change = core.change(changeId);
    if (change.state !== 'awaiting-approval') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for a decision.`);
    }
    const person = core.person();
    const projectId = change.projectId;
    const sessionId = core.session(projectId).id;

    // Every check is made again on live state, now, and again just before the write.
    checkBeforeWrite(change, person, sessionId);
    const live = core.liveItems(change);
    const eligibility = standingApprovalEligibility(change.kind, live);
    if (opts.standingApproval && !eligibility.eligible) {
      throw new GuardError('standing-approval-unavailable', eligibility.reason ?? 'A Standing Approval is not available for this Change.');
    }

    // Re-read the before values from the scene, as they are now.
    change.items = live;
    change.standingApproval = eligibility;
    change.decidedBy = person;
    change.decidedAt = core.now();
    change.approvalVia = 'person';
    store.appendHistory({
      projectId,
      kind: 'approval',
      summary: `Approved ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });

    // A Free Script: a Recovery Point first, taken now, at approval. It costs none of the five until the script runs.
    if (change.strictest) {
      const point = takePoint(core, projectId, 'before-free-script', change.id, null, { prune: false });
      change.recoveryPointId = point.id;
      store.appendHistory({
        projectId,
        kind: 'recovery-point',
        summary: `Took Recovery Point ${point.fileName} before the Free Script ${change.id}.`,
        person: person.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
    }

    const steps = change.strictest ? strictApplyStepLabels : applyStepLabels;
    for (let step = 0; step < steps.length; step += 1) {
      change.state = 'applying';
      change.applyProgress = { step: step + 1, of: steps.length, label: steps[step] };
      core.syncTasks(change);
      if (step === 0) {
        core.touch(projectId, changeActivityText(change));
        core.notifyChange(change);
      }
      store.emit(['changes', 'conversation', 'tasks', 'history'], projectId);
      await core.wait(core.applyStepMs);
    }

    // The apply waited: everything checked at approval is checked again on live state before anything is written.
    // On failure the Change goes back to waiting for a decision and nothing is written.
    try {
      checkBeforeWrite(change, person, sessionId);
      // The before values the Change Record keeps are the ones in the scene just before the write.
      change.items = core.liveItems(change);
      // The write is one step: if it fails, what it wrote is put back and no Change Record is kept.
      if (change.strictest) runFreeScript(core, change);
      else applyChange(core, change);
    } catch (error) {
      const guardError = error instanceof GuardError ? error : new GuardError('invalid-state', 'The Change could not be written, so nothing was changed.');
      putBack(change, guardError.message);
      throw guardError;
    }

    if (change.strictest) {
      prunePoints(core, projectId);
    } else {
      if (change.recordId) {
        store.appendHistory({
          projectId,
          kind: 'change-record',
          summary: `Change Record ${change.recordId} written: ${change.title}.`,
          person: person.name,
          role: change.role,
          level: 'change',
          changeId: change.id,
        });
      }
    }

    // The Standing Approval exists only once its Change has finished applying, and only in the session it was given in.
    const session = core.session(projectId);
    if (opts.standingApproval && session.id === sessionId && (change.state as Change['state']) === 'awaiting-verdict') {
      const standing: StandingApproval = {
        id: store.nextId('other', 'sa'),
        projectId,
        sessionId,
        kind: change.kind,
        requestKind: change.requestKind,
        action: change.action,
        property: scopeProperty(change.items),
        group: { name: change.group.name, objectIds: [...change.group.objectIds] },
        grantedBy: person,
        grantedAt: core.now(),
      };
      session.standingApprovals.push(standing);
      store.appendHistory({
        projectId,
        kind: 'standing-approval',
        summary: `Standing Approval for ${changeKindLabels[change.kind]} on ${change.group.name} (${change.group.objectIds.length} objects), until this session ends.`,
        person: person.name,
        role: change.role,
        level: 'change',
        changeId: change.id,
      });
    }
    core.syncTasks(change);
    if (!change.strictest) {
      core.say(projectId, { kind: 'guard' }, [
        {
          type: 'text',
          text: `Applied in ${change.sceneFileName} as one undo step. Change Record ${change.recordId} is written. Keep or Reverse?`,
        },
      ]);
    }
    core.touch(projectId, changeActivityText(change));
    store.emit(['changes', 'conversation', 'history', 'tasks', 'session', 'max', 'recovery', 'locked-set', 'scene'], projectId);
    core.notifyChange(change);
    return clone(core.changeView(change));
  }

  async function reject(changeId: string, note?: string): Promise<Change> {
    await core.wait(core.latencyMs);
    const change = core.change(changeId);
    if (change.state !== 'awaiting-approval') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for a decision.`);
    }
    const person = core.person();
    change.state = 'rejected';
    change.decidedBy = person;
    change.decidedAt = core.now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'rejection',
      summary: `Rejected ${change.id}: ${change.title}.${note ? ` Note: ${note}` : ''}`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    core.syncTasks(change);
    core.touch(change.projectId, changeActivityText(change));
    outcomeBlock(change, 'rejected', `Rejected. Nothing changed in ${change.sceneFileName}.`);
    store.emit(['changes', 'conversation', 'history', 'tasks'], change.projectId);
    core.notifyChange(change);
    return clone(core.changeView(change));
  }

  async function keep(changeId: string): Promise<Change> {
    await core.wait(core.latencyMs);
    const change = core.change(changeId);
    if (change.state !== 'awaiting-verdict') {
      throw new GuardError('invalid-state', `${change.id} is not waiting for Keep or Reverse.`);
    }
    core.requireNotArchived(change.projectId);
    // A Free Script is kept only while the locked objects it touched match their fingerprints now: a fresh check,
    // not the stored after-check, so taking the present state as the locked state lets it be kept.
    if (change.strictest) {
      const touched = new Set([
        ...(change.afterCheck?.differing.map((d) => d.objectId) ?? []),
        ...(state.scriptEffects[change.id] ?? []).map((e) => e.objectId),
      ]);
      const differing = core
        .objects(change.projectId)
        .filter((o) => o.locked && touched.has(o.id) && fingerprintDifference(o) !== null)
        .map((o) => o.name);
      if (differing.length > 0) throw new GuardError('locked-set', KEEP_DIFFERS_REASON, { objectNames: differing });
    }
    const person = core.person();
    change.state = 'kept';
    change.verdictAt = core.now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'kept',
      summary: `Kept ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    core.syncTasks(change);
    core.touch(change.projectId, changeActivityText(change));
    outcomeBlock(
      change,
      'kept',
      change.recordId ? `Kept. Change Record ${change.recordId} is in History.` : `Kept. ${change.id} is in History.`,
    );
    store.emit(['changes', 'conversation', 'history', 'tasks'], change.projectId);
    core.notifyChange(change);
    return clone(core.changeView(change));
  }

  async function reverse(changeId: string, opts: { confirmDiffering?: boolean } = {}): Promise<Change> {
    await core.wait(core.latencyMs);
    const change = core.change(changeId);
    if ((change.state !== 'awaiting-verdict' && change.state !== 'kept') || !change.reversible) {
      throw new GuardError('invalid-state', change.notReversibleReason ?? `${change.id} cannot be reversed from its current state.`);
    }
    const record = state.records.find((r) => r.changeId === change.id);
    if (!record) throw new GuardError('invalid-state', `${change.id} has no Change Record.`);
    core.requireNotArchived(change.projectId);
    core.requireMax(change.projectId);
    requireSameScene(core, change.projectId, change.id, change.sceneFileName);
    const gone = missingTargets(core, { projectId: change.projectId, items: record.items });
    if (gone.length > 0) throw new GuardError('invalid-state', goneReason(gone), { objectNames: gone });
    // Reversing writes too: it may not move, reshape or bring back an object that is in the Locked Set now.
    const locked = lockedTargets(core, change);
    if (locked.length > 0) throw new GuardError('locked-set', lockedSetReason(locked), { objectNames: locked });
    const differing = record.items.filter((item) => {
      const object = state.scene.find((o) => o.id === item.objectId);
      return object ? object.props[item.property] !== item.after : false;
    });
    if (differing.length > 0 && opts.confirmDiffering !== true) {
      const objectNames = [...new Set(differing.map((i) => i.objectName))];
      throw new GuardError('objects-differ', `${objectNames.join(', ')} changed again since this Change.`, { objectNames });
    }
    writeAll(
      core,
      record.items.map((item) => ({ objectId: item.objectId, property: item.property, value: item.before })),
    );
    const person = core.person();
    change.state = 'reversed';
    change.reversedVia = 'change-record';
    change.verdictAt = core.now();
    store.appendHistory({
      projectId: change.projectId,
      kind: 'reversed',
      summary: `Reversed ${change.id}: ${change.title}.`,
      person: person.name,
      role: change.role,
      level: 'change',
      changeId: change.id,
    });
    core.syncTasks(change);
    core.touch(change.projectId, changeActivityText(change));
    outcomeBlock(change, 'reversed', `Reversed. The previous values are back in ${change.sceneFileName}.`);
    store.emit(['changes', 'conversation', 'history', 'tasks', 'max', 'scene'], change.projectId);
    core.notifyChange(change);
    return clone(core.changeView(change));
  }

  async function acceptQuote(quoteId: string): Promise<Quote> {
    await core.wait(core.latencyMs);
    const quote = core.quoteOf(quoteId);
    if (quote.state !== 'awaiting') throw new GuardError('invalid-state', `${quote.id} is not waiting.`);
    const project = core.project(quote.projectId);
    const quoteConnector = state.connectors.find((x) => x.id === quote.connectorId);
    if (!quoteConnector) {
      throw new GuardError('connector-unavailable', `${quote.connectorName} is not a Connector in the Hub any more. Nothing was spent.`);
    }
    if (!connectorUsable(quoteConnector)) {
      throw new GuardError('connector-unavailable', connectorUnavailableReason(quoteConnector));
    }
    // The Extension Command the Quote was made for, as the Hub has it now: switched off, nothing runs or is spent.
    const action = core.quoteAction[quote.id];
    if (action) {
      const { extension, usable } = extensionOf(core, action);
      if (!usable) throw new GuardError('extension-off', extensionOffReason(extension?.name ?? action));
    }
    // The Project as it stands now: nothing is spent in an archived Project, and nothing leaves an NDA Project.
    if (project.archived) throw new GuardError('project-archived', projectArchivedReason(project.name));
    if (project.setting === 'nda' && (!quoteConnector.availableOnNda || core.quoteSendsPicture[quote.id])) {
      throw new GuardError('nda', ndaReason(project.name, quoteConnector.name));
    }
    if (exceedsCap(project.spendCents, quote.amountCents, project.capCents)) {
      throw new GuardError('cap-exceeded', capReason(quote.amountCents, project.name, project.spendCents, project.capCents));
    }
    const person = core.person();
    // The spend and the step are one: if the step cannot be made, nothing is spent and the Quote still waits.
    const saved = {
      spend: project.spendCents,
      lines: clone(state.spendLines[project.id] ?? []),
      connector: quoteConnector.spendCents,
      quote: { ...quote },
    };
    project.spendCents += quote.amountCents;
    const lines = (state.spendLines[project.id] ??= []);
    const line = lines.find((l) => l.label === quote.connectorName);
    if (line) line.cents += quote.amountCents;
    else lines.push({ label: quote.connectorName, cents: quote.amountCents });
    quoteConnector.spendCents += quote.amountCents;
    quote.state = 'ran';
    quote.decidedAt = core.now();
    quote.decidedBy = person;
    quote.spendAfterCents = project.spendCents;
    quote.capCents = project.capCents;
    const ran = core.quoteRan[quote.id];
    try {
      ran?.(quote);
    } catch {
      project.spendCents = saved.spend;
      state.spendLines[project.id] = saved.lines;
      quoteConnector.spendCents = saved.connector;
      Object.assign(quote, saved.quote);
      throw new GuardError('invalid-state', `The step for Quote ${quote.id} could not be made, so nothing was spent. The Quote still waits.`);
    }
    store.appendHistory({
      projectId: project.id,
      kind: 'spend',
      summary: `Accepted ${quote.id}: ${quote.label}, ${formatUsd(quote.amountCents)} through ${quote.connectorName}.`,
      person: person.name,
      role: quote.role,
      level: 'add',
      costCents: quote.amountCents,
    });
    delete core.quoteRan[quote.id];
    delete core.quoteSendsPicture[quote.id];
    delete core.quoteAction[quote.id];
    core.touch(project.id, `${quote.label} ran for ${formatUsd(quote.amountCents)} through ${quote.connectorName}`);
    store.emit(['conversation', 'history', 'projects', 'hub', 'pictures', 'settings'], project.id);
    core.notifyQuote(quote);
    return clone(quote);
  }

  async function declineQuote(quoteId: string): Promise<Quote> {
    await core.wait(core.latencyMs);
    const quote = core.quoteOf(quoteId);
    if (quote.state !== 'awaiting') throw new GuardError('invalid-state', `${quote.id} is not waiting.`);
    const person = core.person();
    quote.state = 'declined';
    quote.decidedAt = core.now();
    quote.decidedBy = person;
    delete core.quoteRan[quote.id];
    delete core.quoteSendsPicture[quote.id];
    delete core.quoteAction[quote.id];
    store.appendHistory({
      projectId: quote.projectId,
      kind: 'quote',
      summary: `Declined Quote ${quote.id}: ${quote.label}. Nothing was spent.`,
      person: person.name,
      role: quote.role,
      level: 'add',
    });
    core.touch(quote.projectId, `Quote ${quote.id} declined. Nothing was spent`);
    store.emit(['conversation', 'history'], quote.projectId);
    core.notifyQuote(quote);
    return clone(quote);
  }

  return { approve, reject, keep, reverse, acceptQuote, declineQuote };
}
