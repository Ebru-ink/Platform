import { useEffect, useState } from 'react';
import { HEX } from '../../brand/palette.ts';
import { useApp, useT } from '../../app/store.ts';
import { Button, Progress, Skeleton } from '../../app/ui.tsx';
import { formatDay, type Key } from '../../i18n/index.ts';
import { teams } from '../client.ts';
import { ApiError } from '../errors.ts';
import { todayIn, type ProjectRow } from '../model.ts';
import { myProjects } from '../workspace.ts';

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

/** The person's projects, and the way to start one. */
export function Projects() {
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

  return <ProjectsView list={list} error={error} onRetry={() => void load()} />;
}

/** What the projects page shows, from the list it is given (the dev preview draws it with sample rows). */
export function ProjectsView({ list, error, onRetry }: { list: ProjectRow[] | null; error: string; onRetry: () => void }) {
  const t = useT();
  const { lang } = useApp();
  const open = (list ?? []).filter((p) => !p.archived);
  const archived = (list ?? []).filter((p) => p.archived);
  const next = open[0];

  return (
    <div className="page">
      {list === null && <Progress label={t('live.loading')} />}
      <header className="page-head page-head-row">
        <div>
          <p className="eyebrow">{t('projects.title')}</p>
          {list === null ? (
            <Skeleton h={44} w="60%" />
          ) : (
            <h1 className="page-title" dir="auto">
              {list.length === 0 ? t('projects.sayNone') : next ? t(daysLeft(next) > 0 ? 'projects.sayNext' : 'projects.sayDue', { name: next.name, n: daysLeft(next) }) : t('projects.sayArchived')}
            </h1>
          )}
          {list !== null && <p className="page-lead">{list.length === 0 ? t('projects.leadNone') : t('projects.leadSome', { n: open.length })}</p>}
        </div>
        {list !== null && list.length > 0 && (
          <a className="btn btn-primary" href="#/new">
            <span className="btn-label">{t('projects.new')}</span>
          </a>
        )}
      </header>

      {error && (
        <div className="notice notice-inline" role="alert">
          <p>{error}</p>
          <Button tone="secondary" small onClick={onRetry}>
            {t('projects.retry')}
          </Button>
        </div>
      )}

      {list === null ? (
        <ul className="project-grid" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <Skeleton h={176} r={22} />
            </li>
          ))}
        </ul>
      ) : list.length === 0 ? (
        <Start />
      ) : (
        <>
          <ul className="project-grid">
            {open.map((p) => (
              <ProjectCard key={p.$id} p={p} lang={lang} />
            ))}
            <li>
              <a href="#/new" className="project-card project-new">
                <span className="project-plus" aria-hidden="true" />
                <b>{t('projects.new')}</b>
                <span>{t('projects.newLead')}</span>
              </a>
            </li>
          </ul>
          {archived.length > 0 && (
            <details className="page-section">
              <summary>{t('projects.archivedTitle', { n: archived.length })}</summary>
              <ul className="project-grid">
                {archived.map((p) => (
                  <ProjectCard key={p.$id} p={p} lang={lang} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function ProjectCard({ p, lang }: { p: ProjectRow; lang: 'en' | 'ar' }) {
  const t = useT();
  const left = daysLeft(p);
  return (
    <li>
      <a href={`#/p/${p.$id}`} className="project-card" data-archived={p.archived || undefined} style={{ '--c': inkOf(p.$id) } as React.CSSProperties}>
        <span className="project-drop" aria-hidden="true" />
        <b dir="auto">{p.name}</b>
        {p.course && <span className="project-course" dir="auto">{p.course}</span>}
        <span className="project-when">
          {p.archived ? (
            <em>{t('projects.archived')}</em>
          ) : left >= 0 ? (
            <>
              <strong>{left}</strong>
              <em>{left === 0 ? t('projects.dueToday') : t('projects.daysUntil', { day: formatDay(lang, p.deadline) })}</em>
            </>
          ) : (
            <em data-late>{t('projects.overdue')}</em>
          )}
        </span>
      </a>
    </li>
  );
}

/** No project yet: what happens next, and the two ways in (start one, or wait for a teammate's invitation). */
function Start() {
  const t = useT();
  const steps: { color: string; title: Key; line: Key }[] = [
    { color: HEX.blue, title: 'projects.step1', line: 'projects.step1Line' },
    { color: HEX.verm, title: 'projects.step2', line: 'projects.step2Line' },
    { color: HEX.saff, title: 'projects.step3', line: 'projects.step3Line' },
  ];
  return (
    <section className="start">
      <div className="card start-card">
        <p className="eyebrow">{t('projects.howTitle')}</p>
        <ol className="start-steps">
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
        <div className="start-go">
          <a className="btn btn-primary" href="#/new">
            <span className="btn-label">{t('projects.start')}</span>
          </a>
          <span className="quiet">{t('projects.startNote')}</span>
        </div>
      </div>
      <div className="card start-wait">
        <span className="start-wait-drop" aria-hidden="true" />
        <h2>{t('projects.waitTitle')}</h2>
        <p>{t('projects.waitLine')}</p>
      </div>
    </section>
  );
}
