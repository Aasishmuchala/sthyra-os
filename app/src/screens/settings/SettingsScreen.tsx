// Settings: keys (stored, replaced, removed; never shown), the monthly cap, the default Project setting,
// the Roles and their models, the studio standards, the theme, the Seats and About.
// The key dialog (`?key=`) and the Role sheet (`?role=`) render beside the Screen, with their own loading and error.

import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ModelId, ProjectSetting, RoleId, Settings, Theme } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { modelLabels, roleLabels, settingLabels, settingSentences, themeLabels } from '../../guard/labels';
import { percentOfCap, spendStatus } from '../../guard/money';
import {
  DataTable,
  Meter,
  Money,
  Screen,
  SectionLabel,
  SegmentedControl,
  Select,
  TextField,
  useToast,
  type DataTableColumn,
} from '../../components';
import { KeysSection } from './KeysSection';
import { KeyDialog } from './KeyDialog';
import { RoleSheet } from './RoleSheet';
import { StandardsSection } from './StandardsSection';
import { AboutSection, SeatsSection } from './SeatSections';
import { SAVED } from './settingsText';
import './SettingsScreen.css';

/** Whole dollars from what was typed, or null when it is not a positive number. */
function parseDollars(text: string): number | null {
  const trimmed = text.trim().replace(/^\$/, '');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const dollars = Math.round(Number(trimmed));
  return dollars > 0 ? dollars : null;
}

const CAP_ERROR = 'Enter a whole number of dollars above 0.';

type RoleRow = Settings['roles'][number];
type CapRow = Settings['projectCaps'][number];

const settingOptions = (['cloud-allowed', 'nda'] as ProjectSetting[]).map((value) => ({ value, label: settingLabels[value] }));
const themeOptions = (['light', 'dark'] as Theme[]).map((value) => ({ value, label: themeLabels[value] }));
const modelOptions = (['fable', 'opus', 'sonnet'] as ModelId[]).map((value) => ({ value, label: modelLabels[value] }));

export function SettingsScreen() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const keyId = params.get('key');
  const roleId = params.get('role');
  const openParam = useCallback(
    (name: 'key' | 'role', value: string | null) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (value === null) out.delete(name);
          else out.set(name, value);
          return out;
        },
        { replace: value === null },
      ),
    [setParams],
  );
  const closeKey = useCallback(() => openParam('key', null), [openParam]);
  const closeRole = useCallback(() => openParam('role', null), [openParam]);
  const query = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const [defaultCapDraft, setDefaultCapDraft] = useState<string | null>(null);
  const [capDrafts, setCapDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const saved = () => toast.show(SAVED, 'ok');
  const setDefaultCap = useGuardAction((g, cents: number) => g.settings.setDefaultCap(cents));
  const setProjectCap = useGuardAction((g, projectId: string, cents: number) => g.settings.setProjectCap(projectId, cents));
  const setDefaultSetting = useGuardAction((g, setting: ProjectSetting) => g.settings.setDefaultSetting(setting));
  const setRoleModel = useGuardAction((g, role: RoleId, model: ModelId) => g.settings.setRoleModel(role, model));
  const setTheme = useGuardAction((g, theme: Theme) => g.settings.setTheme(theme));

  const settings = query.data;

  const setError = (key: string, message: string | null) =>
    setErrors((current) => {
      const next = { ...current };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });

  const commitDefaultCap = async () => {
    if (defaultCapDraft === null || !settings) return;
    const dollars = parseDollars(defaultCapDraft);
    if (dollars === null) {
      setError('default', CAP_ERROR);
      return;
    }
    setError('default', null);
    if (dollars * 100 === settings.defaultCapCents) {
      setDefaultCapDraft(null);
      return;
    }
    if (await setDefaultCap.run(dollars * 100)) {
      setDefaultCapDraft(null);
      saved();
    }
  };

  const commitProjectCap = async (row: CapRow) => {
    const draft = capDrafts[row.projectId];
    if (draft === undefined) return;
    const dollars = parseDollars(draft);
    if (dollars === null) {
      setError(row.projectId, CAP_ERROR);
      return;
    }
    setError(row.projectId, null);
    const clear = () =>
      setCapDrafts((current) => {
        const next = { ...current };
        delete next[row.projectId];
        return next;
      });
    if (dollars * 100 === row.capCents) {
      clear();
      return;
    }
    if (await setProjectCap.run(row.projectId, dollars * 100)) {
      clear();
      saved();
    }
  };

  const capColumns: DataTableColumn<CapRow>[] = [
    { key: 'project', header: 'Project', render: (row) => row.name },
    { key: 'spend', header: 'Spend this month', align: 'right', render: (row) => <Money cents={row.spendCents} /> },
    {
      key: 'cap',
      header: 'Cap',
      width: 140,
      render: (row) => (
        <TextField
          label={`Cap for ${row.name} (USD)`}
          hideLabel
          size="sm"
          prefix="$"
          inputMode="numeric"
          value={capDrafts[row.projectId] ?? String(row.capCents / 100)}
          error={errors[row.projectId]}
          onChange={(value) => setCapDrafts((current) => ({ ...current, [row.projectId]: value }))}
          onBlur={() => void commitProjectCap(row)}
        />
      ),
    },
    {
      key: 'used',
      header: 'Used',
      width: 220,
      render: (row) => {
        const status = spendStatus(row.spendCents, row.capCents);
        const percent = percentOfCap(row.spendCents, row.capCents);
        return (
          <div className="settings-used">
            <div className="settings-used__bar">
              <Meter
                label={`Used of the cap for ${row.name}`}
                value={row.spendCents}
                max={row.capCents}
                markAt={0.8}
                tone={status === 'at-cap' ? 'danger' : status === 'warning' ? 'warning' : 'default'}
                valueText={`${percent}%`}
              />
              <span className="num">{percent}%</span>
            </div>
            {status === 'warning' && <span className="tone-warning">Warning: 80% reached</span>}
            {status === 'at-cap' && <span className="tone-danger">Cap reached</span>}
          </div>
        );
      },
    },
  ];

  const roleColumns: DataTableColumn<RoleRow>[] = [
    {
      key: 'role',
      header: 'Role',
      render: (r) => (
        <span className="settings-role">
          <button type="button" className="settings-role__open" onClick={() => openParam('role', r.role)}>
            {roleLabels[r.role]}
          </button>
          <span className="settings-role__does">{r.does}</span>
        </span>
      ),
    },
    { key: 'ceiling', header: 'Ceiling', width: 190, render: (r) => r.ceiling },
    { key: 'arrives', header: 'Arrives', width: 90, render: (r) => `Stage ${r.arrivesAtStage}` },
    {
      key: 'model',
      header: 'Model',
      width: 150,
      render: (r) => (
        <Select
          label={`Model for ${roleLabels[r.role]}`}
          hideLabel
          size="sm"
          options={modelOptions}
          value={r.model}
          onChange={async (value) => {
            if (await setRoleModel.run(r.role, value as ModelId)) saved();
          }}
        />
      ),
    },
  ];

  return (
    <>
      <Screen id="settings" state={settings ? 'ready' : query.state} title="Settings" width="reading" error={query.error}>
        {settings && (
          <div className="settings">
            <KeysSection keys={settings.keys} onStore={(id) => openParam('key', id)} />

            <section className="settings__section">
              <SectionLabel>Monthly cap</SectionLabel>
              <div className="settings__default-cap">
                <TextField
                  label="Default cap for new Projects (USD)"
                  prefix="$"
                  inputMode="numeric"
                  value={defaultCapDraft ?? String(settings.defaultCapCents / 100)}
                  error={errors.default}
                  onChange={setDefaultCapDraft}
                  onBlur={() => void commitDefaultCap()}
                />
              </div>
              <p className="settings__sentence">A warning appears at 80% of a Project&apos;s cap. A paid step that would pass the cap is refused.</p>
              <DataTable caption="Project caps" columns={capColumns} rows={settings.projectCaps} rowKey={(row) => row.projectId} />
            </section>

            <section className="settings__section">
              <SectionLabel>New Projects start as</SectionLabel>
              <SegmentedControl
                label="Default setting"
                options={settingOptions}
                value={settings.defaultSetting}
                onChange={async (value) => {
                  if (await setDefaultSetting.run(value)) saved();
                }}
              />
              <p className="settings__sentence">{settingSentences[settings.defaultSetting]}</p>
            </section>

            <section className="settings__section">
              <SectionLabel>Roles</SectionLabel>
              <p className="settings__sentence">Each Role has its own instructions, what it may call, and a ceiling on the level of action it may take. Open a Role to read them.</p>
              <DataTable
                caption="Roles"
                columns={roleColumns}
                rows={settings.roles}
                rowKey={(r) => r.role}
                onRowClick={(r) => openParam('role', r.role)}
                selectedKey={roleId}
              />
            </section>

            <StandardsSection />

            <section className="settings__section">
              <SectionLabel>Theme</SectionLabel>
              <SegmentedControl
                label="Theme"
                options={themeOptions}
                value={settings.theme}
                onChange={async (value) => {
                  if (await setTheme.run(value)) saved();
                }}
              />
            </section>

            <SeatsSection seats={settings.seats} />

            <AboutSection />
          </div>
        )}
      </Screen>
      {keyId && <KeyDialog key={keyId} keyId={keyId} onClose={closeKey} />}
      {roleId && <RoleSheet key={roleId} roleId={roleId} onClose={closeRole} />}
    </>
  );
}
