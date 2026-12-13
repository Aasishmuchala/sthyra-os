// #/kit: every shared component in its states, so both themes can be checked on one page.

import { useState, type ReactNode } from 'react';
import { Check, Download, Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import type { ChangeState, Level, OutputLabel, RoleId, SourceClass, Theme } from '../../guard/types';
import { GuardError } from '../../guard/types';
import { useGuardAction, useGuardQuery, type GuardQuery } from '../../guard/react';
import { roleOrder } from '../../guard/labels';
import {
  Button,
  Card,
  ChangeStateTag,
  CompareFrame,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  IconButton,
  KeyValue,
  LevelTag,
  Meter,
  Money,
  Notice,
  OutputLabelTag,
  Panel,
  Picture,
  ProgressBar,
  QueryBoundary,
  RoleTag,
  SampleTag,
  Screen,
  SearchField,
  SectionLabel,
  SegmentedControl,
  Select,
  SettingTag,
  Sheet,
  Skeleton,
  SourceClassTag,
  StatusDot,
  Steps,
  Switch,
  Tag,
  TextArea,
  TextField,
  When,
  useToast,
} from '../../components';
import './KitScreen.css';

const COLOURS = [
  'paper',
  'surface',
  'surface-sunken',
  'ink',
  'ink-2',
  'ink-3',
  'hairline',
  'hairline-strong',
  'accent',
  'accent-wash',
  'ok',
  'warning',
  'danger',
];

const KIT_STEPS = [
  { id: 'choose', label: 'Choose' },
  { id: 'check', label: 'Check' },
  { id: 'file', label: 'File' },
];

const LOADING_QUERY: GuardQuery<string> = { data: undefined, state: 'loading', error: null, reload: () => undefined };
const READY_QUERY: GuardQuery<string> = { data: 'Loaded: the children get the data.', state: 'ready', error: null, reload: () => undefined };

const LEVELS: Level[] = ['look', 'add', 'change'];
const OUTPUTS: OutputLabel[] = ['scene-edit', 'finish', 'concept'];
const SOURCES: SourceClass[] = ['open', 'account', 'by-hand'];
const STATES: ChangeState[] = ['awaiting-approval', 'applying', 'awaiting-verdict', 'kept', 'reversed', 'rejected'];

interface Row {
  id: string;
  name: string;
  role: RoleId;
  state: 'ok' | 'busy' | 'danger';
  cents: number;
}

const ROWS: Row[] = [
  { id: 'r1', name: 'Facade_Cladding_West_T1', role: 'material', state: 'ok', cents: 35 },
  { id: 'r2', name: 'Canopy_Fascia_03', role: 'lighting', state: 'busy', cents: 0 },
  { id: 'r3', name: 'Podium_Wall_East', role: 'modelling', state: 'danger', cents: 1900 },
];

function Example({ caption, children, wide = false }: { caption: string; children: ReactNode; wide?: boolean }) {
  return (
    <figure className={['kit-example', wide ? 'kit-example--wide' : ''].filter(Boolean).join(' ')}>
      <div className="kit-example__stage">{children}</div>
      <figcaption className="kit-example__caption">{caption}</figcaption>
    </figure>
  );
}

function KitSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kit-section">
      <SectionLabel>{title}</SectionLabel>
      <div className="kit-section__grid">{children}</div>
    </section>
  );
}

export function KitScreen() {
  const toast = useToast();
  const settings = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const setTheme = useGuardAction((g, theme: Theme) => g.settings.setTheme(theme));
  const theme = settings.data?.theme ?? 'light';

  const [text, setText] = useState('Trifecta Veranza');
  const [notes, setNotes] = useState('');
  const [cap, setCap] = useState('100');
  const [model, setModel] = useState('opus');
  const [search, setSearch] = useState('travertine');
  const [segment, setSegment] = useState('all');
  const [checked, setChecked] = useState(true);
  const [unchecked, setUnchecked] = useState(false);
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [selected, setSelected] = useState<string | null>('r1');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'right' | 'center' | 'locked' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pressed, setPressed] = useState(false);
  const now = new Date();
  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60000).toISOString();

  return (
    <Screen
      id="kit"
      state={settings.state === 'error' ? 'error' : 'ready'}
      error={settings.error}
      title="Component kit"
      description="Every shared component in its states. Switch the theme to check both. Not part of the studio's screens."
      actions={
        <SegmentedControl<Theme>
          label="Theme"
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={theme}
          onChange={(value) => void setTheme.run(value)}
        />
      }
    >
      <div className="kit">
        <KitSection title="Type and colour">
          <Example caption="Display, heading, title, body, small, label" wide>
            <div className="kit-type">
              <span className="kit-type__display">Trifecta Veranza</span>
              <span className="kit-type__heading">Before and after</span>
              <span className="kit-type__title">Assign Travertine_Veranza_01 to 3 objects</span>
              <span className="kit-type__body">
                Only a person can approve a Change. The AI asked for this; it cannot approve it.
              </span>
              <span className="kit-type__small">Veranza_Tower_A_v14.max · 12 min ago</span>
              <span className="label">Standing Approvals</span>
            </div>
          </Example>
          <Example caption="Tokens" wide>
            <div className="kit-swatches">
              {COLOURS.map((name) => (
                <div key={name} className="kit-swatch">
                  <span className="kit-swatch__chip" style={{ background: `var(--${name})` }} />
                  <span className="kit-swatch__name">--{name}</span>
                </div>
              ))}
            </div>
          </Example>
        </KitSection>

        <KitSection title="Buttons">
          <Example caption="Primary, secondary, ghost, danger">
            <div className="kit-row">
              <Button variant="primary">Approve</Button>
              <Button>Reject</Button>
              <Button variant="ghost">Revoke</Button>
              <Button variant="danger" icon={Trash2}>
                Discard
              </Button>
            </div>
          </Example>
          <Example caption="Small, with icons">
            <div className="kit-row">
              <Button variant="primary" size="sm" icon={Check}>
                Confirm
              </Button>
              <Button size="sm" icon={Plus}>
                Add a Standing Rule
              </Button>
              <Button variant="ghost" size="sm" icon={RotateCcw}>
                Reverse
              </Button>
            </div>
          </Example>
          <Example caption="Pending">
            <div className="kit-row">
              <Button variant="primary" pending>
                Run for $0.60
              </Button>
              <Button pending size="sm">
                Scan
              </Button>
            </div>
          </Example>
          <Example caption="Disabled, and disabled with its reason">
            <div className="kit-column">
              <Button disabled>Send</Button>
              <Button variant="primary" size="sm" icon={Send} disabledReason="A Concept can never be delivered to a client.">
                Send to client
              </Button>
            </div>
          </Example>
          <Example caption="Icon buttons: md, sm, pressed, disabled">
            <div className="kit-row">
              <IconButton label="Edit" icon={Pencil} />
              <IconButton label="Download" icon={Download} size="sm" />
              <IconButton label="Pin" icon={Check} pressed={pressed} onClick={() => setPressed((p) => !p)} />
              <IconButton label="Delete" icon={Trash2} disabled />
            </div>
          </Example>
        </KitSection>

        <KitSection title="Tags and status">
          <Example caption="Tag tones">
            <div className="kit-row">
              <Tag>Neutral</Tag>
              <Tag tone="accent">This Seat</Tag>
              <Tag tone="ok">Stored</Tag>
              <Tag tone="warning">source unknown</Tag>
              <Tag tone="danger">Failed</Tag>
              <SampleTag />
            </div>
          </Example>
          <Example caption="Setting, level, output label, Source class">
            <div className="kit-row">
              <SettingTag setting="cloud-allowed" />
              <SettingTag setting="nda" />
              {LEVELS.map((level) => (
                <LevelTag key={level} level={level} />
              ))}
              {OUTPUTS.map((label) => (
                <OutputLabelTag key={label} label={label} />
              ))}
              {SOURCES.map((sourceClass) => (
                <SourceClassTag key={sourceClass} sourceClass={sourceClass} />
              ))}
            </div>
          </Example>
          <Example caption="Roles">
            <div className="kit-row">
              {roleOrder.map((role) => (
                <RoleTag key={role} role={role} />
              ))}
            </div>
          </Example>
          <Example caption="Change states">
            <div className="kit-row">
              {STATES.map((state) => (
                <ChangeStateTag key={state} state={state} />
              ))}
            </div>
          </Example>
          <Example caption="Status dots">
            <div className="kit-column">
              <StatusDot tone="ok" label="Connected" />
              <StatusDot tone="busy" label="Rendering camera C02. Requests wait until Max is free." />
              <StatusDot tone="warning" label="A dialog is waiting in Max" />
              <StatusDot tone="danger" label="Failed" />
              <StatusDot tone="neutral" label="Not connected" />
              <StatusDot tone="accent" label="Sent to client" />
            </div>
          </Example>
        </KitSection>

        <KitSection title="Pictures">
          <Example caption="Loaded render, 16/9">
            <div className="kit-picture">
              <Picture media={{ src: 'sample-media/r01.jpg', alt: 'Two towers by the water, day' }} />
            </div>
          </Example>
          <Example caption="Concept with its watermark, 3/2">
            <div className="kit-picture">
              <Picture media={{ src: 'sample-media/r06.jpg', alt: 'The towers as a pencil sketch' }} ratio="3/2" watermark="Concept" />
            </div>
          </Example>
          <Example caption="No media: the placeholder">
            <div className="kit-picture">
              <Picture media={null} placeholderLabel="No render yet" />
            </div>
          </Example>
          <Example caption="A missing file falls back to the placeholder">
            <div className="kit-picture">
              <Picture media={{ src: 'sample-media/not-there.jpg', alt: 'A render that is not on this workstation' }} />
            </div>
          </Example>
          <Example caption="Material swatch, 1/1">
            <div className="kit-picture kit-picture--square">
              <Picture media={null} swatch="#B89A74" ratio="1/1" placeholderLabel="Oak slat, natural" />
            </div>
          </Example>
        </KitSection>

        <KitSection title="Containers">
          <Example caption="Card, plain and interactive">
            <div className="kit-column">
              <Card>
                <p className="kit-card-title">Trifecta Veranza</p>
                <p className="tone-muted">Veranza_Tower_A_v14.max</p>
              </Card>
              <Card interactive tabIndex={0}>
                <p className="kit-card-title">Hover me</p>
                <p className="tone-muted">An interactive card darkens its hairline.</p>
              </Card>
            </div>
          </Example>
          <Example caption="Panels: plain and collapsible">
            <Card>
              <div className="kit-column">
                <Panel title="Standing Approvals" count={1} actions={<IconButton size="sm" label="Add" icon={Plus} />}>
                  <p className="tone-muted">Material assigned on West facade cladding, until this session ends.</p>
                </Panel>
                <Panel title="References" count={6} collapsible open={panelOpen} onToggle={setPanelOpen}>
                  <p className="tone-muted">Six files, linked from the Project folder.</p>
                </Panel>
              </div>
            </Card>
          </Example>
          <Example caption="Key and value">
            <KeyValue
              rows={[
                { label: 'Path', value: 'P:\\Projects\\2026\\Trifecta Veranza\\Scenes' },
                { label: 'Spend', value: <Money cents={3840} /> },
                { label: 'Modified', value: <When iso={minutesAgo(12)} /> },
              ]}
            />
          </Example>
        </KitSection>

        <KitSection title="Fields">
          <Example caption="Text field: plain, hint, error, prefix, disabled">
            <div className="kit-column">
              <TextField label="Name" value={text} onChange={setText} />
              <TextField label="Folder" value="" onChange={() => undefined} hint="Sthyra OS links this folder. It never copies or moves files." />
              <TextField label="Name" value="" onChange={() => undefined} error="A Project needs a name." />
              <TextField label="Monthly cap (USD)" value={cap} onChange={setCap} prefix="$" inputMode="decimal" />
              <TextField label="Workstation" value="WS-01" onChange={() => undefined} disabled />
            </div>
          </Example>
          <Example caption="Text area, select, small controls">
            <div className="kit-column">
              <TextArea label="Note" value={notes} onChange={setNotes} placeholder="Why it was rejected (optional)" />
              <Select
                label="Model"
                value={model}
                onChange={setModel}
                options={[
                  { value: 'fable', label: 'Claude Fable' },
                  { value: 'opus', label: 'Claude Opus' },
                  { value: 'sonnet', label: 'Claude Sonnet' },
                ]}
              />
              <div className="kit-row">
                <TextField label="Cap" hideLabel size="sm" value={cap} onChange={setCap} prefix="$" />
                <Select label="Status" hideLabel size="sm" value="sent" onChange={() => undefined} options={[{ value: 'sent', label: 'Sent' }]} />
              </div>
            </div>
          </Example>
          <Example caption="Search and segmented control">
            <div className="kit-column">
              <SearchField label="Search the Library" value={search} onChange={setSearch} />
              <SegmentedControl
                label="Show"
                showLabel
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'changes', label: 'Changes' },
                  { value: 'decisions', label: 'Decisions' },
                  { value: 'spend', label: 'Spend' },
                ]}
                value={segment}
                onChange={setSegment}
              />
              <SegmentedControl
                label="Kind"
                size="sm"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'material', label: 'Materials' },
                ]}
                value="all"
                onChange={() => undefined}
                disabled
              />
            </div>
          </Example>
          <Example caption="Checkboxes and switches">
            <div className="kit-column">
              <Checkbox
                label="Give a Standing Approval for this session"
                description="Material assigned on West facade cladding (3 objects), until this session ends"
                checked={checked}
                onChange={setChecked}
              />
              <Checkbox label="Source unknown only" checked={unchecked} onChange={setUnchecked} />
              <Checkbox
                label="Give a Standing Approval for this session"
                checked={false}
                onChange={() => undefined}
                disabledReason="Removing objects is approved one at a time."
              />
              <Switch label="MatForge on" checked={on} onChange={setOn} />
              <Switch label="MaxRescue on" checked={off} onChange={setOff} description="Off: its commands are not offered to the Roles." />
              <Switch label="MaxDirector on" checked={false} onChange={() => undefined} pending />
            </div>
          </Example>
        </KitSection>

        <KitSection title="Measures">
          <Example caption="Meter with the 80% tick: ok, warning, at the cap">
            <div className="kit-column">
              <Meter value={3840} max={10000} markAt={0.8} label="Trifecta Veranza spend" />
              <Meter value={8215} max={10000} markAt={0.8} tone="warning" label="Alder Court spend" />
              <Meter value={10000} max={10000} markAt={0.8} tone="danger" label="Cap reached" />
            </div>
          </Example>
          <Example caption="Progress: determinate, indeterminate, failed">
            <div className="kit-column">
              <ProgressBar value={0.64} label="Rendering C03" showValue />
              <ProgressBar value={null} label="Indexing references" />
              <ProgressBar value={0.37} tone="danger" label="Failed at 37%" showValue />
            </div>
          </Example>
          <Example caption="Loading">
            <div className="kit-column">
              <Skeleton lines={3} />
              <Skeleton height={56} />
            </div>
          </Example>
        </KitSection>

        <KitSection title="Messages">
          <Example caption="Notice: info, warning, danger" wide>
            <div className="kit-column">
              <Notice tone="info">Render manager: not connected. This queue is sample data.</Notice>
              <Notice tone="warning" title="Preservation">
                The mist softened the top six floors of tower B.
              </Notice>
              <Notice tone="danger" title="Refused by the Guard">
                Podium_Wall_East is in the Locked Set. A locked object cannot be reshaped, moved or removed until a person unlocks it in Rules.
              </Notice>
            </div>
          </Example>
          <Example caption="Empty states">
            <Card padding="none">
              <EmptyState title="Nothing in History matches." text="Try fewer words, or show every kind." size="sm" />
            </Card>
          </Example>
          <Example caption="Sheets, confirmation and toasts">
            <div className="kit-column">
              <Button onClick={() => setSheet('right')}>Open a side sheet</Button>
              <Button onClick={() => setSheet('center')}>Open a centred sheet</Button>
              <Button onClick={() => setSheet('locked')}>Open a sheet that cannot be dismissed</Button>
              <Button onClick={() => setConfirm(true)}>Open a confirmation</Button>
              <div className="kit-row">
                <Button size="sm" onClick={() => toast.show('Saved. This is sample data.')}>
                  Info toast
                </Button>
                <Button size="sm" onClick={() => toast.show('Kept. Written to History.', 'ok')}>
                  Done toast
                </Button>
                <Button size="sm" onClick={() => toast.show('That Change is not in this Project.', 'danger')}>
                  Problem toast
                </Button>
              </div>
            </div>
          </Example>
        </KitSection>

        <KitSection title="Table">
          <Example caption="Clickable rows, a selected row, an expanded row, a muted row" wide>
            <DataTable<Row>
              caption="Kit table"
              columns={[
                { key: 'name', header: 'Object', render: (row) => row.name },
                { key: 'role', header: 'Role', render: (row) => <RoleTag role={row.role} /> },
                {
                  key: 'state',
                  header: 'State',
                  render: (row) => (
                    <StatusDot
                      tone={row.state}
                      label={row.state === 'ok' ? 'Done' : row.state === 'busy' ? 'Rendering' : 'Failed'}
                    />
                  ),
                },
                { key: 'cost', header: 'Cost', align: 'right', render: (row) => <Money cents={row.cents} /> },
                {
                  key: 'action',
                  header: '',
                  align: 'right',
                  width: 96,
                  render: () => (
                    <Button size="sm" variant="ghost" onClick={() => toast.show('A button inside a row does not click the row.')}>
                      Cancel
                    </Button>
                  ),
                },
              ]}
              rows={ROWS}
              rowKey={(row) => row.id}
              selectedKey={selected}
              expandedKey={expanded}
              rowMuted={(row) => row.id === 'r2'}
              onRowClick={(row) => {
                setSelected(row.id);
                setExpanded((key) => (key === row.id ? null : row.id));
              }}
              renderExpanded={(row) => (
                <KeyValue
                  rows={[
                    { label: 'Object', value: row.name },
                    { label: 'Detail', value: 'Expanded rows sit on the sunken surface.' },
                  ]}
                />
              )}
            />
          </Example>
          <Example caption="Empty table" wide>
            <DataTable<Row>
              caption="Empty kit table"
              columns={[
                { key: 'name', header: 'Camera', render: (row) => row.name },
                { key: 'state', header: 'State', render: () => null },
              ]}
              rows={[]}
              rowKey={(row) => row.id}
              empty={<EmptyState title="No render jobs for this Project." size="sm" />}
            />
          </Example>
        </KitSection>
        <KitSection title="Shared parts">
          <Example caption="QueryBoundary: loading, ready">
            <div className="kit-column">
              <QueryBoundary query={LOADING_QUERY} label="Loading the sample">
                {(text) => <p>{text}</p>}
              </QueryBoundary>
              <QueryBoundary query={READY_QUERY}>{(text) => <p className="tone-muted">{text}</p>}</QueryBoundary>
            </div>
          </Example>
          <Example caption="QueryBoundary: error with Try again">
            <QueryBoundary
              query={{ data: undefined, state: 'error', error: new GuardError('invalid-state', 'The Guard did not answer in time.'), reload: () => toast.show('Trying again.') }}
            >
              {(text: string) => <p>{text}</p>}
            </QueryBoundary>
          </Example>
          <Example caption="Steps: the second is current">
            <Steps label="Kit steps" steps={KIT_STEPS} current="check" />
          </Example>
          <Example caption="CompareFrame: before and after" wide>
            <div className="kit-compare">
              <CompareFrame
                before={{ src: 'sample-media/ba-before.jpg', alt: 'Before' }}
                after={{ src: 'sample-media/r01.jpg', alt: 'After' }}
              />
            </div>
          </Example>
        </KitSection>
      </div>

      <Sheet
        open={sheet === 'right' || sheet === 'locked'}
        onClose={() => setSheet(null)}
        title={sheet === 'locked' ? 'Applying' : 'Before and after'}
        label={sheet === 'locked' ? 'In progress' : 'Change chg-0147'}
        dataSheet="kit"
        dismissable={sheet !== 'locked'}
        width={640}
        footer={
          sheet === 'locked' ? (
            <Button variant="primary" onClick={() => setSheet(null)}>
              Finish
            </Button>
          ) : (
            <>
              <Button onClick={() => setSheet(null)}>Reverse</Button>
              <Button variant="primary" onClick={() => setSheet(null)}>
                Keep
              </Button>
            </>
          )
        }
      >
        <div className="kit-column">
          <Picture media={{ src: 'sample-media/ba-after.jpg', alt: 'West facade in travertine' }} ratio="4/3" />
          <KeyValue
            rows={[
              { label: 'Attached Scene', value: 'Veranza_Tower_A_v14.max' },
              { label: 'Change Record', value: 'cr-0147' },
            ]}
          />
          {sheet === 'locked' && <ProgressBar value={0.66} label="Applying" />}
        </div>
      </Sheet>
      <Sheet
        open={sheet === 'center'}
        onClose={() => setSheet(null)}
        title="New Project"
        side="center"
        footer={
          <>
            <Button onClick={() => setSheet(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => setSheet(null)}>
              Create Project
            </Button>
          </>
        }
      >
        <div className="kit-column">
          <TextField label="Name" value={text} onChange={setText} />
          <TextField label="Monthly cap (USD)" value={cap} onChange={setCap} prefix="$" />
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirm}
        title="Some objects changed since"
        body={
          <>
            <p>
              <strong>Canopy_Fascia_03</strong> was changed again after this Change.
            </p>
            <p>Reversing puts back the values from before, over the later work.</p>
          </>
        }
        confirmLabel="Reverse anyway"
        tone="danger"
        onConfirm={() => {
          setConfirm(false);
          toast.show('Reversed. The previous values are back.', 'ok');
        }}
        onCancel={() => setConfirm(false)}
      />
    </Screen>
  );
}
