// Studio standards: what the Scene tab's standards check reads, by group, each switched on or off.

import { useState, type FormEvent } from 'react';
import { ListChecks, Trash2 } from 'lucide-react';
import type { Standard, StandardGroup } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import { standardGroupLabels } from '../../guard/labels';
import { Button, EmptyState, IconButton, QueryBoundary, SectionLabel, Select, Skeleton, Switch, TextField, useToast } from '../../components';

const GROUPS = Object.keys(standardGroupLabels) as StandardGroup[];
const groupOptions = GROUPS.map((value) => ({ value, label: standardGroupLabels[value] }));

export function StandardsSection() {
  const query = useGuardQuery((g) => g.settings.standards(), [], ['settings']);
  return (
    <section className="settings__section" aria-labelledby="settings-standards">
      <SectionLabel id="settings-standards" aside={query.data && <span className="num tone-muted">{query.data.filter((s) => s.enabled).length} on</span>}>
        Studio standards
      </SectionLabel>
      <p className="settings__sentence">The Scene tab checks the Attached Scene against every standard that is on. A standard that is off is kept and not checked.</p>
      <QueryBoundary query={query} label="Loading the studio standards" skeleton={<Skeleton lines={5} />}>
        {(standards) => <StandardsList standards={standards} />}
      </QueryBoundary>
      <AddStandard />
    </section>
  );
}

function StandardsList({ standards }: { standards: Standard[] }) {
  const toast = useToast();
  const setEnabled = useGuardAction((g, id: string, enabled: boolean) => g.settings.setStandardEnabled(id, enabled));
  // `removeStandard` answers nothing, so success is told by the action resolving `true` here.
  const remove = useGuardAction(async (g, id: string) => {
    await g.settings.removeStandard(id);
    return true;
  });

  if (standards.length === 0) {
    return (
      <EmptyState
        icon={ListChecks}
        size="sm"
        title="No studio standards yet."
        text="Add one below. The Scene tab's standards check reads this list."
      />
    );
  }

  return (
    <div className="standards">
      {GROUPS.map((group) => {
        const rows = standards.filter((s) => s.group === group);
        if (rows.length === 0) return null;
        return (
          <div key={group} className="standards__group" role="group" aria-label={standardGroupLabels[group]}>
            <h3 className="standards__group-label label">{standardGroupLabels[group]}</h3>
            <ul className="standards__list">
              {rows.map((standard) => (
                <li key={standard.id} className="standards__row">
                  <Switch
                    label={standard.text}
                    checked={standard.enabled}
                    onChange={(enabled) => void setEnabled.run(standard.id, enabled)}
                  />
                  <IconButton
                    size="sm"
                    icon={Trash2}
                    label={`Remove: ${standard.text}`}
                    onClick={async () => {
                      if (await remove.run(standard.id)) toast.show('The standard is removed.', 'ok');
                    }}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {(setEnabled.error ?? remove.error) && <p className="field__error">{(setEnabled.error ?? remove.error)!.message}</p>}
    </div>
  );
}

function AddStandard() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [group, setGroup] = useState<StandardGroup>('naming');
  const add = useGuardAction((g, value: string, into: StandardGroup) => g.settings.addStandard(value, into));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const added = await add.run(text, group);
    if (added) {
      setText('');
      toast.show(`Added to ${standardGroupLabels[added.group]}.`, 'ok');
    }
  };

  return (
    <form className="standards-add" onSubmit={(event) => void submit(event)} aria-label="Add a studio standard">
      <TextField
        className="standards-add__text"
        label="New standard"
        value={text}
        placeholder="Every material name starts with its Project code."
        error={add.error?.message}
        onChange={(value) => {
          setText(value);
          if (add.error) add.clearError();
        }}
      />
      <Select className="standards-add__group" label="Group" options={groupOptions} value={group} onChange={(value) => setGroup(value as StandardGroup)} />
      <Button type="submit" variant="secondary" pending={add.pending} className="standards-add__button">
        Add the standard
      </Button>
    </form>
  );
}
