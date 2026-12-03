import { useApp, useT } from '../store.ts';

/**
 * Kalem where the person already looks: a page's own question, one press away. It opens Kalem beside the page and asks
 * it there, so the answer and its sources sit next to what it is about. Only in a real project with Kalem on.
 */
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
        <small dir="auto">{question}</small>
      </span>
    </button>
  );
}
