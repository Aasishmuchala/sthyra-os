// The SDK document: the Extension contract, as sections.

import { useGuardQuery } from '../../guard/react';
import { EmptyState, QueryBoundary, Sheet } from '../../components';
import { SheetSkeleton } from './ExtensionSheet';

export function SdkSheet({ onClose }: { onClose: () => void }) {
  const query = useGuardQuery((g) => g.hub.sdk(), [], []);
  return (
    <Sheet open onClose={onClose} title="The Extension contract" label="Sthyra SDK" side="right" width={600} dataSheet="sdk">
      <QueryBoundary query={query} label="Loading the SDK document" skeleton={<SheetSkeleton />}>
        {(doc) =>
          doc.sections.length === 0 ? (
            <EmptyState size="sm" title="No sections yet" text="The Extension contract appears here once the Guard has it." />
          ) : (
          <div className="hub-sheet hub-doc hub-doc--sdk">
            {doc.sections.map((section, i) => (
              <section key={section.heading} className="hub-doc__part" aria-label={section.heading}>
                <h3 className="hub-doc__heading">
                  <span className="hub-doc__n num">{i + 1}</span>
                  {section.heading}
                </h3>
                <p className="hub-doc__body">{section.body}</p>
              </section>
            ))}
          </div>
          )
        }
      </QueryBoundary>
    </Sheet>
  );
}
