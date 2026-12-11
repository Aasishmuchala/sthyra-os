// "Make a picture": a source, Finish or Concept, the instruction and the service, then the Quote, then the run.
// A Finish cannot be chosen for a viewport grab, and nothing runs before the cost is shown.

import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ImagePlus } from 'lucide-react';
import type { Connector, MakePictureInput, PictureSource, Project, Quote, Refusal } from '../../../guard/types';
import { outputLabels, pictureSourceKindLabels } from '../../../guard/labels';
import { useGuardAction, useGuardQuery, type GuardQuery } from '../../../guard/react';
import { percentOfCap } from '../../../guard/money';
import { formatUsd } from '../../../lib/format';
import {
  Button,
  EmptyState,
  KeyValue,
  Money,
  Notice,
  OutputLabelTag,
  Picture,
  QueryBoundary,
  Sheet,
  Skeleton,
  Tag,
  TextArea,
  useToast,
  useUnknownParam,
} from '../../../components';
import { COST_FIRST, FINISH_NEEDS_RENDER, SECTION_SENTENCES } from './pictureText';
import './MakeSheet.css';

type Kind = 'finish' | 'concept';

/** The services a picture can be made through, in order: Higgsfield, then Runway as the fallback. */
const SERVICES = ['higgsfield', 'runway'];

const selectable = (c: Connector) => c.state === 'signed-in' || c.state === 'ready';

interface MakeSheetProps {
  project: Project;
  /** A source to start from, or null for "make=new". */
  sourceId: string | null;
  onClose: () => void;
}

export function MakeSheet({ project, sourceId: initialSourceId, onClose }: MakeSheetProps) {
  const toast = useToast();
  const sources = useGuardQuery((g) => g.pictures.sources(project.id), [project.id], ['pictures']);
  const connectors = useGuardQuery((g) => g.hub.connectors(), [], ['hub']);

  const [sourceId, setSourceId] = useState<string | null>(initialSourceId);
  const [kind, setKind] = useState<Kind | null>(null);
  const [instruction, setInstruction] = useState('');
  const [connectorId, setConnectorId] = useState('higgsfield');
  const [quoted, setQuoted] = useState<{ quoteId: string } | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const make = useGuardAction((g, input: MakePictureInput) => g.pictures.make(project.id, input));
  const accept = useGuardAction((g, id: string) => g.decisions.acceptQuote(id));
  const decline = useGuardAction((g, id: string) => g.decisions.declineQuote(id));
  const quote = useGuardQuery(
    (g) => (quoted ? g.conversation.get(project.id).then((c) => c.quotes[quoted.quoteId] ?? null) : Promise.resolve(null)),
    [project.id, quoted?.quoteId],
    ['conversation'],
  );

  const list = sources.data ?? [];
  const source = list.find((s) => s.id === sourceId) ?? null;
  const unknownSource = initialSourceId !== null && sources.data !== undefined && !sources.data.some((s) => s.id === initialSourceId);
  useUnknownParam(initialSourceId, unknownSource, 'That render or viewport grab is not in this Project.', onClose);

  const edited = () => {
    setRefusal(null);
    make.clearError();
  };
  const chooseSource = (s: PictureSource) => {
    edited();
    setSourceId(s.id);
    if (s.kind === 'viewport-grab' && kind === 'finish') setKind(null);
  };

  const missing = !source ? 'Choose a source first.' : !kind ? 'Choose Finish or Concept.' : !instruction.trim() ? 'Write the instruction.' : null;

  const getQuote = async () => {
    if (!source || !kind) return;
    const out = await make.run({ sourceId: source.id, label: kind, instruction, connectorId });
    if (!out) return;
    if (out.status === 'refused') setRefusal(out.refusal);
    else setQuoted({ quoteId: out.quoteId });
  };

  const run = async (q: Quote) => {
    const ran = await accept.run(q.id);
    if (!ran) return;
    const word = outputLabels[kind ?? 'concept'];
    toast.show(`${word} made. It is in the ${word} section.`, 'ok');
    onClose();
  };

  const backToForm = async (q: Quote) => {
    const out = await decline.run(q.id);
    if (!out) return;
    toast.show('Declined. Nothing ran.');
    setQuoted(null);
  };

  const q = quote.data ?? null;
  const footer =
    quoted && q ? (
      <div className="make-sheet__footer">
        <Button variant="ghost" onClick={() => backToForm(q)} pending={decline.pending} disabled={accept.pending}>
          Decline
        </Button>
        <Button variant="primary" onClick={() => run(q)} pending={accept.pending} disabled={decline.pending}>
          Run for {formatUsd(q.amountCents)}
        </Button>
      </div>
    ) : quoted ? null : (
      <div className="make-sheet__footer">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={getQuote} pending={make.pending} disabledReason={sources.data ? missing : null} disabled={!sources.data}>
          Get the quote
        </Button>
      </div>
    );

  if (unknownSource) return null;

  return (
    <Sheet open onClose={onClose} title="Make a picture" label={project.name} side="right" width={680} dataSheet="make" footer={footer}>
      <div className="make-sheet">
        <QueryBoundary query={sources} label="Loading the renders and viewport grabs" skeleton={<SourcesSkeleton />}>
          {(data) =>
            data.length === 0 ? (
              <EmptyState
                icon={ImagePlus}
                title="Nothing to make a picture from yet"
                text="A real render from the Render tab, or a viewport grab from 3ds Max, appears here."
              />
            ) : quoted ? (
              <QuoteView
                project={project}
                source={source}
                kind={kind}
                instruction={instruction}
                quote={quote}
                error={accept.error?.message ?? decline.error?.message ?? null}
              />
            ) : (
              <>
                <SourceChoice sources={data} value={sourceId} onChange={chooseSource} />
                <KindChoice
                  value={kind}
                  grab={source?.kind === 'viewport-grab'}
                  onChange={(k) => {
                    edited();
                    setKind(k);
                  }}
                />
                <TextArea
                  label="Instruction"
                  value={instruction}
                  onChange={(v) => {
                    edited();
                    setInstruction(v);
                  }}
                  rows={3}
                  hint="Say what should change in the picture. A Finish keeps the architecture of the render."
                />
                <QueryBoundary query={connectors} label="Loading the services" skeleton={<Skeleton lines={2} />}>
                  {(all) => (
                    <ServiceChoice
                      connectors={SERVICES.map((id) => all.find((c) => c.id === id)).filter((c): c is Connector => Boolean(c))}
                      value={connectorId}
                      onChange={(id) => {
                        edited();
                        setConnectorId(id);
                      }}
                    />
                  )}
                </QueryBoundary>
                <p className="make-sheet__cost-line">{COST_FIRST}</p>
                {refusal && (
                  <Notice tone="danger" title="The Guard refused this" testId="make-refusal">
                    {refusal.reason}
                  </Notice>
                )}
                {make.error && <Notice tone="danger">{make.error.message}</Notice>}
              </>
            )
          }
        </QueryBoundary>
      </div>
    </Sheet>
  );
}

function SourcesSkeleton() {
  return (
    <div className="make-sources__grid">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} height={96} />
      ))}
    </div>
  );
}

function Group({ legend, children, className }: { legend: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={['make-group', className ?? ''].filter(Boolean).join(' ')}>
      <legend className="make-group__legend label">{legend}</legend>
      {children}
    </fieldset>
  );
}

function SourceChoice({ sources, value, onChange }: { sources: PictureSource[]; value: string | null; onChange: (s: PictureSource) => void }) {
  const name = useId();
  const renders = sources.filter((s) => s.kind === 'render');
  const grabs = sources.filter((s) => s.kind === 'viewport-grab');
  const option = (s: PictureSource) => (
    <label key={s.id} className={['make-source', value === s.id ? 'is-selected' : ''].filter(Boolean).join(' ')} data-source={s.id}>
      <input type="radio" name={name} className="make-choice__input" checked={value === s.id} onChange={() => onChange(s)} />
      <Picture media={s.media} ratio="3/2" placeholderLabel={s.title} className="make-source__picture" />
      <span className="make-source__text">
        <span className="make-source__title">{s.title}</span>
        <span className="make-source__file">{s.fileName}</span>
        {s.kind === 'viewport-grab' && <Tag className="make-source__grab">{pictureSourceKindLabels['viewport-grab']}</Tag>}
      </span>
    </label>
  );
  return (
    <Group legend="Source">
      {renders.length > 0 && (
        <div className="make-sources">
          <p className="make-sources__heading">Real renders</p>
          <div className="make-sources__grid">{renders.map(option)}</div>
        </div>
      )}
      {grabs.length > 0 && (
        <div className="make-sources">
          <p className="make-sources__heading">Viewport grabs</p>
          <div className="make-sources__grid">{grabs.map(option)}</div>
        </div>
      )}
    </Group>
  );
}

function KindChoice({ value, grab, onChange }: { value: Kind | null; grab: boolean; onChange: (k: Kind) => void }) {
  const name = useId();
  const reasonId = useId();
  const row = (k: Kind) => {
    const disabled = k === 'finish' && grab;
    return (
      <label
        key={k}
        className={['make-option', value === k ? 'is-selected' : '', disabled ? 'is-disabled' : ''].filter(Boolean).join(' ')}
        data-kind={k}
      >
        <input
          type="radio"
          name={name}
          className="make-choice__input"
          checked={value === k}
          disabled={disabled}
          aria-describedby={disabled ? reasonId : undefined}
          aria-label={outputLabels[k]}
          onChange={() => onChange(k)}
        />
        <span className="make-option__mark" aria-hidden />
        <span className="make-option__text">
          <OutputLabelTag label={k} />
          <span className="make-option__sentence">{SECTION_SENTENCES[k]}</span>
          {disabled && (
            <span className="make-option__reason" id={reasonId}>
              {FINISH_NEEDS_RENDER}
            </span>
          )}
        </span>
      </label>
    );
  };
  return (
    <Group legend="Finish or Concept" className="make-group--options">
      {row('finish')}
      {row('concept')}
    </Group>
  );
}

function ServiceChoice({ connectors, value, onChange }: { connectors: Connector[]; value: string; onChange: (id: string) => void }) {
  const name = useId();
  const baseId = useId();
  return (
    <Group legend="Service" className="make-group--options">
      {connectors.map((c, i) => {
        const disabled = !selectable(c);
        const reasonId = `${baseId}-${c.id}`;
        return (
          <div
            key={c.id}
            className={['make-option', value === c.id ? 'is-selected' : '', disabled ? 'is-disabled' : ''].filter(Boolean).join(' ')}
            data-service={c.id}
          >
            <label className="make-option__main">
              <input
                type="radio"
                name={name}
                className="make-choice__input"
                checked={value === c.id}
                disabled={disabled}
                aria-describedby={disabled ? reasonId : undefined}
                onChange={() => onChange(c.id)}
              />
              <span className="make-option__mark" aria-hidden />
              <span className="make-option__text">
                <span className="make-option__name">
                  {c.name}
                  {i > 0 && <Tag>Fallback</Tag>}
                </span>
                <span className="make-option__sentence">{c.stateText}</span>
                {disabled && (
                  <span className="make-option__reason" id={reasonId}>
                    {c.name} is not signed in, so it cannot be chosen.
                  </span>
                )}
              </span>
            </label>
            {disabled && (
              <Link to={`/hub?connector=${c.id}`} className="make-option__link">
                Open its Connector in the Hub
              </Link>
            )}
          </div>
        );
      })}
    </Group>
  );
}

function QuoteView({
  project,
  source,
  kind,
  instruction,
  quote,
  error,
}: {
  project: Project;
  source: PictureSource | null;
  kind: Kind | null;
  instruction: string;
  quote: GuardQuery<Quote | null>;
  error: string | null;
}) {
  return (
    <div className="make-quote-view">
      <KeyValue
        rows={[
          { label: 'Source', value: source ? `${source.title} · ${source.fileName}` : '' },
          { label: 'Make', value: kind ? <OutputLabelTag label={kind} /> : '' },
          { label: 'Instruction', value: instruction.trim() },
        ]}
      />
      <QueryBoundary query={quote} label="Loading the Quote" skeleton={<Skeleton height={120} />}>
        {(q) =>
          q ? (
            <section className="make-quote" aria-label="Quote" data-quote-state={q.state}>
              <div className="make-quote__top">
                <div className="make-quote__what">
                  <span className="label">Quote</span>
                  <span className="make-quote__label">{q.label}</span>
                  <span className="make-quote__via">Through {q.connectorName}</span>
                </div>
                <Money cents={q.amountCents} className="make-quote__amount" />
              </div>
              <KeyValue
                rows={[
                  { label: 'Spend afterwards', value: <Money cents={q.spendAfterCents} /> },
                  { label: 'Monthly cap', value: <Money cents={q.capCents} /> },
                ]}
              />
              {q.warning && (
                <Notice tone="warning">
                  This takes {project.name} to {percentOfCap(q.spendAfterCents, q.capCents)}% of its {formatUsd(q.capCents)} monthly cap.
                </Notice>
              )}
              <p className="make-sheet__cost-line">Nothing has run. It runs only when you choose Run.</p>
            </section>
          ) : (
            <Notice tone="danger">The Quote could not be found.</Notice>
          )
        }
      </QueryBoundary>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
