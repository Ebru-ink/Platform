import { useApp, useT } from '../../app/store.ts';
import { Avatar, Menu } from '../../app/ui.tsx';
import { auth, type User } from '../auth.ts';
import { monitoring, openFeedback } from '../monitor.ts';

/**
 * The person, at the foot of the rail on every signed-in screen: their drop, and a short menu with their settings, the
 * language, the admins' page for admins, and the way out.
 */
export function Me({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const t = useT();
  const { lang, setLang } = useApp();
  const name = user.name || user.email;
  const admin = user.labels?.includes('admin');
  return (
    <div className="rail-me">
      <Menu label={t('me.menu', { name })} align="start" button={<Avatar name={name} hex="var(--bone)" size={38} />}>
        {(close) => (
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
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const next = lang === 'ar' ? 'en' : 'ar';
                setLang(next);
                void auth.setLanguage(user, next);
                close();
              }}
            >
              {t('lang.switch')}
            </button>
            {monitoring && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  void openFeedback(lang);
                }}
              >
                {t('me.feedback')}
              </button>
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
        )}
      </Menu>
      <span className="rail-me-label">{t('me.you')}</span>
    </div>
  );
}
