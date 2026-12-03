import { Command } from 'cmdk';
import { useEffect, useState } from 'react';
import type { Key } from '../../i18n/index.ts';
import { useChrome, type Page } from '../chrome.ts';
import { StatusGlyph } from '../Glyph.tsx';
import { dayOf, isOpen } from '../home/week.ts';
import { useApp, usePeople, useT, VIEWS, type View } from '../store.ts';
import './palette.css';

/** Opens the palette from anywhere (the header's search, or a key). */
export const PALETTE_EVENT = 'ebru:palette';

export function openPalette() {
  window.dispatchEvent(new Event(PALETTE_EVENT));
}

/** The key that opens the palette, as this computer writes it. */
export const PALETTE_KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';

/**
 * Everything in one place, from the keyboard: the rooms and pages, a task by its words, a person's report, and the
 * few things people do most (a new task, Kalem, an invitation). cmdk keeps the list filtered and keyboard-led.
 */
export function Palette() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { tasks, go, openTask, setKalem, setMember, live, lang, setLang } = useApp();
  const people = usePeople();
  const chrome = useChrome();

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const ask = () => setOpen(true);
    window.addEventListener('keydown', key);
    window.addEventListener(PALETTE_EVENT, ask);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener(PALETTE_EVENT, ask);
    };
  }, []);

  const run = (job: () => void) => {
    setOpen(false);
    job();
  };
  const to = (page: Page) => {
    if (chrome) chrome.open(page);
    else if ((VIEWS as Page[]).includes(page)) go(page as View);
  };
  const name = (id: string) => people.find((p) => p.id === id)?.first ?? '';
  const work = [...tasks].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.due.localeCompare(b.due));

  return (
    <Command.Dialog open={open} onOpenChange={setOpen} label={t('palette.label')} loop className="palette" overlayClassName="palette-veil" contentClassName="palette-box">
      <div className="palette-search">
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m13 13 4 4" />
        </svg>
        <Command.Input placeholder={t('palette.placeholder')} />
        <kbd>Esc</kbd>
      </div>
      <Command.List>
        <Command.Empty>{t('palette.none')}</Command.Empty>
        <Command.Group heading={t('palette.go')}>
          {VIEWS.map((v, i) => (
            <Command.Item key={v} value={`go ${v} ${t(`room.${v}` as Key)}`} onSelect={() => run(() => to(v))}>
              <i className="palette-drop" data-view={v} aria-hidden="true" />
              <span>{t(`room.${v}` as Key)}</span>
              <kbd>{i + 1}</kbd>
            </Command.Item>
          ))}
          {live && chrome && (
            <>
              <Command.Item value={`go skills ${t('skills.title')}`} onSelect={() => run(() => to('skills'))}>
                <i className="palette-drop" aria-hidden="true" />
                <span>{t('skills.title')}</span>
              </Command.Item>
              <Command.Item value={`go team ${t('palette.team')}`} onSelect={() => run(() => to('team'))}>
                <i className="palette-drop" aria-hidden="true" />
                <span>{t('palette.team')}</span>
              </Command.Item>
              <Command.Item value={`go settings ${t('top.settings')}`} onSelect={() => run(() => to('settings'))}>
                <i className="palette-drop" aria-hidden="true" />
                <span>{t('top.settings')}</span>
              </Command.Item>
            </>
          )}
        </Command.Group>
        <Command.Group heading={t('palette.do')}>
          {!live?.archived && (
            <Command.Item
              value={`do new task ${t('palette.newTask')}`}
              onSelect={() =>
                run(() => {
                  useApp.setState({ composing: true });
                  to('board');
                })
              }
            >
              <span className="palette-plus" aria-hidden="true">+</span>
              <span>{t('palette.newTask')}</span>
            </Command.Item>
          )}
          <Command.Item value={`do kalem ${t('palette.kalem')}`} onSelect={() => run(() => setKalem(true))}>
            <span className="palette-plus" aria-hidden="true">✦</span>
            <span>{t('palette.kalem')}</span>
            <kbd>K</kbd>
          </Command.Item>
          {live && chrome && !live.archived && (
            <Command.Item value={`do invite ${t('top.invite')}`} onSelect={() => run(() => chrome.open('team', 'invite'))}>
              <span className="palette-plus" aria-hidden="true">@</span>
              <span>{t('top.invite')}</span>
            </Command.Item>
          )}
          <Command.Item value={`do language ${t('lang.switch')}`} onSelect={() => run(() => setLang(lang === 'ar' ? 'en' : 'ar'))}>
            <span className="palette-plus" aria-hidden="true">A</span>
            <span>{t('lang.switch')}</span>
          </Command.Item>
        </Command.Group>
        {work.length > 0 && (
          <Command.Group heading={t('palette.tasks')}>
            {work.map((task) => (
              <Command.Item
                key={task.id}
                value={`task ${task.id} ${task.title}`}
                keywords={[...task.skills, ...task.assignees.map((a) => name(a.member)), task.epic]}
                onSelect={() => run(() => openTask(task.id))}
              >
                <StatusGlyph task={task} />
                <span dir="auto">{task.title}</span>
                <small>{task.assignees.map((a) => name(a.member)).join(', ') || t('task.nobody')}</small>
                <small>{dayOf(lang, task)}</small>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading={t('palette.people')}>
          {people.map((p) => (
            <Command.Item
              key={p.id}
              value={`person ${p.id} ${p.name}`}
              onSelect={() =>
                run(() => {
                  setMember(p.id);
                  to('report');
                })
              }
            >
              <img className="palette-face" src={p.portrait} alt="" style={{ '--c': p.hex } as React.CSSProperties} />
              <span dir="auto">{t('palette.reportOf', { name: p.first })}</span>
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
