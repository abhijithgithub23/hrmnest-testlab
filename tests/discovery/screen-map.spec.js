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
      ...Object.entries(v.options || {}).map(([k, o]) => `- ${k}: ${(Array.isArray(o) ? o : [String(o)]).join(' | ') || '(no options)'}`));
    if (s.headerButtons) L.push(`Header buttons: ${JSON.stringify(s.headerButtons.map((b) => b.name || b.icon || (b.img ? 'img' : '?')))}`, `Menu: ${JSON.stringify(s.menu || [])}`, `Language menu: ${JSON.stringify(s.languageMenu || [])}`, `Language items: ${JSON.stringify(s.languageItems || [])}`);
    L.push('');
  }
  L.push('## Data the screens load (/v4/ …, field names only)');
  for (const [k, v] of Object.entries(m.data).sort()) L.push(`- \`${k}\` ${v.status.join('/')} — on ${v.screens.join(', ')}${v.query.length ? ` — query: ${v.query.join(', ')}` : ''}`);
  return L.join('\n');
}
