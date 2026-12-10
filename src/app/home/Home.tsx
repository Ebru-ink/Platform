import { useEffect, useMemo, useRef, useState } from 'react';
import { applySuggestion, forecast, lowestHolders, skillsToLearn, whyUnmovable, type Lowest, type Suggestion } from '../../engine/fairguard.ts';
import { coverage } from '../../engine/skills.ts';
import type { Task, Team } from '../../engine/types.ts';
import { formatList, type Lang } from '../../i18n/index.ts';
import { useInk } from '../../ink/useInk.ts';
import { plop, settle } from '../../site/ui/sound.ts';
import { useChrome } from '../chrome.ts';
import { gsap, reducedMotion, rise } from '../motion.ts';
import { personIn, type Person } from '../people.ts';
import { rightsOf } from '../rights.ts';
import { planFor, useApp, usePeople, usePerson, useT, useTeam } from '../store.ts';
import { Button } from '../ui.tsx';
import { KalemAsk } from '../kalem/KalemAsk.tsx';
import { Edge } from './Edge.tsx';
import { FirstSteps } from './FirstSteps.tsx';
import { Mate } from './Mate.tsx';
import { NextRow } from './Next.tsx';
import { usePapers } from './prints.ts';
import { WaterScene } from './water.ts';
import { isOpen, nextUp, weekOf } from './week.ts';
import './home.css';

/** Lines under "To do"; a low window shows fewer of them. */
const ROWS = 6;

/** Seconds the water turns after the dashboard opens; then it rests until the pointer stirs it. */
const ARRIVAL = 10;

type T = ReturnType<typeof useT>;

/** Why the move fits, from the skills: who can do the task, or who shares it to learn what it needs. */
function because(t: T, lang: Lang, team: Team, s: Suggestion, tasks: Task[], from: Person, to: Person): string | null {
  const task = tasks.find((x) => x.id === s.taskId);
  const mate = team.members.find((m) => m.id === s.to);
  if (!task || !mate || task.skills.length === 0) return null;
  const learn = s.kind === 'split' ? skillsToLearn(mate, task) : [];
  if (learn.length) return t('home.becauseLearn', { name: to.first, skills: formatList(lang, learn), owner: from.first });
  return t(s.kind === 'move' ? 'home.becauseCan' : 'home.becausePair', { name: to.first, skills: formatList(lang, task.skills), owner: from.first });
}

/** The move in plain words, and what it changes for the two people. */
function words(t: T, lang: Lang, team: Team, people: Person[], s: Suggestion, tasks: Task[]) {
  const before = weekOf(team, people, tasks);
  const after = weekOf(team, people, applySuggestion(tasks, s));
  const load = (w: typeof before, id: string) => `${Math.round(w.loads.find((l) => l.id === id)!.ratio * 100)}%`;
  const from = personIn(people, s.from)!;
  const to = personIn(people, s.to)!;
  return {
    from,
    to,
    title: t(s.kind === 'move' ? 'home.give' : 'home.share', { task: s.taskTitle, name: to.first }),
    why: because(t, lang, team, s, tasks, from, to),
    lines: [
      { who: from.first, was: load(before, s.from), will: load(after, s.from) },
      { who: to.first, was: load(before, s.to), will: load(after, s.to) },
    ],
    after,
    key: `${s.kind}-${s.taskId}-${s.to}`,
  };
}

/** The marbled water behind the sentence, as on the website's sample dashboard. */
function Water() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const opened = useRef(performance.now());
  const water = useRef<WaterScene | null>(null);
  useInk(canvas, () => (water.current = new WaterScene()), {
    scale: 0.6,
    margin: '0px',
    running: () => performance.now() - opened.current < ARRIVAL * 1000 || (water.current?.stirred ?? false),
  });
  return <canvas ref={canvas} className="hm-water" aria-hidden="true" />;
}

/**
 * What the skills say, in a real project, when it needs saying: the person has not added theirs (ebru then plans as if
 * they could do anything), or open work needs a skill nobody on the team has. Quiet otherwise.
 */
function SkillsNote() {
  const t = useT();
  const { live, tasks } = useApp();
  const team = useTeam();
  const chrome = useChrome();
  const gap = useMemo(() => coverage(team, tasks).find((c) => c.cover === 'gap'), [team, tasks]);
  if (!live || !chrome || live.archived) return null;
  const me = team.members.find((m) => m.id === live.me);
  const unset = me !== undefined && me.skills.length === 0 && (me.learning?.length ?? 0) === 0;
  if (!unset && !gap) return null;
  return (
    <article className="hm-note hm-card" data-tone={unset ? 'ask' : 'gap'}>
      <p className="hm-eyebrow">{t('home.skillsEyebrow')}</p>
      <h3>{unset ? t('home.skillsTitle') : t('home.skillsGap', { skill: gap!.skill })}</h3>
      {unset && <p>{t('home.skillsLine')}</p>}
      <div className="hm-act">
        <Button tone={unset ? 'primary' : 'secondary'} onClick={() => chrome.open('skills')}>
          {unset ? t('home.skillsGo') : t('home.skillsGapGo')}
        </Button>
      </div>
    </article>
  );
}

/**
 * The dashboard, laid out like the sample on the website: the water with one sentence, the balance and the people;
 * then the paper with one decision and what comes next. A decision is offered only to someone who may make it.
 */
export function Home() {
  const { tasks, approve, undoLast, findOwners, openTask, go, say, live, backend, lang } = useApp();
  const t = useT();
  const team = useTeam();
  const people = usePeople();
  const person = usePerson();
  const papers = usePapers(people);
  const root = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [busy, setBusy] = useState<'move' | 'find' | null>(null);
  /** After a yes the next card stays quiet until the pointer comes back to it. */
  const quiet = useRef(false);
  const [later, setLater] = useState<string | null>(null);

  const now = useMemo(() => weekOf(team, people, tasks), [team, people, tasks]);
  const totalWork = useMemo(() => forecast(team, tasks).total, [team, tasks]);
  const solo = team.members.length < 2;
  const open = tasks.filter((x) => isOpen(x) && x.assignees.length === 0);
  const orphans = open.length;
  // In a real project only some people may give a task nobody has; everybody may take one.
  const givable = live ? open.filter((x) => rightsOf(x, live).steers).length : orphans;
  // Handed-in work this person may check: someone who did not do it.
  const checks = tasks.filter((x) => rightsOf(x, live).checks).length;
  const move = useMemo(() => planFor(team, tasks).suggestions[0] ?? null, [team, tasks]);
  const told = useMemo(() => (move ? words(t, lang, team, people, move, tasks) : null), [t, lang, team, people, move, tasks]);
  const moveTask = move ? tasks.find((x) => x.id === move.taskId) : undefined;
  const canMove = !live || (moveTask !== undefined && rightsOf(moveTask, live).steers);
  const waiting = told !== null && told.key === later;
  const shown = trying && told && !waiting ? told.after : now;
  const trial = shown !== now;
  const list = useMemo(() => nextUp(tasks, chosen), [tasks, chosen]);
  const unmovable = useMemo(
    () => (now.worst ? whyUnmovable(team, tasks, now.worst.member.id).map((r) => t(`home.unmovable.${r}`)) : []),
    [now.worst, team, tasks, t],
  );

  useEffect(() => {
    if (reducedMotion()) return;
    const enter = gsap.context(() => {
      gsap.from('.hm-week, .hm-paper', { y: 18, opacity: 0, duration: 0.8, stagger: 0.1, delay: 0.05, ease: 'expo.out', clearProps: 'transform,opacity' });
      gsap.from('.mate', { y: 14, opacity: 0, duration: 0.7, stagger: 0.05, delay: 0.25, ease: 'expo.out', clearProps: 'transform,opacity' });
    }, root);
    return () => enter.revert();
  }, []);

  const sentence =
    orphans > 0
      ? orphans === 1
        ? t('home.orphan')
        : t('home.orphans', { n: orphans })
      : solo
        ? t('home.soloTitle')
        : totalWork === 0
          ? t('home.noWorkTitle')
          : shown.worst
            ? t('home.tooMuch', { name: shown.worst.member.first })
            : trial
              ? t('home.fineThen')
              : t('home.fine');
  useEffect(() => rise(title.current, 0.05), [sentence]);

  // A new list arrives line by line.
  const before = useRef(chosen);
  useEffect(() => {
    if (before.current === chosen || reducedMotion()) return;
    before.current = chosen;
    const arrive = gsap.from('.next-row', { y: 16, opacity: 0, duration: 0.6, stagger: 0.04, ease: 'expo.out', clearProps: 'transform,opacity' });
    return () => void arrive.revert();
  }, [chosen]);

  const refusal = (e: unknown) => say(backend ? backend.explain(e) : t('error.generic'), 'warn');

  const yes = async () => {
    if (!move || !told || busy) return;
    setTrying(false);
    quiet.current = true;
    setBusy('move');
    try {
      await approve(move);
      settle();
      gsap.delayedCall(0.5, () => plop(0.6, 0.9));
      say(t(move.kind === 'move' ? 'home.moved' : 'home.sharedNow', { task: move.taskTitle, name: told.to.first, a: now.balance, b: told.after.balance }), 'good', undoLast);
    } catch (e) {
      refusal(e);
    } finally {
      setBusy(null);
    }
  };
  const find = async () => {
    if (busy) return;
    setBusy('find');
    try {
      const n = await findOwners();
      // The sample says it itself, with an undo.
      if (live && n > 0) say(n === 1 ? t('home.foundOne') : t('home.foundMany', { n }), 'good');
    } catch (e) {
      refusal(e);
    } finally {
      setBusy(null);
    }
  };
  const choose = (id: string) => {
    plop(0.4, 0.5);
    setChosen(chosen === id ? null : id);
  };
  const room = lowestHolders(now.loads.map((l) => ({ id: l.id, share: l.ratio })));

  // A real project with no work on it yet starts with its first steps, not with empty rings.
  if (live && tasks.length === 0) return <FirstSteps />;

  let decision: React.ReactNode;
  if (orphans > 0 && givable > 0)
    decision = (
      <article className="hm-decide hm-card" data-tone="act" data-tour="decide">
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{givable === 1 ? t('home.findOne') : t('home.findMany', { n: givable })}</h3>
        <p>{t('home.findLine')}</p>
        <div className="hm-act">
          <Button busy={busy === 'find'} onClick={() => void find()}>
            {t('home.findYes')}
          </Button>
        </div>
      </article>
    );
  else if (orphans > 0)
    decision = (
      <article className="hm-decide hm-card" data-tone="act" data-tour="decide">
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{t('home.takeTitle')}</h3>
        <p>{t('home.takeLine')}</p>
        <div className="hm-act">
          <Button onClick={() => go('board')}>{t('home.takeGo')}</Button>
        </div>
      </article>
    );
  else if (told && !waiting)
    decision = (
      <article
        className="hm-decide hm-card"
        data-tone="act"
        data-tour="decide"
        key={told.key}
        onPointerEnter={(e) => e.pointerType !== 'touch' && !quiet.current && setTrying(true)}
        onPointerLeave={() => {
          quiet.current = false;
          setTrying(false);
        }}
      >
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{told.title}</h3>
        <ul className="hm-change">
          {told.lines.map((l) => (
            <li key={l.who}>
              {l.who} <s>{l.was}</s> <b>{l.will}</b>
            </li>
          ))}
        </ul>
        {told.why && <p className="hm-why-line">{told.why}</p>}
        {!canMove && <p className="hm-why-line">{t('home.onlySteer', { name: told.from.first })}</p>}
        <div className="hm-act" data-pair>
          {canMove && (
            <Button data-tour="yes" busy={busy === 'move'} onClick={() => void yes()}>
              {move!.kind === 'move' ? t('home.yesMove') : t('home.yesShare')}
            </Button>
          )}
          <Button
            tone="secondary"
            disabled={busy === 'move'}
            onClick={() => {
              setTrying(false);
              setLater(told.key);
            }}
          >
            {t('home.notNow')}
          </Button>
          <Button tone="secondary" onClick={() => go('guard')}>
            {t('home.why')}
          </Button>
        </div>
      </article>
    );
  else if (checks > 0)
    decision = (
      <article className="hm-decide hm-card" data-tone="act" data-tour="decide">
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{checks === 1 ? t('home.checkOne') : t('home.checkMany', { n: checks })}</h3>
        <p>{t('home.checkLine')}</p>
        <div className="hm-act">
          <Button onClick={() => go('proof')}>{t('home.checkGo')}</Button>
        </div>
      </article>
    );
  else if (now.worst && !waiting)
    //someone holds too much, but no fair move exists: explain why, never "shared fairly"
    decision = (
      <article className="hm-decide hm-card" data-tone="warn" data-tour="decide">
        <p className="hm-eyebrow">{t('home.uneven')}</p>
        <h3>{t('home.unevenTitle', { name: now.worst.member.first, n: Math.round(now.worst.ratio * 100) })}</h3>
        <p>{unmovable.length ? t('home.unevenWhy', { reasons: formatList(lang, unmovable) }) : t('home.unevenLine')}</p>
        <div className="hm-act" data-pair>
          <Button onClick={() => go('guard')}>{t('home.unevenGo')}</Button>
          <KalemAsk question={t('home.unevenAsk', { name: now.worst.member.first })} />
        </div>
      </article>
    );
  else decision = <Calm waiting={waiting ? told.title : null} onAgain={() => setLater(null)} room={room} solo={solo} noWork={totalWork === 0} />;

  return (
    <div className="home" ref={root} data-trial={trial}>
      <div className="hm-board">
        <section className="hm-week" aria-labelledby="hm-sentence">
          <Water />
          <header className="hm-week-head">
            <h2 id="hm-sentence" className="room-title" ref={title} key={sentence} aria-live="polite" data-tour="home-says">
              {sentence}
            </h2>
            <button
              type="button"
              className="hm-balance"
              data-tour="home-balance"
              data-level={shown.balance >= 75 ? 'good' : shown.balance >= 50 ? 'fair' : 'poor'}
              onClick={() => go('guard')}
              aria-label={t('home.balanceLabel', { n: now.balance })}
            >
              <b>{shown.balance}</b>
              <span>
                {t('home.balance')}
                <br />
                {trial ? t('home.nowAt', { n: now.balance }) : t('home.outOf')}
              </span>
            </button>
          </header>
          <ul className="hm-team" data-tour="rings" style={{ '--cols': Math.min(Math.max(shown.loads.length, 1), 5) } as React.CSSProperties}>
            {shown.loads.map((l, i) => (
              <Mate key={l.id} id={l.id} ratio={l.ratio} was={trial ? now.loads[i].ratio : null} index={i} paper={papers[l.id] ?? null} chosen={chosen === l.id} onChoose={choose} />
            ))}
          </ul>
          <p className="hm-hint">
            {chosen ? t('home.showing', { name: person(chosen)!.first }) : t('home.choose')} {t('home.ringNote')}
          </p>
        </section>

        <section className="hm-paper">
          <Edge className="hm-edge" paper="var(--hm-paper)" />
          <div className="hm-side">
            {decision}
            <SkillsNote />
          </div>

          <section className="hm-next" data-tour="next" aria-labelledby="hm-next-title">
            <header>
              <h3 id="hm-next-title">{chosen ? t('home.whose', { name: person(chosen)!.first }) : t('home.next')}</h3>
              {chosen ? (
                <button type="button" onClick={() => setChosen(null)}>
                  {t('home.everybody')}
                </button>
              ) : (
                <button type="button" onClick={() => go('board')}>
                  {t('home.seeBoard')}
                </button>
              )}
            </header>
            <ul key={chosen ?? 'all'}>
              {list.slice(0, ROWS).map((x) => (
                <NextRow key={x.id} task={x} onOpen={openTask} />
              ))}
            </ul>
            {list.length === 0 && (
              <p>
                {t('home.nothingOpen')} {chosen && person(chosen) ? t('home.roomForMore', { name: person(chosen)!.first }) : ''}
              </p>
            )}
          </section>
        </section>
      </div>
    </div>
  );
}

/**
 * Nothing to decide: say so in the same shape as a decision, with the one useful next step for this project.
 */
function Calm({ waiting, onAgain, room, solo, noWork }: { waiting: string | null; onAgain: () => void; room: Lowest | null; solo: boolean; noWork: boolean }) {
  const { go, live, lang } = useApp();
  const t = useT();
  const chrome = useChrome();
  const person = usePerson();
  const names = room ? room.ids.flatMap((id) => person(id)?.first ?? []) : [];
  if (waiting)
    return (
      <article className="hm-decide hm-card" data-tone="quiet" data-tour="decide">
        <p className="hm-eyebrow">{t('home.later')}</p>
        <h3>{waiting}</h3>
        <p>{t('home.waits')}</p>
        <div className="hm-act">
          <Button tone="secondary" onClick={onAgain}>
            {t('home.lookAgain')}
          </Button>
        </div>
      </article>
    );
  if (solo)
    return (
      <article className="hm-decide hm-card" data-tone="act" data-tour="decide">
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{t('home.soloAsk')}</h3>
        <p>{t('home.soloLine')}</p>
        {chrome && live && !live.archived && (
          <div className="hm-act">
            <Button onClick={() => chrome.open('team', 'invite')}>{t('home.soloGo')}</Button>
          </div>
        )}
      </article>
    );
  if (noWork)
    return (
      <article className="hm-decide hm-card" data-tone="act" data-tour="decide">
        <p className="hm-eyebrow">{t('home.decision')}</p>
        <h3>{t('home.noWorkAsk')}</h3>
        <p>{t('home.noWorkLine')}</p>
        <div className="hm-act">
          <Button onClick={() => go('board')}>{t('home.takeGo')}</Button>
        </div>
      </article>
    );
  //everybody on one percent has no "least"; several tied name all of them
  const same = room !== null && room.all;
  const list = formatList(lang, names);
  return (
    <article className="hm-decide hm-card" data-tone="good" data-tour="decide">
      <p className="hm-eyebrow">{t('home.calm')}</p>
      <h3>{same ? t('home.nextToAny') : names.length ? t('home.nextTo', { name: list }) : t('home.calmTitle')}</h3>
      {room && names.length > 0 && (
        <p>{same ? t('home.roomSame', { n: room.percent }) : t(names.length > 1 ? 'home.roomMostMany' : 'home.roomMost', { name: list, n: room.percent })}</p>
      )}
      <div className="hm-act">
        <KalemAsk question={t('kalem.askNext')} />
      </div>
    </article>
  );
}
