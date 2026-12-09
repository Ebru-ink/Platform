import { useState } from 'react';
import { HEX } from '../../brand/palette.ts';
import { initialsPortrait, PORTRAITS, portraitUrl } from '../../app/people.ts';
import { useT } from '../../app/store.ts';
import { Button, Field } from '../../app/ui.tsx';
import type { Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';
import './people.css';

/**
 * The picture a person chooses for themselves: their initials, or one of ebru's paper portraits. No labels and no
 * question of gender: the person picks the one that is them.
 */
export function PicturePicker({ name, value, onChange, disabled }: { name: string; value: number; onChange: (n: number) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="pictures" role="radiogroup" aria-label={t('picture.label')}>
      <button type="button" role="radio" className="picture" aria-checked={value === 0} disabled={disabled} onClick={() => onChange(0)} aria-label={t('picture.initials')}>
        <img src={initialsPortrait(name || '?', HEX.blue, HEX.bone)} alt="" />
      </button>
      {Array.from({ length: PORTRAITS }, (_, i) => i + 1).map((n) => (
        <button key={n} type="button" role="radio" className="picture" aria-checked={value === n} disabled={disabled} onClick={() => onChange(n)} aria-label={t('picture.number', { n })}>
          <img src={portraitUrl(n)} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
}

/**
 * The first page after a person's first sign-in: what their team should call them and which picture is theirs. Until
 * they choose, they are their initials, never a picture ebru picked; "Not now" keeps the initials and is not asked again.
 */
export function Introduce({ user, onDone }: { user: User; onDone: () => Promise<void> }) {
  const t = useT();
  const [name, setName] = useState(user.name);
  const [portrait, setPortrait] = useState(0);
  const [busy, setBusy] = useState<'' | 'save' | 'later'>('');
  const [problem, setProblem] = useState('');
  const save = async (choice: 'save' | 'later') => {
    setBusy(choice);
    setProblem('');
    try {
      await projects.savePerson({ name: (choice === 'save' ? name : user.name).trim() || user.name, portrait: choice === 'save' ? portrait : 0 });
      await onDone();
    } catch (e) {
      const error = ApiError.from(e);
      setProblem(error.key ? t(error.key as Key) : error.message);
      setBusy('');
    }
  };
  return (
    <div className="page page-narrow intro">
      <header className="page-head">
        <p className="eyebrow">{t('intro.eyebrow')}</p>
        <h1 className="page-title">{t('intro.title')}</h1>
        <p className="page-lead">{t('intro.lead')}</p>
      </header>
      <form
        className="card section form"
        onSubmit={(e) => {
          e.preventDefault();
          void save('save');
        }}
      >
        <Field label={t('user.name')} hint={t('user.nameHint')}>
          <input dir="auto" maxLength={128} required value={name} disabled={busy !== ''} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset className="field">
          <legend className="field-label">{t('picture.label')}</legend>
          <p className="field-hint">{t('picture.hint')}</p>
          <PicturePicker name={name} value={portrait} onChange={setPortrait} disabled={busy !== ''} />
        </fieldset>
        {problem && (
          <p className="inline-note" data-tone="bad" role="alert">
            {problem}
          </p>
        )}
        <div className="form-act">
          <Button type="submit" busy={busy === 'save'} disabled={busy !== '' || !name.trim()}>
            {t('intro.save')}
          </Button>
          <Button tone="secondary" busy={busy === 'later'} disabled={busy !== ''} onClick={() => void save('later')}>
            {t('intro.later')}
          </Button>
        </div>
      </form>
    </div>
  );
}
