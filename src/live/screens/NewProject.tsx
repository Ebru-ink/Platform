import { useRef, useState } from 'react';
import { KalemField, type FieldChange } from '../../app/kalem/KalemField.tsx';
import { isDay } from '../../app/kalem/drafts.ts';
import { CriteriaList, TaskList } from '../../app/kalem/DraftLists.tsx';
import { useApp, useT } from '../../app/store.ts';
import { Button, Field } from '../../app/ui.tsx';
import { formatDay, type Key, type Lang } from '../../i18n/index.ts';
import { ApiError } from '../errors.ts';
import { deviceZone } from '../model.ts';
import { report } from '../monitor.ts';
import { goTo } from '../routes.ts';
import { board, projects } from '../services.ts';

// project fields extracted by kalem from a brief (null = unknown)
export interface ProjectDraft {
  name: string | null;
  course: string | null;
  description: string | null;
  starts: string | null;
  deadline: string | null;
  tasks: { title: string; points: number; due: string | null }[] | null;
  criteria: { name: string; marks: number; asks: string }[] | null;
  note?: string;
}

// field names with inline validation errors
const FORM_FIELDS = ['name', 'course', 'description', 'starts', 'deadline'];

interface ProjectFields {
  name: string;
  course: string;
  description: string;
  starts: string;
  deadline: string;
}

// diff kalem draft fields against current form values
export function projectChanges(d: ProjectDraft, form: ProjectFields, t: (key: Key) => string, lang: Lang): FieldChange[] {
  const out: FieldChange[] = [];
  const text = (key: 'name' | 'course' | 'description', label: Key) => {
    const now = d[key];
    if (now && now !== form[key]) out.push({ key, label: t(label), was: form[key] || undefined, now });
  };
  const day = (key: 'starts' | 'deadline', label: Key) => {
    const now = d[key];
    if (isDay(now) && now !== form[key]) out.push({ key, label: t(label), was: form[key] ? formatDay(lang, form[key]) : undefined, now: formatDay(lang, now) });
  };
  text('name', 'new.name');
  text('course', 'new.course');
  text('description', 'new.description');
  day('starts', 'new.starts');
  day('deadline', 'new.deadline');
  return out;
}

// merge non-empty draft fields into form state
export function withDraft<F extends ProjectFields>(f: F, d: ProjectDraft): F {
  return {
    ...f,
    name: d.name ?? f.name,
    course: d.course ?? f.course,
    description: d.description ?? f.description,
    starts: isDay(d.starts) ? d.starts : f.starts,
    deadline: isDay(d.deadline) ? d.deadline : f.deadline,
  };
}

// new project form with optional kalem brief extraction
export function NewProject() {
  const t = useT();
  const { lang } = useApp();
  // local date in yyyy-mm-dd (not utc, so late-night offsets stay on the right day)
  const today = new Date().toLocaleDateString('en-CA');
  const [form, setForm] = useState({ name: '', course: '', description: '', starts: today, deadline: '', language: lang });
  const [plan, setPlan] = useState<{ tasks: NonNullable<ProjectDraft['tasks']>; criteria: NonNullable<ProjectDraft['criteria']> }>({ tasks: [], criteria: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [extrasState, setExtrasState] = useState<{ tasksDone: boolean; rubricDone: boolean }>({ tasksDone: false, rubricDone: false });
  const runId = useRef(`np-${crypto.randomUUID()}`);

  const saveExtras = async (projectId: string, done: { tasksDone: boolean; rubricDone: boolean }) => {
    let tasksDone = done.tasksDone;
    let rubricDone = done.rubricDone;
    if (plan.tasks.length && !tasksDone) {
      await board.import(
        projectId,
        plan.tasks.map((x) => ({ title: x.title, points: x.points, pointsBy: 'kalem' as const, due: isDay(x.due) ? x.due : form.deadline })),
        [],
        `${runId.current}-t`,
      );
      tasksDone = true;
      setExtrasState({ tasksDone, rubricDone });
    }
    if (plan.criteria.length && !rubricDone) {
      await projects.setRubric(projectId, { name: form.name, criteria: plan.criteria }, `${runId.current}-r`);
      rubricDone = true;
      setExtrasState({ tasksDone, rubricDone });
    }
  };

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setFields({});
    try {
      let projectId = createdId;
      if (!projectId) {
        // fall back to server default timezone for unmapped offsets and log to sentry
        const timezone = deviceZone();
        if (!timezone) report(new Error(`a device time zone ebru cannot name: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`), 'new-project');
        const { project } = await projects.create({ ...form, timezone, kalem: true }, `${runId.current}-p`);
        projectId = project.$id;
        setCreatedId(projectId);
      }
      if (plan.tasks.length || plan.criteria.length) {
        try {
          await saveExtras(projectId, extrasState);
        } catch {
          setError(t('kf.partlyRetry'));
          setBusy(false);
          return;
        }
      }
      goTo({ name: 'project', id: projectId, page: 'home' });
    } catch (e) {
      const err = ApiError.from(e);
      // append validation errors for fields not rendered in the form
      const unseen = Object.entries(err.fields).filter(([name]) => !FORM_FIELDS.includes(name));
      setError([err.key ? t(err.key as Key) : err.message, ...unseen.map(([name, problem]) => `${name}: ${problem}.`)].join(' '));
      setFields(err.fields);
      setBusy(false);
    }
  };

  const changes = (d: ProjectDraft): FieldChange[] => {
    const out = projectChanges(d, form, t, lang);
    if (d.tasks?.length) out.push({ key: 'tasks', label: t('kf.tasks', { n: d.tasks.length }), now: <TaskList tasks={d.tasks} /> });
    if (d.criteria?.length) out.push({ key: 'criteria', label: t('kf.criteria', { n: d.criteria.length }), now: <CriteriaList criteria={d.criteria} /> });
    return out;
  };

  const use = (d: ProjectDraft) => {
    setForm((f) => withDraft(f, d));
    setPlan((p) => ({ tasks: d.tasks?.length ? d.tasks : p.tasks, criteria: d.criteria?.length ? d.criteria : p.criteria }));
  };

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
        <div className="form-row">
          <Field label={t('new.name')} problem={fields.name}>
            <input required maxLength={120} autoFocus dir="auto" placeholder={t('new.namePlaceholder')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={Boolean(fields.name)} />
          </Field>
          <Field label={t('new.course')} optional={t('new.optional')} problem={fields.course}>
            <input maxLength={160} dir="auto" placeholder={t('new.coursePlaceholder')} value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
          </Field>
        </div>
        <Field label={t('new.description')} optional={t('new.optional')} problem={fields.description}>
          <textarea maxLength={1000} dir="auto" rows={3} placeholder={t('new.descriptionPlaceholder')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <KalemField<ProjectDraft> form="project" field="description" values={form} changes={changes} onUse={use} placeholder={t('kf.projectPlaceholder')} />
        {(plan.tasks.length > 0 || plan.criteria.length > 0) && (
          <p className="inline-note" data-tone="good" role="status">
            {plan.tasks.length > 0 && plan.criteria.length > 0
              ? t('kf.comesAlong', { tasks: plan.tasks.length, criteria: plan.criteria.length })
              : plan.tasks.length > 0
                ? t('kf.comesTasks', { n: plan.tasks.length })
                : t('kf.comesCriteria', { n: plan.criteria.length })}
          </p>
        )}
        <div className="form-row">
          <Field label={t('new.starts')} problem={fields.starts}>
            <input type="date" required value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
          </Field>
          <Field label={t('new.deadline')} problem={fields.deadline}>
            <input type="date" required min={form.starts} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} aria-invalid={Boolean(fields.deadline)} />
          </Field>
        </div>
        <LanguagePick value={form.language} onPick={(language) => setForm({ ...form, language })} />
        {error && (
          <p className="form-problem" role="alert">
            {error}
          </p>
        )}
        <div className="form-act">
          {createdId ? (
            <>
              <Button tone="secondary" disabled={busy} onClick={() => goTo({ name: 'project', id: createdId, page: 'home' })}>
                {t('kf.openProject')}
              </Button>
              <Button type="submit" busy={busy}>
                {t('kf.retryExtras')}
              </Button>
            </>
          ) : (
            <>
              <a className="btn btn-secondary" href="#/" aria-disabled={busy || undefined}>
                <span className="btn-label">{t('new.cancel')}</span>
              </a>
              <Button type="submit" busy={busy} disabled={!form.name.trim() || !form.deadline}>
                {t('new.create')}
              </Button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

// project brief language selector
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
