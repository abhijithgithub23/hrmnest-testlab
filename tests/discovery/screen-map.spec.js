// ------------------------------------------------------------------
// SCREEN MAP (discovery run, 1-Dec-2026) — READ ONLY.
// Many Master cases are run by hand only because the exact names of their buttons, icons, fields,
// tabs and pickers are not known, or because their result is in data a page loads (e.g.
// attendance_report) and nobody knows which page loads it. This run signs in with the tester's
// saved Admin login (Test Lab passes it; nobody types a password), opens each screen, and records:
//   • every visible control: role, accessible name, icon (lucide name), placeholder, the card it sits in;
//   • tabs (each one is opened), tables (headers + the icons of the first rows);
//   • the forms behind "Add / Create / New / Assign / Edit" openers — opened and CLOSED WITHOUT SAVING;
//   • the profile menu and its Language sub-menu (no language is chosen);
//   • the /v4/ data each screen loads (method, path, status, field NAMES only — no values).
// It never saves, deletes, approves, generates, allocates, checks in or changes a setting.
// Output: <RUN_DIR>/screen-map.json and screen-map.md. Started from Test Lab (POST /api/run with
// discovery: true); in any other run (no TESTLAB_DISCOVERY) it is skipped.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { test } = require('../../utils/fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount } = require('../../config/environments');

// Screens the by-hand cases need (Admin side). Order: cheap reads first.
const SCREENS = [
  '/app/dashboard',
  '/app/organization/branches', '/app/organization/workinghours', '/app/organization/holidaypolicy',
  '/app/organization/weekendpolicy', '/app/organization/attendancepolicy', '/app/organization/leavepolicy',
  '/app/organization/shiftpolicy', '/app/organization/generalinfo', '/app/organization/rolesandpermissions',
  '/app/shifts/allocation', '/app/shifts/allocation/manual', '/app/shifts/calendar', '/app/shifts/history', '/app/shifts/rotation',
  '/app/attendance/status', '/app/attendance/today', '/app/attendance/checkin',
  '/app/leave/leavestatus', '/app/leave/leavebalance', '/app/leave/applyleave',
  '/app/reports/attendancereport', '/app/reports/leavereport', '/app/reports/employeereport',
  '/app/timesheets/timesheets', '/app/timesheets/projects',
  '/app/employeeprofile/activeemployee',
];
// buttons that open a form or panel (opened, read, closed — never saved)
const OPENER = /^\s*(\+\s*)?(add|create|new)\b/i;
const ASSIGN = /^\s*(\+\s*)?assign\b/i;   // only on Rotation (elsewhere "Assign" may act at once)
// never clicked by this run, whatever screen they are on
const NEVER = /save|update|submit|delete|remove|approve|reject|generate|auto|confirm|check\s*-?\s*(in|out)|clock|punch|apply|sync|upload|import|export|download|send|invite|log\s*out|sign\s*out|cancel leave|claim|publish|deactivat|activat|resend|reset|clear|yes|ok\b/i;

const MAP = { started: new Date().toISOString(), server: process.env.ENV || '', organisation: process.env.TESTLAB_ORGANISATION || '', screens: [], data: {} };
const RUN_DIR = process.env.RUN_DIR || 'reports/discovery';

/** Field names (not values) of a JSON answer: top level, and the first item of each list, two levels deep. */
function shape(v, depth = 0) {
  if (Array.isArray(v)) return v.length ? [shape(v[0], depth)] : [];
  if (v && typeof v === 'object') {
    if (depth > 2) return '{…}';
    return Object.fromEntries(Object.entries(v).slice(0, 60).map(([k, x]) => [k, shape(x, depth + 1)]));
  }
  return v === null ? 'null' : typeof v;
}

/** Every visible control of the page (or of the open dialog), with the names a step can use. */
async function controls(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const txt = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const icon = (el) => { const svg = el.querySelector('svg[class*="lucide"]') || (el.matches('svg[class*="lucide"]') ? el : null); return svg ? [...svg.classList].find((c) => c.startsWith('lucide-') && c !== 'lucide') || 'lucide' : ''; };
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], .MuiDrawer-paper, .MuiDialog-paper')].filter(vis);
    const scope = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    const card = (el) => {
      for (let p = el.parentElement, i = 0; p && i < 8; p = p.parentElement, i++) {
        const h = p.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > div > h2, :scope > div > h3, :scope > div > h4, :scope > div > h5, :scope > div > h6');
        if (h && h !== el && !h.contains(el)) return txt(h).slice(0, 50);
      }
      return '';
    };
    const label = (el) => {
      if (el.labels && el.labels[0]) return txt(el.labels[0]);
      const id = el.getAttribute('aria-labelledby'); if (id) { const l = document.getElementById(id.split(' ')[0]); if (l) return txt(l); }
      const prev = el.closest('div')?.previousElementSibling; return prev && prev.tagName !== 'INPUT' ? txt(prev).slice(0, 50) : '';
    };
    const sel = 'button, a[href], input, textarea, select, [role="button"], [role="combobox"], [role="switch"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="option"], [role="radio"], [contenteditable="true"]';
    const out = [];
    for (const el of scope.querySelectorAll(sel)) {
      if (!vis(el) && !(el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type))) continue;
      if (el.closest('nav, aside') && scope === document.body) continue;   // the sidebar is the same on every screen
      const role = el.getAttribute('role') || ({ A: 'link', BUTTON: 'button', SELECT: 'select', TEXTAREA: 'textbox' }[el.tagName]) || (el.tagName === 'INPUT' ? (['checkbox', 'radio'].includes(el.type) ? el.type : 'textbox') : el.tagName.toLowerCase());
      const o = { role, name: (el.getAttribute('aria-label') || txt(el) || el.getAttribute('title') || '').slice(0, 80) };
      const ic = icon(el); if (ic) o.icon = ic;
      if (el.placeholder) o.placeholder = el.placeholder;
      if (el.type && el.tagName === 'INPUT') o.type = el.type;
      const l = ['textbox', 'combobox', 'select', 'checkbox', 'switch', 'radio'].includes(role) ? label(el) : ''; if (l) o.label = l;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') o.disabled = true;
      if (role === 'switch' || el.type === 'checkbox') o.checked = el.checked ?? el.getAttribute('aria-checked');
      const c = card(el); if (c) o.card = c;
      const row = el.closest('tr, [role="row"]'); if (row) o.row = txt(row).slice(0, 60);
      out.push(o);
    }
    // tables: headers and the icon buttons of the first rows
    const tables = [...scope.querySelectorAll('table, [role="grid"], [role="table"]')].filter(vis).slice(0, 6).map((t) => ({
      card: card(t),
      headers: [...t.querySelectorAll('th, [role="columnheader"]')].map(txt).filter(Boolean).slice(0, 30),
      rows: [...t.querySelectorAll('tbody tr, [role="row"]')].slice(0, 3).map((r) => ({ text: txt(r).slice(0, 100), icons: [...r.querySelectorAll('button, [role="button"], svg[class*="lucide"]')].map(icon).filter(Boolean), checkbox: !!r.querySelector('input[type="checkbox"], [role="checkbox"]') })),
      rowCount: t.querySelectorAll('tbody tr, [role="row"]').length,
    }));
    const headings = [...scope.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(vis).map(txt).filter(Boolean).slice(0, 30);
    return { inDialog: scope !== document.body, dialogTitle: scope !== document.body ? txt(scope.querySelector('h1, h2, h3, h4, h5, h6') || scope).slice(0, 60) : '', headings, controls: out.slice(0, 250), tables };
  });
}

async function settle(page, ms = 1500) {
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

async function dialogOpen(page) {
  return page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, .MuiDrawer-paper:visible, .MuiDialog-paper:visible').count().catch(() => 0);
}

/** Closes an open form WITHOUT saving: Escape, then a Cancel / Close / X button, then reload the screen. */
async function closeForm(page, screenUrl) {
  for (let i = 0; i < 2 && await dialogOpen(page); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(600); }
  if (await dialogOpen(page)) {
    const d = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible, .MuiDrawer-paper:visible, .MuiDialog-paper:visible').last();
    const close = d.getByRole('button', { name: /^\s*(cancel|close|×|x)\s*$/i }).first();
    if (await close.count()) await close.click().catch(() => {});
    else await d.locator('button:has(svg.lucide-x)').first().click().catch(() => {});
    await page.waitForTimeout(800);
  }
  if (await dialogOpen(page) || !page.url().includes(screenUrl)) { await page.goto(screenUrl, { waitUntil: 'domcontentloaded' }); await settle(page); }
}

test.describe('Screen map (discovery, read only)', () => {
  test.skip(!process.env.TESTLAB_DISCOVERY, 'only in a Test Lab discovery run');
  test('DISCOVERY screen map', async ({ page }) => {
    test.setTimeout(90 * 60_000);
    let current = 'sign-in';
    page.on('response', async (r) => {
      const u = r.url(); if (!/\/v\d+\//.test(u) || r.request().resourceType() === 'document') return;
      const p = new URL(u); const key = `${r.request().method()} ${p.pathname.replace(/\/[0-9a-f-]{8,}|\/\d+/gi, '/:id')}`;
      const entry = MAP.data[key] || (MAP.data[key] = { screens: [], status: [], query: [], shape: null });
      if (!entry.screens.includes(current)) entry.screens.push(current);
      if (!entry.status.includes(r.status())) entry.status.push(r.status());
      for (const q of p.searchParams.keys()) if (!entry.query.includes(q)) entry.query.push(q);
      if (!entry.shape && /json/.test(r.headers()['content-type'] || '')) { try { entry.shape = shape(await r.json()); } catch { /* not JSON */ } }
    });

    if (!hasAccount('ADMIN')) throw new Error('No Admin login is saved for this server (My HRMNest logins).');
    const login = new LoginPage(page);
    await login.open();
    await login.login(accounts.admin.username, accounts.admin.password);
    const dash = new DashboardPage(page);
    await dash.waitUntilLoaded();
    MAP.build = await dash.readBuildNumber().catch(() => '');

    for (const url of SCREENS) {
      current = url;
      const screen = { url, notes: [] };
      MAP.screens.push(screen);
      await test.step(`Screen ${url}`, async () => {
        try {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await settle(page, 2500);
          screen.landedOn = new URL(page.url()).pathname;
          screen.main = await controls(page);

          // tabs: open each one (tabs only change the view)
          const tabs = (screen.main.controls || []).filter((c) => c.role === 'tab' && c.name).map((c) => c.name);
          screen.tabs = [];
          for (const name of [...new Set(tabs)].slice(0, 8)) {
            current = `${url} › tab ${name}`;
            const tab = page.getByRole('tab', { name, exact: true }).first();
            if (!(await tab.isVisible().catch(() => false))) continue;
            await tab.click().catch(() => {}); await settle(page);
            screen.tabs.push({ tab: name, ...(await controls(page)) });
            // openers inside this tab
            await openers(page, url, screen, `tab ${name}`, () => page.getByRole('tab', { name, exact: true }).first().click().then(() => settle(page)));
          }
          current = url;
          if (tabs.length) { await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page); }
          await openers(page, url, screen, '', async () => {});

          // the Edit (pencil) form of the first QA row, if the screen has one — opened and closed, never saved
          const qaRow = page.locator('tr, [role="row"]').filter({ hasText: /\bQA\b/ }).first();
          const pencil = qaRow.locator('button:has(svg.lucide-pencil), button:has(svg.lucide-square-pen), button:has(svg.lucide-pen), button:has(svg.lucide-edit), [role="button"]:has(svg.lucide-pencil)').first();
          if (await pencil.isVisible().catch(() => false)) {
            current = `${url} › edit QA row`;
            await pencil.click().catch(() => {}); await settle(page);
            screen.editForm = { row: (await qaRow.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60), landedOn: new URL(page.url()).pathname, ...(await controls(page)) };
            await closeForm(page, url);
          }
        } catch (e) { screen.notes.push(`error: ${String(e.message).split('\n')[0]}`); }
        current = url;
      });
    }

    // profile menu and its Language sub-menu (read only — no language is chosen)
    await test.step('Profile menu and Language', async () => {
      current = 'profile menu';
      const prof = { url: 'profile menu', notes: [] }; MAP.screens.push(prof);
      try {
        await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await settle(page, 2500);
        // the avatar button: the last header button with an image or initials
        const header = page.locator('header').first();
        const candidates = header.locator('button, [role="button"]');
        const n = await candidates.count();
        prof.headerButtons = [];
        for (let i = 0; i < n; i++) prof.headerButtons.push(await candidates.nth(i).evaluate((el) => ({ name: (el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 40), icon: [...(el.querySelector('svg')?.classList || [])].find((c) => c.startsWith('lucide-')) || '', img: !!el.querySelector('img'), html: el.outerHTML.slice(0, 160) })).catch(() => ({})));
        const avatar = header.locator('button:has(img), [role="button"]:has(img), button:has(.MuiAvatar-root), [class*="avatar" i]').last();
        if (await avatar.isVisible().catch(() => false)) {
          await avatar.click(); await page.waitForTimeout(1000);
          prof.menu = await page.locator('[role="menu"]:visible, [role="menuitem"]:visible, [data-radix-popper-content-wrapper]:visible').allInnerTexts().catch(() => []);
          const lang = page.getByText(/^\s*Language\s*$/i).first();
          if (await lang.isVisible().catch(() => false)) {
            await lang.hover(); await page.waitForTimeout(1200);
            prof.languageMenu = await page.locator('[role="menu"]:visible, [data-radix-popper-content-wrapper]:visible').allInnerTexts().catch(() => []);
            prof.languageItems = await page.locator('[role="menuitem"]:visible, [role="menuitemradio"]:visible, [role="option"]:visible').allInnerTexts().catch(() => []);
          } else prof.notes.push('no "Language" item in the profile menu');
          await page.keyboard.press('Escape');
        } else prof.notes.push('avatar button not found in the header');
      } catch (e) { prof.notes.push(`error: ${String(e.message).split('\n')[0]}`); }
    });

    // the attendance data: which screen loaded it
    MAP.finished = new Date().toISOString();
    fs.mkdirSync(RUN_DIR, { recursive: true });
    fs.writeFileSync(path.join(RUN_DIR, 'screen-map.json'), JSON.stringify(MAP, null, 2));
    fs.writeFileSync(path.join(RUN_DIR, 'screen-map.md'), toMarkdown(MAP));
  });
});

/** Opens each "Add / Create / New / Assign" button of the current view, reads its form, and closes it unsaved. */
async function openers(page, url, screen, where, reopenView) {
  const view = where ? screen.tabs[screen.tabs.length - 1] : screen.main;
  const names = [...new Set((view.controls || []).filter((c) => c.role === 'button' && (OPENER.test(c.name) || (url.includes('/shifts/rotation') && ASSIGN.test(c.name)) || (url.includes('/timesheets/projects') && /^\s*(\+\s*)?Project\s*$/i.test(c.name))) && !NEVER.test(c.name) && !c.disabled).map((c) => c.name))].slice(0, 5);
  screen.forms = screen.forms || [];
  for (const name of names) {
    const btn = page.getByRole('button', { name, exact: true }).first();
    if (!(await btn.isVisible().catch(() => false))) continue;
    await btn.click().catch(() => {}); await settle(page);
    screen.forms.push({ opener: name, where, landedOn: new URL(page.url()).pathname, ...(await controls(page)) });
    await closeForm(page, url);
    await reopenView().catch(() => {});
  }
}

function toMarkdown(m) {
  const L = [`# Screen map — ${m.server.toUpperCase()} ${m.organisation ? `· ${m.organisation} ` : ''}· build ${m.build || '?'} · ${m.started.slice(0, 16)}`, '',
    'Read-only discovery run. Names are as the browser exposes them to the steps (accessible name; icon = lucide name).', ''];
  const list = (v) => (v.controls || []).filter((c) => c.role !== 'option').map((c) => `- ${c.role} **${c.name || '(no name)'}**${c.icon ? ` icon \`${c.icon}\`` : ''}${c.label ? ` label "${c.label}"` : ''}${c.placeholder ? ` placeholder "${c.placeholder}"` : ''}${c.card ? ` — in "${c.card}"` : ''}${c.row ? ` — row "${c.row}"` : ''}${c.disabled ? ' (disabled)' : ''}`);
  const tables = (v) => (v.tables || []).map((t) => `- table${t.card ? ` in "${t.card}"` : ''}: ${t.headers.join(' | ')} (${t.rowCount} rows; row icons: ${[...new Set(t.rows.flatMap((r) => r.icons))].join(', ') || 'none'}${t.rows.some((r) => r.checkbox) ? '; row tick boxes' : ''})`);
  for (const s of m.screens) {
    L.push(`## ${s.url}${s.landedOn && s.landedOn !== s.url ? ` → ${s.landedOn}` : ''}`, ...s.notes.map((n) => `> ${n}`));
    if (s.main) L.push(`Headings: ${s.main.headings.join(' · ')}`, ...tables(s.main), ...list(s.main));
    for (const t of s.tabs || []) L.push('', `### Tab "${t.tab}"`, `Headings: ${t.headings.join(' · ')}`, ...tables(t), ...list(t));
    for (const f of s.forms || []) L.push('', `### Form behind "${f.opener}"${f.where ? ` (${f.where})` : ''}${f.dialogTitle ? ` — "${f.dialogTitle}"` : ''}${f.landedOn !== s.url ? ` → ${f.landedOn}` : ''}`, ...tables(f), ...list(f));
    if (s.editForm) L.push('', `### Edit form of row "${s.editForm.row}"${s.editForm.dialogTitle ? ` — "${s.editForm.dialogTitle}"` : ''}`, ...tables(s.editForm), ...list(s.editForm));
    if (s.headerButtons) L.push(`Header buttons: ${JSON.stringify(s.headerButtons.map((b) => b.name || b.icon || (b.img ? 'img' : '?')))}`, `Menu: ${JSON.stringify(s.menu || [])}`, `Language menu: ${JSON.stringify(s.languageMenu || [])}`, `Language items: ${JSON.stringify(s.languageItems || [])}`);
    L.push('');
  }
  L.push('## Data the screens load (/v4/ …, field names only)');
  for (const [k, v] of Object.entries(m.data).sort()) L.push(`- \`${k}\` ${v.status.join('/')} — on ${v.screens.join(', ')}${v.query.length ? ` — query: ${v.query.join(', ')}` : ''}`);
  return L.join('\n');
}
