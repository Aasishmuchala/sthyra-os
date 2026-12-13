// The delivery pack, step by step: finals, the Licence Note report, scene files, History, then build.
// A Concept is listed and can never be switched in. Items with no Licence Note need the person's acknowledgement,
// given for one build only.

import { useState } from 'react';
import { FolderOutput, PackageCheck } from 'lucide-react';
import type { DeliveryPack, Project } from '../../../guard/types';
import { archivedReason, licenceFlagLabels, sceneFileStateLabels } from '../../../guard/labels';
import { useGuardAction, type GuardQuery } from '../../../guard/react';
import { formatBytes, plural } from '../../../lib/format';
import {
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  Notice,
  OutputLabelTag,
  QueryBoundary,
  Skeleton,
  StatusDot,
  Steps,
  Switch,
  Tag,
  When,
  useToast,
} from '../../../components';
import { FINALS_LINE, NEW_FOLDER_SENTENCE, acknowledgeLabel, buildBlockedReason } from './deliveryText';

type StepId = 'finals' | 'licences' | 'scene-files' | 'history';

const STEPS: { id: StepId; label: string }[] = [
  { id: 'finals', label: 'Finals' },
  { id: 'licences', label: 'Licence Note report' },
  { id: 'scene-files', label: 'Scene files' },
  { id: 'history', label: 'History' },
];

export function DeliveryPackSection({ project, pack }: { project: Project; pack: GuardQuery<DeliveryPack> }) {
  return (
    <QueryBoundary query={pack} label="Gathering the delivery pack" skeleton={<Skeleton lines={6} />}>
      {(data) => <PackWalk project={project} pack={data} />}
    </QueryBoundary>
  );
}

function PackWalk({ project, pack }: { project: Project; pack: DeliveryPack }) {
  const toast = useToast();
  const [step, setStep] = useState<StepId>('finals');
  // Held here, not in the Guard: the acknowledgement is for the next build only.
  const [acknowledged, setAcknowledged] = useState(false);
  const build = useGuardAction((g, acknowledge: boolean) => g.delivery.build(project.id, { acknowledgeUnknownSources: acknowledge }));

  const index = STEPS.findIndex((s) => s.id === step);
  const unknown = pack.licenceReport.filter((r) => r.flag === 'source-unknown').length;
  const included = pack.finals.filter((f) => f.included).length;
  const blocked = unknown > 0 && !acknowledged ? buildBlockedReason(unknown) : null;

  const doBuild = async () => {
    const built = await build.run(unknown > 0 && acknowledged);
    if (!built) return;
    setAcknowledged(false);
    setStep('finals');
    toast.show(`Delivery pack written to ${built.folder}.`, 'ok');
  };

  return (
    <div className="pack">
      {pack.folder && pack.builtAt && (
        <Notice tone="info" title="Last pack" testId="pack-built">
          <p>
            Written <When iso={pack.builtAt} /> to <span className="pack__folder">{pack.folder}</span>
          </p>
          <p>{NEW_FOLDER_SENTENCE}</p>
        </Notice>
      )}
      <Steps label="Delivery pack" steps={STEPS} current={step} className="pack__steps" />
      <div className="pack__step" data-step={step}>
        {step === 'finals' && <FinalsStep project={project} pack={pack} />}
        {step === 'licences' && (
          <LicenceStep pack={pack} unknown={unknown} acknowledged={acknowledged} onAcknowledge={setAcknowledged} />
        )}
        {step === 'scene-files' && <SceneFilesStep pack={pack} />}
        {step === 'history' && (
          <div className="pack__history">
            <p>
              <span className="num">{plural(pack.historyEntries, 'History entry', 'History entries')}</span> will be exported with the pack, as
              they stand when it is built.
            </p>
            <p className="tone-muted">
              {plural(included, 'final')}, {plural(pack.licenceReport.length, 'Library item')} in the Licence Note report,{' '}
              {plural(pack.sceneFiles.length, 'scene file')}.
            </p>
          </div>
        )}
      </div>
      {build.error && (
        <Notice tone="danger" title="The pack was not built">
          {build.error.message}
        </Notice>
      )}
      <div className="pack__nav">
        {index > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => setStep(STEPS[index - 1].id)}>
            Back
          </Button>
        ) : (
          <span />
        )}
        {step === 'history' ? (
          <Button variant="primary" icon={FolderOutput} pending={build.pending} disabledReason={archivedReason(project) ?? blocked} onClick={doBuild}>
            Build the pack
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setStep(STEPS[index + 1].id)}>
            Next: {STEPS[index + 1].label}
          </Button>
        )}
      </div>
    </div>
  );
}

function FinalsStep({ project, pack }: { project: Project; pack: DeliveryPack }) {
  const toggle = useGuardAction((g, pictureId: string, on: boolean) => g.delivery.setIncluded(project.id, pictureId, on));
  if (pack.finals.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={PackageCheck}
        title="No pictures to deliver yet"
        text="Scene Edits and Finishes made on this Project appear here as finals, each with a switch."
      />
    );
  }
  return (
    <div className="pack__finals">
      <p className="pack__line">{FINALS_LINE}</p>
      <DataTable
        caption="Finals"
        density="compact"
        rows={pack.finals}
        rowKey={(f) => f.pictureId}
        rowMuted={(f) => !f.included}
        columns={[
          { key: 'title', header: 'Picture', render: (f) => <span data-final={f.pictureId}>{f.title}</span> },
          { key: 'label', header: 'Label', width: 120, render: (f) => <OutputLabelTag label={f.label} /> },
          { key: 'camera', header: 'Camera', width: 80, render: (f) => f.camera ?? <span className="tone-muted">None</span> },
          {
            key: 'in',
            header: 'In the pack',
            width: 360,
            render: (f) => (
              <Switch
                label={`${f.title} in the pack`}
                hideLabel
                checked={f.included}
                disabledReason={archivedReason(project) ?? f.excludedReason}
                pending={toggle.pending}
                onChange={(on) => toggle.run(f.pictureId, on)}
                className="pack__switch"
              />
            ),
          },
        ]}
      />
      {toggle.error && <Notice tone="danger">{toggle.error.message}</Notice>}
      <p className="pack__aside">
        {plural(pack.finals.filter((f) => f.included).length, 'final')} in. {plural(pack.finals.filter((f) => f.label === 'concept').length, 'Concept')}{' '}
        held back.
      </p>
    </div>
  );
}

const flagTone = { ok: 'ok', 'source-unknown': 'danger', 'generated-asset': 'warning' } as const;
const flagOrder = { 'source-unknown': 0, 'generated-asset': 1, ok: 2 } as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A Licence Note is dated, not timed: "11 Oct 2026". */
function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function LicenceStep({
  pack,
  unknown,
  acknowledged,
  onAcknowledge,
}: {
  pack: DeliveryPack;
  unknown: number;
  acknowledged: boolean;
  onAcknowledge: (on: boolean) => void;
}) {
  if (pack.licenceReport.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon={PackageCheck}
        title="No Library items used"
        text="Every Library material or asset this Project uses is listed here with its Licence Note."
      />
    );
  }
  const notRecorded = <span className="tone-muted">Not recorded</span>;
  const rows = [...pack.licenceReport].sort((a, b) => flagOrder[a.flag] - flagOrder[b.flag]);
  return (
    <div className="pack__licences">
      <DataTable
        caption="Licence Note report"
        density="compact"
        rows={rows}
        rowKey={(r) => r.itemId}
        columns={[
          { key: 'name', header: 'Library item', render: (r) => <span data-item={r.itemId}>{r.name}</span> },
          { key: 'source', header: 'Source', width: 150, render: (r) => r.source || notRecorded },
          { key: 'licence', header: 'Licence', width: 170, render: (r) => r.licence || notRecorded },
          { key: 'account', header: 'Account', width: 120, render: (r) => r.account ?? <span className="tone-muted">None</span> },
          { key: 'date', header: 'Date', width: 110, render: (r) => (r.date ? <span className="num pack__date">{shortDate(r.date)}</span> : <span className="tone-muted">No date</span>) },
          {
            key: 'flag',
            header: 'Licence Note',
            width: 170,
            render: (r) =>
              r.flag === 'ok' ? (
                <StatusDot tone="ok" label={licenceFlagLabels.ok} />
              ) : (
                <Tag tone={flagTone[r.flag]}>{licenceFlagLabels[r.flag]}</Tag>
              ),
          },
        ]}
      />
      {unknown > 0 && (
        <div className="pack__acknowledge">
          <Checkbox
            label={acknowledgeLabel(unknown)}
            checked={acknowledged}
            onChange={onAcknowledge}
            description="They go into the pack marked source unknown. Write their Licence Notes in the Library to clear the mark. This holds for the next build only."
          />
        </div>
      )}
    </div>
  );
}

const fileTone = { gathered: 'ok', missing: 'danger', 'drive-offline': 'warning' } as const;
const fileOrder = { missing: 0, 'drive-offline': 1, gathered: 2 } as const;

function SceneFilesStep({ pack }: { pack: DeliveryPack }) {
  if (pack.sceneFiles.length === 0) {
    return <EmptyState size="sm" icon={PackageCheck} title="No scene files" text="The Attached Scene and the files it depends on are gathered here." />;
  }
  const count = (state: DeliveryPack['sceneFiles'][number]['state']) => pack.sceneFiles.filter((f) => f.state === state).length;
  const rows = [...pack.sceneFiles].sort((a, b) => fileOrder[a.state] - fileOrder[b.state]);
  return (
    <div className="pack__files">
      <p className="pack__line">
        {plural(count('gathered'), 'file')} gathered, {count('missing')} missing, {count('drive-offline')} on a drive that is offline. Missing files
        are left out of the pack; relink them in Scene, Files.
      </p>
      <DataTable
        caption="Scene files"
        density="compact"
        rows={rows}
        rowKey={(f) => f.fileName}
        columns={[
          { key: 'file', header: 'File', render: (f) => <span className="pack__file">{f.fileName}</span> },
          { key: 'size', header: 'Size', width: 100, align: 'right', render: (f) => (f.sizeBytes > 0 ? <span className="num">{formatBytes(f.sizeBytes)}</span> : <span className="tone-muted">Unknown</span>) },
          { key: 'state', header: 'State', width: 140, render: (f) => <StatusDot tone={fileTone[f.state]} label={sceneFileStateLabels[f.state]} /> },
        ]}
      />
    </div>
  );
}
