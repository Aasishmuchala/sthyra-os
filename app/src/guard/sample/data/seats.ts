import type { Person, Seat } from '../../types';
import type { Clock } from './clock';

export const MEERA: Person = { seatId: 'seat-01', name: 'Meera' };
export const DEV: Person = { seatId: 'seat-02', name: 'Dev' };
export const ANIKA: Person = { seatId: 'seat-03', name: 'Anika' };

export function seedSeats(c: Clock): Seat[] {
  return [
    { id: 'seat-01', person: MEERA, workstation: 'WS-01', current: true, lastActiveAt: c.min(1) },
    { id: 'seat-02', person: DEV, workstation: 'WS-02', current: false, lastActiveAt: c.h(2) },
    { id: 'seat-03', person: ANIKA, workstation: 'WS-03', current: false, lastActiveAt: c.d(1) },
  ];
}
