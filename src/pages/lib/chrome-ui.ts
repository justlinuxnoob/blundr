import { ICON, logoMark } from '../../shared/icons';

type Page = 'review' | 'games' | 'settings';

/** Shared header for the full-page views. */
export function renderTopbar(active: Page): HTMLElement {
  const el = document.createElement('header');
  el.className = 'topbar';
  el.innerHTML = `
    <a class="brand" href="games.html">${logoMark(24)}<span>Afterboard</span></a>
    <nav>
      <a href="games.html" class="${active === 'games' ? 'active' : ''}">${ICON.games}My games</a>
      <a href="options.html" class="${active === 'settings' ? 'active' : ''}">${ICON.settings}Settings</a>
    </nav>
    <div class="spacer"></div>
    <span class="local-badge">Runs locally</span>`;
  document.body.prepend(el);
  return el;
}

export function blockedHtml(): string {
  return `<div class="blocked"><div class="inner">
    <div class="lock"><svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2 1.4"/></svg></div>
    <h1>Finish your game first</h1>
    <p>A game is in progress on Chess.com. Afterboard stays off until it's over, so you always play fair. This page will continue on its own.</p>
  </div></div>`;
}

export function toast(text: string) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), 1800);
}

export function confirmDialog(opts: { title: string; body: string; confirm: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = `<div class="modal card" role="alertdialog" aria-modal="true">
      <h2></h2><p></p>
      <div class="actions"><button class="btn ghost cancel">Cancel</button><button class="btn ${opts.danger ? 'danger solid' : 'primary'} ok"></button></div>
    </div>`;
    back.querySelector('h2')!.textContent = opts.title;
    back.querySelector('p')!.textContent = opts.body;
    back.querySelector('.ok')!.textContent = opts.confirm;
    const done = (v: boolean) => {
      back.remove();
      removeEventListener('keydown', onKey);
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done(false);
    addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => e.target === back && done(false));
    back.querySelector('.cancel')!.addEventListener('click', () => done(false));
    back.querySelector('.ok')!.addEventListener('click', () => done(true));
    document.body.append(back);
    back.querySelector<HTMLButtonElement>('.cancel')!.focus();
  });
}
