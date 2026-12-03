import { useState } from 'react';
import { useApp, useT } from '../../app/store.ts';
import { Button, Field } from '../../app/ui.tsx';
import type { Key } from '../../i18n/index.ts';
import { ApiError } from '../errors.ts';
import { goTo } from '../routes.ts';
import { projects } from '../services.ts';

/** Saturday first, as the week is read here; the order only changes how the days are shown. */
export const WEEK = [6, 0, 1, 2, 3, 4, 5];

/** A new project, on its own page: what it is called, when it ends, the team's days off, and Kalem's language. */
export function NewProject() {
  const t = useT();
  const { lang } = useApp();
  // The person's own day (en-CA writes YYYY-MM-DD), not UTC's: late at night UTC is still yesterday in Cairo.
  const today = new Date().toLocaleDateString('en-CA');
  const [form, setForm] = useState({ name: '', course: '', starts: today, deadline: '', weekend: [5, 6], language: lang });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  const create = async () => {
    setBusy(true);
    setError('');
    setFields({});
    try {
      const { project } = await projects.create({ ...form, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo', kalem: true });
      goTo({ name: 'project', id: project.$id, page: 'home' });
    } catch (e) {
      const err = ApiError.from(e);
      setError(err.key ? t(err.key as Key) : err.message);
      setFields(err.fields);
      setBusy(false);
    }
  };

  const toggleDay = (d: number) => setForm((f) => ({ ...f, weekend: f.weekend.includes(d) ? f.weekend.filter((x) => x !== d) : [...f.weekend, d].sort() }));

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <a className="back" href="#/">
          {t('new.back')}
        </a>
        <h1 className="page-title">{t('new.title')}</h1>
        <p className="page-lead">{t('new.lead')}</p>
      </header>
      <form
        className="card section form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Field label={t('new.name')} problem={fields.name}>
          <input required maxLength={120} autoFocus dir="auto" placeholder={t('new.namePlaceholder')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={Boolean(fields.name)} />
        </Field>
        <Field label={t('new.course')} optional={t('new.optional')} problem={fields.course}>
          <input maxLength={160} dir="auto" placeholder={t('new.coursePlaceholder')} value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
        </Field>
        <div className="form-row">
          <Field label={t('new.starts')} problem={fields.starts}>
            <input type="date" required value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
          </Field>
          <Field label={t('new.deadline')} problem={fields.deadline}>
            <input type="date" required min={form.starts} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} aria-invalid={Boolean(fields.deadline)} />
          </Field>
        </div>
        <DaysOff weekend={form.weekend} onToggle={toggleDay} problem={fields.weekend} />
        <LanguagePick value={form.language} onPick={(language) => setForm({ ...form, language })} />
        {error && (
          <p className="form-problem" role="alert">
            {error}
          </p>
        )}
        <div className="form-act">
          <a className="btn btn-secondary" href="#/" aria-disabled={busy || undefined}>
            <span className="btn-label">{t('new.cancel')}</span>
          </a>
          <Button type="submit" busy={busy} disabled={!form.name.trim() || !form.deadline}>
            {t('new.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** The team's days off, as toggles; nobody is counted on these days. */
export function DaysOff({ weekend, onToggle, problem, disabled }: { weekend: number[]; onToggle: (day: number) => void; problem?: string; disabled?: boolean }) {
  const t = useT();
  return (
    <fieldset className="field">
      <legend className="field-label">{t('new.weekend')}</legend>
      <div className="toggles" role="group" aria-label={t('new.weekend')}>
        {WEEK.map((d) => (
          <button key={d} type="button" className="toggle" aria-pressed={weekend.includes(d)} disabled={disabled} onClick={() => onToggle(d)}>
            {t(`day.${d}` as Key)}
          </button>
        ))}
      </div>
      {problem ? <small className="field-problem">{problem}</small> : <small className="field-hint">{t('new.weekendHint')}</small>}
    </fieldset>
  );
}

/** The language Kalem writes the project's brief in. */
export function LanguagePick({ value, onPick, disabled }: { value: 'en' | 'ar'; onPick: (lang: 'en' | 'ar') => void; disabled?: boolean }) {
  const t = useT();
  return (
    <fieldset className="field">
      <legend className="field-label">{t('new.language')}</legend>
      <div className="toggles" role="group" aria-label={t('new.language')}>
        {(['en', 'ar'] as const).map((l) => (
          <button key={l} type="button" className="toggle" aria-pressed={value === l} disabled={disabled} onClick={() => onPick(l)}>
            {l === 'en' ? 'English' : 'العربية'}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
