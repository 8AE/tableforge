import React, { useRef, useState } from 'react';
import { Image, Presentation, Tv } from 'lucide-react';
import { useImportAttempt } from '../hooks/useImportAttempt.js';
import { prepareUploadedImage } from '../lib/canvasImage.js';
import { Dialog, DialogHeader } from './Dialog.jsx';
import { ImportFeedback } from './ImportFeedback.jsx';
import { ImagePickerGrid } from './ImagePickerGrid.jsx';
import { SplashCard } from './SplashCard.jsx';

const formats = ['image/png', 'image/jpeg', 'image/webp'];

export function SplashDialog({ stage, images, textSize, upload, onShow, onClose }) {
  const [draft, setDraft] = useState(stage.splash);
  const [theme, setTheme] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const [picking, setPicking] = useState(false);
  const fileInput = useRef(null);
  const attempts = useImportAttempt();
  const busy = attempts.feedback?.status === 'pending';
  const background = images.find(({ id }) => id === draft.assetId);
  const choose = (asset) => {
    attempts.clear();
    setDraft((current) => ({ ...current, assetId: asset?.id ?? null }));
    setPicking(false);
  };
  const addImage = async (file) => {
    if (!file) return;
    const attempt = attempts.begin('Upload background');
    try {
      if (!formats.includes(file.type) || !/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error('PNG, JPEG or WebP only');
      const image = await prepareUploadedImage(file, 2560, { keepOriginal: true });
      if (!attempts.isCurrent(attempt)) return;
      const asset = await upload(image, 'image');
      if (attempts.isCurrent(attempt)) choose(asset);
    } catch (error) {
      attempts.fail(attempt, error);
    }
  };

  return <Dialog className="splash-dialog" labelledBy="splash-title" onClose={onClose} dismissOnScrim>
    <DialogHeader title="Splash card" titleId="splash-title" icon={<Presentation size={20} />}
      closeLabel="Close splash card" onClose={onClose} />
    <div className="dialog-body">
      <div className="splash-fields">
        <label><span>Title<small aria-hidden="true">{draft.title.length} / 80</small></span>
          <input className="field" maxLength={80} value={draft.title}
            onChange={({ target }) => setDraft({ ...draft, title: target.value })} />
        </label>
        <label><span>Subtitle<small aria-hidden="true">{draft.subtitle.length} / 160</small></span>
          <textarea className="field" rows={2} maxLength={160} value={draft.subtitle}
            onChange={({ target }) => setDraft({ ...draft, subtitle: target.value })} />
        </label>
        <div>Background (optional)
          <div className="splash-image">
            {background ? <img src={background.thumbnail || background.path} alt={background.name} /> : <span />}
            <button className="btn btn-secondary btn-sm" disabled={busy}
              onClick={() => images.length ? setPicking(!picking) : fileInput.current.click()}>
              <Image size={15} />Choose image
            </button>
            <button className="btn btn-sm" disabled={busy || !background} onClick={() => choose(null)}>Remove</button>
            <input type="file" hidden ref={fileInput} accept={formats.join(',')} onChange={({ target }) => {
              addImage(target.files[0]);
              target.value = '';
            }} />
          </div>
          {picking && !busy && <>
            <ImagePickerGrid images={images} title={(asset) => asset.name} onPick={choose} />
            <button className="btn btn-secondary btn-sm" onClick={() => fileInput.current.click()}>Upload image</button>
          </>}
          <ImportFeedback feedback={attempts.feedback} />
        </div>
      </div>
      <div>Preview
        <div className="sp-prev" data-tv-text={textSize}>
          <SplashCard splash={draft} images={images} theme={theme} />
        </div>
        <div className="segmented" role="group" aria-label="Preview theme">
          {['light', 'dark'].map((value) => <button className="segment" key={value}
            aria-pressed={theme === value} onClick={() => setTheme(value)}>{value === 'light' ? 'Light' : 'Dark'}</button>)}
        </div>
      </div>
    </div>
    <footer className="dialog-footer">
      <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy} onClick={() => onShow(draft)}>
        <Tv size={16} />{stage.mode === 'splash' ? 'Update TV' : 'Show on TV'}
      </button>
    </footer>
  </Dialog>;
}
