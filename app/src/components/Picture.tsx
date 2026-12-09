import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ImageOff } from 'lucide-react';
import type { MediaRef } from '../guard/types';
import { mediaUrl } from '../lib/media';
import './Picture.css';

export interface PictureProps {
  media: MediaRef | null;
  ratio?: '16/9' | '3/2' | '4/3' | '1/1' | 'auto';
  fit?: 'cover' | 'contain';
  /** A flat colour shown when there is no media (materials). */
  swatch?: string | null;
  /** Text of a small tag in the corner, such as "Concept". */
  watermark?: string;
  /** Text under the icon when there is no picture. Defaults to the media's alt text. */
  placeholderLabel?: string;
  className?: string;
}

/**
 * A render or photo. When there is no media, or the file fails to load, a quiet sunken block
 * with an icon and a label stands in. data-picture-state is "loaded" or "placeholder".
 */
export function Picture({ media, ratio = '16/9', fit = 'cover', swatch, watermark, placeholderLabel, className }: PictureProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const imgRef = useRef<HTMLImageElement>(null);
  const src = media ? mediaUrl(media.src) : null;

  useEffect(() => {
    setStatus('loading');
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) setStatus('loaded');
  }, [src]);

  const showImage = src !== null && status !== 'failed';
  const showPlaceholder = !showImage;
  const style: CSSProperties = {};
  if (ratio !== 'auto') style.aspectRatio = ratio.replace('/', ' / ');
  if (!media && swatch) style.backgroundColor = swatch;

  return (
    <div
      className={['picture', `picture--${fit}`, swatch && !media ? 'picture--swatch' : '', ratio === 'auto' ? 'picture--auto' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      style={style}
      data-picture-state={status === 'loaded' && showImage ? 'loaded' : 'placeholder'}
    >
      {showImage && (
        <img
          ref={imgRef}
          className={['picture__img', status === 'loaded' ? 'is-loaded' : ''].filter(Boolean).join(' ')}
          src={src}
          alt={media?.alt ?? ''}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('failed')}
        />
      )}
      {showPlaceholder && !(swatch && !media) && (
        <div className="picture__placeholder">
          <ImageOff size={18} strokeWidth={1.5} aria-hidden />
          <span className="picture__placeholder-label">{placeholderLabel ?? media?.alt ?? 'No picture'}</span>
        </div>
      )}
      {showPlaceholder && swatch && !media && placeholderLabel && <span className="sr-only">{placeholderLabel}</span>}
      {watermark && <span className="picture__watermark">{watermark}</span>}
    </div>
  );
}
