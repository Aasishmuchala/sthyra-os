// Delivery (T14), member `delivery`: the delivery pack with its Licence Note report, and client review hand-offs.
// Correctness-critical: a Concept is never in a pack or a review, whatever was switched on before it became one;
// an item with no Licence Note is never built over without the person's acknowledgement, given for that build only.

import type { DeliveryMethods } from '../../client';
import type { DeliveryPack, Picture, Project, ReviewHandoff, SceneDependency } from '../../types';
import type { Kernel } from '../kernel';
import { makeClock } from '../data/clock';
import { CONCEPT_EXCLUDED_REASON, DELIVERY_FOLDER, seedReviews } from '../data/delivery';

interface DeliveryArea {
  /** Pictures a person switched off, per Project. Everything else that is not a Concept is in. */
  excluded: Record<string, string[]>;
  /** Every folder a pack was written to, per Project, so none is ever written twice. */
  written: Record<string, string[]>;
  last: Record<string, { builtAt: string; folder: string }>;
  reviews: Record<string, ReviewHandoff[]>;
}

const joinNames = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export function createDelivery(k: Kernel): DeliveryMethods {
  // The Library records use by Project name; a renamed Project still owns what it used under its first name.
  const firstNames: Record<string, string> = Object.fromEntries(k.state.projects.map((p) => [p.id, p.name]));

  const area = () =>
    k.area<DeliveryArea>('delivery', () => ({ excluded: {}, written: {}, last: {}, reviews: seedReviews(makeClock(k.clock())) }));

  const pictureIn = (project: Project, pictureId: string): Picture => {
    const picture = k.state.pictures.find((p) => p.id === pictureId && p.projectId === project.id);
    if (!picture) k.fail('not-found', `There is no picture ${pictureId} in ${project.name}.`);
    return picture!;
  };

  const finalsOf = (project: Project): DeliveryPack['finals'] => {
    const off = area().excluded[project.id] ?? [];
    return k.state.pictures
      .filter((p) => p.projectId === project.id)
      .map((p) => {
        // Read the label now, not when it was switched: a Finish kept as a Concept since is out.
        const concept = p.label === 'concept';
        return {
          pictureId: p.id,
          title: p.title,
          camera: p.camera,
          label: p.label,
          included: !concept && !off.includes(p.id),
          excludedReason: concept ? CONCEPT_EXCLUDED_REASON : null,
        };
      });
  };

  const licenceReportOf = (project: Project): DeliveryPack['licenceReport'] =>
    k.state.library
      .filter((item) => item.usedIn.includes(project.name) || item.usedIn.includes(firstNames[project.id] ?? project.name))
      .map((item) => {
        const note = item.licenceNote;
        return {
          itemId: item.id,
          name: item.name,
          kind: item.kind,
          source: note?.source ?? '',
          licence: note?.licence ?? '',
          account: note?.account ?? null,
          date: note?.date ?? '',
          flag: !note ? ('source-unknown' as const) : item.generated ? ('generated-asset' as const) : ('ok' as const),
        };
      });

  const sceneFilesOf = (project: Project, dependencies: SceneDependency[]): DeliveryPack['sceneFiles'] => {
    const scenes = k.state.explorer.filter((e) => e.projectId === project.id && e.section === 'scenes');
    const attached = project.attachedScene ? scenes.filter((e) => e.name === project.attachedScene!.fileName) : scenes;
    const rows = new Map<string, DeliveryPack['sceneFiles'][number]>();
    for (const scene of attached) rows.set(scene.name, { fileName: scene.name, sizeBytes: scene.sizeBytes, state: 'gathered' });
    for (const d of dependencies) {
      rows.set(d.fileName, {
        fileName: d.fileName,
        sizeBytes: d.sizeBytes ?? 0,
        state: d.state === 'found' ? 'gathered' : d.state,
      });
    }
    return [...rows.values()];
  };

  const packOf = (project: Project, dependencies: SceneDependency[], historyEntries?: number): DeliveryPack => {
    const last = area().last[project.id];
    return {
      projectId: project.id,
      finals: finalsOf(project),
      licenceReport: licenceReportOf(project),
      sceneFiles: sceneFilesOf(project, dependencies),
      historyEntries: historyEntries ?? k.store.readHistory(project.id).length,
      builtAt: last?.builtAt ?? null,
      folder: last?.folder ?? null,
    };
  };

  /** The files the scene depends on, as Scene, Files shows them. */
  const dependenciesOf = async (projectId: string): Promise<SceneDependency[]> => {
    await k.reply(() => k.project(projectId));
    return k.guard().scene.dependencies(projectId);
  };

  const newFolder = (project: Project): string => {
    const written = (area().written[project.id] ??= []);
    const base = `${project.folder}\\${DELIVERY_FOLDER}\\${k.now().slice(0, 10)}`;
    let folder = base;
    for (let n = 2; written.includes(folder); n += 1) folder = `${base}_${n}`;
    written.push(folder);
    return folder;
  };

  return {
    pack: async (projectId) => {
      const dependencies = await dependenciesOf(projectId);
      return k.reply(() => packOf(k.project(projectId), dependencies));
    },

    setIncluded: async (projectId, pictureId, included) => {
      const dependencies = await dependenciesOf(projectId);
      return k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const picture = pictureIn(project, pictureId);
        if (included && picture.label === 'concept') k.fail('concept-not-deliverable', CONCEPT_EXCLUDED_REASON);
        const off = (area().excluded[projectId] ??= []);
        const at = off.indexOf(pictureId);
        if (included && at >= 0) off.splice(at, 1);
        if (!included && at < 0) off.push(pictureId);
        k.store.emit(['delivery'], projectId);
        return packOf(project, dependencies);
      });
    },

    build: async (projectId, options) => {
      const dependencies = await dependenciesOf(projectId);
      return k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const report = licenceReportOf(project);
        const unknown = report.filter((r) => r.flag === 'source-unknown').map((r) => r.name);
        // The acknowledgement holds for this build only, and only the boolean true gives it.
        if (unknown.length > 0 && options?.acknowledgeUnknownSources !== true) {
          k.fail(
            'unknown-sources-in-pack',
            `${unknown.length} ${unknown.length === 1 ? 'item has' : 'items have'} no Licence Note: ${joinNames(unknown)}. Confirm that you know before building the pack.`,
            { names: unknown },
          );
        }
        // Building never archives and never brings an archived Project back.
        const exported = k.store.readHistory(projectId).length;
        const folder = newFolder(project);
        area().last[projectId] = { builtAt: k.now(), folder };
        const pack = packOf(project, dependencies, exported);
        const finals = pack.finals.filter((f) => f.included);
        const problems = pack.sceneFiles.filter((f) => f.state !== 'gathered').length;
        const parts = [
          `Built the delivery pack in ${folder}.`,
          finals.length === 0 ? 'No finals.' : `Finals: ${joinNames(finals.map((f) => f.title))}.`,
          `Licence Note report: ${report.length} Library ${report.length === 1 ? 'item' : 'items'}${unknown.length > 0 ? `, ${unknown.length} with no Licence Note, acknowledged` : ''}.`,
          `Scene files: ${pack.sceneFiles.length}${problems > 0 ? `, ${problems} not gathered` : ''}.`,
          `${exported} History entries exported. Nothing was overwritten.`,
        ];
        k.store.appendHistory({ projectId, kind: 'delivery', summary: parts.join(' '), person: k.person().name });
        k.touch(projectId, 'Delivery pack built');
        k.store.emit(['delivery', 'history'], projectId);
        return pack;
      });
    },

    reviews: (projectId) =>
      k.reply(() => {
        k.project(projectId);
        return [...(area().reviews[projectId] ?? [])].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
      }),

    sendForReview: (projectId, pictureIds) =>
      k.reply(() => {
        const project = k.requireNotArchived(projectId);
        const ids = [...new Set(pictureIds)];
        if (ids.length === 0) k.fail('invalid-input', 'Choose at least one picture to send for review.');
        const pictures = ids.map((id) => pictureIn(project, id));
        const concepts = pictures.filter((p) => p.label === 'concept');
        if (concepts.length > 0) {
          k.fail('concept-not-deliverable', `${CONCEPT_EXCLUDED_REASON} Take ${joinNames(concepts.map((p) => p.title))} out of the review.`);
        }
        const now = k.now();
        const person = k.person().name;
        for (const p of pictures) p.sentToClientAt = now;
        const handoff: ReviewHandoff = {
          id: k.store.nextId('other', 'rv'),
          sentAt: now,
          sentBy: person,
          pictureTitles: pictures.map((p) => p.title),
          state: 'sent',
          comments: 0,
        };
        (area().reviews[projectId] ??= []).unshift(handoff);
        k.store.appendHistory({
          projectId,
          kind: 'delivery',
          summary: `Sent ${pictures.length === 1 ? 'one picture' : `${pictures.length} pictures`} to the client for review through Sthyra Desk: ${joinNames(handoff.pictureTitles)}. Sample data: nothing left the studio.`,
          person,
        });
        k.touch(projectId, 'Sent for client review');
        k.store.emit(['delivery', 'pictures', 'history'], projectId);
        return handoff;
      }),
  };
}
