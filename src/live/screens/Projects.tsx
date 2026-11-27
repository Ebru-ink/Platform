import { useEffect, useRef, useState } from 'react';
import { HEX } from '../../brand/palette.ts';
import { useApp, useT } from '../../app/store.ts';
import { useInk } from '../../ink/useInk.ts';
import { formatDay, type Key } from '../../i18n/index.ts';
import type { User } from '../auth.ts';
import { teams } from '../client.ts';
import { ApiError } from '../errors.ts';
import { todayIn, type ProjectRow } from '../model.ts';
import { goTo } from '../routes.ts';
import { projects } from '../services.ts';
import { myProjects } from '../workspace.ts';
import { Dialog } from './TeamDialog.tsx';
import { Shell } from './Shell.tsx';
import { WelcomeScene } from './welcomeScene.ts';

const DAY = 86_400_000;
const INKS = [HEX.blue, HEX.verm, HEX.saff, HEX.teal, HEX.pink];

function daysLeft(p: ProjectRow): number {
  const today = todayIn(p.timezone || 'Africa/Cairo');
  return Math.round((Date.parse(p.deadline) - Date.parse(today)) / DAY);
}

/** Each project keeps one of ebru's inks, the same one every time. */
function inkOf(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return INKS[h % INKS.length];
}

/** The person's projects, and a way to start one. */
export function Projects({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const t = useT();
  const [list, setList] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState('');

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
    <Shell user={user} place="projects" onSignOut={() => void onSignOut()}>
      <ProjectsView list={list} error={error} onRetry={() => void load()} />
    </Shell>
  );
}

/** What the projects screen shows, from the list it is given (the dev preview draws it with sample rows). */
export function ProjectsView({ list, error, onRetry, startOpen = false }: { list: ProjectRow[] | null; error: string; onRetry: () => void; startOpen?: boolean }) {
  const t = useT();
  const { lang } = useApp();
  const [creating, setCreating] = useState(startOpen);
  const open = (list ?? []).filter((p) => !p.archived);
  const next = open[0];

  return (
    <div className="lv-content">
      <section className="lv-say">
        {list === null ? (
          <h1 className="room-title lv-ghost">&nbsp;</h1>
        ) : list.length === 0 ? (
          <>
            <h1 className="room-title">{t('projects.sayNone')}</h1>
            <p>{t('projects.leadNone')}</p>
          </>
        ) : (
          <>
            <h1 className="room-title" dir="auto">
              {next ? t(daysLeft(next) > 0 ? 'projects.sayNext' : 'projects.sayDue', { name: next.name, n: daysLeft(next) }) : t('projects.sayArchived')}
            </h1>
            <p>{t('projects.leadSome', { n: open.length })}</p>
          </>
        )}
      </section>

      {error && (
        <p className="lv-problem" role="alert">
          {error}{' '}
          <button type="button" className="lv-link" onClick={onRetry}>
            {t('projects.retry')}
          </button>
        </p>
      )}

      {list === null ? (
        <ul className="lv-projects" aria-busy="true" aria-label={t('live.loading')}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="lv-skeleton" />
          ))}
        </ul>
      ) : list.length === 0 ? (
        <Start onStart={() => setCreating(true)} />
      ) : (
        <ul className="lv-projects">
          {list.map((p) => {
            const left = daysLeft(p);
            return (
              <li key={p.$id}>
                <a href={`#/p/${p.$id}`} className="lv-project" data-archived={p.archived} style={{ '--c': inkOf(p.$id) } as React.CSSProperties}>
                  <span className="lv-project-drop" aria-hidden="true" />
                  <b dir="auto">{p.name}</b>
                  {p.course && <span dir="auto">{p.course}</span>}
                  <span className="lv-project-when">
                    {p.archived ? (
                      <em>{t('projects.archived')}</em>
                    ) : left >= 0 ? (
                      <>
                        <strong>{left}</strong>
                        <em>{left === 0 ? t('projects.dueToday') : t('projects.daysUntil', { day: formatDay(lang, p.deadline) })}</em>
                      </>
                    ) : (
                      <em>{t('projects.overdue')}</em>
                    )}
                  </span>
                </a>
              </li>
            );
          })}
          <li>
            <button type="button" className="lv-project lv-project-new" onClick={() => setCreating(true)}>
              <span className="lv-project-plus" aria-hidden="true" />
              <b>{t('projects.new')}</b>
              <span>{t('projects.newLead')}</span>
            </button>
          </li>
        </ul>
      )}
      {creating && <NewProject onClose={() => setCreating(false)} />}
    </div>
  );
}

/** No project yet: what ebru will do for the team, in three steps, and the way to begin. */
function Start({ onStart }: { onStart: () => void }) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  useInk(canvas, () => new WelcomeScene(), { scale: 0.7, margin: '0px' });
  const steps: { color: string; title: Key; line: Key }[] = [
    { color: HEX.blue, title: 'projects.step1', line: 'projects.step1Line' },
    { color: HEX.verm, title: 'projects.step2', line: 'projects.step2Line' },
    { color: HEX.saff, title: 'projects.step3', line: 'projects.step3Line' },
  ];
  return (
    <section className="lv-start">
      <div className="lv-start-steps lv-card">
        <p className="lv-eyebrow">{t('projects.howTitle')}</p>
        <ol>
          {steps.map((s, i) => (
            <li key={s.title} style={{ '--c': s.color } as React.CSSProperties}>
              <i aria-hidden="true">{i + 1}</i>
              <span>
                <b>{t(s.title)}</b>
                {t(s.line)}
              </span>
            </li>
          ))}
        </ol>
        <div className="lv-start-go">
          <button type="button" className="lv-button" onClick={onStart}>
            {t('projects.start')}
          </button>
          <span className="lv-quiet">{t('projects.startNote')}</span>
        </div>
      </div>
      <div className="lv-start-ink" aria-hidden="true">
        <canvas ref={canvas} />
        <p>{t('welcome.title')}</p>
      </div>
    </section>
  );
}

/** Saturday first, as the week is read here; the order only changes how the days are shown. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];

/** A new project: what it is called, when it ends, the team's days off, and the language of Kalem's brief. */
function NewProject({ onClose }: { onClose: () => void }) {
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
      goTo({ name: 'project', id: project.$id });
    } catch (e) {
      const err = ApiError.from(e);
      setError(err.key ? t(err.key as Key) : err.message);
      setFields(err.fields);
      setBusy(false);
    }
  };

  const toggleDay = (d: number) => setForm((f) => ({ ...f, weekend: f.weekend.includes(d) ? f.weekend.filter((x) => x !== d) : [...f.weekend, d].sort() }));

  return (
    <Dialog title={t('new.title')} onClose={busy ? () => undefined : onClose}>
      <form
        className="lv-form"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <p className="lv-dialog-lead">{t('new.lead')}</p>
        <label>
          <span>{t('new.name')}</span>
          <input required maxLength={120} autoFocus dir="auto" placeholder={t('new.namePlaceholder')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={Boolean(fields.name)} />
          {fields.name && <small className="lv-field-error">{fields.name}</small>}
        </label>
        <label>
          <span>
            {t('new.course')} <small>{t('new.optional')}</small>
          </span>
          <input maxLength={160} dir="auto" placeholder={t('new.coursePlaceholder')} value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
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
          <div className="lv-toggles" role="group" aria-label={t('new.weekend')}>
            {WEEK.map((d) => (
              <button key={d} type="button" className="lv-toggle" aria-pressed={form.weekend.includes(d)} onClick={() => toggleDay(d)}>
                {t(`day.${d}` as Key)}
              </button>
            ))}
          </div>
          <small className="lv-hint">{t('new.weekendHint')}</small>
        </fieldset>
        <fieldset>
          <legend>{t('new.language')}</legend>
          <div className="lv-toggles" role="group" aria-label={t('new.language')}>
            {(['en', 'ar'] as const).map((l) => (
              <button key={l} type="button" className="lv-toggle" aria-pressed={form.language === l} onClick={() => setForm({ ...form, language: l })}>
                {l === 'en' ? 'English' : 'العربية'}
              </button>
            ))}
          </div>
        </fieldset>
        {error && (
          <p className="lv-problem" role="alert">
            {error}
          </p>
        )}
        <div className="lv-actions">
          <button type="button" className="lv-button lv-outline" disabled={busy} onClick={onClose}>
            {t('new.cancel')}
          </button>
          <button type="submit" className="lv-button" disabled={busy || !form.name.trim() || !form.deadline} aria-busy={busy}>
            {busy ? (
              <>
                <span className="lv-spin" aria-hidden="true" /> {t('new.creating')}
              </>
            ) : (
              t('new.create')
            )}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
