/**
 * Application chrome: sidebar navigation, mobile tab bar, drawer behaviour
 * and the theme switch.
 *
 * Navigation links are real anchors pointing at real hashes, so they are
 * focusable, announced as links, and work with middle-click and "open in new
 * tab" — a set of click-handling buttons would lose all of that.
 */

import { t } from '../i18n.js';
import { NAV_ITEMS } from '../config.js';
import { el, icon, clear } from '../ui.js';
import { buildHash } from '../router.js';
import { initialsFor } from '../profile.js';

const DESKTOP_QUERY = '(min-width: 1025px)';

export function createChrome({ onThemeChange }) {
  const shell = document.getElementById('shell');
  const sidebar = document.getElementById('sidebar');
  const nav = document.getElementById('sidebar-nav');
  const tabbar = document.getElementById('tabbar');
  const scrim = document.getElementById('sidebar-scrim');
  const openButton = document.getElementById('sidebar-open');
  const closeButton = document.getElementById('sidebar-close');
  const titleNode = document.getElementById('topbar-title');
  const searchNode = document.getElementById('global-search');
  const profileAvatar = document.querySelector('.profile__avatar');
  const profileName = document.querySelector('.profile__name');

  const groups = nav.querySelectorAll('.nav-group');
  const menuGroup = groups[0];
  const toolsGroup = groups[1];

  /* ---------- Build navigation ---------- */

  const links = new Map();

  for (const item of NAV_ITEMS) {
    const link = el('a', {
      className: 'nav-link',
      href: buildHash(item.route),
      attrs: { 'data-route': item.route }
    }, [
      icon(item.icon, { size: 18 }),
      el('span', { text: t(item.label) })
    ]);

    links.set(item.route, link);
    (item.group === 'tools' ? toolsGroup : menuGroup).appendChild(el('li', {}, [link]));
  }

  /* ---------- Mobile tab bar ---------- */

  const tabs = new Map();

  clear(tabbar);
  for (const item of NAV_ITEMS.filter((entry) => entry.tab)) {
    const tab = el('a', {
      className: 'tab',
      href: buildHash(item.route),
      attrs: { 'data-route': item.route }
    }, [
      icon(item.icon, { size: 20 }),
      el('span', { text: t(item.short) })
    ]);
    tabs.set(item.route, tab);
    tabbar.appendChild(tab);
  }

  /* ---------- Drawer ---------- */

  let drawerOpen = false;
  let lastFocused = null;

  function setDrawer(open) {
    drawerOpen = open;
    shell.dataset.drawer = open ? 'open' : 'closed';
    scrim.hidden = !open;
    openButton.setAttribute('aria-expanded', String(open));

    if (open) {
      lastFocused = document.activeElement;
      // The drawer is modal on small screens, so focus moves into it.
      const first = sidebar.querySelector('.nav-link');
      if (first) first.focus();
    } else if (lastFocused instanceof HTMLElement && document.contains(lastFocused)) {
      lastFocused.focus();
      lastFocused = null;
    }
  }

  openButton.addEventListener('click', () => setDrawer(true));
  closeButton.addEventListener('click', () => setDrawer(false));
  scrim.addEventListener('click', () => setDrawer(false));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drawerOpen) {
      event.preventDefault();
      setDrawer(false);
    }
  });

  // Following a link inside the drawer should close it.
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('.nav-link') && !window.matchMedia(DESKTOP_QUERY).matches) {
      setDrawer(false);
    }
  });

  // Returning to desktop width must not leave the drawer state stuck.
  window.matchMedia(DESKTOP_QUERY).addEventListener('change', (event) => {
    if (event.matches && drawerOpen) setDrawer(false);
  });

  /* ---------- Theme switch ---------- */

  const themeButtons = [...document.querySelectorAll('button[data-theme-mode]')];
  for (const themeButton of themeButtons) {
    themeButton.addEventListener('click', () => onThemeChange(themeButton.dataset.themeMode));
  }

  function setThemeMode(mode) {
    for (const themeButton of themeButtons) {
      themeButton.setAttribute('aria-pressed', String(themeButton.dataset.themeMode === mode));
    }
  }

  /* ---------- Active route ---------- */

  function setActiveRoute(route) {
    for (const [linkRoute, link] of links) {
      if (linkRoute === route) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    for (const [tabRoute, tab] of tabs) {
      if (tabRoute === route) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }

    const item = NAV_ITEMS.find((entry) => entry.route === route);
    titleNode.textContent = item ? t(item.label) : 'Finora';
    document.title = item && item.route !== '/' ? `${t(item.label)} · Finora` : 'Finora';
  }

  /* ---------- Profile ---------- */

  /**
   * Updates the sidebar's avatar initials and name from the local display
   * name. No account UI, no subscription tier — just the name and a neutral
   * note that data stays local.
   */
  function setProfile(displayName) {
    const clean = typeof displayName === 'string' ? displayName : '';
    profileName.textContent = clean || 'You';
    const initials = initialsFor(clean);
    profileAvatar.textContent = initials || '·';
  }

  function setLanguage(){
    for(const item of NAV_ITEMS){const link=links.get(item.route),tab=tabs.get(item.route);if(link)link.querySelector('span').textContent=t(item.label);if(tab)tab.querySelector('span').textContent=t(item.short);}
    for(const [selector,key] of [['#nav-group-menu','Menu'],['#nav-group-tools','Tools'],['.profile__note','Local data only'],['#topbar-add span','Add transaction']]){const node=document.querySelector(selector);if(node)node.textContent=t(key);}
    for(const node of themeButtons)node.textContent=t({system:'System',light:'Light',dark:'Dark'}[node.dataset.themeMode]);
    if(searchNode)searchNode.placeholder=t('Search transactions');
    openButton.setAttribute('aria-label',t('Open navigation'));closeButton.setAttribute('aria-label',t('Close navigation'));
  }
  return { setActiveRoute, setThemeMode, setProfile, setLanguage, closeDrawer: () => setDrawer(false) };
}
