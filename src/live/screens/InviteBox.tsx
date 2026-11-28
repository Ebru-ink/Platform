import { useEffect, useRef, useState } from 'react';
import { useApp, useT } from '../../app/store.ts';
import { Button, Field } from '../../app/ui.tsx';
import type { Key } from '../../i18n/index.ts';
import { MAX_MEMBERS } from '../config.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';

/**
 * Inviting a teammate by email, wherever it is offered (the team page, a fresh project's first steps). The button waits
 * for the server, and the answer appears right under it: sent, already in, or added without the email going out.
 */
export function InviteBox({ project, full, autoFocus, compact, onInvited }: { project: string; full?: boolean; autoFocus?: boolean; compact?: boolean; onInvited?: () => void }) {
  const t = useT();
  const lang = useApp((s) => s.lang);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ tone: 'good' | 'warn' | 'plain' | 'bad'; text: string } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());

  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  const invite = async () => {
    setSending(true);
    setResult(null);
    const to = email.trim();
    try {
      const res = await projects.invite(project, to, lang, name);
      if (res.already) setResult({ tone: 'plain', text: t('team.already', { email: to }) });
      else if (res.emailed === false) setResult({ tone: 'warn', text: t('team.noEmail', { email: to }) });
      else setResult({ tone: 'good', text: t('team.sent', { email: to }) });
      setEmail('');
      setName('');
      onInvited?.();
      field.current?.focus();
    } catch (e) {
      const err = ApiError.from(e);
      setResult({ tone: 'bad', text: err.key ? t(err.key as Key) : err.message });
    }
    setSending(false);
  };

  return (
    <div className="invite">
      <form
        className="invite-form"
        data-compact={compact || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !full) void invite();
        }}
      >
        <Field label={t('team.email')}>
          <input ref={field} type="email" required dir="ltr" autoComplete="off" placeholder="name@example.com" value={email} disabled={full || sending} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {!compact && (
          <Field label={t('team.name')} optional={t('new.optional')}>
            <input dir="auto" maxLength={80} value={name} disabled={full || sending} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <Button type="submit" busy={sending} disabled={full || !valid}>
          {t('team.send')}
        </Button>
      </form>
      {result && (
        <p className="inline-note" data-tone={result.tone} role="status">
          {result.text}
        </p>
      )}
      <p className="fine">{full ? t('team.full', { n: MAX_MEMBERS }) : t('team.limits', { n: MAX_MEMBERS })}</p>
    </div>
  );
}
