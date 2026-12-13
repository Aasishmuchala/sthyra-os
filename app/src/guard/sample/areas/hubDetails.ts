// Hub details (T12), on member `hub`: an Extension's sheet, a Connector's sheet and the SDK document.
// The detail is built from live state each time it is asked: versions found, which Roles may call a command,
// Changes waiting on the Extension, whether a key is present and this month's spend. Only settings are kept here.

import type { HubDetailsMethods } from '../../client';
import type { ConnectorDetail, Extension, ExtensionDetail, ExtensionRun, ExtensionSetting, RoleId, SdkDocument } from '../../types';
import { clone } from '../store';
import type { Kernel } from '../kernel';
import { KEY_CONNECTORS } from '../data/settings';
import { CONNECTOR_EXTRAS, EXTENSION_EXTRAS, SDK_SECTIONS, UNDONE_RUN, type NeedSpec } from '../data/hubDetails';

interface HubDetailsArea {
  /** Each Extension's settings as they are now. */
  settings: Record<string, ExtensionSetting[]>;
}

/** Compares two dotted versions number by number. */
function atLeast(found: string, wanted: string): boolean {
  // The version is the last word: "3ds Max 2026.3" is 2026.3.
  const number = found.trim().split(/\s+/).pop() ?? '0';
  const a = number.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const b = wanted.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

export function createHubDetails(k: Kernel): HubDetailsMethods {
  const area = () =>
    k.area<HubDetailsArea>('hubDetails', () => ({
      settings: Object.fromEntries(Object.entries(EXTENSION_EXTRAS).map(([id, extra]) => [id, clone(extra.settings)])),
    }));

  const extensionOf = (extensionId: string): Extension => {
    const found = k.state.extensions.find((e) => e.id === extensionId);
    if (!found) k.fail('not-found', `There is no Extension ${extensionId}.`);
    return found!;
  };

  const need = (spec: NeedSpec) => {
    let found: string | null = null;
    if (spec.from === 'max') {
      found = k.state.maxRunning ? (k.state.maxWindows[0]?.maxVersion ?? null) : null;
    } else {
      const maxPlugin = k.state.maxPlugins.find((p) => p.id === spec.from);
      found = maxPlugin?.detected ? maxPlugin.version : null;
    }
    return { name: spec.name, wants: spec.wants, found, met: found !== null && atLeast(found, spec.minVersion) };
  };

  /** The Roles whose list names one of the Extension's commands; the seeded ones when none does. */
  const rolesFor = (extension: Extension): RoleId[] => {
    const prefix = `${extension.id}.`;
    const fromRoles = k.state.roles.filter((r) => r.calls.some((c) => c.action.startsWith(prefix))).map((r) => r.role);
    const seeded = EXTENSION_EXTRAS[extension.id]?.roles ?? [];
    return [...new Set([...fromRoles, ...seeded])];
  };

  /** The run the after-check undid, from the Change it made. */
  const undoneRun = (extension: Extension): ExtensionRun[] => {
    if (extension.id !== UNDONE_RUN.extensionId) return [];
    const change = k.state.changes.find((c) => c.id === UNDONE_RUN.changeId);
    if (!change) return [];
    return [
      {
        id: UNDONE_RUN.id,
        at: change.decidedAt ?? change.createdAt,
        commandName: UNDONE_RUN.commandName,
        projectName: UNDONE_RUN.projectName,
        outcome: 'failed',
        durationSec: UNDONE_RUN.durationSec,
        message: UNDONE_RUN.message,
      },
    ];
  };

  // The Hub's list reads recent runs from the Extension itself, so the undone run is put there too.
  for (const extension of k.state.extensions) {
    for (const run of undoneRun(extension)) if (!extension.recentRuns.some((r) => r.id === run.id)) extension.recentRuns.push(run);
  }

  const detail = (extension: Extension): ExtensionDetail => {
    const extra = EXTENSION_EXTRAS[extension.id];
    const undone = undoneRun(extension).filter((run) => !extension.recentRuns.some((r) => r.id === run.id));
    const runs = [...extension.recentRuns, ...undone].sort((a, b) => b.at.localeCompare(a.at));
    const runDetail: ExtensionDetail['runDetail'] = {};
    for (const run of runs) {
      const command = extension.commands.find((c) => c.id === run.commandName);
      if (run.id === UNDONE_RUN.id) {
        runDetail[run.id] = { error: run.message, afterCheck: 'changed-more-than-declared', changeId: UNDONE_RUN.changeId, undone: true };
        continue;
      }
      const isChange = command?.level === 'change';
      runDetail[run.id] = {
        error: run.outcome === 'failed' ? run.message : null,
        afterCheck: isChange && run.outcome === 'succeeded' ? 'matches' : null,
        changeId: null,
        undone: run.outcome === 'failed' && /undone/i.test(run.message ?? ''),
      };
    }
    const commandDetail: ExtensionDetail['commandDetail'] = {};
    for (const command of extension.commands) {
      commandDetail[command.id] = extra?.commandDetail[command.id] ?? { inputs: [], returns: 'Rows a person can read.', longRunning: false };
    }
    const prefix = `${extension.id}.`;
    return {
      ...extension,
      recentRuns: runs,
      documentation: extra?.documentation ?? [{ heading: 'What it does', body: extension.summary }],
      settings: area().settings[extension.id] ?? [],
      needsDetail: (extra?.needs ?? []).map(need),
      roles: rolesFor(extension),
      keyKeptIn: extra?.keyKeptIn ?? 'Needs no key.',
      waitingChanges: k.state.changes
        .filter((c) => c.requestKind === 'extension-command' && c.action.startsWith(prefix) && c.state === 'awaiting-approval')
        .map((c) => ({ id: c.id, title: c.title })),
      runDetail,
      commandDetail,
    };
  };

  const connectorDetail = (connectorId: string): ConnectorDetail => {
    const connector = k.state.connectors.find((c) => c.id === connectorId);
    if (!connector) k.fail('not-found', `There is no Connector ${connectorId}.`);
    const keyId = Object.entries(KEY_CONNECTORS).find(([, id]) => id === connectorId)?.[0] ?? null;
    const key = keyId ? k.state.keys.find((x) => x.id === keyId) : undefined;
    const spendLines = k.state.projects
      .map((p) => ({ label: p.name, cents: (k.state.spendLines[p.id] ?? []).filter((l) => l.label === connector!.name).reduce((s, l) => s + l.cents, 0) }))
      .filter((l) => l.cents > 0);
    return {
      ...connector!,
      keyId,
      keyPresent: key?.present ?? false,
      spendLines,
      lastUsedAt: key?.lastUsedAt ?? null,
      writtenAnswer: CONNECTOR_EXTRAS[connectorId]?.writtenAnswer ?? null,
    };
  };

  return {
    extension: (extensionId) => k.reply(() => detail(extensionOf(extensionId))),

    setExtensionSetting: (extensionId, settingId, value) =>
      k.reply(() => {
        const extension = extensionOf(extensionId);
        const setting = (area().settings[extensionId] ?? []).find((s) => s.id === settingId);
        if (!setting) k.fail('not-found', `${extension.name} has no setting ${settingId}.`);
        if (setting!.kind === 'switch' && typeof value !== 'boolean') k.fail('invalid-input', `${setting!.label} is on or off.`);
        if (setting!.kind !== 'switch' && typeof value !== 'string') k.fail('invalid-input', `${setting!.label} needs a value.`);
        if (setting!.kind === 'choice' && !(setting!.options ?? []).includes(value as string)) {
          k.fail('invalid-input', `${setting!.label} is one of ${(setting!.options ?? []).join(', ')}.`);
        }
        if (setting!.kind === 'text' && (value as string).trim() === '') k.fail('invalid-input', `${setting!.label} cannot be empty.`);
        setting!.value = typeof value === 'string' ? value.trim() : value;
        k.store.emit(['hub']);
        return detail(extension);
      }),

    connector: (connectorId) => k.reply(() => connectorDetail(connectorId)),

    sdk: () => k.reply((): SdkDocument => ({ sections: SDK_SECTIONS })),
  };
}
