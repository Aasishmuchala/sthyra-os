import { useCallback, useId, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Aperture, Box, ImagePlus, PenTool } from 'lucide-react';
import type { OutputLabel, Picture as PictureRecord } from '../../../guard/types';
import { archivedReason, outputLabels } from '../../../guard/labels';
import { useGuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { Button, Card, EmptyState, KeyValue, Notice, OutputLabelTag, Screen, useUnknownParam } from '../../../components';
import { PictureFrame, SendAction, WatermarkedTag } from './PictureParts';
import { PictureSheet } from './PictureSheet';
import { MakeSheet } from './MakeSheet';
import { NDA_SECTION_NOTICE, SECTION_ORDER, SECTION_SENTENCES, madeNoteRows } from './pictureText';
import './PicturesTab.css';

const EMPTY_ICONS = { 'scene-edit': Box, finish: Aperture, concept: PenTool };

const EMPTY_TEXT: Record<OutputLabel, string> = {
  'scene-edit': 'A render of a Change kept in the scene appears here.',
  finish: 'A Finish is made from a real render with "Make a picture", after its cost is quoted.',
  concept: 'A Concept is made with "Make a picture", from a render or a viewport grab. It stays in the studio.',
};

const NDA_MAKE_REASON = 'Making a picture is off on an NDA Project. No picture leaves the studio.';

/** Scene Edit, Finish and Concept, kept apart so they are never confused. */
export function PicturesTab() {
  const project = useProject();
  const pictures = useGuardQuery((g) => g.pictures.list(project.id), [project.id], ['pictures']);
  const [params, setParams] = useSearchParams();
  const openId = params.get('picture');
  const makeParam = params.get('make');
  const nda = project.setting === 'nda';

  const list = useMemo(() => pictures.data ?? [], [pictures.data]);
  const selected = openId ? (list.find((p) => p.id === openId) ?? null) : null;

  const setParam = useCallback(
    (name: string, value: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(name, value);
          else next.delete(name);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const openPicture = (id: string | null) => setParam('picture', id);
  const closePicture = useCallback(() => setParam('picture', null), [setParam]);
  const closeMake = useCallback(() => setParam('make', null), [setParam]);

  useUnknownParam(openId, Boolean(openId && pictures.data && !selected), 'That picture is not in this Project.', closePicture);

  return (
    <>
      <Screen id="pictures" state={pictures.data ? 'ready' : pictures.state} error={pictures.error}>
        <div className="pictures">
          <div className="pictures-toolbar">
            <p className="pictures-toolbar__line">
              Scene Edit, Finish and Concept are kept apart. Only a Finish and a Scene Edit can go to a client.
            </p>
            <Button variant="primary" icon={ImagePlus} onClick={() => setParam('make', 'new')} disabledReason={archivedReason(project) ?? (nda ? NDA_MAKE_REASON : null)}>
              Make a picture
            </Button>
          </div>
          {SECTION_ORDER.map((label) => (
            <PictureSection
              key={label}
              label={label}
              pictures={list.filter((p) => p.label === label)}
              off={nda && label !== 'scene-edit'}
              onOpen={openPicture}
            />
          ))}
        </div>
        {selected && <PictureSheet picture={selected} onClose={closePicture} />}
      </Screen>
      {/* Outside the screen's own states: the sheet loads and fails on its own, so a deep link always opens it. */}
      {makeParam && <MakeSheet key={makeParam} project={project} sourceId={makeParam === 'new' ? null : makeParam} onClose={closeMake} />}
    </>
  );
}

interface SectionProps {
  label: OutputLabel;
  pictures: PictureRecord[];
  /** Off on an NDA Project: a notice stands in place of the grid. */
  off: boolean;
  onOpen: (id: string) => void;
}

function PictureSection({ label, pictures, off, onOpen }: SectionProps) {
  const headingId = useId();
  return (
    <section className={`pictures-section pictures-section--${label}`} aria-labelledby={headingId} data-section={label}>
      <header className="pictures-section__header">
        <div className="pictures-section__title-row">
          <h2 id={headingId} className="pictures-section__heading">
            <OutputLabelTag label={label} />
          </h2>
          {!off && <span className="pictures-section__count num">{pictures.length}</span>}
        </div>
        <p className="pictures-section__sentence">{SECTION_SENTENCES[label]}</p>
      </header>
      {off ? (
        <Notice tone="info">{NDA_SECTION_NOTICE}</Notice>
      ) : pictures.length === 0 ? (
        <EmptyState size="sm" icon={EMPTY_ICONS[label]} title={`No ${outputLabels[label]} pictures yet`} text={EMPTY_TEXT[label]} />
      ) : (
        <ul className="pictures-grid">
          {pictures.map((picture) => (
            <li key={picture.id}>
              <PictureCard picture={picture} onOpen={() => onOpen(picture.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PictureCard({ picture, onOpen }: { picture: PictureRecord; onOpen: () => void }) {
  const isConcept = picture.label === 'concept';
  return (
    <Card padding="none" className={['picture-card', isConcept ? 'picture-card--concept' : ''].filter(Boolean).join(' ')} data-picture={picture.id}>
      {/* The picture is a second, mouse-only way to open the sheet; the title is the keyboard way. */}
      <button type="button" className="picture-card__media" onClick={onOpen} tabIndex={-1} aria-hidden="true">
        <PictureFrame picture={picture} />
      </button>
      <div className="picture-card__body">
        <div className="picture-card__head">
          <h3 className="picture-card__title">
            <button type="button" className="picture-card__open" onClick={onOpen}>
              {picture.title}
            </button>
          </h3>
          <div className="picture-card__tags">
            {picture.camera && <span className="picture-card__camera">Camera {picture.camera}</span>}
            {picture.watermarked && <WatermarkedTag />}
          </div>
        </div>
        {picture.preservationFlag && (
          <Notice
            tone="warning"
            className="picture-card__flag"
            actions={
              <Button size="sm" variant="ghost" onClick={onOpen}>
                Compare
              </Button>
            }
          >
            {picture.preservationFlag}
          </Notice>
        )}
        <KeyValue rows={madeNoteRows(picture)} className="picture-card__note" />
        <div className="picture-card__foot">
          <SendAction picture={picture} />
        </div>
      </div>
    </Card>
  );
}
