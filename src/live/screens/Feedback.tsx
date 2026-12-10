import { useEffect, useRef, useState } from 'react';
import { useT } from '../../app/store.ts';
import { Button, Field } from '../../app/ui.tsx';
import { monitoring, sendFeedback, SHOT_LIMIT } from '../monitor.ts';

type State = 'writing' | 'sending' | 'sent' | 'failed';

/**
 * Feedback, on its own page: a message, an optional screenshot the person picks, and Send. It goes to Sentry with the
 * masked replay of the last moments; thanks are shown only once Sentry has accepted it.
 */
export function Feedback() {
  const t = useT();
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState<File | undefined>();
  const [shotProblem, setShotProblem] = useState('');
  const [state, setState] = useState<State>('writing');
  //a new key empties the file field after the screenshot is removed
  const [field, setField] = useState(0);
  const sending = state === 'sending';
  const form = useRef<HTMLFormElement>(null);
  const thanks = useRef<HTMLHeadingElement>(null);
  //the thanks card is at least as tall as the form it replaces
  const [formHeight, setFormHeight] = useState(0);

  useEffect(() => {
    if (state === 'sent') thanks.current?.focus();
  }, [state]);

  const send = async () => {
    setState('sending');
    try {
      await sendFeedback(message.trim(), shot);
      setFormHeight(form.current?.offsetHeight ?? 0);
      setState('sent');
    } catch {
      setState('failed');
    }
  };

  const pick = (file: File | undefined) => {
    setShotProblem('');
    if (file && file.size > SHOT_LIMIT) {
      setShot(undefined);
      setShotProblem(t('feedback.shotTooBig'));
      return;
    }
    setShot(file);
  };

  const clear = () => {
    setShot(undefined);
    setField((n) => n + 1);
  };

  const back = (
    <a className="back" href="#/">
      {t('feedback.back')}
    </a>
  );

  const thanksCard = (
    <div className="card section form feedback-thanks" role="status" style={{ minHeight: formHeight || undefined }}>
      <span className="empty-drop" aria-hidden="true" />
      <h2 className="feedback-thanks-title" ref={thanks} tabIndex={-1}>
        {t('feedback.sentTitle')}
      </h2>
      <p className="page-lead">{t('feedback.sentLine')}</p>
      <div className="form-act">
        <Button
          tone="secondary"
          onClick={() => {
            setMessage('');
            clear();
            setState('writing');
          }}
        >
          {t('feedback.another')}
        </Button>
      </div>
    </div>
  );

  const formCard = (
    <form
      ref={form}
      className="card section form"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <Field label={t('feedback.message')}>
        <textarea required autoFocus rows={6} maxLength={4000} dir="auto" placeholder={t('feedback.placeholder')} value={message} disabled={sending} onChange={(e) => setMessage(e.target.value)} />
      </Field>
      <fieldset className="field" data-problem={shotProblem ? true : undefined}>
        <legend className="field-label">
          {t('feedback.shot')} <small>{t('new.optional')}</small>
        </legend>
        <div className="file-pick-row">
          <label className="btn btn-secondary btn-s file-pick" aria-disabled={sending || undefined}>
            <input key={field} type="file" accept="image/png,image/jpeg,image/webp" disabled={sending} onChange={(e) => pick(e.target.files?.[0])} />
            <span className="btn-label">{shot ? shot.name : t('feedback.shotPick')}</span>
          </label>
          {shot && (
            <Button tone="ghost" small disabled={sending} onClick={clear}>
              {t('feedback.shotRemove')}
            </Button>
          )}
        </div>
        {shotProblem ? <small className="field-problem">{shotProblem}</small> : <small className="field-hint">{t('feedback.shotHint')}</small>}
      </fieldset>
      <p className="field-hint">{t('feedback.private')}</p>
      {!monitoring && (
        <p className="form-problem" role="alert">
          {t('feedback.off')}
        </p>
      )}
      {state === 'failed' && (
        <p className="form-problem" role="alert">
          {t('feedback.failed')}
        </p>
      )}
      <div className="form-act">
        <Button type="submit" busy={sending} disabled={!monitoring || !message.trim()}>
          {t('feedback.send')}
        </Button>
      </div>
    </form>
  );

  return (
    <div className="page page-narrow">
      <header className="page-head">
        {back}
        <h1 className="page-title">{t('feedback.title')}</h1>
        <p className="page-lead">{t('feedback.lead')}</p>
      </header>
      {state === 'sent' ? thanksCard : formCard}
    </div>
  );
}
