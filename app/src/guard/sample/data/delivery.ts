// Delivery (T14): the client review hand-offs already made. A Concept is never in a delivery or a review.

import type { ReviewHandoff } from '../../types';
import type { Clock } from './clock';

export const CONCEPT_EXCLUDED_REASON = 'A Concept can never be delivered to a client.';

/** The folder a pack is written to, under the Project folder. A new one every time. */
export const DELIVERY_FOLDER = '_delivery';

export function seedReviews(c: Clock): Record<string, ReviewHandoff[]> {
  return {
    veranza: [
      {
        id: 'rv-vz-01',
        sentAt: c.d(1),
        sentBy: 'Meera',
        pictureTitles: ['Towers by the water, day'],
        state: 'comments-in',
        comments: 3,
      },
    ],
    alder: [
      {
        id: 'rv-al-01',
        sentAt: c.d(2),
        sentBy: 'Anika',
        pictureTitles: ['Villa and pool, day'],
        state: 'closed',
        comments: 2,
      },
    ],
    birchfield: [
      {
        id: 'rv-bf-01',
        sentAt: c.d(1),
        sentBy: 'Meera',
        pictureTitles: ['Clubhouse at dusk'],
        state: 'sent',
        comments: 0,
      },
    ],
  };
}
