import { useApp, useT } from '../store.ts';

// opens kalem beside the page with a preset question (live projects only)
export function KalemAsk({ question, label }: { question: string; label?: string }) {
  const t = useT();
  const on = useApp((s) => Boolean(s.live?.kalemOn));
  const askKalem = useApp((s) => s.askKalem);
  if (!on) return null;
  return (
    <button type="button" className="kalem-ask" onClick={() => askKalem(question)} title={question}>
      <span className="kalem-ask-eye" aria-hidden="true">
        <i />
      </span>
      <span className="kalem-ask-words">
        <b>{label ?? t('kalem.askHere')}</b>
        <small>{question}</small>
      </span>
    </button>
  );
}
