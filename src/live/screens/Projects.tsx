import { useEffect, useState } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { useApp, useT } from '../../app/store.ts';
import { formatDay, type Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { teams } from '../client.ts';
import { ApiError } from '../errors.ts';
import { todayIn, type ProjectRow } from '../model.ts';
import { projects } from '../services.ts';
import { myProjects } from '../workspace.ts';
import { goTo } from '../routes.ts';

const DAY = 86_400_000;

function daysLeft(p: ProjectRow): number {
  const today = todayIn(p.timezone || 'Africa/Cairo');
  return Math.round((Date.parse(p.deadline) - Date.parse(today)) / DAY);
}

/** The person's projects, newest deadline first, and a way to start one. */
export function Projects({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const [list, setList] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const admin = user.labels?.includes('admin');

  const load = async () => {
    setError('');
    try {
      const mine = await teams.list();
      const rows = await myProjects(mine.teams.map((x) => x.$id));
      rows.sort((a, b) => Number(a.archived) - Number(b.archived) || a.deadline.localeCompare(b.deadline));
      setList(rows);
    } catch (e) {
      const err = ApiError.from(e);
      setError(err.key ? t(err.key as Key) : err.message);
      setList([]);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="lv-page">
      <header className="lv-bar">
        <a className="lv-mark" href="#/" aria-label="ebru">
          <Flower />
        </a>
        <span className="lv-who">{user.name || user.email}</span>
        {admin && (
          <a className="lv-link" href="#/admin">
            {t('projects.admin')}
          </a>
        )}
        <button type="button" className="lv-lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
          {t('lang.switch')}
        </button>
        <button type="button" className="lv-link" onClick={() => void onSignOut()}>
          {t('projects.signOut')}
        </button>
      </header>
      <section className="lv-head">
        <h1>{t('projects.title')}</h1>
        <button type="button" className="lv-button" onClick={() => setCreating(true)}>
          {t('projects.new')}
        </button>
      </section>
      {error && (
        <p className="lv-problem" role="alert">
          {error}{' '}
          <button type="button" className="lv-link" onClick={() => void load()}>
            ↻
          </button>
        </p>
      )}
      {list === null ? (
        <ul className="lv-projects" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="lv-skeleton" />
          ))}
        </ul>
      ) : list.length === 0 ? (
        <p className="lv-empty">{t('projects.empty')}</p>
      ) : (
        <ul className="lv-projects">
          {list.map((p) => {
            const left = daysLeft(p);
            return (
              <li key={p.$id}>
                <a href={`#/p/${p.$id}`} className="lv-project" data-archived={p.archived}>
                  <b>{p.name}</b>
                  {p.course && <span>{p.course}</span>}
                  <em>
                    {p.archived
                      ? t('projects.archived')
                      : left > 0
                        ? t('projects.daysLeft', { n: left })
                        : left === 0
                          ? t('projects.dueToday')
                          : t('projects.overdue')}{' '}
                    · {formatDay(lang, p.deadline)}
                  </em>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} />}
    </main>
  );
}

function NewProject({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { lang } = useApp();
  const today = new Date().toISOString().slice(0, 10);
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
      goTo({ name: 'project', id: project.$id });
    } catch (e) {
      const err = ApiError.from(e);
      setError(err.key ? t(err.key as Key) : err.message);
      setFields(err.fields);
      setBusy(false);
    }
  };

  return (
    <div className="lv-dialog" role="dialog" aria-modal="true" aria-labelledby="new-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form
        className="lv-card"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h2 id="new-title">{t('new.title')}</h2>
        <label>
          <span>{t('new.name')}</span>
          <input required maxLength={120} autoFocus dir="auto" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={Boolean(fields.name)} />
          {fields.name && <small className="lv-field-error">{fields.name}</small>}
        </label>
        <label>
          <span>{t('new.course')}</span>
          <input maxLength={160} dir="auto" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
        </label>
        <div className="lv-row">
          <label>
            <span>{t('new.starts')}</span>
            <input type="date" required value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
          </label>
          <label>
            <span>{t('new.deadline')}</span>
            <input type="date" required min={form.starts} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} aria-invalid={Boolean(fields.deadline)} />
            {fields.deadline && <small className="lv-field-error">{fields.deadline}</small>}
          </label>
        </div>
        <fieldset>
          <legend>{t('new.weekend')}</legend>
          <div className="lv-days">
            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
              <label key={d} className="lv-day">
                <input
                  type="checkbox"
                  checked={form.weekend.includes(d)}
                  onChange={(e) => setForm({ ...form, weekend: e.target.checked ? [...form.weekend, d].sort() : form.weekend.filter((x) => x !== d) })}
                />
                <span>{t(`day.${d}` as Key)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          <span>{t('new.language')}</span>
          <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as 'en' | 'ar' })}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        {error && (
          <p className="lv-problem" role="alert">
            {error}
          </p>
        )}
        <div className="lv-actions">
          <button type="button" className="lv-link" onClick={onClose}>
            {t('new.cancel')}
          </button>
          <button type="submit" className="lv-button" disabled={busy || !form.name.trim() || !form.deadline} aria-busy={busy}>
            {busy ? t('new.creating') : t('new.create')}
          </button>
        </div>
      </form>
    </div>
  );
}
