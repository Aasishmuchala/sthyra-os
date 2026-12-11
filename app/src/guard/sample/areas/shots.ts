// Shots (T7), on member `shots`: client notes read into items per camera, render review, set consistency
// and a camera's render versions. Reading notes is reading: no Change, nothing in the scene.

import type { ShotsAreaMethods } from '../../client';
import type { ClientNote, IntakeItem, NotesIntake, SetConsistency, Shot, ShotRender, ShotReview, ShotReviewNote } from '../../types';
import type { Kernel } from '../kernel';
import { media } from '../data/clock';
import {
  EARLIER_PICTURES,
  OUT_OF_LINE,
  RENDER_MEASURES,
  SAMPLE_CONFLICT_OBJECT,
  SAMPLE_CONFLICT_TEXT,
  SAMPLE_NOTES,
  SAMPLE_READING,
} from '../data/shotsExtra';

interface ShotsArea {
  intakes: NotesIntake[];
  reviews: ShotReview[];
}

const NDA_REVIEW = 'On an NDA Project pictures are withheld from the AI, so a render review cannot run.';
const DAY = 86_400_000;

const normalise = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

/** "C09 brighter" → C09; "Camera 4: …" → C04; otherwise null. */
function cameraIn(line: string): string | null {
  const coded = /\bC(\d{2})\b/i.exec(line);
  if (coded) return `C${coded[1]}`;
  const spoken = /\bcamera\s+(\d{1,2})\b/i.exec(line);
  return spoken ? `C${spoken[1].padStart(2, '0')}` : null;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

export function createShots(k: Kernel): ShotsAreaMethods {
  const area = () => k.area<ShotsArea>('shots', () => ({ intakes: [], reviews: [] }));

  const shot = (shotId: string): Shot => {
    const found = k.state.shots.find((s) => s.id === shotId);
    if (!found) k.fail('not-found', `There is no shot ${shotId}.`);
    return found!;
  };

  const book = (projectId: string) => k.state.shots.filter((s) => s.projectId === projectId);

  const intakeOf = (intakeId: string): NotesIntake => {
    const found = area().intakes.find((i) => i.id === intakeId);
    if (!found) k.fail('not-found', `There is no reading of client notes ${intakeId}.`);
    return found!;
  };

  const proposedItem = (intake: NotesIntake, itemId: string): IntakeItem => {
    const item = intake.items.find((i) => i.id === itemId);
    if (!item) k.fail('not-found', `There is no item ${itemId} in this reading.`);
    if (item!.state !== 'proposed') {
      k.fail('invalid-state', item!.state === 'accepted' ? 'This item was already accepted.' : 'This item was skipped.');
    }
    return item!;
  };

  const shotForCamera = (projectId: string, camera: string): Shot => {
    const found = book(projectId).find((s) => s.camera === camera);
    if (!found) k.fail('invalid-input', `There is no camera ${camera} in this shot book. Choose one that is.`);
    return found!;
  };

  /** Each camera's measures and how far they sit from the set’s median. */
  const consistencyOf = (projectId: string): SetConsistency => {
    const measured = book(projectId)
      .filter((s) => s.latestRender !== null && RENDER_MEASURES[s.id])
      .map((s) => ({ camera: s.camera, ...RENDER_MEASURES[s.id] }));
    const med = {
      exposureEv: measured.length ? round(median(measured.map((m) => m.exposureEv)), 2) : 0,
      whiteBalanceK: measured.length ? Math.round(median(measured.map((m) => m.whiteBalanceK))) : 0,
      contrast: measured.length ? round(median(measured.map((m) => m.contrast)), 3) : 0,
    };
    return {
      measuredAt: k.now(),
      median: med,
      cameras: measured.map((m) => {
        const outliers: string[] = [];
        if (measured.length >= 2) {
          if (Math.abs(m.exposureEv - med.exposureEv) > OUT_OF_LINE.exposureEv) outliers.push('Exposure');
          if (Math.abs(m.whiteBalanceK - med.whiteBalanceK) > OUT_OF_LINE.whiteBalanceK) outliers.push('White balance');
          if (Math.abs(m.contrast - med.contrast) > OUT_OF_LINE.contrast) outliers.push('Contrast');
        }
        return { ...m, outliers };
      }),
    };
  };

  const reviewNotes = (s: Shot, reviewId: string): ShotReviewNote[] => {
    const notes: Omit<ShotReviewNote, 'id' | 'state'>[] = [];
    const set = consistencyOf(s.projectId);
    const own = set.cameras.find((c) => c.camera === s.camera);
    if (own?.outliers.includes('Exposure')) {
      const by = round(own.exposureEv - set.median.exposureEv, 1);
      notes.push({
        topic: 'exposure',
        text: `Reads ${Math.abs(by)} EV ${by < 0 ? 'darker' : 'brighter'} than the set’s median. Worth matching before it goes to the client.`,
        weight: 'worth-a-look',
      });
    }
    if (own?.outliers.includes('White balance')) {
      const by = own.whiteBalanceK - set.median.whiteBalanceK;
      notes.push({
        topic: 'colour-temperature',
        text: `The light sits ${Math.abs(by)} K ${by > 0 ? 'cooler' : 'warmer'} than the set’s median, so this camera reads apart from the others.`,
        weight: 'worth-a-look',
      });
    }
    const pictureRef = k.state.explorer.find(
      (e) => e.projectId === s.projectId && e.section === 'references' && /\.(jpe?g|png)$/i.test(e.name),
    );
    if (pictureRef) {
      notes.push({
        topic: 'material',
        text: `Compared with ${pictureRef.name}: the lit faces match; the shaded faces read slightly warmer.`,
        weight: 'note',
      });
    }
    const rule = k.state.rules.find((r) => r.projectId === s.projectId && r.state === 'confirmed');
    if (rule) {
      notes.push({ topic: 'standing-rule', text: `Checked against the Standing Rule “${rule.text}” It holds in this render.`, weight: 'note' });
    }
    notes.push({
      topic: 'composition',
      text: 'The horizon sits close to the middle of the frame. A lower horizon would give the building more room.',
      weight: 'note',
    });
    return notes.map((n, i) => ({ ...n, id: `${reviewId}-n${i + 1}`, state: 'open' }));
  };

  return {
    sampleNotes: () => k.reply(() => SAMPLE_NOTES),

    readNotes: (projectId, { text, from }) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const body = normalise(text);
        if (!body) k.fail('invalid-input', 'Paste the client’s notes first.');
        const sender = from.trim() || 'Client';
        const id = k.store.nextId('other', 'intake');
        const inFull = body === normalise(SAMPLE_NOTES);
        const wallLocked = k.objects(projectId).some((o) => o.name === SAMPLE_CONFLICT_OBJECT && o.locked);
        const read: Omit<IntakeItem, 'id' | 'state'>[] = inFull
          ? SAMPLE_READING.map((item) => ({
              ...item,
              conflict: item.camera === 'C03' && wallLocked ? { with: 'locked-set' as const, text: SAMPLE_CONFLICT_TEXT } : null,
            }))
          : body.split('\n').map((line) => ({ text: line, camera: cameraIn(line), workKind: 'other' as const, conflict: null, proposedStep: null }));
        const intake: NotesIntake = {
          id,
          projectId,
          from: sender,
          receivedAt: k.now(),
          readInFull: inFull,
          items: read.map((item, i) => ({ ...item, id: `${id}-${i + 1}`, state: 'proposed' })),
        };
        area().intakes.unshift(intake);
        k.store.appendHistory({
          projectId,
          kind: 'request',
          summary: `Read client notes from ${sender} into ${intake.items.length} items. Nothing in the scene changed.`,
          person: k.person().name,
          role: 'coordinator',
        });
        k.touch(project.id, `Read client notes from ${sender}`);
        k.store.emit(['shots', 'history'], projectId);
        return intake;
      }),

    intake: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area().intakes.filter((i) => i.projectId === projectId);
      }),

    assignCamera: (intakeId, itemId, camera) =>
      k.reply(() => {
        const intake = intakeOf(intakeId);
        k.requireNotArchived(intake.projectId);
        const item = proposedItem(intake, itemId);
        shotForCamera(intake.projectId, camera);
        item.camera = camera;
        k.store.emit(['shots'], intake.projectId);
        return intake;
      }),

    acceptItem: (intakeId, itemId) =>
      k.reply(() => {
        const intake = intakeOf(intakeId);
        k.requireNotArchived(intake.projectId);
        const item = proposedItem(intake, itemId);
        if (!item.camera) k.fail('invalid-input', 'Choose a camera first.');
        const target = shotForCamera(intake.projectId, item.camera!);
        const note: ClientNote = {
          id: k.store.nextId('other', 'note'),
          text: item.text,
          from: intake.from,
          receivedAt: intake.receivedAt,
          state: 'open',
          conflict: item.conflict,
        };
        target.notes.push(note);
        item.state = 'accepted';
        k.store.emit(['shots'], intake.projectId);
        return intake;
      }),

    skipItem: (intakeId, itemId) =>
      k.reply(() => {
        const intake = intakeOf(intakeId);
        k.requireNotArchived(intake.projectId);
        proposedItem(intake, itemId).state = 'skipped';
        k.store.emit(['shots'], intake.projectId);
        return intake;
      }),

    review: (shotId) =>
      k.reply(() => {
        shot(shotId);
        return area().reviews.find((r) => r.shotId === shotId) ?? null;
      }),

    requestReview: (shotId) =>
      k.reply(() => {
        const s = shot(shotId);
        if (k.requireNotArchived(s.projectId).setting === 'nda') k.fail('nda', NDA_REVIEW);
        const id = k.store.nextId('other', 'review');
        const review: ShotReview = {
          id,
          shotId,
          reviewedAt: k.now(),
          against: {
            references: k.state.explorer.filter((e) => e.projectId === s.projectId && e.section === 'references').map((e) => e.name),
            rules: k.state.rules.filter((r) => r.projectId === s.projectId && r.state === 'confirmed').length,
          },
          notes: reviewNotes(s, id),
        };
        const reviews = area().reviews;
        const at = reviews.findIndex((r) => r.shotId === shotId);
        if (at >= 0) reviews.splice(at, 1);
        reviews.unshift(review);
        k.store.appendHistory({
          projectId: s.projectId,
          kind: 'request',
          summary: `Render review of ${s.camera} by the Creative Director. Advice only; the Shot was not changed.`,
          person: k.person().name,
          role: 'creative-director',
        });
        k.store.emit(['shots', 'history'], s.projectId);
        return review;
      }),

    setReviewNoteState: (reviewId, noteId, state) =>
      k.reply(() => {
        const review = area().reviews.find((r) => r.id === reviewId);
        if (!review) k.fail('not-found', `There is no review ${reviewId}.`);
        const note = review!.notes.find((n) => n.id === noteId);
        if (!note) k.fail('not-found', `There is no note ${noteId} in this review.`);
        k.requireNotArchived(shot(review!.shotId).projectId);
        note!.state = state;
        k.store.emit(['shots'], shot(review!.shotId).projectId);
        return review!;
      }),

    consistency: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return consistencyOf(projectId);
      }),

    renders: (shotId) =>
      k.reply((): ShotRender[] => {
        const s = shot(shotId);
        if (!s.latestRender) return [];
        const count = Math.min(5, s.revisionRounds + 1);
        const scene = /^(.*)_v(\d+)\.max$/.exec(s.renderedFromScene);
        const stem = scene ? scene[1] : s.renderedFromScene.replace(/\.max$/, '');
        const sceneVersion = scene ? Number(scene[2]) : null;
        const earlier = EARLIER_PICTURES[s.projectId] ?? [];
        const latestAt = new Date(s.renderedAt).getTime();
        return Array.from({ length: count }, (_, back) => {
          const version = count - back;
          const sceneFileName =
            sceneVersion === null ? s.renderedFromScene : `${stem}_v${String(Math.max(1, sceneVersion - back)).padStart(2, '0')}.max`;
          const file = earlier.length ? earlier[(back - 1 + earlier.length) % earlier.length] : null;
          return {
            version,
            fileName: `${stem}_${s.camera}_v${String(version).padStart(2, '0')}.png`,
            sceneFileName,
            renderedAt: new Date(latestAt - back * 2 * DAY).toISOString(),
            media: back === 0 ? s.latestRender : file ? media(file, `Camera ${s.camera}, version ${version}`) : null,
          };
        });
      }),
  };
}
