// The Role sheet (`?role=`): what a Role does, its ceiling and scope, its model, what it may call and its instructions.

import { useEffect, useRef } from 'react';
import type { RoleSetting } from '../../guard/types';
import { useGuardQuery } from '../../guard/react';
import { modelLabels, roleLabels } from '../../guard/labels';
import { KeyValue, LevelTag, QueryBoundary, SectionLabel, Sheet, Skeleton, Tag, useToast } from '../../components';
import { CEILING_SENTENCE } from './settingsText';

interface RoleSheetProps {
  roleId: string;
  onClose: () => void;
}

export function RoleSheet({ roleId, onClose }: RoleSheetProps) {
  const toast = useToast();
  const query = useGuardQuery((g) => g.settings.get(), [], ['settings']);
  const role = query.data?.roles.find((r) => r.role === roleId);
  const unknown = query.data !== undefined && !role;

  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (!unknown || reported.current === roleId) return;
    reported.current = roleId;
    toast.show('There is no such Role.', 'danger');
    onClose();
  }, [unknown, roleId, toast, onClose]);

  if (unknown) return null;

  return (
    <Sheet
      open
      onClose={onClose}
      title={role ? roleLabels[role.role] : 'Role'}
      label="Role"
      side="right"
      width={520}
      dataSheet="role"
    >
      <QueryBoundary
        query={{ ...query, data: role }}
        label="Loading the Role"
        skeleton={
          <div className="role-sheet">
            <Skeleton lines={2} />
            <Skeleton lines={4} />
          </div>
        }
      >
        {(loaded) => <RoleBody role={loaded} />}
      </QueryBoundary>
    </Sheet>
  );
}

function RoleBody({ role }: { role: RoleSetting }) {
  return (
    <div className="role-sheet">
      <p className="role-sheet__does">{role.does}</p>

      <KeyValue
        rows={[
          { label: 'Ceiling', value: role.ceiling },
          { label: 'Scope', value: role.scope ?? <span className="tone-muted">No limit beyond its ceiling</span> },
          { label: 'Model', value: modelLabels[role.model] },
          { label: 'Arrives', value: `Stage ${role.arrivesAtStage}` },
        ]}
      />
      <p className="role-sheet__ceiling">{CEILING_SENTENCE}</p>

      <section className="role-sheet__section" aria-label="What it may call">
        <SectionLabel as="h3" aside={<span className="num tone-muted">{role.calls.length}</span>}>
          What it may call
        </SectionLabel>
        {role.calls.length === 0 ? (
          <p className="tone-muted">Nothing. This Role only writes text.</p>
        ) : (
          <ul className="role-calls">
            {role.calls.map((call) => (
              <li key={call.action} className="role-calls__row">
                <span className="role-calls__text">
                  <span className="role-calls__label">{call.label}</span>
                  <code className="role-calls__action">{call.action}</code>
                </span>
                <LevelTag level={call.level} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="role-sheet__section" aria-label="Instructions">
        <SectionLabel as="h3" aside={<Tag>Read-only</Tag>}>
          Instructions
        </SectionLabel>
        <p className="role-sheet__instructions">{role.instructions}</p>
      </section>
    </div>
  );
}
