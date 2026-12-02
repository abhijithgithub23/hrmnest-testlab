// ------------------------------------------------------------------
// E2E — Organization (part 2) › Tags (ORG-P-14, -M1).
// Cases E2E-ORGP-095 … 100 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026).
// Reference: UserManual/Manual/B01_Organization_Setup.md (line 1960 onwards). Added, not run.
// Tag writes only in the QA Auto organisation ('qaAdmin'), "QA Auto …" names.
// .env keys: E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD (organisation without tags).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, signIn, openMenu, tableHeaders, tableRows, redFields,
  field, fill, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { LoginPage } = require('../../pages/LoginPage');
const { hasAccount } = require('../../config/environments');
const { TagsPage, RolesPage } = require('../../pages/OrganizationSetupPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const ROUTE = '/app/organization/module';
const readWho = () => (hasAccount('QAADMIN') ? 'qaAdmin' : 'admin');

async function openTags(page, who = readWho()) {
  await signIn(page, who);
  const tags = new TagsPage(page);
  await tags.navigate();
  await waitOrGiveUp(tags.addButton, 120_000);
  await pause(page, 1500);
}

async function openAdd(page) {
  await new TagsPage(page).openAddForm();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  return d;
}

/** Adds a tag; returns { msg, row }. */
async function addTag(page, { name, description = 'QA tag', code }) {
  const d = await openAdd(page);
  await fill(d, /^Name/i, name);
  await fill(d, /Description/i, description);
  await fill(d, /^Code/i, code);
  const msg = await clickAndRead(d, /^(Add|Save)$/i, 30_000);
  await pause(page, 1500);
  if (await d.isVisible().catch(() => false)) await new TagsPage(page).dialogCancel.click().catch(() => page.keyboard.press('Escape'));
  const rows = (await tableRows(page)).filter((r) => r.includes(name));
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Tag "${name}" (${code}, QA Auto)` });
  return { msg, rows };
}

test.describe('E2E › Organization › Tags', () => {
  test.slow();

  test('E2E-ORGP-095 Tags page, route and 404 @e2e @org-tags @prod-safe', async ({ page }) => {
    expected('Route /app/organization/module; help "Create and manage tags for organizing and categorizing employee records"; pencil next to the title recorded (OI-187); Add Tag; columns Name, Description, Code; /app/organization/tags shows the 404 page; no Tags permission group.');
    await openTags(page);
    const tags = new TagsPage(page);
    const url = page.url();
    await tags.titleIcon(1).hover().catch(() => {});
    const help = await tags.helpText.isVisible({ timeout: 5000 }).catch(() => false);
    await tags.titleIcon(2).click().catch(() => {});
    await pause(page, 1500);
    const pencil = `${page.url()} | ${(await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)}`;
    await page.keyboard.press('Escape').catch(() => {});
    await tags.navigate();
    const headers = await tableHeaders(page);
    const addTag = await tags.addButtons.count();
    await page.goto('/app/organization/tags', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const notFound = await page.getByText(/404|not found|doesn't exist|Oops/i).count();
    const roles = new RolesPage(page);
    await roles.navigate();
    await roles.viewPermissionsOf(roles.rows.first()).click().catch(() => {});
    await pause(page, 2000);
    const perms = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`URL ${url}; help ${help}; pencil next to title → "${pencil}"; Add Tag ${addTag}; columns ${headers.join(' | ')}; /tags 404 ${notFound > 0}; permission drawer mentions Tags ${/\bTags?\b/.test(perms)}.`);
    expect(url).toContain(ROUTE);
    expect(help).toBe(true);
    expect(addTag).toBeGreaterThan(0);
    for (const h of ['Name', 'Description', 'Code']) expect(headers).toContain(h);
    expect(notFound).toBeGreaterThan(0);
    expect(perms).not.toMatch(/\bTags?\b/);
  });

  test('E2E-ORGP-096 Empty state @e2e @org-tags', async ({ page }) => {
    expected('"No data found!" when the organisation has no tags.');
    const user = process.env.E2E_EMPTY_ORG_USER; const pass = process.env.E2E_EMPTY_ORG_PASSWORD;
    if (user && pass) { const l = new LoginPage(page); await l.open(); await l.login(user, pass); await pause(page, 6000); await new TagsPage(page).navigate(); } else await openTags(page, 'qaAdmin');
    test.skip((await tableRows(page)).filter((r) => !/No data/i.test(r)).length > 0, 'Test data: the organisation has tags; set E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD.');
    const shown = await new TagsPage(page).emptyText.isVisible({ timeout: 30_000 }).catch(() => false);
    actual(`"No data found!" shown ${shown}.`);
    expect(shown).toBe(true);
  });

  test('E2E-ORGP-097 Add Tag form; empty Add; Cancel @e2e @org-tags @negative @prod-safe', async ({ page }) => {
    expected('Name*, Description* with counter "0/20", Code*; empty Add outlines all three red, nothing saved; Cancel closes.');
    await openTags(page);
    const before = (await tableRows(page)).length;
    const d = await openAdd(page);
    const tags = new TagsPage(page);
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    await tags.dialogAdd.click();
    await pause(page, 1500);
    const red = await redFields(d);
    await tags.dialogCancel.click();
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    const after = (await tableRows(page)).length;
    actual(`Form "${text}"; red after empty Add ${red}; Cancel closed ${closed}; rows ${before} → ${after}.`);
    for (const t of ['Name', 'Description', 'Code', '0/20']) expect(text).toContain(t);
    expect(red).toBe(3);
    expect(closed).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-098 Field limits @e2e @org-tags @prod-safe', async ({ page }) => {
    expected('Description stops at 20 characters (counter 20/20); Name and Code max 50.');
    await openTags(page);
    const d = await openAdd(page);
    const typeInto = async (label, n) => { const f = field(d, label); await f.fill('Q'.repeat(n)); await f.press('End'); await f.type('Z'); return (await f.inputValue()).length; };
    const desc = await typeInto(/Description/i, 20);
    const counter = ((await d.innerText()).match(/\d+\/20/) || [''])[0];
    const name = await typeInto(/^Name/i, 50);
    const code = await typeInto(/^Code/i, 50);
    await new TagsPage(page).dialogCancel.click().catch(() => page.keyboard.press('Escape'));
    actual(`Description 21st → length ${desc}, counter "${counter}"; Name 51st → ${name}; Code 51st → ${code}. Not saved.`);
    expect(desc).toBe(20);
    expect(counter).toBe('20/20');
    expect(name).toBe(50);
    expect(code).toBe(50);
  });

  test('E2E-ORGP-099 Add tag end to end and where it is used @e2e @org-tags', async ({ page }) => {
    expected('"Tag Added Successfully" (OI-177); listed with Name / Description / Code; offered in the employee Tags multi-select; not offered in any employee filter or leave "Applicable to".');
    await openTags(page, 'qaAdmin');
    const s = stamp();
    const name = `QA Auto Tag ${s}`; const code = `QAT${s.slice(-3)}`;
    const { msg, rows } = await addTag(page, { name, description: 'QA tag', code });
    // 2. Add Employee › Tags
    const add = new AddEmployeePage(page); await add.open();
    const inTags = (await add.options('Tags').catch(() => [])).some((o) => o.includes(name));
    // 3. Employee filters and leave "Applicable to"
    const list = new EmployeeListPage(page); await list.open();
    await page.getByRole('button', { name: /filter/i }).first().click().catch(() => {});
    await pause(page, 1000);
    const filterText = (await page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    actual(`Message "${msg}"; rows ${rows.join(' || ')}; offered in Add Employee › Tags ${inTags}; employee filter mentions Tag ${/\bTags?\b/.test(filterText)} (leave "Applicable to" checked in the Leave Policy part).`);
    expect(msg).toMatch(/Tag Added Successfully/);
    expect(rows.length).toBe(1);
    expect(rows[0]).toContain('QA tag'); expect(rows[0]).toContain(code);
    expect(inTags).toBe(true);
    expect(filterText).not.toMatch(/\bTags?\b/);
  });

  test('E2E-ORGP-100 Duplicate tag; edit / delete @e2e @org-tags @negative', async ({ page }) => {
    expected('Adding the same Name and Code again, and whether tags can be edited / deleted, are recorded (OI-176).');
    await openTags(page, 'qaAdmin');
    const s = stamp();
    const t = { name: `QA Auto Tag ${s}`, description: 'QA tag', code: `QAT${s.slice(-3)}` };
    const first = await addTag(page, t);
    const second = await addTag(page, t);
    const tags = new TagsPage(page);
    const row = tags.row(t.name);
    const actions = (await tags.iconsIn(row).count());
    actual(`First "${first.msg}"; duplicate "${second.msg}", rows with the name ${second.rows.length}; row action icons ${actions} (edit / delete).`);
    expect(first.msg).toMatch(/Success/i);
  });
});
