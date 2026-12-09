// The composer: the three suggested requests, the message box, attachments and Send.

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, FileText, Paperclip, X } from 'lucide-react';
import type { AttachmentInput, Project } from '../../../guard/types';
import type { SendInput } from '../../../guard/client';
import { useGuardAction, useGuardQuery } from '../../../guard/react';
import { Button, IconButton, TextArea } from '../../../components';
import { mediaUrl } from '../../../lib/media';
import './Composer.css';

interface Chip {
  key: string;
  fileName: string;
  /** A blob: address for pictures, so they can be previewed. */
  previewSrc: string | null;
}

const SEND_REASON = 'Write a message or attach a file first.';

function makePreview(file: File): string | null {
  if (!file.type.startsWith('image/')) return null;
  if (typeof URL.createObjectURL !== 'function') return null;
  return URL.createObjectURL(file);
}

function dropPreview(src: string | null) {
  if (src && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(src);
}

export function Composer({ project }: { project: Project }) {
  const suggestions = useGuardQuery((g) => g.conversation.suggestions(project.id), [project.id], []);
  const send = useGuardAction((g, input: SendInput) => g.conversation.send(project.id, input));
  const [text, setText] = useState('');
  const [chips, setChips] = useState<Chip[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef(0);
  /** The chips not sent yet, for revoking their previews when the composer goes away. */
  const unsentRef = useRef<Chip[]>([]);

  useEffect(() => {
    unsentRef.current = chips;
  }, [chips]);

  // Reset the draft when the Project changes. The previews of chips that were never sent are revoked
  // then and on unmount; previews of sent attachments stay alive while the conversation shows them.
  useEffect(() => {
    setText('');
    setChips([]);
    return () => {
      for (const chip of unsentRef.current) dropPreview(chip.previewSrc);
      unsentRef.current = [];
    };
  }, [project.id]);

  const isEmpty = text.trim() === '' && chips.length === 0;
  const sendReason = isEmpty && !send.pending ? SEND_REASON : null;
  const reasonId = useId();

  const submit = async () => {
    if (isEmpty || send.pending) return;
    const attachments: AttachmentInput[] = chips.map((c) => ({
      fileName: c.fileName,
      media: c.previewSrc ? { src: c.previewSrc, alt: c.fileName } : null,
    }));
    const body = text.trim();
    setText('');
    setChips([]);
    // Sent: these previews now belong to the conversation and are not revoked.
    unsentRef.current = [];
    await send.run({ text: body, attachments });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const onFiles = (files: FileList | null) => {
    if (!files) return;
    const added = Array.from(files).map((file) => ({
      key: `f${++keyRef.current}`,
      fileName: file.name,
      previewSrc: makePreview(file),
    }));
    setChips((list) => [...list, ...added]);
    if (fileRef.current) fileRef.current.value = '';
  };

  const removeChip = (key: string) => {
    setChips((list) => {
      const chip = list.find((c) => c.key === key);
      if (chip) dropPreview(chip.previewSrc);
      return list.filter((c) => c.key !== key);
    });
  };

  const suggestionList = suggestions.data?.filter((s) => s.projectId === project.id) ?? [];

  return (
    <div className="composer">
      <div className="composer__column">
        <div className="composer__status" aria-live="polite">
          {send.pending && (
            <span className="composer__replying">
              <span className="composer__pulse" aria-hidden />
              Coordinator is replying
            </span>
          )}
        </div>
        <div className="composer__suggestions" data-testid="suggestions" aria-label="Suggested requests" role="group">
          {suggestionList.map((s) => (
            <button
              key={s.id}
              type="button"
              className="composer__suggestion"
              disabled={send.pending}
              onClick={() => send.run({ text: s.label, suggestionId: s.id })}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className={['composer__box', send.pending ? 'is-pending' : ''].filter(Boolean).join(' ')}>
          {chips.length > 0 && (
            <ul className="composer__chips" aria-label="Attached files">
              {chips.map((chip) => (
                <li key={chip.key} className="composer__chip">
                  {chip.previewSrc ? (
                    <img className="composer__chip-thumb" src={mediaUrl(chip.previewSrc)} alt="" />
                  ) : (
                    <FileText size={14} strokeWidth={1.5} aria-hidden />
                  )}
                  <span className="composer__chip-name">{chip.fileName}</span>
                  <IconButton size="sm" label={`Remove ${chip.fileName}`} icon={X} onClick={() => removeChip(chip.key)} />
                </li>
              ))}
            </ul>
          )}
          <TextArea
            className="composer__field"
            bare
            label="Message the Coordinator"
            hideLabel
            rows={2}
            value={text}
            onChange={setText}
            onKeyDown={onKeyDown}
            placeholder={`Ask for something in ${project.attachedScene?.fileName ?? project.name}`}
          />
          <div className="composer__bar">
            <input
              ref={fileRef}
              type="file"
              multiple
              className="composer__file"
              tabIndex={-1}
              aria-hidden
              onChange={(event) => onFiles(event.target.files)}
            />
            <Button variant="ghost" size="sm" icon={Paperclip} onClick={() => fileRef.current?.click()}>
              Attach a picture or file
            </Button>
            {/* Send's reason takes the hint's place, so the bar never carries more text than before. The Send
                button itself stays the same element, so focus and references to it survive typing. */}
            {sendReason ? (
              <span className="composer__hint composer__reason" id={reasonId}>
                {sendReason}
              </span>
            ) : (
              <span className="composer__hint">Enter sends · Shift+Enter adds a line</span>
            )}
            <Button
              variant="primary"
              size="sm"
              icon={ArrowUp}
              onClick={() => void submit()}
              disabled={isEmpty || send.pending}
              aria-describedby={sendReason ? reasonId : undefined}
            >
              Send
            </Button>
          </div>
        </div>
        {project.setting === 'nda' && <p className="composer__nda">NDA Project: attached pictures are withheld from the AI.</p>}
        {send.error && <p className="composer__error tone-danger">{send.error.message}</p>}
      </div>
    </div>
  );
}
