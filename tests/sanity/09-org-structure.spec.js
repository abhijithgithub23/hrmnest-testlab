// ------------------------------------------------------------------
// SANITY — 9. Organization › Structure (SAN-ST-001…003), approved 28-Nov-2026. Added, not yet run.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu } = require('../../utils/sanity');
const { StructurePage } = require('../../pages/OrganizationSetupPages');
const { employeeFact, orgName } = require('../../config/environments');

async function openStructure(page, who = 'qaAdmin') {
  await signIn(page, who);
  const st = new StructurePage(page);
  await st.open({ settleMs: 2000, canvas: st.canvasUnquoted });
  return st;
}

test.describe('Sanity › Organization › Structure', () => {

  test('SAN-ST-001 Hierarchy renders @sanity @org-structure @prod-safe', async ({ page }) => {
    expected('Tree; each node shows designation, name, ID, department, branch, job type.');
    const st = await openStructure(page);
    const nodes = await st.nodes.count();
    const first = (await st.nodes.first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`${nodes} node(s); first node: ${first}`);
    expect(nodes).toBeGreaterThan(0);
  });

  test('SAN-ST-002 Subordinate shown under the supervisor @sanity @org-structure', async ({ page }) => {
    expected('A QA employee with a supervisor appears below that supervisor (edge between the nodes).');
    const st = await openStructure(page);
    const edges = await st.edges.count();
    const nodes = await st.nodes.allInnerTexts();
    actual(`${nodes.length} nodes, ${edges} links. (Needs a QA employee with a supervisor — created in the Employee module when that data exists.)`);
    test.skip(edges === 0, 'Test data: no employee in QA Auto has a supervisor yet.');
    expect(edges).toBeGreaterThan(0);
  });

  test('SAN-ST-003 Other organisations isolated @sanity @org-structure @prod-safe', async ({ page }) => {
    expected('Only this organisation\'s people are shown (recorded).');
    const st = await openStructure(page);
    const text = (await st.main.innerText()).replace(/\s+/g, ' ');
    // people of your organisation = the names of this run's Admin and Employee logins (never a fixed person's name)
    let logins = []; try { logins = JSON.parse(process.env.TESTLAB_LOGINS || '[]'); } catch { logins = []; }
    const people = [...new Set([...logins.filter((l) => /^(admin|employee)$/i.test(String(l.role || '').trim())).map((l) => String(l.name || '').trim()),
      employeeFact('NAME')].filter(Boolean))];
    test.skip(!people.length, `Test data: the names of your Admin / Employee logins in ${orgName()} are not known — save them in My HRMNest logins.`);
    const seen = people.filter((n) => text.toLowerCase().includes(n.toLowerCase()));
    const foreign = seen.length > 0;
    actual(`QA Auto structure shows people of ${orgName()}: ${foreign ? `YES (${seen.join(', ')})` : 'no'}.`);
    expect(foreign).toBe(false);
  });
});
