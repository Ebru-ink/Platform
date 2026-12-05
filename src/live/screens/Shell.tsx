import type { ReactNode } from 'react';
import { Flower } from '../../brand/Mark.tsx';
import { HEX } from '../../brand/palette.ts';
import { useT } from '../../app/store.ts';
import type { User } from '../auth.ts';
import { Me } from './Me.tsx';

type Place = 'projects' | 'settings' | 'admin';

/**
 * The frame of every signed-in screen outside a project: the same ink rail as the board, with a drop for each place,
 * and the person at its foot. The page beside it is centred and as wide as its content needs.
 */
export function Shell({ user, place, onSignOut, children }: { user: User; place: Place; onSignOut: () => void; children: ReactNode }) {
  const t = useT();
  const admin = user.labels?.includes('admin');
  const drops: { id: Place; href: string; label: string; color: string }[] = [
    { id: 'projects', href: '#/', label: t('shell.projects'), color: HEX.blue },
    { id: 'settings', href: '#/settings', label: t('shell.settings'), color: HEX.teal },
    ...(admin ? [{ id: 'admin' as const, href: '#/admin', label: t('shell.admin'), color: HEX.pink }] : []),
  ];
  return (
    <div className="app lv-shell" data-live>
      <nav className="rail" aria-label={t('shell.places')}>
        <a className="rail-home" href="#/" aria-label={t('rail.projects')}>
          <Flower />
        </a>
        <ul role="list">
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
      <main className="shell-main" id="main">
        {children}
      </main>
    </div>
  );
}
