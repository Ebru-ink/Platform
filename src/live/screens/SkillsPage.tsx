import { useMemo, useState } from 'react';
import { useApp, usePerson, useT, useTeam } from '../../app/store.ts';
import { Avatar, Badge, Button } from '../../app/ui.tsx';
import { cleanSkill, coverage, LEVELS, levelOf, listsOf, MAX_SKILL, MAX_SKILLS, STARTERS, teamSkills, withoutSkills, type Level, type SkillCover } from '../../engine/skills.ts';
import { formatList, translate, type Key } from '../../i18n/index.ts';
import { ApiError } from '../errors.ts';
import './skills.css';

type Choice = Level | null;

/** The levels a person picks from, from none to the most. */
const CHOICES: readonly Choice[] = [null, 'learning', 'can', 'lead'];

/**
 * The team's skills, as a page: the person's own levels (a form: lead, can do, learning, or not theirs), and the team's
 * coverage, where open work would wait on one person or on nobody. ebru's planner reads the same levels: a task goes
 * only to someone who can do it, and someone learning a skill may share such a task with a teammate who has it.
 */
export function SkillsPage() {
  const t = useT();
  const { live } = useApp();
  if (!live) return null;
  return (
    <div className="page sk-page">
      <header className="page-head">
        <p className="eyebrow">{t('skills.eyebrow')}</p>
        <h1 className="page-title">{t('skills.title')}</h1>
        <p className="page-lead">{t('skills.lead')}</p>
      </header>
      {!live.archived && <MySkills />}
      <TeamSkills />
    </div>
  );
}

function MySkills() {
  const t = useT();
  const { live, tasks, setMySkills, backend } = useApp();
  const team = useTeam();
  const me = team.members.find((m) => m.id === live?.me);
  const language = live?.language === 'ar' ? 'ar' : 'en';
  // The rows keep the order they had when the page opened, so nothing jumps while the person picks.
  const [rows, setRows] = useState<string[]>(() => teamSkills(team.members, tasks));
  const [levels, setLevels] = useState<Record<string, Choice>>(() => Object.fromEntries(rows.map((s) => [s, me ? levelOf(me, s) : null])));
  const [saved, setSaved] = useState(levels);
  const [word, setWord] = useState('');
  const [wordProblem, setWordProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const starters = STARTERS[language].filter((s) => !rows.includes(s));
  const lists = listsOf(levels);
  const tooMany = lists.skills.length > MAX_SKILLS || lists.learning.length > MAX_SKILLS;
  const dirty = JSON.stringify(listsOf(saved)) !== JSON.stringify(lists);

  const pick = (skill: string, level: Choice) => {
    setNote(null);
    setLevels((l) => ({ ...l, [skill]: level }));
  };
  const add = (raw: string, level: Choice = 'can') => {
    const skill = cleanSkill(raw);
    if (!skill) return;
    if ([...skill].length > MAX_SKILL) {
      setWordProblem(t('skills.tooLong', { n: MAX_SKILL }));
      return;
    }
    setWordProblem('');
    setWord('');
    if (!rows.includes(skill)) setRows((r) => [...r, skill]);
    pick(skill, level);
  };
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await setMySkills(lists);
      setSaved(levels);
      setNote({ tone: 'good', text: t('skills.saved') });
    } catch (e) {
      const err = ApiError.from(e);
      setNote({ tone: 'bad', text: backend ? backend.explain(err) : err.message });
    }
    setBusy(false);
  };

  return (
    <form
      className="card section form sk-mine"
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooMany) void save();
      }}
    >
      <div>
        <h2>{t('skills.mine')}</h2>
        <p className="section-lead">{rows.length ? t('skills.mineLead') : t('skills.noneYet')}</p>
      </div>
      {rows.length > 0 && (
        <ul className="sk-rows">
          {rows.map((skill) => (
            <li key={skill} className="sk-row" data-level={levels[skill] ?? 'none'}>
              <span className="sk-name" dir="auto">
                {skill}
              </span>
              <span className="sk-levels" role="radiogroup" aria-label={t('skills.levelOf', { skill })}>
                {CHOICES.map((c) => (
                  <label key={c ?? 'none'} className="sk-level" data-choice={c ?? 'none'}>
                    <input type="radio" name={`level-${skill}`} checked={(levels[skill] ?? null) === c} disabled={busy} onChange={() => pick(skill, c)} />
                    <span>{t(`skills.level.${c ?? 'none'}` as Key)}</span>
                  </label>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {starters.length > 0 && (
        <div className="sk-starters">
          <p className="field-label">{t('skills.common')}</p>
          <div className="toggles">
            {starters.map((s) => (
              <button key={s} type="button" className="toggle" disabled={busy} onClick={() => add(s)}>
                <span aria-hidden="true">+ </span>
                <span dir="auto">{s}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="sk-add">
        <label className="field" data-problem={wordProblem ? true : undefined}>
          <span className="field-label">{t('skills.add')}</span>
          <span className="sk-add-row">
            <input
              dir="auto"
              value={word}
              maxLength={MAX_SKILL + 8}
              placeholder={translate(language, 'skills.addPlaceholder')}
              disabled={busy}
              onChange={(e) => {
                setWord(e.target.value);
                setWordProblem('');
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                add(word);
              }}
            />
            <Button tone="secondary" disabled={busy || !cleanSkill(word)} onClick={() => add(word)}>
              {t('skills.addButton')}
            </Button>
          </span>
          {wordProblem && <small className="field-problem">{wordProblem}</small>}
        </label>
      </div>
      {tooMany && (
        <p className="inline-note" data-tone="bad" role="alert">
          {t('skills.tooMany', { n: MAX_SKILLS })}
        </p>
      )}
      {note && (
        <p className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </p>
      )}
      <div className="form-act sk-act">
        {dirty && !busy && <span className="sk-dirty">{t('skills.changed')}</span>}
        <Button type="submit" busy={busy} disabled={!dirty || tooMany}>
          {t('skills.save')}
        </Button>
      </div>
    </form>
  );
}

/** Who covers each skill: a column per person, and where open work waits on one person or on nobody. */
function TeamSkills() {
  const t = useT();
  const { tasks, lang } = useApp();
  const team = useTeam();
  const person = usePerson();
  const covers = useMemo(() => coverage(team, tasks), [team, tasks]);
  const silent = withoutSkills(team);
  const first = (id: string) => person(id)?.first ?? '';
  return (
    <section className="card section sk-team" aria-labelledby="sk-team-title">
      <h2 id="sk-team-title">{t('skills.team')}</h2>
      <p className="section-lead">{t('skills.teamLead')}</p>
      {covers.length === 0 ? (
        <p className="quiet sk-empty">{t('skills.empty')}</p>
      ) : (
        <div className="sk-grid" style={{ '--n': team.members.length } as React.CSSProperties} role="table" aria-labelledby="sk-team-title">
          <div className="sk-grid-head" role="row">
            <span role="columnheader">
              <span className="sr-only">{t('skills.title')}</span>
            </span>
            {team.members.map((m) => (
              <span key={m.id} role="columnheader" className="sk-face" title={m.first}>
                {person(m.id) && <Avatar person={person(m.id)} size={30} />}
                <small dir="auto">{m.first}</small>
              </span>
            ))}
          </div>
          {covers.map((c) => (
            <div key={c.skill} className="sk-line" role="row" data-cover={c.tasks.length ? c.cover : 'idle'}>
              <span className="sk-what" role="rowheader">
                <b dir="auto">{c.skill}</b>
                <CoverLine c={c} first={first} />
              </span>
              {team.members.map((m) => {
                const level = levelOf(m, c.skill);
                return (
                  <span key={m.id} role="cell" className="sk-cell" aria-label={`${m.first}: ${level ? t(`skills.legend.${level}` as Key) : '—'}`}>
                    <i className="sk-dot" data-level={level ?? 'none'} style={{ '--c': person(m.id)?.hex ?? 'var(--fg-3)' } as React.CSSProperties} aria-hidden="true" />
                    <small className="sk-cell-name" aria-hidden="true" dir="auto">
                      {m.first}
                    </small>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <ul className="sk-legend" aria-hidden="true">
        {LEVELS.map((l) => (
          <li key={l}>
            <i className="sk-dot" data-level={l} style={{ '--c': 'var(--fg-2)' } as React.CSSProperties} />
            {t(`skills.legend.${l}` as Key)}
          </li>
        ))}
      </ul>
      {silent.length > 0 && (
        <p className="fine sk-silent">
          {silent.length === 1 ? t('skills.silentOne', { name: silent[0].first }) : t('skills.silentMany', { names: formatList(lang, silent.map((m) => m.first)) })}
        </p>
      )}
    </section>
  );
}

function CoverLine({ c, first }: { c: SkillCover; first: (id: string) => string }) {
  const t = useT();
  if (c.tasks.length === 0) return <small className="sk-state quiet">{t('skills.unused')}</small>;
  const points = Math.round(c.points * 10) / 10;
  const need = c.tasks.length === 1 ? t('skills.needsOne', { p: points }) : t('skills.needs', { n: c.tasks.length, p: points });
  return (
    <small className="sk-state">
      {c.cover === 'gap' ? <Badge tone="bad">{t('skills.gap')}</Badge> : c.cover === 'one' ? <Badge tone="warn">{t('skills.one', { name: first(c.can[0]) })}</Badge> : <span className="sk-fine">{t('skills.fine')}</span>}
      <span className="quiet">{need}</span>
    </small>
  );
}
