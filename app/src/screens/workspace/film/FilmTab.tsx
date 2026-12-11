// Film: the four separate apps, clips, the storyboard and camera path checks. Each section loads on its own.

import { useCallback, useId, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Clapperboard, ExternalLink, Film, LayoutList, Route } from 'lucide-react';
import type { Clip, FilmApp, PathCheck, Project, Storyboard } from '../../../guard/types';
import { archivedReason, filmAppStateLabels, pathFindingKindLabels, pathFindingWeightLabels } from '../../../guard/labels';
import { useGuardAction, useGuardQuery, type GuardQuery } from '../../../guard/react';
import { useProject } from '../../../shell/WorkspaceLayout';
import { plural } from '../../../lib/format';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Notice,
  OutputLabelTag,
  Picture,
  QueryBoundary,
  Screen,
  Skeleton,
  StatusDot,
  Tag,
  When,
  useToast,
  useUnknownParam,
} from '../../../components';
import { VeiledFrame, WatermarkedTag } from '../pictures/PictureParts';
import { NDA_SECTION_NOTICE } from '../pictures/pictureText';
import { ClipSendAction, ClipSheet } from './ClipSheet';
import { APPS_SAMPLE_LINE, APPS_SENTENCE, CLIPS_SENTENCE, PATH_SENTENCE, STORYBOARD_SENTENCE, clipLength } from './filmText';
import '../pictures/PicturesTab.css';
import './FilmTab.css';

export function FilmTab() {
  const project = useProject();
  // Each section answers on its own and keeps its own error; the screen is ready once all four have answered once,
  // so it never shows a half-filled page.
  const apps = useGuardQuery((g) => g.film.apps(), [], ['film']);
  const clips = useGuardQuery((g) => g.film.clips(project.id), [project.id], ['film']);
  const board = useGuardQuery((g) => g.film.storyboard(project.id), [project.id], ['film']);
  const checks = useGuardQuery((g) => g.film.pathChecks(project.id), [project.id], ['film']);
  const settled = [apps, clips, board, checks].every((q) => q.data !== undefined || q.state === 'error');
  const [params, setParams] = useSearchParams();
  const clipId = params.get('clip');
  const selected = clipId ? (clips.data?.find((c) => c.id === clipId) ?? null) : null;

  const setClip = useCallback(
    (id: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (id) next.set('clip', id);
          else next.delete('clip');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const closeClip = useCallback(() => setClip(null), [setClip]);
  useUnknownParam(clipId, Boolean(clipId && clips.data && !selected), 'That clip is not in this Project.', closeClip);

  return (
    <>
      <Screen id="film" state={settled ? 'ready' : 'loading'}>
        <div className="film">
          <AppsSection project={project} apps={apps} />
          <FilmSection title="Clips" sentence={CLIPS_SENTENCE} name="clips">
            {project.setting === 'nda' ? (
              <Notice tone="info">{NDA_SECTION_NOTICE}</Notice>
            ) : (
              <QueryBoundary query={clips} label="Loading the clips" skeleton={<GridSkeleton />}>
                {(list) => <ClipGrid clips={list} onOpen={setClip} />}
              </QueryBoundary>
            )}
          </FilmSection>
          <StoryboardSection project={project} board={board} />
          <PathChecksSection checks={checks} />
        </div>
      </Screen>
      {/* Outside the screen's own states: a deep link opens the sheet at once, and it fills in when the clips answer. */}
      {clipId && !(clips.data && !selected) && <ClipSheet clip={selected} clips={clips} onClose={closeClip} />}
    </>
  );
}

function FilmSection({
  title,
  sentence,
  name,
  aside,
  children,
}: {
  title: string;
  sentence: ReactNode;
  name: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="film-section" aria-labelledby={headingId} data-section={name}>
      <header className="film-section__header">
        <div className="film-section__title-row">
          <h2 id={headingId} className="film-section__heading">
            {title}
          </h2>
          {aside}
        </div>
        <p className="film-section__sentence">{sentence}</p>
      </header>
      {children}
    </section>
  );
}

function GridSkeleton() {
  return (
    <div className="film-grid">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} height={180} />
      ))}
    </div>
  );
}

// Separate apps

function AppsSection({ project, apps }: { project: Project; apps: GuardQuery<FilmApp[]> }) {
  return (
    <FilmSection title="Separate apps" sentence={APPS_SENTENCE} name="apps">
      <QueryBoundary query={apps} label="Loading the separate apps" skeleton={<GridSkeleton />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              size="sm"
              icon={Clapperboard}
              title="No separate apps found"
              text="Render to Film, MaxFarm, PLATE and STAFFAGE appear here once they are found on this workstation."
            />
          ) : (
            <>
              <ul className="film-apps">
                {list.map((app) => (
                  <li key={app.id}>
                    <AppCard app={app} project={project} />
                  </li>
                ))}
              </ul>
              <p className="film-section__aside-line">{APPS_SAMPLE_LINE}</p>
            </>
          )
        }
      </QueryBoundary>
    </FilmSection>
  );
}

function AppCard({ app, project }: { app: FilmApp; project: Project }) {
  const toast = useToast();
  const open = useGuardAction((g, id: FilmApp['id']) => g.film.open(id, project.id));
  const found = app.state === 'found';
  return (
    <Card padding="md" className={['film-app', found ? '' : 'film-app--missing'].filter(Boolean).join(' ')} data-app={app.id}>
      <div className="film-app__head">
        <h3 className="film-app__name">{app.name}</h3>
        {app.version && <span className="film-app__version num">{app.version}</span>}
      </div>
      <StatusDot tone={found ? 'ok' : 'neutral'} label={filmAppStateLabels[app.state]} />
      <p className="film-app__does">{app.does}</p>
      {app.note && <p className="film-app__note">{app.note}</p>}
      <p className="film-app__opened">
        {app.lastOpenedAt ? (
          <>
            Last opened <When iso={app.lastOpenedAt} />
          </>
        ) : (
          'Never opened from Sthyra OS'
        )}
      </p>
      <div className="film-app__foot">
        <Button
          size="sm"
          icon={ExternalLink}
          pending={open.pending}
          disabledReason={archivedReason(project) ?? (found ? null : `${app.name} was not found on this workstation.`)}
          onClick={async () => {
            const result = await open.run(app.id);
            if (result) toast.show(`Recorded: ${app.name} opened with ${project.name} loaded. On sample data nothing opens.`, 'ok');
            else toast.show(`${app.name} could not be opened.`, 'danger');
          }}
        >
          Open with {project.name} loaded
        </Button>
      </div>
    </Card>
  );
}

// Clips

function ClipGrid({ clips, onOpen }: { clips: Clip[]; onOpen: (id: string) => void }) {
  if (clips.length === 0) {
    return (
      <EmptyState size="sm" icon={Film} title="No clips yet" text="A clip made from a rendered camera move appears here, as a Finish or a Concept." />
    );
  }
  return (
    <ul className="film-grid">
      {clips.map((clip) => (
        <li key={clip.id}>
          <ClipCard clip={clip} onOpen={() => onOpen(clip.id)} />
        </li>
      ))}
    </ul>
  );
}

function ClipCard({ clip, onOpen }: { clip: Clip; onOpen: () => void }) {
  const concept = clip.label === 'concept';
  return (
    <Card padding="none" className={['picture-card', concept ? 'picture-card--concept' : ''].filter(Boolean).join(' ')} data-clip={clip.id}>
      {/* The poster is a second, mouse-only way to open the sheet; the title is the keyboard way. */}
      <button type="button" className="picture-card__media" onClick={onOpen} tabIndex={-1} aria-hidden="true">
        <VeiledFrame media={clip.poster} concept={concept} ratio="16/9" placeholderLabel={clip.poster?.alt ?? clip.title} />
      </button>
      <div className="picture-card__body">
        <div className="picture-card__head">
          <h3 className="picture-card__title">
            <button type="button" className="picture-card__open" onClick={onOpen}>
              {clip.title}
            </button>
          </h3>
          <div className="picture-card__tags">
            <OutputLabelTag label={clip.label} />
            {clip.watermarked && <WatermarkedTag />}
          </div>
          <p className="film-clip__facts">
            <span className="num">{clipLength(clip.seconds)}</span>
            {clip.camera && <span>Camera {clip.camera}</span>}
            {clip.filedFrom && <span>Filed from {clip.filedFrom}</span>}
          </p>
        </div>
        <div className="picture-card__foot">
          <ClipSendAction clip={clip} />
        </div>
      </div>
    </Card>
  );
}

// Storyboard

function StoryboardSection({ project, board }: { project: Project; board: GuardQuery<Storyboard | null> }) {
  const total = board.data ? board.data.shots.reduce((sum, s) => sum + s.seconds, 0) : null;
  return (
    <FilmSection
      title="Storyboard"
      sentence={STORYBOARD_SENTENCE}
      name="storyboard"
      aside={
        total !== null && board.data && board.data.shots.length > 0 ? (
          <span className="film-section__count" data-testid="storyboard-total">
            Total <span className="num">{clipLength(total)}</span>
          </span>
        ) : undefined
      }
    >
      <QueryBoundary query={board} label="Loading the storyboard" skeleton={<Skeleton lines={5} />}>
        {(data) =>
          !data || data.shots.length === 0 ? (
            <EmptyState
              size="sm"
              icon={LayoutList}
              title="No storyboard yet"
              text="A storyboard written in Chat appears here, shot by shot, with its camera, move and length."
            />
          ) : (
            <StoryboardList board={data} project={project} />
          )
        }
      </QueryBoundary>
    </FilmSection>
  );
}

function StoryboardList({ board, project }: { board: Storyboard; project: Project }) {
  const move = useGuardAction((g, shotId: string, direction: 'up' | 'down') => g.film.moveStoryboardShot(project.id, shotId, direction));
  const firstId = useId();
  const lastId = useId();
  const last = board.shots.length - 1;
  return (
    <div className="storyboard">
      <p className="storyboard__meta">
        {board.title} · written by {board.writtenBy} · updated <When iso={board.updatedAt} /> · {plural(board.shots.length, 'shot')}
      </p>
      <span className="sr-only" id={firstId}>
        Already the first shot.
      </span>
      <span className="sr-only" id={lastId}>
        Already the last shot.
      </span>
      <ol className="storyboard__list">
        {board.shots.map((shot, i) => (
          <li key={shot.id} className="storyboard__shot" data-shot={shot.id} aria-label={`Shot ${shot.n}, camera ${shot.camera}`}>
            <span className="storyboard__n num">{shot.n}</span>
            <div className="storyboard__picture">
              <Picture media={shot.media} ratio="16/9" placeholderLabel={shot.camera} />
            </div>
            <div className="storyboard__what">
              <span className="storyboard__camera">Camera {shot.camera}</span>
              <span className="storyboard__move">{shot.move}</span>
            </div>
            <span className="storyboard__seconds num">{shot.seconds} s</span>
            <p className="storyboard__note">{shot.note}</p>
            <div className="storyboard__order">
              <IconButton
                size="sm"
                icon={ArrowUp}
                label="Move up"
                disabled={i === 0 || move.pending}
                disabledReason={archivedReason(project)}
                aria-describedby={i === 0 ? firstId : undefined}
                onClick={() => move.run(shot.id, 'up')}
              />
              <IconButton
                size="sm"
                icon={ArrowDown}
                label="Move down"
                disabled={i === last || move.pending}
                disabledReason={archivedReason(project)}
                aria-describedby={i === last ? lastId : undefined}
                onClick={() => move.run(shot.id, 'down')}
              />
            </div>
          </li>
        ))}
      </ol>
      {move.error && <Notice tone="danger">{move.error.message}</Notice>}
    </div>
  );
}

// Camera path checks

function PathChecksSection({ checks }: { checks: GuardQuery<PathCheck[]> }) {
  return (
    <FilmSection title="Camera path checks" sentence={PATH_SENTENCE} name="path-checks">
      <QueryBoundary query={checks} label="Loading the camera path checks" skeleton={<Skeleton lines={4} />}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              size="sm"
              icon={Route}
              title="No animated cameras"
              text="When the Attached Scene has an animated camera, its path is checked here."
            />
          ) : (
            <ul className="path-checks">
              {list.map((check) => (
                <li key={check.camera}>
                  <PathCheckRow check={check} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryBoundary>
    </FilmSection>
  );
}

function PathCheckRow({ check }: { check: PathCheck }) {
  const problems = check.findings.filter((f) => f.weight === 'problem').length;
  const tone = problems > 0 ? 'danger' : check.findings.length > 0 ? 'warning' : 'ok';
  return (
    <div className="path-check" data-camera={check.camera}>
      <div className="path-check__head">
        <h3 className="path-check__camera">Camera {check.camera}</h3>
        <span className="path-check__frames num">{plural(check.frames, 'frame')}</span>
        <StatusDot tone={tone} label={check.findings.length === 0 ? 'No findings' : plural(check.findings.length, 'finding')} />
      </div>
      {check.findings.length > 0 && (
        <ul className="path-check__findings">
          {check.findings.map((f, i) => (
            <li key={i} className="path-finding">
              <Tag tone={f.weight === 'problem' ? 'danger' : 'warning'}>{pathFindingWeightLabels[f.weight]}</Tag>
              <span className="path-finding__kind">{pathFindingKindLabels[f.kind]}</span>
              <span className="path-finding__frame num">{f.atFrame !== null ? `Frame ${f.atFrame}` : 'Whole range'}</span>
              <span className="path-finding__text">{f.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
