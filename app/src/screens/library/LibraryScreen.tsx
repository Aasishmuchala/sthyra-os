import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { LibraryMatch, SourceClass } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { Screen, SegmentedControl } from '../../components';
import { MaterialsView, type ItemFilters } from './MaterialsView';
import { SourcesView } from './SourcesView';
import { HoldingView } from './HoldingView';
import { FoldersView } from './FoldersView';
import { VIEW_OPTIONS, type LibraryView } from './libraryText';
import './LibraryScreen.css';

export interface PictureMatchState {
  label: string;
  matches: LibraryMatch[];
}

const VIEWS = new Set<string>(VIEW_OPTIONS.map((o) => o.value));

/** The studio's own materials and assets, the Sources they come from, and the Holding Folder. */
export function LibraryScreen() {
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('view');
  const view: LibraryView = viewParam && VIEWS.has(viewParam) ? (viewParam as LibraryView) : 'items';

  const [filters, setFilters] = useState<ItemFilters>({ text: '', kind: 'all', sourceClass: '', unknownOnly: false });
  const [pictureMatch, setPictureMatch] = useState<PictureMatchState | null>(null);

  const search = useGuardQuery(
    (g) =>
      g.library.search({
        text: filters.text || undefined,
        kind: filters.kind === 'all' ? undefined : filters.kind,
        sourceClass: filters.sourceClass ? (filters.sourceClass as SourceClass) : undefined,
        sourceUnknownOnly: filters.unknownOnly || undefined,
      }),
    [filters.text, filters.kind, filters.sourceClass, filters.unknownOnly],
    ['library'],
  );
  const sources = useGuardQuery((g) => g.library.sources(), [], ['library', 'hub']);
  const holding = useGuardQuery((g) => g.library.holding(), [], ['library']);

  const setView = (next: LibraryView) => {
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (next === 'items') out.delete('view');
        else out.set('view', next);
        out.delete('item');
        return out;
      },
      { replace: true },
    );
  };

  const firstError = search.error ?? sources.error ?? holding.error;
  const state = search.data && sources.data && holding.data ? 'ready' : firstError ? 'error' : 'loading';

  return (
    <Screen
      id="library"
      title="Library"
      description="The studio's own materials and assets. Projects point to them and never own them."
      state={state}
      error={firstError}
    >
      <div className="library-views">
        <SegmentedControl label="Library view" options={VIEW_OPTIONS} value={view} onChange={setView} />
      </div>
      {view === 'items' && (
        <MaterialsView
          filters={filters}
          onFilters={setFilters}
          items={search.data ?? []}
          pictureMatch={pictureMatch}
          onPictureMatch={setPictureMatch}
        />
      )}
      {view === 'sources' && <SourcesView sources={sources.data ?? []} />}
      {view === 'holding' && <HoldingView items={holding.data ?? []} />}
      {view === 'folders' && <FoldersView />}
    </Screen>
  );
}
