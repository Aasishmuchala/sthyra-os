// The Film tab's fixed sentences.

export const APPS_SENTENCE = 'Each is a separate app on this workstation. Sthyra OS opens it with the Project loaded.';

export const APPS_SAMPLE_LINE = 'On sample data nothing opens: the time and a History line are recorded.';

export const CLIPS_SENTENCE = 'A Finish clip can go to a client. A Concept clip is watermarked and never does.';

export const STORYBOARD_SENTENCE = 'The shots of the film in order. Move a shot to change the order.';

export const PATH_SENTENCE = 'Each animated camera, checked frame by frame for clipping, speed spikes, its frame range and flicker.';

export const CLIP_SENT_TOAST = 'Marked as sent. This is sample data: nothing left the studio.';

/** 12 → "0:12"; 75 → "1:15". */
export function clipLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
