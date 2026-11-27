import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { HEX } from '../../brand/palette.ts';
import { useApp, useT } from '../../app/store.ts';
import type { User } from '../auth.ts';

type Place = 'projects' | 'admin';

/** Up to two letters for the person's round: the first letters of their first two words. */
function initials(user: User): string {
  const words = (user.name || user.email || '?').trim().split(/[\s@._-]+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? '')
    .join('');
}

/** The person, at the foot of the rail: their round, and a small menu with the way out. */
function Me({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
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
    <div className="lv-me-box" ref={box}>
      <button type="button" className="lv-me-round" aria-expanded={open} aria-haspopup="menu" aria-label={user.name || user.email} onClick={() => setOpen(!open)}>
        <i>{initials(user)}</i>
        <span>{t('shell.you')}</span>
      </button>
      {open && (
        <div className="lv-me-menu" role="menu">
          <p>
            <b dir="auto">{user.name || user.email}</b>
            {user.name && <small dir="ltr">{user.email}</small>}
          </p>
          <button type="button" role="menuitem" onClick={onSignOut}>
            {t('projects.signOut')}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The frame of every signed-in screen outside a project: the same ink rail as the board, with a drop for each place,
 * and the person at its foot. The room beside it is paper, like the dashboard.
 */
export function Shell({ user, place, onSignOut, children }: { user: User; place: Place; onSignOut: () => void; children: ReactNode }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const admin = user.labels?.includes('admin');
  const drops: { id: Place; href: string; label: string; color: string }[] = [
    { id: 'projects', href: '#/', label: t('top.projects'), color: HEX.blue },
    ...(admin ? [{ id: 'admin' as const, href: '#/admin', label: t('projects.admin'), color: HEX.pink }] : []),
  ];
  return (
    <div className="lv-shell">
      <nav className="rail" aria-label={t('shell.places')}>
        <a className="rail-home" href="#/" aria-label="ebru">
          <Flower />
        </a>
        <ul>
          {drops.map((d) => (
            <li key={d.id}>
              <a className="rail-drop" href={d.href} aria-current={place === d.id ? 'page' : undefined} style={{ '--c': d.color } as React.CSSProperties}>
                <i />
                <span>{d.label}</span>
              </a>
            </li>
          ))}
        </ul>
        <Me user={user} onSignOut={onSignOut} />
      </nav>
      <main className="lv-room">
        <header className="lv-top">
          <button type="button" className="lv-chip" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
            {t('lang.switch')}
          </button>
        </header>
        {children}
      </main>
    </div>
  );
}
