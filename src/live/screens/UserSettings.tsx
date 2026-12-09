import { useEffect, useState } from 'react';
import { useApp, useT } from '../../app/store.ts';
import { Badge, Button, Confirm, Field, Progress } from '../../app/ui.tsx';
import type { Key, Lang } from '../../i18n/index.ts';
import { auth, type User } from '../auth.ts';
import { ApiError } from '../errors.ts';
import { PicturePicker } from './People.tsx';
import { kalem, projects, type MyAI } from '../services.ts';
import { LINKS } from '../../links.ts';

/** OpenAI-compatible providers people commonly have a key for; "Other" takes any https address. */
const PROVIDERS = [
  { id: 'openai', name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { id: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { id: 'vercel', name: 'Vercel AI Gateway', url: 'https://ai-gateway.vercel.sh/v1' },
  { id: 'gemini', name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { id: 'groq', name: 'Groq', url: 'https://api.groq.com/openai/v1' },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { id: 'mistral', name: 'Mistral', url: 'https://api.mistral.ai/v1' },
  { id: 'together', name: 'Together AI', url: 'https://api.together.xyz/v1' },
  { id: 'other', name: '', url: '' },
] as const;

const providerOf = (url: string) => PROVIDERS.find((p) => p.url && p.url === url)?.id ?? 'other';

function message(t: ReturnType<typeof useT>, e: unknown) {
  const err = ApiError.from(e);
  return err.key ? t(err.key as Key) : err.message;
}

/** The person's own settings, as a page: their name and language, and the AI that answers for them. */
export function UserSettings({ user, onChanged }: { user: User; onChanged: () => Promise<void> }) {
  const t = useT();
  return (
    <div className="page page-narrow">
      <header className="page-head">
        <p className="eyebrow">{t('user.eyebrow')}</p>
        <h1 className="page-title">{t('user.title')}</h1>
        <p className="page-lead">{t('user.lead')}</p>
      </header>
      <Profile user={user} onChanged={onChanged} />
      <AISettings />
      <DeleteAccount user={user} />
    </div>
  );
}

/**
 * Deleting the account, for good. It asks for the account's email in a short box first; the server checks it again and
 * refuses while the person is the only owner of a team, saying which one. Afterwards the website says it is done.
 */
function DeleteAccount({ user }: { user: User }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const matches = typed.trim().toLowerCase() === user.email.toLowerCase();
  const go = async () => {
    setBusy(true);
    setProblem('');
    try {
      await projects.deleteAccount(typed.trim());
      //the account and its sessions are gone; the website confirms it, in the page the person can come back to
      location.replace(`${LINKS.site}delete-account?done=1`);
    } catch (e) {
      setProblem(message(t, e));
      setBusy(false);
    }
  };
  return (
    <section className="card section danger-zone" aria-labelledby="delete-title">
      <h2 id="delete-title">{t('user.deleteTitle')}</h2>
      <p className="section-lead">{t('user.deleteLead')}</p>
      <ul className="danger-list">
        <li>{t('user.deleteGoes')}</li>
        <li>{t('user.deleteAlone')}</li>
        <li>{t('user.deleteShared')}</li>
      </ul>
      <p className="section-lead">
        <a href={`${LINKS.site}delete-account`} target="_blank" rel="noopener">
          {t('user.deleteMore')}
        </a>
      </p>
      {problem && !asking && (
        <p className="inline-note" data-tone="bad" role="alert">
          {problem}
        </p>
      )}
      <div className="form-act">
        <Button tone="danger" onClick={() => (setTyped(''), setProblem(''), setAsking(true))}>
          {t('user.deleteGo')}
        </Button>
      </div>
      {asking && (
        <Confirm
          title={t('user.deleteConfirm')}
          body={t('user.deleteConfirmBody', { email: user.email })}
          yes={t('user.deleteYes')}
          no={t('new.cancel')}
          danger
          busy={busy}
          ready={matches}
          onYes={() => void go()}
          onNo={() => setAsking(false)}
        >
          <Field label={t('user.deleteType')}>
            <input dir="ltr" type="email" autoComplete="off" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && matches && !busy && void go()} />
          </Field>
          {problem && (
            <p className="inline-note" data-tone="bad" role="alert">
              {problem}
            </p>
          )}
        </Confirm>
      )}
    </section>
  );
}

function Profile({ user, onChanged }: { user: User; onChanged: () => Promise<void> }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const [name, setName] = useState(user.name);
  const [pick, setPick] = useState<Lang>(lang);
  const [portrait, setPortrait] = useState(user.prefs.portrait ?? 0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      //the name and the picture go on the account and on every project of theirs
      if (name.trim() !== user.name || portrait !== (user.prefs.portrait ?? 0)) await projects.savePerson({ name: name.trim(), portrait });
      if (pick !== lang) {
        setLang(pick);
        await auth.setLanguage(pick);
      }
      await onChanged();
      setNote({ tone: 'good', text: t('settings.saved') });
    } catch (e) {
      setNote({ tone: 'bad', text: message(t, e) });
    }
    setBusy(false);
  };
  return (
    <form
      className="card section form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>{t('user.profile')}</h2>
      <Field label={t('user.name')} hint={t('user.nameHint')}>
        <input dir="auto" maxLength={128} required value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('user.email')} hint={t('user.emailHint')}>
        <input dir="ltr" value={user.email} readOnly />
      </Field>
      <fieldset className="field">
        <legend className="field-label">{t('picture.label')}</legend>
        <p className="field-hint">{t('picture.hint')}</p>
        <PicturePicker name={name} value={portrait} onChange={setPortrait} disabled={busy} />
      </fieldset>
      <fieldset className="field">
        <legend className="field-label">{t('user.language')}</legend>
        <div className="toggles" role="group" aria-label={t('user.language')}>
          {(['en', 'ar'] as const).map((l) => (
            <button key={l} type="button" className="toggle" aria-pressed={pick === l} onClick={() => setPick(l)}>
              {l === 'en' ? 'English' : 'العربية'}
            </button>
          ))}
        </div>
      </fieldset>
      {note && (
        <p className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </p>
      )}
      <div className="form-act">
        <Button type="submit" busy={busy} disabled={!name.trim()}>
          {t('settings.save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * The AI that answers for the person: ebru's own models (unless the admins switched them off for them), or their own
 * OpenAI-compatible provider, whose models they choose from the provider's own list (or type, when it has none).
 */
function AISettings() {
  const t = useT();
  const [ai, setAI] = useState<MyAI | null>(null);
  const [loadProblem, setLoadProblem] = useState('');
  const [provider, setProvider] = useState<string>('openai');
  const [baseUrl, setBaseUrl] = useState<string>(PROVIDERS[0].url);
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[] | null>(null);
  const [listed, setListed] = useState(true);
  const [answer, setAnswer] = useState('');
  const [vision, setVision] = useState('');
  const [effort, setEffort] = useState('');
  const [busy, setBusy] = useState<'' | 'models' | 'save' | 'remove'>('');
  const [note, setNote] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = async () => {
    setLoadProblem('');
    try {
      const mine = await kalem.myAI();
      setAI(mine);
      if (mine.own) {
        setProvider(providerOf(mine.own.baseUrl));
        setBaseUrl(mine.own.baseUrl);
        setAnswer(mine.own.models.answer);
        setVision(mine.own.models.vision ?? '');
        setEffort(mine.own.models.effort ?? '');
      }
    } catch (e) {
      setLoadProblem(message(t, e));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saved = ai?.own && ai.own.baseUrl === baseUrl;
  const choose = (id: string) => {
    setProvider(id);
    const p = PROVIDERS.find((x) => x.id === id);
    if (p && p.url) setBaseUrl(p.url);
    else if (id === 'other') setBaseUrl('');
    setModels(null);
  };

  const list = async () => {
    setBusy('models');
    setNote(null);
    try {
      const res = await kalem.models(baseUrl.trim(), key.trim());
      setModels(res.models);
      setListed(res.listed && res.models.length > 0);
      if (!res.listed || res.models.length === 0) setNote({ tone: 'warn', text: t('ai.noList') });
      else if (!answer && res.models.length) setAnswer(res.models[0]);
    } catch (e) {
      setNote({ tone: 'bad', text: message(t, e) });
    }
    setBusy('');
  };

  const save = async () => {
    setBusy('save');
    setNote(null);
    try {
      const own = await kalem.saveAI({ baseUrl: baseUrl.trim(), key: key.trim(), models: { answer: answer.trim(), vision: vision.trim() || undefined, effort: effort.trim() || undefined } });
      setAI((a) => (a ? { ...a, own } : a));
      setKey('');
      setNote({ tone: 'good', text: t('ai.saved') });
    } catch (e) {
      setNote({ tone: 'bad', text: message(t, e) });
    }
    setBusy('');
  };

  const remove = async () => {
    setBusy('remove');
    try {
      await kalem.removeAI();
      setAI((a) => (a ? { ...a, own: null } : a));
      setKey('');
      setModels(null);
      setAnswer('');
      setVision('');
      setEffort('');
      setNote({ tone: 'good', text: t('ai.removed') });
    } catch (e) {
      setNote({ tone: 'bad', text: message(t, e) });
    }
    setBusy('');
    setRemoving(false);
  };

  if (!ai) {
    return (
      <section className="card section">
        <h2>{t('ai.title')}</h2>
        {loadProblem ? (
          <div className="notice notice-inline" role="alert">
            <p>{loadProblem}</p>
            <Button tone="secondary" small onClick={() => void load()}>
              {t('projects.retry')}
            </Button>
          </div>
        ) : (
          <Progress label={t('live.loading')} />
        )}
      </section>
    );
  }

  const picker = (value: string, set: (v: string) => void, optional: boolean, id: string) =>
    models && listed ? (
      <select value={value} onChange={(e) => set(e.target.value)} id={id}>
        {optional && <option value="">{t('ai.sameAsAnswer')}</option>}
        {!optional && !value && <option value="">{t('ai.pick')}</option>}
        {value && !models.includes(value) && <option value={value}>{value}</option>}
        {models.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    ) : (
      <input id={id} dir="ltr" maxLength={120} value={value} placeholder={optional ? t('ai.sameAsAnswer') : 'gpt-4.1-mini'} onChange={(e) => set(e.target.value)} />
    );

  const status = ai.own ? 'own' : ai.hosted && ai.ready ? 'hosted' : 'off';
  return (
    <section className="card section form" aria-labelledby="ai-title">
      <h2 id="ai-title">{t('ai.title')}</h2>
      <div className="ai-status" data-status={status}>
        <Badge tone={status === 'off' ? 'warn' : 'good'}>{t(`ai.status.${status}` as Key)}</Badge>
        <p>{t(`ai.statusLine.${status}` as Key)}</p>
      </div>

      <h3>{t('ai.ownTitle')}</h3>
      <p className="section-lead">{t('ai.ownLead')}</p>
      <Field label={t('ai.provider')}>
        <select value={provider} onChange={(e) => choose(e.target.value)}>
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name || t('ai.other')}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t('ai.baseUrl')} hint={t('ai.baseUrlHint')}>
        <input dir="ltr" inputMode="url" placeholder="https://api.example.com/v1" value={baseUrl} readOnly={provider !== 'other'} onChange={(e) => setBaseUrl(e.target.value)} />
      </Field>
      <Field label={t('ai.key')} hint={saved ? t('ai.keyKept', { last4: ai.own!.last4 }) : t('ai.keyHint')}>
        <input type="password" dir="ltr" autoComplete="off" spellCheck={false} placeholder={saved ? `•••• ${ai.own!.last4}` : 'sk-…'} value={key} onChange={(e) => setKey(e.target.value)} />
      </Field>
      <div className="form-act form-act-start">
        <Button tone="secondary" busy={busy === 'models'} disabled={!baseUrl.trim() || (!key.trim() && !saved)} onClick={() => void list()}>
          {t('ai.loadModels')}
        </Button>
        {models && listed && <span className="quiet">{t('ai.found', { n: models.length })}</span>}
      </div>

      <div className="form-row">
        <Field label={t('ai.answerModel')} hint={t('ai.answerHint')}>
          {picker(answer, setAnswer, false, 'ai-answer')}
        </Field>
        <Field label={t('ai.visionModel')} hint={t('ai.visionHint')}>
          {picker(vision, setVision, true, 'ai-vision')}
        </Field>
      </div>
      <Field label={t('ai.effortModel')} hint={t('ai.effortHint')}>
        {picker(effort, setEffort, true, 'ai-effort')}
      </Field>

      {note && (
        <p className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </p>
      )}
      <p className="fine">{t('ai.privacy')}</p>
      <div className="form-act">
        {ai.own && (
          <Button tone="danger" onClick={() => setRemoving(true)} disabled={busy !== ''}>
            {t('ai.remove')}
          </Button>
        )}
        <Button busy={busy === 'save'} disabled={!baseUrl.trim() || !answer.trim() || (!key.trim() && !saved)} onClick={() => void save()}>
          {t('ai.save')}
        </Button>
      </div>
      {removing && <Confirm title={t('ai.removeTitle')} body={t('ai.removeBody')} yes={t('ai.remove')} no={t('new.cancel')} danger busy={busy === 'remove'} onYes={() => void remove()} onNo={() => setRemoving(false)} />}
    </section>
  );
}
