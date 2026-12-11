// Set consistency: exposure, white balance and contrast of each camera's finished render, against the set's median.

import { Camera, TriangleAlert } from 'lucide-react';
import type { Project, SetConsistency } from '../../../guard/types';
import { useGuardQuery } from '../../../guard/react';
import { DataTable, EmptyState, QueryBoundary, Skeleton, When, type DataTableColumn } from '../../../components';
import { CONSISTENCY_LINE, contrastText, evText, kelvinText, signed } from './shotText';

type Row = SetConsistency['cameras'][number];

function Measure({ value, distance, out }: { value: string; distance: string; out: boolean }) {
  return (
    <span className={['consistency__measure', out ? 'is-out' : ''].filter(Boolean).join(' ')}>
      <span className="num">{value}</span>
      <span className="consistency__distance num">{distance}</span>
    </span>
  );
}

export function SetConsistencyView({ project }: { project: Project }) {
  const query = useGuardQuery((g) => g.shots.consistency(project.id), [project.id], ['shots']);

  return (
    <section className="consistency" aria-label="Set consistency" data-view="consistency">
      <QueryBoundary query={query} label="Measuring the set" skeleton={<Skeleton lines={8} />}>
        {(set) => {
          if (set.cameras.length < 2) {
            return (
              <EmptyState
                icon={Camera}
                title="Fewer than two cameras have finished renders"
                text="Consistency compares the finished renders of a set with each other. It appears here once two cameras have been rendered."
              />
            );
          }
          const { median } = set;
          const columns: DataTableColumn<Row>[] = [
            { key: 'camera', header: 'Camera', width: 96, render: (r) => <span className="consistency__camera">{r.camera}</span> },
            {
              key: 'exposure',
              header: 'Exposure',
              render: (r) => (
                <Measure value={evText(r.exposureEv)} distance={signed(r.exposureEv - median.exposureEv, 1)} out={r.outliers.includes('Exposure')} />
              ),
            },
            {
              key: 'white-balance',
              header: 'White balance',
              render: (r) => (
                <Measure
                  value={kelvinText(r.whiteBalanceK)}
                  distance={signed(r.whiteBalanceK - median.whiteBalanceK, 0)}
                  out={r.outliers.includes('White balance')}
                />
              ),
            },
            {
              key: 'contrast',
              header: 'Contrast',
              render: (r) => (
                <Measure value={contrastText(r.contrast)} distance={signed(r.contrast - median.contrast, 2)} out={r.outliers.includes('Contrast')} />
              ),
            },
            {
              key: 'line',
              header: 'In line with the set',
              width: '30%',
              render: (r) =>
                r.outliers.length > 0 ? (
                  <span className="consistency__out" data-outlier={r.camera}>
                    <TriangleAlert size={14} strokeWidth={1.75} aria-hidden />
                    Out of line: {r.outliers.join(', ').toLowerCase()}
                  </span>
                ) : (
                  <span className="consistency__in">In line</span>
                ),
            },
          ];
          const out = set.cameras.filter((c) => c.outliers.length > 0).length;
          return (
            <>
              <div className="consistency__head">
                <p className="consistency__line">{CONSISTENCY_LINE}</p>
                <p className="consistency__median num">
                  <span data-testid="consistency-median">
                    Set median: {evText(median.exposureEv)} · {kelvinText(median.whiteBalanceK)} · contrast {contrastText(median.contrast)}
                    {' · '}
                    {out === 0 ? 'every camera in line' : `${out} out of line`}
                  </span>
                  {' · measured '}
                  <When iso={set.measuredAt} />
                </p>
              </div>
              <DataTable
                caption="Set consistency, one row per camera"
                columns={columns}
                rows={set.cameras}
                rowKey={(r) => r.camera}
                density="compact"
                className="consistency__table"
              />
            </>
          );
        }}
      </QueryBoundary>
    </section>
  );
}
