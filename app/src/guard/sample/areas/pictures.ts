// Pictures (T8), on member `pictures`: what a picture can be made from, making a Finish or a Concept through a
// Quote, and keeping a Finish whose outlines moved as a Concept. No method turns a Concept into a Finish.

import type { PicturesAreaMethods } from '../../client';
import type { Picture, PictureSource, Refusal } from '../../types';
import type { Kernel } from '../kernel';
import { CONCEPT_REASON } from '../data/pictures';
import { FINISH_NEEDS_RENDER, OUTLINES_MOVED, PICTURE_PRICES, seedPictureSources, type StoredPictureSource } from '../data/picturesExtra';

interface PicturesArea {
  sources: StoredPictureSource[];
}

const MODELS = { higgsfield: { finish: 'Relight', concept: 'Sketch' } } as Record<string, Record<'finish' | 'concept', string>>;

export function createPictures(k: Kernel): PicturesAreaMethods {
  const area = () => k.area<PicturesArea>('pictures', () => ({ sources: seedPictureSources() }));

  const view = ({ id, kind, title, camera, fileName, media }: StoredPictureSource): PictureSource => ({ id, kind, title, camera, fileName, media });

  return {
    sources: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return area()
          .sources.filter((s) => s.projectId === projectId)
          .map(view);
      }),

    make: (projectId, input) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const source = area().sources.find((s) => s.id === input.sourceId && s.projectId === projectId);
        if (!source) k.fail('not-found', `There is no render or viewport grab ${input.sourceId} in ${project.name}.`);
        const src = source!;
        const instruction = input.instruction.trim();
        if (!instruction) k.fail('invalid-input', 'Write the instruction.');

        // A Finish keeps the architecture of a real render, so it never starts from a grab.
        if (input.label === 'finish' && src.kind === 'viewport-grab') {
          const refusal: Refusal = { code: 'finish-needs-render', reason: FINISH_NEEDS_RENDER, objectNames: [] };
          k.store.appendHistory({
            projectId,
            kind: 'refusal',
            summary: FINISH_NEEDS_RENDER,
            person: k.person().name,
            role: 'visualisation',
            level: 'add',
          });
          k.store.emit(['history'], projectId);
          return { status: 'refused' as const, refusal };
        }

        const label = input.label;
        const word = label === 'finish' ? 'Finish' : 'Concept';
        const from = src.camera ? `camera ${src.camera}` : src.title;
        return k.quote({
          projectId,
          role: 'visualisation',
          label: `${word} of ${from}`,
          connectorId: input.connectorId,
          amountCents: PICTURE_PRICES[label],
          sendsPicture: true,
          onRan: (quote) => {
            const concept = label === 'concept';
            const picture: Picture = {
              id: k.store.nextId('other', 'pic'),
              projectId,
              label,
              title: `${word} of ${from}`,
              camera: src.camera,
              media: src.media,
              madeNote: {
                sourceRender: src.kind === 'render' ? src.fileName : `Viewport grab: ${src.fileName}`,
                service: quote.connectorName,
                model: MODELS[quote.connectorId]?.[label] ?? null,
                instruction,
                costCents: quote.amountCents,
                date: k.now(),
              },
              watermarked: concept,
              preservationFlag: !concept && src.flagsFinish ? OUTLINES_MOVED : null,
              canSendToClient: !concept,
              cannotSendReason: concept ? CONCEPT_REASON : null,
              sentToClientAt: null,
            };
            k.state.pictures.unshift(picture);
            k.store.emit(['pictures'], projectId);
          },
        });
      }),

    relabelAsConcept: (pictureId) =>
      k.reply(() => {
        const picture = k.state.pictures.find((p) => p.id === pictureId);
        if (!picture) k.fail('not-found', `There is no picture ${pictureId}.`);
        const p = picture!;
        k.requireNotArchived(p.projectId);
        if (p.label !== 'finish') k.fail('invalid-state', `"${p.title}" is not a Finish. Only a Finish can be kept as a Concept.`);
        p.label = 'concept';
        p.watermarked = true;
        p.canSendToClient = false;
        p.cannotSendReason = CONCEPT_REASON;
        p.preservationFlag = null;
        k.store.appendHistory({
          projectId: p.projectId,
          kind: 'request',
          summary: `Kept "${p.title}" as a Concept instead of a Finish. It is watermarked and can never go to a client.`,
          person: k.person().name,
        });
        k.store.emit(['pictures', 'history'], p.projectId);
        return p;
      }),
  };
}
