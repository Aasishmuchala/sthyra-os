// Outputs by camera: on the tab, one row per camera with its versions as a strip; in the sheet (?outputs=<camera>),
// the strip again with two versions put side by side.

import { useState } from 'react';
import { Images } from 'lucide-react';
import type { CameraOutputs } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { CompareFrame, EmptyState, KeyValue, Picture, QueryBoundary, Sheet, Skeleton, When, useUnknownParam } from '../../../components';
import './Outputs.css';

type Version = CameraOutputs['versions'][number];

const versionName = (v: Version) => `v${v.version}`;

/** The tab's outputs: every camera, newest version first. */
export function OutputsSection({ projectId, onOpen }: { projectId: string; onOpen: (camera: string) => void }) {
  const outputs = useGuardQuery((g) => g.render.outputs(projectId), [projectId], ['render', 'shots']);
  return (
    <QueryBoundary query={outputs} label="Loading the outputs" skeleton={<Skeleton lines={4} />}>
      {(list) =>
        list.length === 0 ? (
          <EmptyState
            size="sm"
            icon={Images}
            title="No renders yet"
            text="Finished renders appear here by camera, newest version first."
          />
        ) : (
          <ul className="render-outputs" aria-label="Outputs by camera">
            {list.map((camera) => (
              <li key={camera.camera} className="render-outputs__row" data-camera={camera.camera}>
                <div className="render-outputs__head">
                  <button type="button" className="render-outputs__open" onClick={() => onOpen(camera.camera)}>
                    Camera {camera.camera}
                  </button>
                  <span className="render-outputs__count num">
                    {camera.versions.length === 1 ? '1 version' : `${camera.versions.length} versions`}
                  </span>
                </div>
                {/* The strip is a second, mouse-only way to open the camera; the camera's name is the keyboard way. */}
                <button type="button" className="render-strip" onClick={() => onOpen(camera.camera)} tabIndex={-1} aria-hidden="true">
                  {camera.versions.map((v) => (
                    <span key={v.version} className="render-strip__item">
                      <Picture media={v.media} ratio="16/9" placeholderLabel={versionName(v)} className="render-strip__picture" />
                      <span className="render-strip__label num">{versionName(v)}</span>
                    </span>
                  ))}
                </button>
              </li>
            ))}
          </ul>
        )
      }
    </QueryBoundary>
  );
}

/** One camera's outputs, with two versions side by side. */
export function OutputsSheet({ projectId, camera, onClose }: { projectId: string; camera: string; onClose: () => void }) {
  const outputs = useGuardQuery((g) => g.render.outputs(projectId), [projectId], ['render', 'shots']);
  const found = outputs.data?.find((o) => o.camera === camera) ?? null;
  const unknown = outputs.data !== undefined && !found;
  useUnknownParam(camera, unknown, `Camera ${camera} has no outputs in this Project.`, onClose);
  if (unknown) return null;

  return (
    <Sheet open onClose={onClose} title={`Camera ${camera}`} label="Outputs" side="right" width={760} dataSheet="render-outputs">
      <QueryBoundary query={outputs} label="Loading the outputs" skeleton={<Skeleton lines={6} />}>
        {() => (found ? <CameraCompare key={found.camera} outputs={found} /> : null)}
      </QueryBoundary>
    </Sheet>
  );
}

function CameraCompare({ outputs }: { outputs: CameraOutputs }) {
  const versions = outputs.versions;
  // Two chosen versions; the newest two to start with.
  const [chosen, setChosen] = useState<number[]>(versions.slice(0, 2).map((v) => v.version));

  const toggle = (n: number) =>
    setChosen((prev) => {
      if (prev.includes(n)) return prev.length > 1 ? prev.filter((x) => x !== n) : prev;
      return prev.length < 2 ? [...prev, n] : [prev[1], n];
    });

  const picked = versions.filter((v) => chosen.includes(v.version)).sort((a, b) => a.version - b.version);
  const [older, newer] = picked;

  return (
    <div className="render-compare">
      <div className="render-compare__strip" role="group" aria-label="Versions">
        {versions.map((v) => {
          const on = chosen.includes(v.version);
          return (
            <button
              key={v.version}
              type="button"
              className={['render-compare__version', on ? 'is-chosen' : ''].filter(Boolean).join(' ')}
              aria-pressed={on}
              onClick={() => toggle(v.version)}
            >
              <Picture media={v.media} ratio="16/9" placeholderLabel={versionName(v)} className="render-strip__picture" />
              <span className="render-compare__version-text">
                <span className="num">{versionName(v)}</span> <When iso={v.renderedAt} className="tone-muted" />
              </span>
            </button>
          );
        })}
      </div>

      {versions.length < 2 ? (
        <>
          <Picture media={versions[0].media} ratio="16/9" className="render-compare__single" />
          <p className="render-compare__caption tone-muted">One version so far. The next render of this camera appears beside it.</p>
        </>
      ) : older && newer ? (
        <>
          <p className="render-compare__caption" data-testid="compare-caption">
            <span className="num">{versionName(older)}</span> on the left, <span className="num">{versionName(newer)}</span> on the right. Choose
            any two versions above.
          </p>
          <CompareFrame before={older.media} after={newer.media} labels={[versionName(older), versionName(newer)]} subject="render" />
          <div className="render-compare__facts">
            {[older, newer].map((v) => (
              <KeyValue
                key={v.version}
                layout="stacked"
                rows={[
                  { label: versionName(v), value: <code className="render-path">{v.fileName}</code> },
                  { label: 'Rendered', value: <When iso={v.renderedAt} /> },
                  { label: 'Render job', value: v.jobId ?? <span className="tone-muted">Not from a job in this queue</span> },
                ]}
              />
            ))}
          </div>
        </>
      ) : (
        <p className="render-compare__caption tone-muted">Choose two versions above to put them side by side.</p>
      )}
    </div>
  );
}
