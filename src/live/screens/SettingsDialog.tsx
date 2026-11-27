import { useState } from 'react';
import { useApp, useT } from '../../app/store.ts';
import type { Key } from '../../i18n/index.ts';
import { ApiError } from '../errors.ts';
import { projects } from '../services.ts';
import { Dialog } from './TeamDialog.tsx';

/** What an owner may change for the whole project: Kalem on or off, and archiving. */
export function SettingsDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const t = useT();
  const { live, say } = useApp();
  const [form, setForm] = useState({ kalem: live?.kalemOn ?? true, archived: live?.archived ?? false });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await projects.update(project, form);
      say(t('live.saved'), 'good');
      onClose();
    } catch (e) {
      const err = ApiError.from(e);
      setProblem(err.key ? t(err.key as Key) : err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('settings.title')} onClose={onClose}>
      <form
        className="lv-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="lv-switch">
          <input type="checkbox" checked={form.kalem} onChange={(e) => setForm({ ...form, kalem: e.target.checked })} />
          <span>
            <b>{t('settings.kalem')}</b>
            <small>{t('settings.kalemHint')}</small>
          </span>
        </label>
        <label className="lv-switch">
          <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />
          <span>
            <b>{t('settings.archive')}</b>
            <small>{t('settings.archiveHint')}</small>
          </span>
        </label>
        {problem && (
          <p className="lv-problem" role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className="lv-button" disabled={busy} aria-busy={busy}>
          {t('settings.save')}
        </button>
      </form>
    </Dialog>
  );
}
