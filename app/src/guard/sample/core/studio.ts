// The core's plainer members: Explorer, Tasks, Changes, History, Standing Rules and the session briefing, and the
// existing methods of Shots, Pictures, Render, Library (with rule HF) and the Hub. The leaf areas add the rest.

import type { GuardClient } from '../../client';
import type { HistoryQuery, LibraryItem, SessionBriefing, StandingRule } from '../../types';
import { settingLabels } from '../../labels';
import { formatCount } from '../../../lib/format';
import { historyMatches } from '../rules';
import { CONCEPT_REASON } from '../data/pictures';
import { KEY_CONNECTORS } from '../data/settings';
import { HOLDING_RESULTS } from '../data/library';
import type { Core } from '../kernel';

type Pick2<T, K extends keyof T> = Pick<T, K>;

export function createStudio(core: Core) {
  const { state, store } = core;

  const explorer: GuardClient['explorer'] = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.explorer.filter((e) => e.projectId === projectId);
      }),
  };

  const tasks: GuardClient['tasks'] = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.tasks.filter((t) => t.projectId === projectId);
      }),
  };

  const changes: GuardClient['changes'] = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.changes
          .filter((c) => c.projectId === projectId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
          .map(core.changeView);
      }),
    get: (changeId) => core.reply(() => core.changeView(core.change(changeId))),
    record: (changeId) =>
      core.reply(() => {
        core.change(changeId);
        return state.records.find((r) => r.changeId === changeId) ?? null;
      }),
  };

  const history: GuardClient['history'] = {
    list: (projectId: string, query?: HistoryQuery) =>
      core.reply(() => {
        core.project(projectId);
        return store
          .readHistory(projectId)
          .filter((e) => historyMatches(e, query))
          .reverse();
      }),
  };

  const ruleOrThrow = (id: string): StandingRule => {
    const rule = state.rules.find((r) => r.id === id);
    if (!rule) core.fail('not-found', `There is no Standing Rule ${id}.`);
    return rule!;
  };

  function briefing(projectId: string): SessionBriefing {
    const project = core.project(projectId);
    const seat = state.seats.find((s) => s.current) ?? state.seats[0];
    const own = state.changes.filter((c) => c.projectId === projectId);
    const newest = (state: 'kept' | 'reversed') =>
      own
        .filter((c) => c.state === state)
        .sort((a, b) => (b.verdictAt ?? '').localeCompare(a.verdictAt ?? '') || b.id.localeCompare(a.id))
        .slice(0, 5)
        .map((c) => ({ changeId: c.id, text: c.title }));
    const scene = project.attachedScene;
    return {
      projectId,
      identity: `You are working in ${project.name} for ${seat.person.name} on ${seat.workstation}. Every action goes through the Guard.`,
      setting: project.setting,
      rules: state.rules.filter((r) => r.projectId === projectId && r.state === 'confirmed').map((r) => r.text),
      sceneSummary: scene
        ? `${scene.fileName}: ${formatCount(project.objectCount ?? 0)} objects, ${formatCount(core.lockedCount(projectId))} in the Locked Set, rendered with ${scene.renderer}. ${settingLabels[project.setting]} Project.`
        : null,
      kept: newest('kept'),
      reversed: newest('reversed'),
    };
  }

  const rules: GuardClient['rules'] = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.rules.filter((r) => r.projectId === projectId);
      }),
    add: (projectId, text) =>
      core.reply(() => {
        core.requireNotArchived(projectId);
        const clean = typeof text === 'string' ? text.trim() : '';
        if (!clean) core.fail('invalid-input', 'A Standing Rule needs some text.');
        const person = core.person();
        const rule: StandingRule = {
          id: store.nextId('other', 'rule'),
          projectId,
          text: clean,
          state: 'confirmed',
          proposedBy: null,
          basis: null,
          confirmedBy: person.name,
          at: core.now(),
        };
        state.rules.push(rule);
        store.appendHistory({ projectId, kind: 'rule', summary: `Added a Standing Rule: ${clean}`, person: person.name });
        store.emit(['rules', 'history'], projectId);
        return rule;
      }),
    confirm: (id) =>
      core.reply(() => {
        const rule = ruleOrThrow(id);
        core.requireNotArchived(rule.projectId);
        if (rule.state !== 'proposed') core.fail('invalid-state', 'This Standing Rule is already confirmed.');
        const person = core.person();
        rule.state = 'confirmed';
        rule.confirmedBy = person.name;
        rule.at = core.now();
        store.appendHistory({
          projectId: rule.projectId,
          kind: 'rule',
          summary: `Confirmed a Standing Rule: ${rule.text}`,
          person: person.name,
          role: rule.proposedBy,
        });
        store.emit(['rules', 'history'], rule.projectId);
        return rule;
      }),
    dismiss: (id) =>
      core.reply(() => {
        const rule = ruleOrThrow(id);
        core.requireNotArchived(rule.projectId);
        if (rule.state !== 'proposed') core.fail('invalid-state', 'Only a proposed Standing Rule can be dismissed.');
        state.rules = state.rules.filter((r) => r.id !== id);
        store.appendHistory({
          projectId: rule.projectId,
          kind: 'rule',
          summary: `Dismissed a proposed Standing Rule: ${rule.text}`,
          person: core.person().name,
          role: rule.proposedBy,
        });
        store.emit(['rules', 'history'], rule.projectId);
      }),
    retire: (id) =>
      core.reply(() => {
        const rule = ruleOrThrow(id);
        core.requireNotArchived(rule.projectId);
        if (rule.state !== 'confirmed') core.fail('invalid-state', 'Only a confirmed Standing Rule can be retired.');
        state.rules = state.rules.filter((r) => r.id !== id);
        store.appendHistory({
          projectId: rule.projectId,
          kind: 'rule',
          summary: `Retired a Standing Rule: ${rule.text}`,
          person: core.person().name,
        });
        store.emit(['rules', 'history'], rule.projectId);
      }),
    briefing: (projectId) => core.reply(() => briefing(projectId)),
  };

  const shots: Pick2<GuardClient['shots'], 'list' | 'setStatus' | 'resolveNote'> = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.shots.filter((s) => s.projectId === projectId);
      }),
    setStatus: (shotId, status) =>
      core.reply(() => {
        const shot = state.shots.find((s) => s.id === shotId);
        if (!shot) core.fail('not-found', `There is no shot ${shotId}.`);
        core.requireNotArchived(shot!.projectId);
        shot!.status = status;
        store.emit(['shots'], shot!.projectId);
        return shot!;
      }),
    resolveNote: (shotId, noteId) =>
      core.reply(() => {
        const shot = state.shots.find((s) => s.id === shotId);
        const note = shot?.notes.find((n) => n.id === noteId);
        if (!shot || !note) core.fail('not-found', `There is no client note ${noteId}.`);
        core.requireNotArchived(shot!.projectId);
        note!.state = 'done';
        store.emit(['shots'], shot!.projectId);
        return shot!;
      }),
  };

  const pictures: Pick2<GuardClient['pictures'], 'list' | 'sendToClient'> = {
    list: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.pictures.filter((p) => p.projectId === projectId);
      }),
    sendToClient: (pictureId) =>
      core.reply(() => {
        const picture = state.pictures.find((p) => p.id === pictureId);
        if (!picture) core.fail('not-found', `There is no picture ${pictureId}.`);
        const p = picture!;
        core.requireNotArchived(p.projectId);
        if (p.label === 'concept') core.fail('concept-not-deliverable', CONCEPT_REASON);
        // Already sent: nothing changes and nothing is written again.
        if (p.sentToClientAt) return p;
        p.sentToClientAt = core.now();
        store.appendHistory({
          projectId: p.projectId,
          kind: 'request',
          summary: `Marked "${p.title}" as sent to the client. Sample data: nothing left the studio.`,
          person: core.person().name,
        });
        store.emit(['pictures', 'history'], p.projectId);
        return p;
      }),
  };

  const render: Pick2<GuardClient['render'], 'jobs' | 'pool' | 'retry' | 'cancel'> = {
    jobs: (projectId) =>
      core.reply(() => {
        core.project(projectId);
        return state.renderJobs.filter((j) => j.projectId === projectId);
      }),
    pool: () => core.reply(() => state.pool),
    retry: (jobId) =>
      core.reply(() => {
        const job = state.renderJobs.find((j) => j.id === jobId);
        if (!job) core.fail('not-found', `There is no render job ${jobId}.`);
        const j = job!;
        core.requireNotArchived(j.projectId);
        if (j.state !== 'failed' && j.state !== 'cancelled') core.fail('invalid-state', 'Only a failed or cancelled job can be retried.');
        j.state = 'queued';
        j.attempts += 1;
        j.failure = null;
        j.progress = 0;
        j.workstationId = null;
        j.etaMinutes = null;
        j.submittedAt = core.now();
        store.emit(['render'], j.projectId);
        return j;
      }),
    cancel: (jobId) =>
      core.reply(() => {
        const job = state.renderJobs.find((j) => j.id === jobId);
        if (!job) core.fail('not-found', `There is no render job ${jobId}.`);
        const j = job!;
        if (j.state !== 'queued' && j.state !== 'rendering') core.fail('invalid-state', 'Only a queued or rendering job can be cancelled.');
        const ws = state.pool.find((w) => w.currentJobId === j.id);
        if (ws) {
          ws.state = 'free';
          ws.currentJobId = null;
          ws.memoryUsedGb = null;
        }
        j.state = 'cancelled';
        j.etaMinutes = null;
        store.emit(['render'], j.projectId);
        return j;
      }),
  };

  const library: Pick2<
    GuardClient['library'],
    'search' | 'samplePictures' | 'searchByPicture' | 'sources' | 'holding' | 'fileIntoLibrary' | 'discard'
  > = {
    search: (query) =>
      core.reply(() => {
        const text = query.text?.trim().toLowerCase();
        return state.library.filter((item) => {
          if (query.kind && item.kind !== query.kind) return false;
          if (query.sourceUnknownOnly && item.licenceNote !== null) return false;
          if (query.sourceClass) {
            const cls = state.connectors.find((c) => c.id === item.sourceId)?.sourceClass ?? null;
            if (cls !== query.sourceClass) return false;
          }
          if (text) {
            const haystack = [item.name, item.category, ...item.tags, item.licenceNote?.source ?? ''].join(' ').toLowerCase();
            if (!haystack.includes(text)) return false;
          }
          return true;
        });
      }),
    samplePictures: () => core.reply(() => state.samplePictures),
    searchByPicture: (samplePictureId) =>
      core.reply(() => {
        const matches = state.pictureMatches[samplePictureId];
        if (!matches) core.fail('not-found', `There is no sample picture ${samplePictureId}.`);
        return matches
          .map((m) => ({ item: state.library.find((i) => i.id === m.itemId), similarity: m.similarity }))
          .filter((m): m is { item: LibraryItem; similarity: number } => Boolean(m.item))
          .sort((a, b) => b.similarity - a.similarity);
      }),
    sources: () =>
      core.reply(() =>
        state.connectors
          .filter((c) => c.sourceClass !== null)
          .map((c) => ({
            id: c.id,
            name: c.name,
            sourceClass: c.sourceClass!,
            state: c.state === 'not-connected' ? ('signed-out' as const) : c.state,
            stateText: c.stateText,
            itemCount: state.library.filter((i) => i.sourceId === c.id).length,
          })),
      ),
    holding: () => core.reply(() => state.holding),
    fileIntoLibrary: (holdingId) =>
      core.reply(() => {
        const item = state.holding.find((h) => h.id === holdingId);
        if (!item) core.fail('not-found', `There is no Holding Folder item ${holdingId}.`);
        const h = item!;
        const passed = h.checks.every((ch) => ch.state === 'passed' || ch.state === 'not-needed');
        if (!passed) core.fail('holding-checks-not-passed', 'Every check must pass first.');
        // Rule HF: nothing reaches the Library without a complete Licence Note.
        const note = h.licenceNote;
        const missing = !note ? ['source', 'licence', 'date'] : (['source', 'licence', 'date'] as const).filter((k) => !note[k]?.trim());
        if (missing.length > 0) {
          core.fail('licence-note-incomplete', `${h.fileName} needs a complete Licence Note first: write its ${missing.join(', ')}.`, {
            missing,
          });
        }
        const result = HOLDING_RESULTS[h.id] ?? {
          name: h.fileName,
          category: h.kind === 'material' ? 'Material' : 'Asset',
          swatch: null,
          tags: [],
          detail: h.fileName,
          licence: note!.licence,
        };
        const libraryItem: LibraryItem = {
          id: store.nextId('other', 'lib'),
          kind: h.kind,
          name: result.name,
          category: result.category,
          tags: result.tags,
          media: null,
          swatch: result.swatch,
          licenceNote: { ...note! },
          sourceId: h.sourceId,
          addedAt: core.now(),
          usedIn: [],
          generated: false,
          detail: result.detail,
        };
        state.library.push(libraryItem);
        state.holding = state.holding.filter((x) => x.id !== holdingId);
        store.emit(['library']);
        return libraryItem;
      }),
    discard: (holdingId) =>
      core.reply(() => {
        if (!state.holding.some((h) => h.id === holdingId)) core.fail('not-found', `There is no Holding Folder item ${holdingId}.`);
        state.holding = state.holding.filter((h) => h.id !== holdingId);
        store.emit(['library']);
      }),
  };

  const hub: Pick2<GuardClient['hub'], 'maxPlugins' | 'extensions' | 'setExtensionEnabled' | 'connectors' | 'signIn' | 'signOut'> = {
    maxPlugins: () => core.reply(() => state.maxPlugins),
    extensions: () => core.reply(() => state.extensions),
    setExtensionEnabled: (id, enabled) =>
      core.reply(() => {
        const extension = state.extensions.find((e) => e.id === id);
        if (!extension) core.fail('not-found', `There is no Extension ${id}.`);
        extension!.enabled = enabled;
        store.emit(['hub']);
        return extension!;
      }),
    connectors: () => core.reply(() => state.connectors),
    signIn: (id) =>
      core.reply(() => {
        const connector = state.connectors.find((c) => c.id === id);
        if (!connector) core.fail('not-found', `There is no Connector ${id}.`);
        if (!connector!.canSignIn) core.fail('sign-in-unavailable', `${connector!.name} has no sign-in.`);
        // A Connector that needs a key signs in only once its key is stored (rule KY).
        const keyId = Object.keys(KEY_CONNECTORS).find((k) => KEY_CONNECTORS[k] === id);
        const key = keyId ? state.keys.find((k) => k.id === keyId) : undefined;
        if (key && !key.present) {
          core.fail('sign-in-unavailable', `${connector!.name} has no key stored. Store its key in Settings first, then sign in.`);
        }
        connector!.state = 'signed-in';
        connector!.stateText = 'Signed in';
        store.emit(['hub', 'library']);
        return connector!;
      }),
    signOut: (id) =>
      core.reply(() => {
        const connector = state.connectors.find((c) => c.id === id);
        if (!connector) core.fail('not-found', `There is no Connector ${id}.`);
        if (!connector!.canSignIn) core.fail('sign-in-unavailable', `${connector!.name} has no sign-in.`);
        connector!.state = 'signed-out';
        connector!.stateText = 'Not signed in';
        store.emit(['hub', 'library']);
        return connector!;
      }),
  };

  return { explorer, tasks, changes, history, rules, shots, pictures, render, library, hub };
}
