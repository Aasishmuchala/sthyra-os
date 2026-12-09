// Settings: where keys are stored (never the keys), the monthly cap, the default Project setting,
// the model per Role, the theme and the Seats.

import { useState } from 'react';
import type { ModelId, ProjectSetting, RoleId, Seat, Settings, Theme } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { modelLabels, roleLabels, settingLabels, settingSentences, themeLabels } from '../../guard/labels';
import { percentOfCap, spendStatus } from '../../guard/money';
import {
  DataTable,
  Meter,
  Money,
  RoleTag,
  Screen,
  SectionLabel,
  SegmentedControl,
  Select,
  Tag,
  TextField,
  When,
  useToast,
  type DataTableColumn,
} from '../../components';
import './SettingsScreen.css';

const SAVED = 'Saved. This is sample data.';

/** Whole dollars from what was typed, or null when it is not a positive number. */
function parseDollars(text: string): number | null {
  const trimmed = text.trim().replace(/^\$/, '');
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const dollars = Math.round(Number(trimmed));
  return dollars > 0 ? dollars : null;
}

const CAP_ERROR = 'Enter a whole number of dollars above 0.';

type KeyRow = Settings['keys'][number];
type RoleRow = Settings['roles'][number];
type CapRow = Settings['projectCaps'][number];

const settingOptions = (['cloud-allowed', 'nda'] as ProjectSetting[]).map((value) => ({ value, label: settingLabels[value] }));
const themeOptions = (['light', 'dark'] as Theme[]).map((value) => ({ value, label: themeLabels[value] }));
const modelOptions = (['fable', 'opus', 'sonnet'] as ModelId[]).map((value) => ({ value, label: modelLabels[value] }));

export function SettingsScreen() {
  const toast = useToast();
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

  const keyColumns: DataTableColumn<KeyRow>[] = [
    { key: 'name', header: 'Name', render: (k) => k.name },
    {
      key: 'stored',
      header: 'Stored',
      render: (k) => (k.present ? 'Stored in Windows credential store' : <span className="tone-muted">Not set</span>),
    },
    { key: 'used', header: 'Last used', render: (k) => (k.lastUsedAt ? <When iso={k.lastUsedAt} /> : <span className="tone-muted">–</span>) },
  ];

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
    { key: 'role', header: 'Role', render: (r) => <RoleTag role={r.role} /> },
    { key: 'ceiling', header: 'Ceiling', render: (r) => r.ceiling },
    { key: 'arrives', header: 'Arrives', render: (r) => `Stage ${r.arrivesAtStage}` },
    {
      key: 'model',
      header: 'Model',
      width: 190,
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

  const seatColumns: DataTableColumn<Seat>[] = [
    {
      key: 'person',
      header: 'Person',
      render: (s) => (
        <span className="settings-seat">
          {s.person.name}
          {s.current && <Tag tone="accent">This Seat</Tag>}
        </span>
      ),
    },
    { key: 'workstation', header: 'Workstation', render: (s) => s.workstation },
    { key: 'active', header: 'Last active', render: (s) => <When iso={s.lastActiveAt} /> },
  ];

  return (
    <Screen id="settings" state={query.state} title="Settings" width="reading" error={query.error}>
      {settings && (
        <div className="settings">
          <section className="settings__section">
            <SectionLabel>Keys</SectionLabel>
            <p className="settings__sentence">Keys are stored in the Windows credential store and used only inside the Guard. Sthyra OS never shows a key.</p>
            <DataTable caption="Keys" columns={keyColumns} rows={settings.keys} rowKey={(k) => k.id} />
          </section>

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
            <SectionLabel>Model per Role</SectionLabel>
            <DataTable caption="Roles" columns={roleColumns} rows={settings.roles} rowKey={(r) => r.role} />
          </section>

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

          <section className="settings__section">
            <SectionLabel>Seats</SectionLabel>
            <p className="settings__sentence">One person on one workstation.</p>
            <DataTable caption="Seats" columns={seatColumns} rows={settings.seats} rowKey={(s) => s.id} />
          </section>
        </div>
      )}
    </Screen>
  );
}
