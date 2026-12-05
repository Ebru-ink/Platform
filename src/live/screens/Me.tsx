import { useT } from '../../app/store.ts';
import { Avatar, Menu } from '../../app/ui.tsx';
import type { User } from '../auth.ts';
import { monitoring } from '../monitor.ts';

/** The person's own entries: who they are, their settings, the admins' page for admins, feedback, and the way out. */
export function MeEntries({ user, onSignOut, close }: { user: User; onSignOut: () => void; close: () => void }) {
  const t = useT();
  const name = user.name || user.email;
  const admin = user.labels?.includes('admin');
  return (
    <>
      <div className="menu-head">
        <b dir="auto">{name}</b>
        {user.name && <small dir="ltr">{user.email}</small>}
      </div>
      <a role="menuitem" href="#/settings" onClick={close}>
        {t('me.settings')}
      </a>
      {admin && (
        <a role="menuitem" href="#/admin" onClick={close}>
          {t('me.admin')}
        </a>
      )}
      {monitoring && (
        <a role="menuitem" href="#/feedback" onClick={close}>
          {t('me.feedback')}
        </a>
      )}
      <hr />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          close();
          onSignOut();
        }}
      >
        {t('me.signOut')}
      </button>
    </>
  );
}

/**
 * The person, at the foot of the rail on every signed-in screen: their drop, and a short menu with their settings, the
 * admins' page for admins, and the way out. The language is chosen in the settings, not here.
 */
export function Me({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const t = useT();
  const name = user.name || user.email;
  return (
    <div className="rail-me">
      <Menu label={t('me.menu', { name })} align="start" button={<Avatar name={name} hex="var(--bone)" size={38} />}>
        {(close) => <MeEntries user={user} onSignOut={onSignOut} close={close} />}
      </Menu>
      <span className="rail-me-label">{t('me.you')}</span>
    </div>
  );
}
