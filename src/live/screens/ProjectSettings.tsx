import { useState } from 'react';
import { HEX, type InkName } from '../../brand/palette.ts';
import { useChrome } from '../../app/chrome.ts';
import { useApp, usePeople, useT, useTeam } from '../../app/store.ts';
import { Button, Confirm, Field } from '../../app/ui.tsx';
import { formatDay, formatList, type Key } from '../../i18n/index.ts';
import { ApiError } from '../errors.ts';
import { goTo } from '../routes.ts';
import { projects } from '../services.ts';
import { KalemField, type FieldChange } from '../../app/kalem/KalemField.tsx';
import { LanguagePick, type ProjectDraft } from './NewProject.tsx';

const INKS: InkName[] = ['blue', 'verm', 'saff', 'pink', 'teal', 'bone'];

type Note = { tone: 'good' | 'bad'; text: string } | null;

function useSaver() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setNote(null);
    setFields({});
    try {
      await job();
      setNote({ tone: 'good', text: t('settings.saved') });
    } catch (e) {
      const err = ApiError.from(e);
      setNote({ tone: 'bad', text: err.key ? t(err.key as Key) : err.message });
      setFields(err.fields);
    }
    setBusy(false);
  };
  return { busy, note, fields, run };
}

/**
 * The project's settings, as a page: the project itself (its owners change it; everybody else reads it), Kalem, the
 * person's own place in this project (their name, what they do, how much they can take on, their ink), and leaving or
 * archiving, each confirmed first.
 */
export function ProjectSettings({ project }: { project: string }) {
  const t = useT();
  const { live } = useApp();
  if (!live) return null;
  return (
    <div className="page page-narrow">
      <header className="page-head">
        <p className="eyebrow">{t('settings.eyebrow')}</p>
        <h1 className="page-title">{t('settings.title')}</h1>
        <p className="page-lead">{live.owner ? t('settings.leadOwner') : t('settings.leadMember')}</p>
      </header>
      <ProjectForm project={project} />
      <MeForm project={project} />
      <Leave project={project} />
    </div>
  );
}

function ProjectForm({ project }: { project: string }) {
  const t = useT();
  const { live, lang } = useApp();
  const [form, setForm] = useState({ name: live!.name, course: live!.course ?? '', description: live!.description, starts: live!.starts ?? '', deadline: live!.deadline, language: live!.language, kalem: live!.kalemOn });
  const { busy, note, fields, run } = useSaver();
  const [archiving, setArchiving] = useState(false);
  const archive = useSaver();
  const owner = live!.owner;
  const locked = !owner || live!.archived;
  const isDay = (s: string | null): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
  //kalem fills the project's own fields here; tasks and rubric live on their own pages
  const changes = (d: ProjectDraft): FieldChange[] => {
    const out: FieldChange[] = [];
    const text = (label: string, was: string, now: string | null) => now && now !== was && out.push({ label, was: was || undefined, now });
    text(t('new.name'), form.name, d.name);
    text(t('new.course'), form.course, d.course);
    text(t('new.description'), form.description, d.description);
    if (isDay(d.starts) && d.starts !== form.starts) out.push({ label: t('new.starts'), was: form.starts ? formatDay(lang, form.starts) : undefined, now: formatDay(lang, d.starts) });
    if (isDay(d.deadline) && d.deadline !== form.deadline) out.push({ label: t('new.deadline'), was: form.deadline ? formatDay(lang, form.deadline) : undefined, now: formatDay(lang, d.deadline) });
    return out;
  };
  const use = (d: ProjectDraft) =>
    setForm((f) => ({
      ...f,
      name: d.name ?? f.name,
      course: d.course ?? f.course,
      description: d.description ?? f.description,
      starts: isDay(d.starts) ? d.starts : f.starts,
      deadline: isDay(d.deadline) ? d.deadline : f.deadline,
    }));
  return (
    <>
      <form
        className="card section form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => projects.update(project, { ...form, course: form.course, starts: form.starts }));
        }}
      >
        <h2>{t('settings.project')}</h2>
        <div className="form-row">
          <Field label={t('new.name')} problem={fields.name}>
            <input required maxLength={120} dir="auto" value={form.name} disabled={locked} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label={t('new.course')} optional={t('new.optional')} problem={fields.course}>
            <input maxLength={160} dir="auto" value={form.course} disabled={locked} onChange={(e) => setForm({ ...form, course: e.target.value })} />
          </Field>
        </div>
        <Field label={t('new.description')} optional={t('new.optional')} problem={fields.description}>
          <textarea maxLength={1000} dir="auto" rows={3} value={form.description} disabled={locked} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        {!locked && <KalemField<ProjectDraft> form="project" project={project} field="description" values={form} changes={changes} onUse={use} placeholder={t('kf.settingsPlaceholder')} />}
        <div className="form-row">
          <Field label={t('new.starts')} problem={fields.starts}>
            <input type="date" value={form.starts} disabled={locked} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
          </Field>
          <Field label={t('new.deadline')} problem={fields.deadline}>
            <input type="date" required min={form.starts || undefined} value={form.deadline} disabled={locked} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
          </Field>
        </div>
        <LanguagePick value={form.language} onPick={(language) => setForm({ ...form, language })} disabled={locked} />
        <label className="switch-row">
          <input type="checkbox" checked={form.kalem} disabled={locked} onChange={(e) => setForm({ ...form, kalem: e.target.checked })} />
          <span className="switch" aria-hidden="true" />
          <span>
            <b>{t('settings.kalem')}</b>
            <small>{t('settings.kalemHint')}</small>
          </span>
        </label>
        {note && (
          <p className="inline-note" data-tone={note.tone} role="status">
            {note.text}
          </p>
        )}
        {owner ? (
          !live!.archived && (
            <div className="form-act">
              <Button type="submit" busy={busy} disabled={!form.name.trim() || !form.deadline}>
                {t('settings.save')}
              </Button>
            </div>
          )
        ) : (
          <p className="fine">{t('settings.ownersOnly')}</p>
        )}
      </form>

      {owner && (
        <section className="card section danger-zone">
          <h2>{live!.archived ? t('settings.unarchiveTitle') : t('settings.archiveTitle')}</h2>
          <p className="section-lead">{live!.archived ? t('settings.unarchiveHint') : t('settings.archiveHint')}</p>
          {archive.note && (
            <p className="inline-note" data-tone={archive.note.tone} role="status">
              {archive.note.text}
            </p>
          )}
          <Button tone={live!.archived ? 'secondary' : 'danger'} onClick={() => setArchiving(true)}>
            {live!.archived ? t('settings.unarchive') : t('settings.archive')}
          </Button>
        </section>
      )}
      {archiving && (
        <Confirm
          title={live!.archived ? t('settings.unarchiveTitle') : t('settings.archiveTitle')}
          body={live!.archived ? t('settings.unarchiveHint') : t('settings.archiveConfirmBody')}
          yes={live!.archived ? t('settings.unarchive') : t('settings.archive')}
          no={t('new.cancel')}
          danger={!live!.archived}
          busy={archive.busy}
          onYes={() => void archive.run(() => projects.update(project, { archived: !live!.archived })).then(() => setArchiving(false))}
          onNo={() => setArchiving(false)}
        />
      )}
    </>
  );
}

/** The person's own place in this project: what the team sees of them, and what ebru plans with. */
function MeForm({ project }: { project: string }) {
  const t = useT();
  const { live, lang } = useApp();
  const team = useTeam();
  const people = usePeople();
  const me = team.members.find((m) => m.id === live?.me);
  const myInk = people.find((p) => p.id === live?.me)?.ink ?? 'blue';
  const taken = new Set(people.filter((p) => p.id !== live?.me).map((p) => p.ink));
  const chrome = useChrome();
  const [mine, setMine] = useState({ name: me?.name ?? '', first: me?.first ?? '', ink: myInk });
  const { busy, note, fields, run } = useSaver();
  const save = () => run(() => projects.updateMe(project, { name: mine.name, first: mine.first, ink: mine.ink }));
  return (
    <form
      className="card section form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>{t('me.inProject')}</h2>
      <p className="section-lead">{t('me.inProjectLead')}</p>
      <div className="form-row">
        <Field label={t('me.name')} problem={fields.name}>
          <input dir="auto" maxLength={80} required value={mine.name} onChange={(e) => setMine({ ...mine, name: e.target.value })} />
        </Field>
        <Field label={t('me.first')} hint={t('me.firstHint')} problem={fields.first}>
          <input dir="auto" maxLength={40} required value={mine.first} onChange={(e) => setMine({ ...mine, first: e.target.value })} />
        </Field>
      </div>
      <div className="field me-skills">
        <span className="field-label">{t('me.skills')}</span>
        <p className="me-skills-row">
          <span>{me?.skills.length || me?.learning?.length ? formatList(lang, [...(me?.skills ?? []), ...(me?.learning ?? [])]) : t('me.skillsLine')}</span>
          <Button tone="secondary" small onClick={() => chrome?.open('skills')}>
            {t('me.skillsOpen')}
          </Button>
        </p>
      </div>
      <fieldset className="field">
          <legend className="field-label">{t('me.ink')}</legend>
          <div className="inks" role="radiogroup" aria-label={t('me.ink')}>
            {INKS.map((ink) => (
              <label key={ink} className="ink-pick" style={{ '--c': HEX[ink] } as React.CSSProperties} data-taken={taken.has(ink) || undefined}>
                <input type="radio" name="ink" value={ink} checked={mine.ink === ink} onChange={() => setMine({ ...mine, ink })} />
                <i aria-hidden="true" />
                <span className="sr-only">{t(`ink.${ink}` as Key)}</span>
              </label>
            ))}
          </div>
          <small className="field-hint">{fields.ink ?? t('me.inkHint')}</small>
        </fieldset>
      {note && (
        <p className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </p>
      )}
      <div className="form-act">
        <Button type="submit" busy={busy} disabled={!mine.name.trim() || !mine.first.trim()}>
          {t('me.save')}
        </Button>
      </div>
    </form>
  );
}

function Leave({ project }: { project: string }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const { busy, note, run } = useSaver();
  return (
    <section className="card section danger-zone">
      <h2>{t('team.leave')}</h2>
      <p className="section-lead">{t('team.leaveHint')}</p>
      {note?.tone === 'bad' && (
        <p className="inline-note" data-tone="bad" role="alert">
          {note.text}
        </p>
      )}
      <Button tone="danger" onClick={() => setAsking(true)}>
        {t('team.leave')}
      </Button>
      {asking && (
        <Confirm
          title={t('team.leaveTitle')}
          body={t('team.leaveHint')}
          yes={t('team.leave')}
          no={t('new.cancel')}
          danger
          busy={busy}
          onYes={() =>
            void run(async () => {
              await projects.leave(project);
              goTo({ name: 'projects' });
            }).then(() => setAsking(false))
          }
          onNo={() => setAsking(false)}
        />
      )}
    </section>
  );
}
