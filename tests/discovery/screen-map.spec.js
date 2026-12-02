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
const { pause, appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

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
const OPENER = /^\s*(\+\s*)?(add|create|new)\b|^\s*\+\s*\w+/i;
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
    // clickable icons that are not buttons (e.g. calendar week arrows): the icon, and the text next to it (2-Dec-2026)
    const iconsSeen = new Set(out.filter((o) => o.icon).map((o) => o.icon + '|' + (o.card || '')));
    for (const svg of scope.querySelectorAll('svg[class*="lucide"]')) {
      if (!vis(svg) || svg.closest(sel) || (svg.closest('nav, aside') && scope === document.body)) continue;
      const host = svg.parentElement; if (!host) continue;
      if (getComputedStyle(svg).cursor !== 'pointer' && getComputedStyle(host).cursor !== 'pointer') continue;
      const name = icon(svg); const c = card(svg); const key = name + '|' + c; if (iconsSeen.has(key)) continue; iconsSeen.add(key);
      out.push({ role: 'clickable icon', name: '', icon: name, near: txt(host.parentElement || host).slice(0, 50), ...(c ? { card: c } : {}) });
    }
    // short status words on chips / badges / legends (e.g. "Off Duty", "Logged in") — labels only, no long text
    const chips = [...new Set([...scope.querySelectorAll('[class*="badge" i], [class*="chip" i], [class*="legend" i], [class*="status" i], [class*="tag" i]')]
      .filter(vis).map(txt).filter((t) => t && t.length <= 30 && !/@|\d{5,}/.test(t)))].slice(0, 40);
    // tables: headers and the icon buttons of the first rows
    const tables = [...scope.querySelectorAll('table, [role="grid"], [role="table"]')].filter(vis).slice(0, 6).map((t) => ({
      card: card(t),
      headers: [...t.querySelectorAll('th, [role="columnheader"]')].map(txt).filter(Boolean).slice(0, 30),
      rows: [...t.querySelectorAll('tbody tr, [role="row"]')].slice(0, 3).map((r) => ({ text: txt(r).slice(0, 100), icons: [...r.querySelectorAll('button, [role="button"], svg[class*="lucide"]')].map(icon).filter(Boolean), checkbox: !!r.querySelector('input[type="checkbox"], [role="checkbox"]') })),
      rowCount: t.querySelectorAll('tbody tr, [role="row"]').length,
    }));
    const headings = [...scope.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(vis).map(txt).filter(Boolean).slice(0, 30);
    return { chips, inDialog: scope !== document.body, dialogTitle: scope !== document.body ? txt(scope.querySelector('h1, h2, h3, h4, h5, h6') || scope).slice(0, 60) : '', headings, controls: out.slice(0, 250), tables };
  });
}

async function settle(page, ms = 1500) {
  await appReady(page, { idle: 30_000, extra: ms });   // was networkidle (30 s) + ms (speed plan, 2-Dec-2026)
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

    const ONLY = String(process.env.TESTLAB_DISCOVERY_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
    // every page of the sidebar too (2-Dec-2026: Leave Calendar, Workforce Availability …), except Time Machine and edit pages
    const sidebar = await page.locator('nav a[href^="/app"], aside a[href^="/app"]').evaluateAll((as) => as.map((a) => a.getAttribute('href'))).catch(() => []);
    const extra = [...new Set(sidebar.map((h) => h.split('?')[0]))].filter((h) => !SCREENS.includes(h) && !/time-?machine|edit|complete|logout|signout/i.test(h));
    MAP.sidebarExtra = extra;
    for (const url of [...SCREENS, ...extra].filter((u) => !ONLY.length || ONLY.some((o) => u.includes(o)))) {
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

          // views that only change what is shown (2-Dec-2026): opened one by one, read, then the screen is reloaded
          const VIEW = /^\s*(switch to (user|admin|employee) view|daily|weekly|monthly|summary|day|week|month|list|calendar|grid)\s*$/i;
          screen.views = [];
          for (const name of [...new Set((screen.main.controls || []).filter((c) => c.role === 'button' && VIEW.test(c.name) && !c.disabled).map((c) => c.name))].slice(0, 6)) {
            current = `${url} › view ${name}`;
            const b = page.getByRole('button', { name, exact: true }).first();
            if (!(await b.isVisible().catch(() => false))) continue;
            await b.click().catch(() => {}); await settle(page);
            screen.views.push({ view: `view "${name}"`, ...(await controls(page)) });
            await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page);
          }
          // the first date picker: its calendar's controls (opened and closed, nothing chosen)
          const picker = page.getByRole('button', { name: /^\s*(Pick a Date|\d{2}\/\d{2}\/\d{4}|.*\d{4})\s*$/i }).filter({ has: page.locator('svg.lucide-calendar') }).first();
          if (await picker.isEnabled().catch(() => false) && await picker.isVisible().catch(() => false)) {
            current = `${url} › date picker`;
            await picker.click().catch(() => {}); await pause(page, 1000);
            const pop = page.locator('[data-radix-popper-content-wrapper], [role="dialog"]').filter({ visible: true }).last();
            screen.datePicker = await pop.evaluate((p) => ({ text: (p.innerText || '').replace(/\s+/g, ' ').slice(0, 160), buttons: [...p.querySelectorAll('button, [role="button"]')].slice(0, 12).map((b) => ({ name: (b.getAttribute('aria-label') || b.innerText || '').trim().slice(0, 30), icon: [...(b.querySelector('svg')?.classList || [])].find((c) => c.startsWith('lucide-')) || '' })), selects: [...p.querySelectorAll('select, [role="combobox"]')].length })).catch(() => null);
            await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(500);
          }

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

    // Leave Builder in depth (2-Dec-2026, for creating QA leave types): every list's options, every tab of the
    // Advanced builder, the fields shown for Unit = Hours. Lists are closed again, the builder is closed with ✕.
    const ONLY2 = String(process.env.TESTLAB_DISCOVERY_ONLY || '');
    if (!ONLY2 || ONLY2.includes('leavepolicy')) await test.step('Leave Builder (Basic and Advanced) in depth', async () => {
      current = 'leave builder';
      const lb = { url: 'leave builder', notes: [], views: [] }; MAP.screens.push(lb);
      try {
        await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' }); await settle(page, 2500);
        await page.getByRole('button', { name: /^\s*Leave Builder\s*$/i }).first().click(); await settle(page, 2000);
        lb.views.push({ view: 'Basic builder', ...(await controls(page)), options: await listOptions(page) });
        const adv = page.locator('[role="dialog"]').last().getByText(/Advanced Leave Builder/i).first();
        if (await adv.count()) {
          await adv.click(); await settle(page, 2000);
          for (const tab of ['Basic Information', 'Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions']) {
            const t = page.locator('[role="dialog"]').last().getByText(tab, { exact: true }).first();
            if (!(await t.count())) { lb.notes.push(`tab "${tab}" not found`); continue; }
            await t.click(); await settle(page, 1200);
            lb.views.push({ view: `Advanced › ${tab}`, ...(await controls(page)), options: await listOptions(page) });
            if (tab === 'Basic Information') {
              // the fields shown for Unit = Hours (a radio in the open form; nothing is saved)
              const hours = page.locator('[role="dialog"]').last().getByText(/^\s*Hours\s*$/).first();
              if (await hours.count()) {
                await hours.click(); await settle(page, 1000);
                lb.views.push({ view: 'Advanced › Basic Information (Unit = Hours)', ...(await controls(page)), options: await listOptions(page) });
                for (const opt of ['Fixed hours', 'Weeks x weekly contract hours']) {
                  const o = page.locator('[role="dialog"]').last().getByText(opt, { exact: true }).first();
                  if (await o.count()) {
                    await o.click(); await settle(page, 800);
                    const e = page.locator('[role="dialog"]').last().getByText('Entitlement', { exact: true }).first();
                    if (await e.count()) { await e.click(); await settle(page, 1000); lb.views.push({ view: `Advanced › Entitlement (Hours, ${opt})`, ...(await controls(page)), options: await listOptions(page) }); }
                    await page.locator('[role="dialog"]').last().getByText('Basic Information', { exact: true }).first().click().catch(() => {}); await settle(page, 800);
                  }
                }
              }
            }
          }
        } else lb.notes.push('no "Advanced Leave Builder" link');
      } catch (e) { lb.notes.push(`error: ${String(e.message).split('\n')[0]}`); }
      // close without saving: the ✕ (Close) of the builder, then make sure no dialog is left
      for (let i = 0; i < 3 && await dialogOpen(page); i++) {
        await page.locator('[role="dialog"]').last().getByRole('button', { name: /^\s*Close\s*$/i }).first().click().catch(() => {});
        await page.waitForTimeout(800);
      }
      current = 'leave builder (closed)';
    });

    // the configuration of existing QA leave types, tab by tab (values only): opened with the row's 1st icon and closed
    // with Close — never saved. TESTLAB_DISCOVERY_POLICIES: comma-separated names (default: the catalog's QA types).
    if (!ONLY2 || ONLY2.includes('leavepolicy')) await test.step('Existing QA leave types (values)', async () => {
      const builder = () => page.locator('[role="dialog"]').filter({ hasText: /Add Leave Policy|Edit Leave Policy/ }).first();
      const names = String(process.env.TESTLAB_DISCOVERY_POLICIES || 'QA Reg Adv Days,QA IST Hours,QA IST Hours Past,QA Hours Weeks,QA IST Days 5,QA Days 5')
        .split(',').map((x) => x.trim()).filter(Boolean);
      const lp = { url: 'leave types (values)', notes: [], views: [] }; MAP.screens.push(lp);
      for (const name of names) {
        try {
          await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' }); await settle(page, 2000);
          const box = page.getByPlaceholder(/Search/i).first(); await box.fill(name); await box.press('Enter'); await settle(page, 2000);
          const row = page.locator('tbody tr').filter({ has: page.locator('td').first().getByText(name, { exact: true }) }).first();
          if (!(await row.count())) { lp.notes.push(`${name}: not in this organisation`); continue; }
          await row.locator('td:last-child [class*="cursor-pointer"], td:last-child button').first().click(); await settle(page, 2500);
          const values = {};
          for (const tab of ['Basic Information', 'Entitlement', 'Applicable to', 'Restrictions']) {
            const t = builder().getByText(tab, { exact: true }).first();
            if (await t.count()) { await t.click().catch(() => {}); await settle(page, 1000); }
            values[tab] = await builder().evaluate((d) => {
              const vis = (el) => el.getBoundingClientRect().width > 0;
              const lab = (el) => {
                const l = el.labels && el.labels[0]; if (l) return l.innerText.trim();
                const p = el.closest('div')?.parentElement?.querySelector('label');
                return p ? p.innerText.trim() : (el.getAttribute('placeholder') || el.getAttribute('aria-label') || '');
              };
              const out = [];
              d.querySelectorAll('input, textarea, [role="combobox"], button[role="checkbox"], button[role="radio"], [role="switch"]').forEach((el) => {
                if (!vis(el) && !(el.tagName === 'INPUT' && ['checkbox', 'radio'].includes(el.type))) return;
                const kind = el.getAttribute('role') || el.type || el.tagName.toLowerCase();
                let v;
                if (kind === 'combobox') v = el.innerText.replace(/\s+/g, ' ').trim();
                else if (['checkbox', 'radio', 'switch'].includes(kind)) v = (el.getAttribute('aria-checked') === 'true' || el.getAttribute('data-state') === 'checked' || el.checked) ? 'ON' : 'off';
                else v = el.value;
                out.push(`${lab(el) || kind}: ${v}`);
              });
              d.querySelectorAll('button').forEach((b) => { if (vis(b) && /\d{2}\/\d{2}\/\d{4}/.test(b.innerText)) out.push(`date: ${b.innerText.trim()}`); });
              return out;
            }).catch((e) => [`error ${e.message}`]);
          }
          lp.views.push({ view: `${name} (existing, values)`, controls: [], tables: [], headings: [], options: values });
          for (let i = 0; i < 3 && await dialogOpen(page); i++) {
            await builder().getByRole('button', { name: /^\s*Close\s*$/i }).first().click().catch(() => {});
            await page.waitForTimeout(800);
          }
        } catch (e) { lp.notes.push(`${name}: ${String(e.message).split('\n')[0]}`); }
      }
    });

    // EXPLORE (2-Dec-2026, the controls 35 by-hand cases still need: calendar week arrows, timesheet hour boxes, report
    // views, project members, policy rows, role permissions): on these screens every SAFE control is clicked one at a
    // time — buttons, tabs, lists, arrow / calendar icons — and what appears is recorded; forms are closed unsaved and
    // the screen is reloaded before the next click. Never: save / delete / approve / generate / … (NEVER), row icons.
    const EXPLORE = ['/app/shifts/calendar', '/app/shifts/history', '/app/shifts/allocation', '/app/timesheets/timesheets', '/app/timesheets/projects',
      '/app/reports/attendancereport', '/app/reports/leavereport', '/app/organization/attendancepolicy', '/app/organization/rolesandpermissions',
      '/app/organization/weekendpolicy', ...(MAP.sidebarExtra || []).filter((u) => /calendar|availability/i.test(u))];
    const ARROW = /chevron|arrow|calendar|caret/;
    if (!ONLY2 || ONLY2.includes('explore')) for (const url of EXPLORE) {
      await test.step(`Explore ${url}`, async () => {
        const ex = { url: `${url} (explored)`, notes: [], views: [] }; MAP.screens.push(ex);
        try {
          current = `explore ${url}`;
          await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, 2500);
          const base = await controls(page);
          const targets = [];
          for (const c of base.controls || []) {
            if (c.disabled) continue;
            if (['button', 'tab', 'combobox'].includes(c.role) && c.name && !NEVER.test(c.name) && !/collapse sidebar|dashboard/i.test(c.name)) targets.push({ kind: c.role, name: c.name });
            else if ((c.role === 'clickable icon' || (c.role === 'button' && !c.name)) && ARROW.test(c.icon || '')) targets.push({ kind: 'icon', name: c.icon, near: c.near || '' });
          }
          for (const t of targets.slice(0, 18)) {
            await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, 2000);
            let el;
            if (t.kind === 'icon') el = page.locator(`svg.${t.name}`).filter({ visible: true }).first();
            else el = page.getByRole(t.kind, { name: t.name, exact: true }).first();
            if (!(await el.isVisible().catch(() => false))) { ex.notes.push(`${t.kind} "${t.name}" not visible on reload`); continue; }
            current = `explore ${url} › ${t.kind} ${t.name}`;
            await el.click().catch((e) => ex.notes.push(`click ${t.name}: ${String(e.message).split('\n')[0]}`));
            await settle(page, 1500);
            const opts = t.kind === 'combobox' ? await page.locator('[role="option"], [cmdk-item]').filter({ visible: true }).allInnerTexts().catch(() => []) : [];
            ex.views.push({ view: `after ${t.kind} "${t.name}"${t.near ? ` (near "${t.near}")` : ''} → ${new URL(page.url()).pathname}`, ...(await controls(page)),
              options: opts.length ? { list: opts.map((o) => o.replace(/\s+/g, ' ').trim()).slice(0, 40) } : {} });
            await page.keyboard.press('Escape').catch(() => {});
            await closeForm(page, url);
          }
        } catch (e) { ex.notes.push(`error: ${String(e.message).split('\n')[0]}`); }
      });
    }

    // DEEP (2-Dec-2026, the 13 Master cases still by hand for "control not on the map"): records every CLICKABLE
    // element (cursor: pointer — also divs, images and non-lucide icons the control list misses) on the screens those
    // cases need, and opens only what is safe: "+N more", week arrows, a row's Edit / view / menu icon, the allocation
    // Edit form and its Add Staff panel, the project Members tab. Never: save / delete / switches / NEVER words.
    const TOK = ONLY2.split(',').map((x) => x.trim());
    if (TOK.includes('deep')) await deepPass(page, (c) => { current = c; });
    if (TOK.includes('deep2')) await deepPass2(page, (c) => { current = c; });
    if (TOK.includes('deep3')) await deepPass3(page, (c) => { current = c; });
    if (TOK.includes('dom')) await domPass(page, (c) => { current = c; });
    if (TOK.includes('dom2')) await domPass2(page, (c) => { current = c; });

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
          await avatar.click(); await pause(page, 1000);
          prof.menu = await page.locator('[role="menu"]:visible, [role="menuitem"]:visible, [data-radix-popper-content-wrapper]:visible').allInnerTexts().catch(() => []);
          const lang = page.getByText(/^\s*Language\s*$/i).first();
          if (await lang.isVisible().catch(() => false)) {
            await lang.hover(); await pause(page, 1200);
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

/** Options of every list (combobox / select) in the open dialog: opened, read, closed again by a second click. */
async function listOptions(page) {
  const dlg = page.locator('[role="dialog"]').last();
  const out = {};
  const selects = dlg.locator('select');
  for (let i = 0; i < Math.min(await selects.count(), 20); i++) {
    const sel = selects.nth(i);
    out[`select #${i + 1}`] = await sel.evaluate((e) => [...e.options].map((o) => o.text.trim()).slice(0, 40)).catch(() => []);
  }
  const combos = dlg.locator('[role="combobox"]');
  for (let i = 0; i < Math.min(await combos.count(), 25); i++) {
    const c = combos.nth(i);
    if (!(await c.isVisible().catch(() => false)) || await c.isDisabled().catch(() => true)) continue;
    const label = await c.evaluate((el) => { const lab = el.closest('div')?.parentElement?.querySelector('label'); return (lab ? lab.innerText : (el.getAttribute('aria-label') || el.innerText || '')).replace(/\s+/g, ' ').trim(); }).catch(() => '');
    await c.click().catch(() => {}); await page.waitForTimeout(700);
    const opts = await page.locator('[role="option"], [cmdk-item]').filter({ visible: true }).allInnerTexts().catch(() => []);
    out[`combobox #${i + 1} "${label.slice(0, 40)}"`] = opts.map((o) => o.replace(/\s+/g, ' ').trim()).slice(0, 40);
    await c.click({ force: true }).catch(() => {}); await page.waitForTimeout(400);      // close it again (no Escape: that closes the builder)
    if (await page.locator('[role="option"], [cmdk-item]').filter({ visible: true }).count()) await dlg.getByText(label.split(' ')[0] || 'Leave', { exact: false }).first().click({ force: true }).catch(() => {});
  }
  return out;
}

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

/** Every clickable element of the open dialog (or of the page outside the sidebar): what a step can name it by. */
async function leaves(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const mask = (t) => String(t || '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').replace(/\s+/g, ' ').trim();
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper], .MuiDrawer-paper, .MuiDialog-paper')].filter(vis);
    const scope = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    const pointer = (el) => el && el.nodeType === 1 && getComputedStyle(el).cursor === 'pointer';
    const out = [];
    for (const el of scope.querySelectorAll('*')) {
      if (out.length >= 150) break;
      if (!vis(el) || !pointer(el) || pointer(el.parentElement)) continue;          // the outermost clickable only
      if (scope === document.body && (el.closest('nav, aside, header') || el.getBoundingClientRect().top < 64)) continue;   // sidebar and top bar
      const svg = el.matches('svg') ? el : el.querySelector('svg');
      const img = el.matches('img') ? el : el.querySelector('img');
      const o = { tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', text: mask(el.innerText || '').slice(0, 50) };
      for (const a of ['aria-label', 'title', 'data-testid', 'aria-checked', 'data-state', 'type']) { const v = el.getAttribute(a); if (v) o[a] = v.slice(0, 40); }
      if (svg) o.svg = [...svg.classList].filter((c) => c !== 'lucide').join(' ').slice(0, 60) || svg.getAttribute('data-testid') || `svg(${(svg.querySelector('path')?.getAttribute('d') || '').slice(0, 24)})`;
      if (svg && svg.getAttribute('data-testid')) o.svgTestId = svg.getAttribute('data-testid');
      if (img) o.img = (img.getAttribute('alt') || '') + ' ' + String(img.getAttribute('src') || '').split('/').pop().split('?')[0].slice(0, 40);
      o.cls = String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).slice(0, 80);
      const row = el.closest('tr, [role="row"]');
      if (row) { o.row = mask(row.innerText).slice(0, 60); o.inRow = [...row.querySelectorAll('*')].filter((x) => vis(x) && pointer(x) && !pointer(x.parentElement)).indexOf(el) + 1; }
      else { const p = el.parentElement?.parentElement; o.near = mask(p ? p.innerText : '').slice(0, 50); }
      out.push(o);
    }
    const text = mask((scope === document.body ? (document.querySelector(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))') || document.body) : scope).innerText).slice(0, 900);
    const checks = [...scope.querySelectorAll('input[type="checkbox"], [role="checkbox"], [role="switch"], button[role="switch"]')].filter((c) => vis(c) || c.tagName === 'INPUT').slice(0, 40)
      .map((c) => { let p = c.parentElement; for (let i = 0; i < 4 && p && !mask(p.innerText); i++) p = p.parentElement; return { role: c.getAttribute('role') || c.type, state: c.getAttribute('aria-checked') || c.getAttribute('data-state') || String(!!c.checked), context: mask(p ? p.innerText : '').slice(0, 70) }; });
    return { leaves: out, text, checks };
  });
}

/** The deep pass (see the call): every step reads; it opens only what is safe and closes it unsaved. */
async function deepPass(page, setCurrent) {
  const UNSAFE = /trash|delete|bin|remove|switch|toggle|power|ban|archive|x-circle|circle-x|check\b|save|send|upload|download|copy|plus/i;
  const SAFE_ICON = /pencil|edit|pen\b|square-pen|eye|view|ellipsis|more|dots|kebab|chevron|arrow|caret|calendar/i;
  const leafSafe = (l) => !UNSAFE.test(`${l.svg || ''} ${l.svgTestId || ''} ${l['aria-label'] || ''} ${l.title || ''} ${l.cls || ''}`) && !NEVER.test(l.text || '') && !['switch', 'checkbox'].includes(l.role) && !l['aria-checked'];
  const deep = { url: 'deep pass (13 by-hand cases)', notes: [], views: [] }; MAP.screens.push(deep);
  const record = async (name) => { deep.views.push({ view: name, landedOn: new URL(page.url()).pathname, ...(await controls(page)), ...(await leaves(page)) }); };
  const go = async (url, ms = 4000) => { await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, ms); };
  const clickLeaf = async (l) => {
    // the n-th outermost clickable whose text / icon / class matches (the page was reloaded, so look it up again)
    const handle = await page.evaluateHandle((t) => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const pointer = (el) => el && el.nodeType === 1 && getComputedStyle(el).cursor === 'pointer';
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]')].filter(vis);
      const scope = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
      return [...scope.querySelectorAll('*')].find((el) => vis(el) && pointer(el) && !pointer(el.parentElement) && !(scope === document.body && el.closest('nav, aside'))
        && (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50) === t.text && String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).slice(0, 80) === t.cls
        && (!t.row || (el.closest('tr, [role="row"]')?.innerText || '').replace(/\s+/g, ' ').includes(t.row.slice(0, 20)))) || null;
    }, { text: (l.text || '').replace(/<e-mail>/g, ''), cls: l.cls, row: l.row || '' });
    const el = handle.asElement(); if (!el) return false;
    await el.click().catch(() => {}); await settle(page, 1500); return true;
  };
  const closeAll = async (url) => { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(500); await closeForm(page, url); };
  const step = async (name, fn) => test.step(`Deep: ${name}`, async () => { setCurrent(`deep ${name}`); try { await fn(); } catch (e) { deep.notes.push(`${name}: ${String(e.message).split('\n')[0]}`); } });
  const iconOnly = (l) => !l.text && (l.svg || l.img) && !/info/i.test(l.svg || '');

  // 1. Admin Shift Calendar (TC-LAP-012, TC-SHA-067): the week grid, its arrows, a "+N more" entry
  await step('Shift Calendar (Admin view)', async () => {
    const url = '/app/shifts/calendar'; await go(url, 6000);
    await record('Shift Calendar — Admin view (as it opens)');
    const first = deep.views[deep.views.length - 1];
    const more = first.leaves.find((l) => /^\+\s*\d+\s*more$/i.test(l.text));
    if (more) { await clickLeaf(more); await record(`Shift Calendar — after "${more.text}"`); await closeAll(url); } else deep.notes.push('Shift Calendar: no "+N more" entry this week');
    for (const l of first.leaves.filter((x) => iconOnly(x) && leafSafe(x)).slice(0, 4)) {
      await go(url, 4000); if (!(await clickLeaf(l))) continue;
      await record(`Shift Calendar — after icon ${l.svg || l.img} (near "${l.near || ''}")`);
    }
  });
  // 2. Shift History (TC-SHA-071): week label and previous / next week arrows
  await step('Shift History', async () => {
    const url = '/app/shifts/history'; await go(url, 5000);
    await record('Shift History (as it opens)');
    const first = deep.views[deep.views.length - 1];
    for (const l of first.leaves.filter((x) => (iconOnly(x) || /^\s*[<>‹›]\s*$/.test(x.text)) && leafSafe(x)).slice(0, 4)) {
      await go(url, 3000); if (!(await clickLeaf(l))) continue;
      await record(`Shift History — after ${l.svg || l.text} (near "${l.near || ''}")`);
    }
  });
  // 3. Allocation › a row › Edit › Add Staff (TC-LAP-018, TC-SHA-051, TC-SHR-049) — closed unsaved
  await step('Allocation row, Edit and Add Staff', async () => {
    const url = '/app/shifts/allocation'; await go(url, 4000);
    await record('Allocation list');
    const rows = page.locator('tbody tr');
    const row = (await rows.filter({ hasText: /\bQA\b/ }).count()) ? rows.filter({ hasText: /\bQA\b/ }).first() : rows.first();
    if (!(await row.count())) { deep.notes.push('Allocation: no rows'); return; }
    await row.locator('td').first().click().catch(() => {}); await settle(page, 2500);
    await record('Allocation — after clicking a row');
    const edit = page.getByRole('button', { name: /^\s*Edit\s*$/i }).first();
    const editLeaf = (deep.views[deep.views.length - 1].leaves || []).find((l) => /^edit$/i.test(l.text) || /pencil|edit|square-pen/i.test(`${l.svg} ${l.svgTestId || ''}`));
    if (await edit.isVisible().catch(() => false)) await edit.click(); else if (editLeaf) await clickLeaf(editLeaf); else { deep.notes.push('Allocation: no Edit after opening a row'); return; }
    await settle(page, 2000); await record('Allocation — Edit');
    const add = page.getByRole('button', { name: /^\s*\+?\s*Add Staff\s*$/i }).first();
    const addLeaf = (deep.views[deep.views.length - 1].leaves || []).find((l) => /add staff/i.test(l.text));
    if (await add.isVisible().catch(() => false)) await add.click(); else if (addLeaf) await clickLeaf(addLeaf); else { deep.notes.push('Allocation Edit: no "Add Staff"'); await closeAll(url); return; }
    await settle(page, 2000); await record('Allocation — Edit › Add Staff');
    await closeAll(url);
  });
  // 4. Attendance Policy row icons (TC-RAP-007 delete, TC-RAP-031 disable) — recorded, only Edit / view / menu opened
  await step('Attendance Policy rows', async () => {
    const url = '/app/organization/attendancepolicy'; await go(url, 4000);
    await record('Attendance Policy list');
    const rowLeaves = deep.views[deep.views.length - 1].leaves.filter((l) => l.row && /\bQA\b/.test(l.row));
    for (const l of rowLeaves.filter((x) => x.text !== 'View Branches' && SAFE_ICON.test(`${x.svg} ${x.svgTestId || ''} ${x['aria-label'] || ''}`) && leafSafe(x)).slice(0, 3)) {
      await go(url, 3000); if (!(await clickLeaf(l))) continue;
      await record(`Attendance Policy — after row icon #${l.inRow} ${l.svg || ''}`); await closeAll(url);
    }
  });
  // 5. Shift (Organization › Shifts) row 1st icon → Edit Shift and its Enable switch (TC-SHA-036) — closed unsaved
  await step('Edit Shift form', async () => {
    const url = '/app/organization/shiftpolicy'; await go(url, 4000);
    await record('Shift list');
    const rowLeaves = deep.views[deep.views.length - 1].leaves.filter((l) => l.row && /\bQA\b/.test(l.row));
    const edit = rowLeaves.find((x) => /pencil|edit|square-pen|pen\b/i.test(`${x.svg} ${x.svgTestId || ''} ${x['aria-label'] || ''}`)) || rowLeaves.find((x) => x.inRow === 1 && leafSafe(x) && iconOnly(x));
    if (!edit) { deep.notes.push(`Shift list: no edit icon in a QA row (row clickables: ${rowLeaves.slice(0, 6).map((x) => `#${x.inRow} ${x.svg || x.text}`).join(', ')})`); return; }
    await clickLeaf(edit); await record('Edit Shift form'); await closeAll(url);
  });
  // 6. Roles › Add Role: the names of the permission tick boxes (TC-PRM-024) — closed unsaved
  await step('Add Role tick boxes', async () => {
    const url = '/app/organization/rolesandpermissions'; await go(url, 3000);
    const b = page.getByRole('button', { name: /^\s*Add Role\s*$/i }).first();
    if (!(await b.isVisible().catch(() => false))) { deep.notes.push('Roles: no Add Role'); return; }
    await b.click(); await settle(page, 1500); await record('Add Role form'); await closeAll(url);
  });
  // 7. Leave Report › Workforce Availability (TC-RRP-022): its filters and counts
  await step('Workforce Availability', async () => {
    for (const url of ['/app/reports/leavereport', ...(MAP.sidebarExtra || []).filter((u) => /availability|workforce/i.test(u))]) {
      await go(url, 4000); await record(`${url} (as it opens)`);
      const wf = deep.views[deep.views.length - 1].leaves.find((l) => /workforce|availability/i.test(l.text) && leafSafe(l));
      if (wf) { await clickLeaf(wf); await record(`${url} — after "${wf.text}"`); }
    }
  });
  // 8. Timesheets › Projects › a project › Members (TC-TSR-029) — add-member form opened and closed unsaved
  await step('Project members', async () => {
    const url = '/app/timesheets/projects'; await go(url, 3000);
    const proj = page.locator('tbody tr').first().getByRole('button').first();
    if (!(await proj.isVisible().catch(() => false))) { deep.notes.push('Projects: no project row'); return; }
    await proj.click(); await settle(page, 2500); const purl = new URL(page.url()).pathname;
    await record('Project page');
    const mem = deep.views[deep.views.length - 1].leaves.find((l) => /member/i.test(l.text) && leafSafe(l));
    if (mem) { await clickLeaf(mem); await record(`Project page — after "${mem.text}"`); }
    const addM = deep.views[deep.views.length - 1].leaves.find((l) => /^\s*(\+\s*)?(add|new)?\s*member/i.test(l.text) && !NEVER.test(l.text));
    if (addM && addM !== mem) { await clickLeaf(addM); await record(`Project page — after "${addM.text}"`); await closeAll(purl); }
  });
  // 9. + Timesheet: the week chevrons (TC-TSR-037) — the page is read, nothing is saved
  await step('+ Timesheet week chevrons', async () => {
    const url = '/app/timesheets/timesheets'; await go(url, 3000);
    const b = page.getByRole('button', { name: /^\s*\+\s*Timesheet\s*$/i }).first();
    if (!(await b.isVisible().catch(() => false))) { deep.notes.push('Timesheets: no "+ Timesheet"'); return; }
    await b.click(); await settle(page, 3000); const turl = new URL(page.url()).pathname;
    await record('+ Timesheet form');
    for (const l of deep.views[deep.views.length - 1].leaves.filter((x) => iconOnly(x) && leafSafe(x) && /chevron|arrow|caret|svg\(/i.test(`${x.svg} ${x.svgTestId || ''}`)).slice(0, 3)) {
      await go(turl, 3000); if (!(await clickLeaf(l))) continue;
      await record(`+ Timesheet — after icon ${l.svg} (near "${l.near || ''}")`);
    }
  });
}

/** Second deep pass: the Edit forms behind a row's unnamed pencil icon (the first deep pass found it: an svg whose
 *  path starts "M19.0969", the 2nd unnamed icon "M11.8198" is delete and is never clicked), opened and closed unsaved;
 *  a wizard's "Next" is followed (never Update / Save); and the Admin Shift Calendar's week bar as HTML structure. */
async function deepPass2(page, setCurrent) {
  const deep = { url: 'deep pass 2 (edit forms, calendar week bar)', notes: [], views: [] }; MAP.screens.push(deep);
  const record = async (name) => { deep.views.push({ view: name, landedOn: new URL(page.url()).pathname, ...(await controls(page)), ...(await leaves(page)) }); };
  const go = async (url, ms = 4000) => { await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, ms); };
  const step = async (name, fn) => test.step(`Deep 2: ${name}`, async () => { setCurrent(`deep2 ${name}`); try { await fn(); } catch (e) { deep.notes.push(`${name}: ${String(e.message).split('\n')[0]}`); } });
  const PENCIL = 'svg:has(path[d^="M19.0969"])';
  const close = async (url) => { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(500); await closeForm(page, url); };
  const editForm = async (url, name, rowFilter) => {
    await go(url, 4000);
    let rows = page.locator('tbody tr').filter({ has: page.locator(PENCIL) });
    if (rowFilter && await rows.filter({ hasText: rowFilter }).count()) rows = rows.filter({ hasText: rowFilter });
    if (!(await rows.count())) { deep.notes.push(`${name}: no row with the pencil icon`); return; }
    await rows.first().locator(PENCIL).first().click(); await settle(page, 2500);
    await record(`${name} — Edit (pencil)`);
    for (let i = 1; i <= 4; i++) {                    // wizard pages: Next only
      const next = page.locator('[role="dialog"]:visible, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').last().getByRole('button', { name: /^\s*Next\s*$/i }).first();
      if (!(await next.isVisible().catch(() => false)) || await next.isDisabled().catch(() => true)) break;
      await next.click().catch(() => {}); await settle(page, 1500);
      await record(`${name} — Edit, after Next ×${i}`);
    }
    return true;
  };

  await step('Allocation Edit and Add Staff', async () => {
    const url = '/app/shifts/allocation';
    if (!(await editForm(url, 'Allocation', /\bQA\b/))) return;
    const add = page.getByRole('button', { name: /Add Staff/i }).first();
    const addText = page.getByText(/^\s*\+?\s*Add Staff\s*$/i).first();
    if (await add.isVisible().catch(() => false)) await add.click(); else if (await addText.isVisible().catch(() => false)) await addText.click(); else deep.notes.push('Allocation Edit: no "Add Staff"');
    await settle(page, 2000); await record('Allocation — Edit › Add Staff');
    await close(url);
  });
  await step('Shift Edit', async () => { const url = '/app/organization/shiftpolicy'; if (await editForm(url, 'Shift', /\bQA\b/)) await close(url); });
  await step('Attendance Policy Edit', async () => { const url = '/app/organization/attendancepolicy'; if (await editForm(url, 'Attendance Policy', /\bQA\b/)) await close(url); });
  await step('Shift Calendar week bar', async () => {
    await go('/app/shifts/calendar', 6000);
    const bar = page.getByText(/^\s*\d+\s*Week\b/i).first();
    deep.views.push({ view: 'Shift Calendar (Admin) — week bar HTML', landedOn: '/app/shifts/calendar', controls: [], tables: [], headings: [],
      text: await bar.evaluate((el) => { let p = el; for (let i = 0; i < 3 && p.parentElement; i++) p = p.parentElement; return p.outerHTML.replace(/\s(d|style)="[^"]*"/g, '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').slice(0, 2500); }).catch((e) => `not found: ${e.message}`) });
    // the "1 Week" list: its options (closed again unchosen)
    const wk = page.getByText(/^\s*1\s*Week\s*$/i).first();
    if (await wk.isVisible().catch(() => false)) { await wk.click().catch(() => {}); await settle(page, 1000); await record('Shift Calendar — "1 Week" list open'); await page.keyboard.press('Escape').catch(() => {}); }
  });
}

/** DOM pass (2-Dec-2026, Sanity failures on 3.7.19): the page layout around the content (is there a <main>?), where the
 *  "Search by Name" box sits, the Quick Links card, the Job Type list of Add Employee and its labels, a card click.
 *  Read only: lists are opened and closed, nothing is typed into a form, nothing is saved. Names and e-mails masked. */
async function domPass(page, setCurrent) {
  const dp = { url: 'dom pass (layout, Quick Links, Job Type list)', notes: [], views: [] }; MAP.screens.push(dp);
  const clean = (html) => String(html || '').replace(/<path[^>]*>/g, '').replace(/\s(d|style|viewBox|xmlns|fill|stroke[\w-]*)="[^"]*"/g, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').slice(0, 5000);
  const put = (view, text) => dp.views.push({ view, controls: [], tables: [], headings: [], text });
  const layout = async () => page.evaluate(() => {
    const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 4).join('.')}` : ''}`;
    const h = [...document.querySelectorAll('h1, h2, h3, p, span, div')].find((e) => /^(Active Employees|Ex-Employees|Dashboard)$/.test((e.innerText || '').trim()));
    const chain = []; for (let p = h; p && p !== document.body; p = p.parentElement) chain.push(desc(p));
    const search = [...document.querySelectorAll('input')].filter((i) => /search/i.test(i.placeholder || '')).map((i) => {
      const inHeader = !!i.closest('header'); const r = i.getBoundingClientRect();
      return `placeholder "${i.placeholder}" top ${Math.round(r.top)} left ${Math.round(r.left)} inHeader ${inHeader}`; });
    return { main: document.querySelectorAll(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').length, roleMain: document.querySelectorAll('[role="main"]').length, header: document.querySelectorAll('header').length,
      nav: document.querySelectorAll('nav').length, aside: document.querySelectorAll('aside').length, headingChain: chain.join(' < '), search };
  });
  await test.step('DOM: layout of three pages', async () => {
    setCurrent('dom layout');
    for (const url of ['/app/dashboard', '/app/employeeprofile/activeemployee', '/app/employeeprofile/exemployee']) {
      try { await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, 4000); put(`layout ${url}`, JSON.stringify(await layout(), null, 1)); }
      catch (e) { dp.notes.push(`${url}: ${e.message.split('\n')[0]}`); }
    }
  });
  await test.step('DOM: Quick Links card', async () => {
    setCurrent('dom quick links');
    try {
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await settle(page, 4000);
      const t = page.getByText(/^\s*Quick Links\s*$/i).first();
      put('Quick Links card (4 levels up)', clean(await t.evaluate((el) => { let p = el; for (let i = 0; i < 4 && p.parentElement; i++) p = p.parentElement; return p.outerHTML; })));
    } catch (e) { dp.notes.push(`quick links: ${e.message.split('\n')[0]}`); }
  });
  await test.step('DOM: Add Employee Job Type list and labels', async () => {
    setCurrent('dom add employee');
    try {
      await page.goto('/app/employeeprofile/addemployee', { waitUntil: 'domcontentloaded' }); await settle(page, 5000);
      put('Add Employee — every label', JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('label, p, span')].filter((e) => e.children.length === 0 && e.getBoundingClientRect().width > 0)
        .map((e) => e.innerText.trim()).filter((t) => t && t.length < 40))]).catch(() => [])));
      const jt = page.getByText(/^\s*Job Type\s*\*?\s*$/).first().locator('xpath=following::*[@role="combobox" or self::button][1]');
      await jt.click(); await settle(page, 1200);
      const pop = page.locator('[data-radix-popper-content-wrapper], [role="listbox"], [role="dialog"]').filter({ visible: true }).last();
      put('Add Employee — Job Type list open', clean(await pop.evaluate((e) => e.outerHTML)));
      await page.keyboard.press('Escape').catch(() => {});
    } catch (e) { dp.notes.push(`add employee: ${e.message.split('\n')[0]}`); }
  });
  await test.step('DOM: open an employee from the Active list', async () => {
    setCurrent('dom open employee');
    try {
      await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await settle(page, 4000);
      const card = page.locator('div').filter({ has: page.locator('svg.lucide-pencil, svg.lucide-qr-code, svg[class*="qr"]') }).filter({ hasText: /Branch/ }).last();
      put('Active list — first card HTML', clean(await page.evaluate(() => { const b = [...document.querySelectorAll('div')].find((d) => /Department/.test(d.innerText) && /Branch/.test(d.innerText) && d.innerText.length < 250); return b ? b.outerHTML : 'no card'; })));
      const before = page.url();
      await card.getByText(/Branch/).first().click().catch(() => {}); await settle(page, 3000);
      put('Active list — after clicking a card body', `from ${new URL(before).pathname} to ${new URL(page.url()).pathname}`);
    } catch (e) { dp.notes.push(`open employee: ${e.message.split('\n')[0]}`); }
  });
}

/** DOM pass 2: which element holds the page content now that 3.7.19 has no <main>; the Quick Links card; the Add
 *  Employee form reached through its button (its old address gives 404) and its Job Type list. Read only. */
async function domPass2(page, setCurrent) {
  const dp = { url: 'dom pass 2 (content container, Quick Links, Add Employee)', notes: [], views: [] }; MAP.screens.push(dp);
  const clean = (html) => String(html || '').replace(/<path[^>]*>|<\/path>/g, '').replace(/\s(d|style|viewBox|xmlns|fill|stroke[\w-]*)="[^"]*"/g, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').slice(0, 4000);
  const put = (view, text) => dp.views.push({ view, controls: [], tables: [], headings: [], text });
  await test.step('DOM 2: content container', async () => {
    setCurrent('dom2 container');
    for (const url of ['/app/employeeprofile/activeemployee', '/app/dashboard']) {
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded' }); await settle(page, 4000);
        put(`children of the app frame on ${url}`, JSON.stringify(await page.evaluate(() => {
          const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
          const walk = (el, depth) => (depth > 3 ? [] : [...el.children].map((c) => ({ el: desc(c).slice(0, 140), navs: c.querySelectorAll('nav').length, text: (c.innerText || '').replace(/\s+/g, ' ').slice(0, 90), kids: c.children.length < 6 ? walk(c, depth + 1) : `${c.children.length} children` })));
          return walk(document.getElementById('root'), 0);
        }), null, 1).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').slice(0, 6000));
      } catch (e) { dp.notes.push(`${url}: ${e.message.split('\n')[0]}`); }
    }
  });
  await test.step('DOM 2: Quick Links card', async () => {
    setCurrent('dom2 quick links');
    try {
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await settle(page, 4000);
      put('Quick Links card', clean(await page.evaluate(() => { const p = [...document.querySelectorAll('p')].find((x) => /^\s*Quick Links\s*$/.test(x.innerText)); const c = p && p.closest('.rounded-xl'); return c ? c.outerHTML : 'not found'; })));
    } catch (e) { dp.notes.push(`quick links: ${e.message.split('\n')[0]}`); }
  });
  await test.step('DOM 2: Add Employee through its button', async () => {
    setCurrent('dom2 add employee');
    try {
      await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await settle(page, 4000);
      await page.getByRole('button', { name: /Add Employee/i }).first().click(); await settle(page, 1500);
      const item = page.getByRole('menuitem', { name: /^\s*Add Employee\s*$/i }).first();
      if (await item.isVisible().catch(() => false)) { put('Add Employee menu', (await page.locator('[role="menu"]').first().innerText().catch(() => '')).replace(/\s+/g, ' ')); await item.click(); await settle(page, 4000); }
      put('Add Employee address', new URL(page.url()).pathname.replace(/[0-9a-f-]{20,}/g, ':id'));
      put('Add Employee — every label', JSON.stringify(await page.evaluate(() => [...new Set([...document.querySelectorAll('label, p, span')].filter((e) => e.children.length === 0 && e.getBoundingClientRect().width > 0)
        .map((e) => e.innerText.trim()).filter((t) => t && t.length < 40))])));
      const jt = page.getByText(/^\s*Job Type\s*\*?\s*$/).first().locator('xpath=following::*[@role="combobox" or self::button][1]');
      await jt.click(); await settle(page, 1200);
      put('Job Type list open', clean(await page.locator('[data-radix-popper-content-wrapper], [role="listbox"], [role="dialog"]').filter({ visible: true }).last().evaluate((e) => e.outerHTML).catch((e) => `not found: ${e.message}`)));
      await page.keyboard.press('Escape').catch(() => {});
    } catch (e) { dp.notes.push(`add employee: ${e.message.split('\n')[0]}`); }
  });
}

/** Third deep pass: the Admin Shift Calendar in weeks that HAVE allocations — the week arrow (fa angle-left) back up to
 *  6 weeks until a week shows shifts; its grid (HTML structure, names masked) and a "+N more" entry opened and closed. */
async function deepPass3(page, setCurrent) {
  const deep = { url: 'deep pass 3 (admin Shift Calendar grid)', notes: [], views: [] }; MAP.screens.push(deep);
  setCurrent('deep3 calendar');
  await test.step('Deep 3: Admin Shift Calendar grid', async () => {
    try {
      await page.goto('/app/shifts/calendar', { waitUntil: 'domcontentloaded' }); await settle(page, 6000);
      for (let i = 1; i <= 6; i++) {
        if (!(await page.getByText(/No Allocation This Week/i).first().isVisible().catch(() => false))) break;
        await page.locator('svg[class*="fa-angle-left"]').first().click(); await settle(page, 3000);
      }
      const week = await page.getByText(/\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/).first().innerText().catch(() => '?');
      deep.views.push({ view: `Admin Shift Calendar, week ${week}`, landedOn: '/app/shifts/calendar', ...(await controls(page)), ...(await leaves(page)) });
      const grid = page.getByText(/^\s*Sunday\s*$/).first();
      deep.views.push({ view: 'Admin Shift Calendar — grid HTML', controls: [], tables: [], headings: [],
        text: await grid.evaluate((el) => { let p = el; for (let i = 0; i < 6 && p.parentElement && p.innerText.length < 400; i++) p = p.parentElement;
          const c = p.cloneNode(true); c.querySelectorAll('svg').forEach((s) => s.replaceWith(`[svg ${s.getAttribute('data-icon') || [...s.classList].join('.')}]`));
          return c.outerHTML.replace(/\s(d|style|viewBox|xmlns|fill)="[^"]*"/g, '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>').slice(0, 6000); }).catch((e) => `not found: ${e.message}`) });
      const more = page.getByText(/^\s*\+\s*\d+\s*more\s*$/i).first();
      if (await more.isVisible().catch(() => false)) {
        await more.click(); await settle(page, 1500);
        deep.views.push({ view: 'Admin Shift Calendar — after "+N more"', landedOn: '/app/shifts/calendar', ...(await controls(page)), ...(await leaves(page)) });
        await page.keyboard.press('Escape').catch(() => {});
      } else deep.notes.push('no "+N more" entry in that week');
    } catch (e) { deep.notes.push(`error: ${String(e.message).split('\n')[0]}`); }
  });
}

function toMarkdown(m) {
  const L = [`# Screen map — ${m.server.toUpperCase()} ${m.organisation ? `· ${m.organisation} ` : ''}· build ${m.build || '?'} · ${m.started.slice(0, 16)}`, '',
    'Read-only discovery run. Names are as the browser exposes them to the steps (accessible name; icon = lucide name).', ''];
  const list = (v) => [...(v.chips && v.chips.length ? [`- status words: ${v.chips.join(' · ')}`] : []), ...(v.controls || []).filter((c) => c.role !== 'option').map((c) => `- ${c.role} **${c.name || '(no name)'}**${c.near ? ` near "${c.near}"` : ''}${c.icon ? ` icon \`${c.icon}\`` : ''}${c.label ? ` label "${c.label}"` : ''}${c.placeholder ? ` placeholder "${c.placeholder}"` : ''}${c.card ? ` — in "${c.card}"` : ''}${c.row ? ` — row "${c.row}"` : ''}${c.disabled ? ' (disabled)' : ''}`)];
  const tables = (v) => (v.tables || []).map((t) => `- table${t.card ? ` in "${t.card}"` : ''}: ${t.headers.join(' | ')} (${t.rowCount} rows; row icons: ${[...new Set(t.rows.flatMap((r) => r.icons))].join(', ') || 'none'}${t.rows.some((r) => r.checkbox) ? '; row tick boxes' : ''})`);
  for (const s of m.screens) {
    L.push(`## ${s.url}${s.landedOn && s.landedOn !== s.url ? ` → ${s.landedOn}` : ''}`, ...s.notes.map((n) => `> ${n}`));
    if (s.main) L.push(`Headings: ${s.main.headings.join(' · ')}`, ...tables(s.main), ...list(s.main));
    for (const t of s.tabs || []) L.push('', `### Tab "${t.tab}"`, `Headings: ${t.headings.join(' · ')}`, ...tables(t), ...list(t));
    for (const f of s.forms || []) L.push('', `### Form behind "${f.opener}"${f.where ? ` (${f.where})` : ''}${f.dialogTitle ? ` — "${f.dialogTitle}"` : ''}${f.landedOn !== s.url ? ` → ${f.landedOn}` : ''}`, ...tables(f), ...list(f));
    if (s.datePicker) L.push('', `### Date picker: "${s.datePicker.text}"`, `- buttons: ${s.datePicker.buttons.map((b) => b.name || b.icon).join(' | ')}${s.datePicker.selects ? ` · ${s.datePicker.selects} list(s)` : ''}`);
    if (s.editForm) L.push('', `### Edit form of row "${s.editForm.row}"${s.editForm.dialogTitle ? ` — "${s.editForm.dialogTitle}"` : ''}`, ...tables(s.editForm), ...list(s.editForm));
    // views: screen views, explored clicks, Leave Builder tabs — headings and tables too when read
    for (const v of s.views || []) L.push('', `### ${v.view}`, ...(v.headings && v.headings.length ? [`Headings: ${v.headings.join(' · ')}`] : []), ...tables(v), ...list(v),
      ...Object.entries(v.options || {}).map(([k, o]) => `- ${k}: ${(Array.isArray(o) ? o : [String(o)]).join(' | ') || '(no options)'}`),
      ...(v.leaves ? [`Clickable (cursor: pointer) — ${v.landedOn || ''}:`, ...v.leaves.map((l) => `- ${l.tag}${l.role ? `[${l.role}]` : ''} "${l.text}"${l.svg ? ` svg \`${l.svg}\`` : ''}${l.svgTestId ? ` testid ${l.svgTestId}` : ''}${l.img ? ` img ${l.img}` : ''}${l['aria-label'] ? ` aria "${l['aria-label']}"` : ''}${l.title ? ` title "${l.title}"` : ''}${l['data-state'] ? ` state ${l['data-state']}` : ''}${l.row ? ` — row "${l.row}" #${l.inRow}` : l.near ? ` — near "${l.near}"` : ''}`)] : []),
      ...(v.checks && v.checks.length ? ['Tick boxes / switches:', ...v.checks.map((c) => `- ${c.role} ${c.state} — "${c.context}"`)] : []),
      ...(v.text ? ['Text:', '```', v.text, '```'] : []));
    if (s.headerButtons) L.push(`Header buttons: ${JSON.stringify(s.headerButtons.map((b) => b.name || b.icon || (b.img ? 'img' : '?')))}`, `Menu: ${JSON.stringify(s.menu || [])}`, `Language menu: ${JSON.stringify(s.languageMenu || [])}`, `Language items: ${JSON.stringify(s.languageItems || [])}`);
    L.push('');
  }
  L.push('## Data the screens load (/v4/ …, field names only)');
  for (const [k, v] of Object.entries(m.data).sort()) L.push(`- \`${k}\` ${v.status.join('/')} — on ${v.screens.join(', ')}${v.query.length ? ` — query: ${v.query.join(', ')}` : ''}`);
  return L.join('\n');
}
