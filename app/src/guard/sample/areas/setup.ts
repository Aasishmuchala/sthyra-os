// Set-up (T13), member `setup`, and `settings.about`.
// Each run of set-up keeps two things the person does in it: naming this Seat and confirming the defaults.
// The other steps read the facts: the Guard runs, a 3ds Max window is found, the conversation key is present,
// a Library folder is linked. Only the 3ds Max, key and folders steps may be skipped.

import type { AboutMethods, SetupMethods } from '../../client';
import type { AboutSeat, SetupStatus, SetupStepId, Topic } from '../../types';
import { setupStepLabels } from '../../labels';
import { ABOUT, CONVERSATION_KEY, SETUP_STEPS, SKIPPABLE_STEPS } from '../data/setup';
import type { Kernel } from '../kernel';

interface SetupArea {
  complete: boolean;
  seatNamed: boolean;
  defaultsConfirmed: boolean;
  skipped: SetupStepId[];
}

type Step = SetupStatus['steps'][number];

export function createSetup(k: Kernel): SetupMethods & AboutMethods {
  const startsComplete = k.options.setupComplete !== false;
  const area = k.area<SetupArea>('setup', () => ({
    complete: startsComplete,
    seatNamed: startsComplete,
    defaultsConfirmed: startsComplete,
    skipped: [],
  }));

  // A first run is a new Seat: no conversation key has been stored on it yet.
  if (!startsComplete) {
    const key = k.state.keys.find((entry) => entry.id === CONVERSATION_KEY);
    if (key) key.present = false;
  }

  // The defaults are confirmed when the person sets the default setting or cap: core settings counts both,
  // and this run of set-up compares against the count when it began.
  let confirmationsAtStart = startsComplete ? -1 : k.state.defaultsConfirmations;
  const defaultsConfirmed = () => area.defaultsConfirmed || k.state.defaultsConfirmations > confirmationsAtStart;
  const emit = (topics: Topic[]) => k.store.emit(topics);

  const currentSeat = () => k.state.seats.find((s) => s.current) ?? k.state.seats[0];

  const linkedFolders = async (): Promise<number> => {
    try {
      return (await k.guard().library.folders()).length;
    } catch {
      return 0;
    }
  };

  const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-US')}`;

  function stepOf(id: SetupStepId, folders: number): Step {
    const skipped = area.skipped.includes(id);
    const settle = (met: boolean): Step['state'] => (met ? 'done' : skipped ? 'skipped' : 'to-do');
    switch (id) {
      case 'seat': {
        const seat = currentSeat();
        return {
          id,
          state: area.seatNamed ? 'done' : 'to-do',
          detail: area.seatNamed ? `${seat.person.name} on ${seat.workstation}.` : 'Name the person and the workstation.',
        };
      }
      case 'guard':
        return { id, state: 'done', detail: `Running, version ${ABOUT.guardVersion}.` };
      case 'max': {
        const windows = k.state.maxRunning ? k.state.maxWindows : [];
        const found = windows.length > 0;
        return {
          id,
          state: settle(found),
          detail: found
            ? `${windows[0].maxVersion} found, ${windows.length} ${windows.length === 1 ? 'window' : 'windows'} open.`
            : '3ds Max was not found on this workstation.',
        };
      }
      case 'key': {
        const key = k.state.keys.find((entry) => entry.id === CONVERSATION_KEY);
        const present = Boolean(key?.present);
        return {
          id,
          state: settle(present),
          detail: present ? `The ${key!.name} key is stored.` : `No ${key?.name ?? 'conversation'} key is stored yet.`,
        };
      }
      case 'folders':
        return {
          id,
          state: settle(folders > 0),
          detail: folders > 0 ? `${folders} Library ${folders === 1 ? 'folder is' : 'folders are'} linked.` : 'No Library folder is linked yet.',
        };
      case 'defaults': {
        const setting = k.state.defaultSetting === 'nda' ? 'NDA' : 'Cloud Allowed';
        return {
          id,
          state: defaultsConfirmed() ? 'done' : 'to-do',
          detail: `New Projects start as ${setting}, with a ${dollars(k.state.defaultCapCents)} monthly cap.`,
        };
      }
    }
  }

  const view = (folders: number): SetupStatus => ({
    complete: area.complete,
    steps: SETUP_STEPS.map((id) => stepOf(id, folders)),
    seat: currentSeat(),
  });

  /** Reads the linked folders first (another area), then answers through the kernel. */
  const answer = async (fn: (folders: number) => SetupStatus): Promise<SetupStatus> => {
    const folders = await linkedFolders();
    return k.reply(() => fn(folders));
  };

  return {
    status: () => answer(view),
    nameSeat: ({ personName, workstation }) =>
      answer((folders) => {
        const name = typeof personName === 'string' ? personName.trim() : '';
        const station = typeof workstation === 'string' ? workstation.trim() : '';
        if (!name || !station) k.fail('invalid-input', 'Type the name of the person and of the workstation.');
        const seat = currentSeat();
        // A new Person object: records that already hold the old one keep what they recorded.
        seat.person = { seatId: seat.person.seatId, name };
        seat.workstation = station;
        area.seatNamed = true;
        emit(['settings', 'setup']);
        return view(folders);
      }),
    skip: (stepId) =>
      answer((folders) => {
        if (!SKIPPABLE_STEPS.includes(stepId as SetupStepId)) {
          k.fail('invalid-input', 'Only finding 3ds Max, adding a key and linking folders can be left for later.');
        }
        if (!area.skipped.includes(stepId as SetupStepId)) area.skipped.push(stepId as SetupStepId);
        emit(['setup']);
        return view(folders);
      }),
    finish: () =>
      answer((folders) => {
        const left = view(folders).steps.filter((step) => step.state === 'to-do');
        if (left.length > 0) {
          k.fail('invalid-state', `Set-up is not finished. Still to do: ${left.map((s) => setupStepLabels[s.id]).join(', ')}.`, {
            steps: left.map((s) => s.id),
          });
        }
        area.complete = true;
        emit(['setup']);
        return view(folders);
      }),
    restart: () =>
      answer((folders) => {
        // Nothing is lost: keys, folders, the Seat's name and the defaults stay as they are.
        area.complete = false;
        area.seatNamed = false;
        area.defaultsConfirmed = false;
        confirmationsAtStart = k.state.defaultsConfirmations;
        area.skipped = [];
        emit(['setup']);
        return view(folders);
      }),
    about: () =>
      k.reply(
        (): AboutSeat => ({
          ...ABOUT,
          indexedItems: k.state.library.length,
        }),
      ),
  };
}
