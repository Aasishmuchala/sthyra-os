// Settings: theme, defaults, caps, Role models, keys (rule KY) and studio standards (rule ST).
// A key goes one way: the entered text is checked and dropped. It is kept nowhere, so no read can return it.

import type { GuardClient } from '../../client';
import type { Settings, Standard } from '../../types';
import { KEY_CONNECTORS } from '../data/settings';
import type { Core } from '../kernel';

export type CoreSettingsMethods = Omit<GuardClient['settings'], 'about'>;

export function createSettings(core: Core): CoreSettingsMethods {
  const { state, store } = core;

  function view(): Settings {
    return {
      keys: state.keys,
      defaultSetting: state.defaultSetting,
      defaultCapCents: state.defaultCapCents,
      warnAtPercent: 80,
      roles: state.roles,
      theme: state.theme,
      seats: state.seats,
      projectCaps: [...state.projects]
        .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt))
        .map((p) => ({ projectId: p.id, name: p.name, capCents: p.capCents, spendCents: p.spendCents })),
    };
  }

  const keyOrThrow = (keyId: string) => {
    const key = state.keys.find((k) => k.id === keyId);
    if (!key) core.fail('not-found', `There is no key ${keyId}.`);
    return key!;
  };

  const standardOrThrow = (id: string): Standard => {
    const standard = state.standards.find((s) => s.id === id);
    if (!standard) core.fail('not-found', `There is no studio standard ${id}.`);
    return standard!;
  };

  return {
    get: () => core.reply(view),
    setTheme: (theme) =>
      core.reply(() => {
        state.theme = theme;
        store.emit(['settings']);
        return view();
      }),
    setDefaultSetting: (setting) =>
      core.reply(() => {
        state.defaultSetting = setting;
        state.defaultsConfirmations += 1;
        store.emit(['settings', 'setup']);
        return view();
      }),
    setDefaultCap: (cents) =>
      core.reply(() => {
        if (!Number.isFinite(cents) || cents <= 0) core.fail('invalid-input', 'The cap must be more than $0.');
        state.defaultCapCents = Math.round(cents);
        state.defaultsConfirmations += 1;
        store.emit(['settings', 'setup']);
        return view();
      }),
    setProjectCap: (projectId, cents) =>
      core.reply(() => {
        const project = core.project(projectId);
        if (!Number.isFinite(cents) || cents <= 0) core.fail('invalid-input', 'The cap must be more than $0.');
        project.capCents = Math.round(cents);
        store.emit(['settings', 'projects'], projectId);
        return view();
      }),
    setRoleModel: (role, model) =>
      core.reply(() => {
        const setting = state.roles.find((r) => r.role === role);
        if (!setting) core.fail('not-found', `There is no Role ${role}.`);
        setting!.model = model;
        store.emit(['settings']);
        return view();
      }),

    storeKey: (keyId, entered) =>
      core.reply(() => {
        const key = keyOrThrow(keyId);
        if (typeof entered !== 'string' || entered.trim() === '') core.fail('invalid-input', 'Type the key.');
        // The sample keeps no copy of the entered text: only that a key is present.
        key.present = true;
        // A Connector that was signed out for want of this key is signed in again (removing it signs it out).
        const connectorId = KEY_CONNECTORS[keyId];
        const connector = connectorId ? state.connectors.find((c) => c.id === connectorId) : undefined;
        if (connector && connector.state === 'signed-out') {
          connector.state = 'signed-in';
          connector.stateText = 'Signed in';
        } else if (connector && connector.stateText.includes('key was removed')) {
          // The key is back: the Connector no longer says it was removed.
          connector.stateText = connector.state === 'signed-in' ? 'Signed in' : 'Not signed in';
        }
        store.emit(['settings', 'hub', 'library', 'setup']);
        return view();
      }),
    removeKey: (keyId) =>
      core.reply(() => {
        const key = keyOrThrow(keyId);
        key.present = false;
        const connectorId = KEY_CONNECTORS[keyId];
        const connector = connectorId ? state.connectors.find((c) => c.id === connectorId) : undefined;
        if (connector) {
          connector.state = 'signed-out';
          connector.stateText = 'Not signed in. Its key was removed';
        }
        store.emit(['settings', 'hub', 'library', 'setup']);
        return view();
      }),

    standards: () => core.reply(() => state.standards),
    addStandard: (text, group) =>
      core.reply(() => {
        const clean = text.trim();
        if (!clean) core.fail('invalid-input', 'A studio standard needs some text.');
        if (!['naming', 'layers', 'units', 'gamma', 'locations'].includes(group)) {
          core.fail('invalid-input', `${group} is not a group of studio standards.`);
        }
        const standard: Standard = { id: store.nextId('other', 'std'), text: clean, group, enabled: true };
        state.standards.push(standard);
        store.emit(['settings', 'scene']);
        return standard;
      }),
    setStandardEnabled: (id, enabled) =>
      core.reply(() => {
        const standard = standardOrThrow(id);
        standard.enabled = enabled;
        store.emit(['settings', 'scene']);
        return standard;
      }),
    removeStandard: (id) =>
      core.reply(() => {
        standardOrThrow(id);
        state.standards = state.standards.filter((s) => s.id !== id);
        store.emit(['settings', 'scene']);
      }),
  };
}
