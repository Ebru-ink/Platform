import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Person } from './people.ts';

/**
 * The few pieces every screen is made of, in ebru's dark style (app.css): buttons that show their own loading bar,
 * fields with their error right under them, the page's progress bar, skeletons, people's drops, and short menus.
 */

type Tone = 'primary' | 'secondary' | 'ghost' | 'danger';

/**
 * A button. While `busy` it keeps its size, shows its own loading bar, and cannot be pressed again, until the server
 * answers (the caller clears busy).
 */
export function Button({ tone = 'primary', small, busy, children, className, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; small?: boolean; busy?: boolean }) {
  return (
    <button {...rest} className={`btn btn-${tone}${small ? ' btn-s' : ''}${className ? ` ${className}` : ''}`} disabled={disabled || busy} aria-busy={busy || undefined} type={rest.type ?? 'button'}>
      <span className="btn-label">{children}</span>
    </button>
  );
}

/** A labelled field; its problem shows right under it. */
export function Field({ label, hint, problem, optional, children }: { label: string; hint?: string; problem?: string; optional?: string; children: ReactNode }) {
  return (
    <label className="field" data-problem={problem ? true : undefined}>
      <span className="field-label">
        {label}
        {optional && <small>{optional}</small>}
      </span>
      {children}
      {problem ? <small className="field-problem">{problem}</small> : hint ? <small className="field-hint">{hint}</small> : null}
    </label>
  );
}

/** The thin bar at the top of the page or a section while something loads. */
export function Progress({ label }: { label?: string }) {
  return <div className="progress" role="progressbar" aria-label={label} aria-busy="true" />;
}

/** A grey shape where content will be. */
export function Skeleton({ h = 18, w = '100%', r = 10 }: { h?: number; w?: number | string; r?: number }) {
  return <span className="skel" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
}

/** Up to two letters for a name. */
export function initials(name: string): string {
  const words = (name || '?').trim().split(/[\s@._-]+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? '')
    .join('');
}

/** A person's drop: their ink, their initials. */
export function Avatar({ person, name, hex, size = 32, ring }: { person?: Person; name?: string; hex?: string; size?: number; ring?: boolean }) {
  const label = person?.name ?? name ?? '';
  const color = person?.hex ?? hex ?? 'var(--surface-3)';
  return (
    <span className="ava" data-ring={ring || undefined} style={{ '--c': color, '--s': `${size}px` } as React.CSSProperties} title={label} aria-hidden="true">
      {initials(label)}
    </span>
  );
}

/** A small label with a meaning: good, warn, bad, or plain. */
export function Badge({ tone = 'plain', children, pulse }: { tone?: 'plain' | 'good' | 'warn' | 'bad' | 'info'; children: ReactNode; pulse?: boolean }) {
  return (
    <span className="badge" data-tone={tone} data-pulse={pulse || undefined}>
      {children}
    </span>
  );
}

/** A short menu that opens from its button and closes on a press outside or Escape. */
export function Menu({ label, button, children, align = 'end' }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div className="menu-box" ref={box}>
      <button type="button" className="menu-button" aria-label={label} aria-expanded={open} aria-haspopup="menu" aria-controls={id} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && (
        <div className="menu" id={id} role="menu" data-align={align}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/**
 * A short confirmation in a small box, for a step that cannot be undone or that needs one more word: it says plainly
 * what will happen, and works on every screen. It is never used for editing (forms are pages).
 */
export function Confirm({ title, body, yes, no, danger, busy, ready = true, onYes, onNo, children }: { title: string; body?: string; yes: string; no: string; danger?: boolean; busy?: boolean; ready?: boolean; onYes: () => void; onNo: () => void; children?: ReactNode }) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    //a box that asks for a word first keeps the focus in its field
    if (!children) yesRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onNo();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [busy, onNo]);
  return (
    <div className="confirm" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && !busy && onNo()}>
      <div className="confirm-box">
        <h2>{title}</h2>
        {body && <p>{body}</p>}
        {children}
        <div className="confirm-act">
          <Button tone="secondary" onClick={onNo} disabled={busy}>
            {no}
          </Button>
          <button ref={yesRef} type="button" className={`btn btn-${danger ? 'danger' : 'primary'}`} onClick={onYes} disabled={busy || !ready} aria-busy={busy || undefined}>
            <span className="btn-label">{yes}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** An empty place that says what goes here and how to start. */
export function EmptyState({ title, line, children, color }: { title: string; line: string; children?: ReactNode; color?: string }) {
  return (
    <div className="empty-state" style={color ? ({ '--c': color } as React.CSSProperties) : undefined}>
      <span className="empty-drop" aria-hidden="true" />
      <div className="empty-words">
        <h3>{title}</h3>
        <p>{line}</p>
      </div>
      {children && <div className="empty-act">{children}</div>}
    </div>
  );
}
