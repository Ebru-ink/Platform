import type { ReactNode } from 'react';
import { HEX } from '../../brand/palette.ts';
import type { Key } from '../../i18n/index.ts';
import { useChrome } from '../chrome.ts';
import { useApp, usePeople, useT } from '../store.ts';
import { Avatar, Button } from '../ui.tsx';

interface Step {
  id: string;
  color: string;
  title: Key;
  line: Key;
  done: boolean;
  body: ReactNode;
}

/**
 * A real project with nothing on it yet: a short checklist instead of empty rings, in the order that makes ebru useful
 * soonest. Each step is done right here (the invitation itself sits in the first one) or one press away, and nothing
 * waits for the team: tasks can go on the board before anyone joins. A step is ticked as soon as the board shows it.
 */
export function FirstSteps() {
  const t = useT();
  const { tasks, rubric, live, go } = useApp();
  const people = usePeople();
  const chrome = useChrome();
  const Invite = chrome?.Invite;

  const steps: Step[] = [
    {
      id: 'team',
      color: HEX.blue,
      title: 'first.team',
      line: 'first.teamLine',
      done: people.length > 1,
      body: (
        <>
          {people.length > 1 && (
            <p className="fs-people">
              {people.map((p) => (
                <Avatar key={p.id} person={p} size={28} />
              ))}
            </p>
          )}
          {Invite && !live?.archived ? <Invite compact /> : null}
        </>
      ),
    },
    {
      id: 'tasks',
      color: HEX.verm,
      title: 'first.tasks',
      line: 'first.tasksLine',
      done: tasks.length > 0,
      body: (
        <Button
          onClick={() => {
            useApp.setState({ composing: true });
            go('board');
          }}
        >
          {t('first.tasksAct')}
        </Button>
      ),
    },
    ...(live?.kalemOn
      ? [
          {
            id: 'notes',
            color: HEX.saff,
            title: 'first.notes' as Key,
            line: 'first.notesLine' as Key,
            done: tasks.length > 0,
            body: (
              <Button tone="secondary" onClick={() => useApp.setState({ kalem: true, kalemTab: 'meeting' })}>
                {t('first.notesAct')}
              </Button>
            ),
          },
        ]
      : []),
    {
      id: 'rubric',
      color: HEX.teal,
      title: 'first.rubric',
      line: 'first.rubricLine',
      done: rubric.criteria.length > 0,
      body: (
        <Button tone="secondary" onClick={() => go('rubric')}>
          {t('first.rubricAct')}
        </Button>
      ),
    },
  ];
  // Making the project was the first step: it is already done.
  const done = steps.filter((s) => s.done).length + 1;
  const total = steps.length + 1;

  return (
    <div className="fs scroll">
      <div className="page">
        <header className="page-head">
          <p className="eyebrow">{t('room.home')}</p>
          <h1 className="page-title">{t('first.say')}</h1>
          <p className="page-lead">{t('first.lead', { n: total - done })}</p>
          <div className="fs-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t('first.progress', { done, total })}>
            <i style={{ width: `${(done / total) * 100}%` }} />
            <span>{t('first.progress', { done, total })}</span>
          </div>
        </header>
        <ol className="fs-steps">
          {steps.map((s, i) => (
            <li key={s.id} className="card fs-step" data-done={s.done || undefined} style={{ '--c': s.color } as React.CSSProperties}>
              <span className="fs-drop" aria-hidden="true">
                {s.done ? (
                  <svg viewBox="0 0 20 20">
                    <path d="M5 10.5l3.2 3.2L15 7" />
                  </svg>
                ) : (
                  i + 2
                )}
              </span>
              <div className="fs-words">
                <h2>{t(s.title)}</h2>
                <p>{t(s.line)}</p>
                <div className="fs-body">{s.body}</div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
