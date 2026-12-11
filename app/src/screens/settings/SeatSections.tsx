// Seats, with this Seat's person and workstation renamed in place; and About, with "Run set-up again".

import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { RotateCcw } from 'lucide-react';
import type { Seat } from '../../guard/types';
import { useGuardAction, useGuardQuery } from '../../guard/react';
import {
  Button,
  DataTable,
  KeyValue,
  Notice,
  QueryBoundary,
  SampleTag,
  SectionLabel,
  Skeleton,
  Tag,
  TextField,
  When,
  useToast,
  type DataTableColumn,
} from '../../components';

const seatColumns: DataTableColumn<Seat>[] = [
  {
    key: 'person',
    header: 'Person',
    render: (s) => (
      <span className="settings-seat">
        {s.person.name}
        {s.current && <Tag tone="accent">This Seat</Tag>}
      </span>
    ),
  },
  { key: 'workstation', header: 'Workstation', render: (s) => s.workstation },
  { key: 'active', header: 'Last active', render: (s) => <When iso={s.lastActiveAt} /> },
];

export function SeatsSection({ seats }: { seats: Seat[] }) {
  const current = seats.find((s) => s.current) ?? null;
  return (
    <section className="settings__section" aria-labelledby="settings-seats">
      <SectionLabel id="settings-seats">Seats</SectionLabel>
      <p className="settings__sentence">One person on one workstation.</p>
      {current && <RenameSeat key={`${current.person.name}|${current.workstation}`} seat={current} />}
      <DataTable caption="Seats" columns={seatColumns} rows={seats} rowKey={(s) => s.id} />
    </section>
  );
}

function RenameSeat({ seat }: { seat: Seat }) {
  const toast = useToast();
  const [person, setPerson] = useState(seat.person.name);
  const [workstation, setWorkstation] = useState(seat.workstation);
  const rename = useGuardAction((g, personName: string, station: string) => g.setup.nameSeat({ personName, workstation: station }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await rename.run(person, workstation)) toast.show('This Seat is renamed.', 'ok');
  };

  return (
    <form className="seat-rename" onSubmit={(event) => void submit(event)} aria-label="Rename this Seat">
      <TextField label="This Seat's person" value={person} onChange={setPerson} />
      <TextField label="This Seat's workstation" value={workstation} onChange={setWorkstation} />
      <Button type="submit" variant="secondary" pending={rename.pending} className="seat-rename__button">
        Rename
      </Button>
      {rename.error && (
        <p className="field__error seat-rename__error" role="alert">
          {rename.error.message}
        </p>
      )}
    </form>
  );
}

export function AboutSection() {
  const navigate = useNavigate();
  const query = useGuardQuery((g) => g.settings.about(), [], ['settings', 'library']);
  const restart = useGuardAction((g) => g.setup.restart());

  return (
    <section className="settings__section" aria-labelledby="settings-about">
      <SectionLabel id="settings-about" aside={<SampleTag />}>
        About
      </SectionLabel>
      <QueryBoundary query={query} label="Loading About" skeleton={<Skeleton lines={5} />}>
        {(about) => (
          <KeyValue
            rows={[
              { label: 'Sthyra OS', value: <span className="num">{about.appVersion}</span> },
              { label: 'Guard', value: <span className="num">{about.guardVersion}</span> },
              { label: 'Bridge', value: about.bridge },
              { label: 'Data folder', value: <span className="settings-path">{about.dataFolder}</span> },
              { label: 'Library items indexed', value: <span className="num">{about.indexedItems.toLocaleString('en-US')}</span> },
            ]}
          />
        )}
      </QueryBoundary>
      <div className="settings-about__setup">
        <Button
          icon={RotateCcw}
          pending={restart.pending}
          onClick={async () => {
            if (await restart.run()) navigate('/welcome');
          }}
        >
          Run set-up again
        </Button>
        <span className="settings__sentence">Walks the six set-up steps again. Nothing is lost: keys, folders and Projects stay as they are.</span>
      </div>
      {restart.error && <Notice tone="danger" title="Set-up could not be started">{restart.error.message}</Notice>}
    </section>
  );
}
