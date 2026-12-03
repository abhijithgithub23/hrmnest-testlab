// ------------------------------------------------------------------
// SMOKE — Sign Up (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §1)
// SGN-01 creates a NEW organisation, so (decision D1) it runs once per
// new build: it needs SIGNUP_EMAIL (a fresh temp-mail address) set for the run.
// SGN-02 needs the username/password from the welcome mail (SIGNUP_USER /
// SIGNUP_PASSWORD). The negative cases (03–06) never create anything.
// Never run on Production.
// ------------------------------------------------------------------
const { test, expect } = require('../../utils/fixtures');   // includes the app-file cache
const { SignUpPage } = require('../../pages/SignUpPage');
const { LoginPage } = require('../../pages/LoginPage');
const { expected, actual, failureType } = require('../../utils/testCase');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { startToastLog, toastsSince, expectMessage } = require('../../utils/toasts');

/** Letters-only text from the current time (the domain field refuses digits). */
function lettersStamp() {
  const digits = new Date().toISOString().replace(/\D/g, '').slice(4, 14); // MMddHHmmss
  return [...digits].map((d) => 'abcdefghij'[Number(d)]).join('');
}

test.describe('Smoke › Sign Up', () => {

  test('SMK-SGN-01 A new organisation can sign up @smoke @signup @once-per-build', async ({ page }) => {
    const email = process.env.SIGNUP_EMAIL;
    test.skip(!email, 'Needs SIGNUP_EMAIL (a fresh temp-mail address); runs once per new build (decision D1).');
    expected('Toast "Account Created Successfully — You will receive an email shortly with your password". No error.');

    const signUp = new SignUpPage(page);
    const stamp = lettersStamp();
    const data = { company: `QA Auto Org ${stamp}`, domain: `qaauto${stamp}`, first: 'QA', last: 'Auto', email };

    // Steps 1–2: Login page → Sign Up
    await signUp.open();
    // Step 3: fill the form with test data
    await signUp.fill(data);
    // Step 4: submit
    const mark = await startToastLog(page);
    await signUp.submit();

    // a toast on US13; a panel on the page on US3 3.10.x (login.tsx): both are looked for
    const success = await expectMessage(page, mark, /Account Created Successfully/i, { waitMs: 60_000, inline: true, what: '"Account Created Successfully"' });
    actual(`Toast: "${success}". Company "${data.company}", domain "${data.domain}".`);
    test.info().annotations.push({ type: 'Created data', description: `Organisation ${data.company} (domain ${data.domain}), admin e-mail = SIGNUP_EMAIL` });
  });

  test('SMK-SGN-02 The new account can sign in for the first time @smoke @signup @once-per-build', async ({ page }) => {
    const user = process.env.SIGNUP_USER;
    const password = process.env.SIGNUP_PASSWORD;
    test.skip(!user || !password, 'Needs SIGNUP_USER / SIGNUP_PASSWORD from the welcome mail of SGN-01.');
    expected('First sign-in opens Complete Profile with the banner "Complete your profile to continue — Please complete your profile before accessing other HRMNest modules."');

    const login = new LoginPage(page);
    await login.open();
    await login.login(user, password);

    const banner = page.getByText(/Complete your profile to continue/i).first();
    await expect(banner).toBeVisible({ timeout: 45_000 });
    actual(`Complete Profile shown (address ${page.url()}).`);
  });

  test('SMK-SGN-03 Sign Up with an invalid e-mail is refused @smoke @signup @negative', async ({ page }) => {
    expected('Inline "Invalid email"; no success toast; still on Sign Up.');
    const signUp = new SignUpPage(page);
    await signUp.open();
    await signUp.fill({ company: 'QA Auto Negative', domain: 'qaautonegative', first: 'QA', last: 'Auto', email: 'qa.auto@invalid' });
    await signUp.submit();

    await expect(page.getByText('Invalid email').first()).toBeVisible();
    await expect(page.getByText(/Account Created Successfully/i)).toHaveCount(0);
    actual('"Invalid email" shown; no account created.');
  });

  test('SMK-SGN-04 Company Name that is too short is refused @smoke @signup @negative', async ({ page }) => {
    expected('Toast "Error — Company name must be between 2 and 100 characters"; no account created.');
    const signUp = new SignUpPage(page);
    await signUp.open();
    // A clearly invalid e-mail domain keeps this from ever creating anything even if the check were missing
    await signUp.fill({ company: 'Q', domain: 'qaautoshort', first: 'QA', last: 'Auto', email: 'qa.auto.short@example.com' });
    const mark = await startToastLog(page);
    await signUp.submit();

    const error = await expectMessage(page, mark, /Company name must be between 2 and 100 characters/i, { inline: true, what: 'the toast "Error — Company name must be between 2 and 100 characters"' });
    await expect(page.getByText(/Account Created Successfully/i)).toHaveCount(0);
    actual(`Error shown: "${error}".`);
  });

  test('SMK-SGN-05 Company Domain with digits or capitals is refused @smoke @signup @negative', async ({ page }) => {
    expected('Not accepted (tooltip: "Enter lowercase letters only. No spaces, numbers, or special characters allowed"); message text recorded.');
    const signUp = new SignUpPage(page);
    await signUp.open();
    await signUp.fill({ company: 'QA Auto Domain Check', domain: 'QaAuto123', first: 'QA', last: 'Auto', email: 'qa.auto.domain@example.com' });
    const mark = await startToastLog(page);
    await signUp.submit();
    // every message from the click on, for up to 20 s (a fixed 3-s pause could miss a slow "Account Created" and pass)
    const told = (await toastsSince(page, mark, 20_000, /created|error|invalid|domain|lowercase|fail/i)).join(' / ');

    const created = /Account Created Successfully/i.test(told) ? 1 : await page.getByText(/Account Created Successfully/i).count();
    const shownDomain = await signUp.companyDomain.inputValue().catch(() => '(field gone)');
    const message = told || await signUp.messageText();
    actual(`Message: "${message || 'none'}"; domain field now holds "${shownDomain}"; success toast: ${created ? 'YES' : 'no'}.`);
    if (created) failureType('Application defect', 'a domain with capitals and digits was accepted');
    expect(created, 'success toast must not appear').toBe(0);
  });

  test('SMK-SGN-06 Sign Up with all fields empty is blocked @smoke @signup @negative', async ({ page }) => {
    expected('Required fields are marked; no request succeeds; still on Sign Up. (Marking not documented; recorded.)');
    const signUp = new SignUpPage(page);
    await signUp.open();
    await signUp.submit();
    await pause(page, 2000);

    await expect(page.getByText(/Account Created Successfully/i)).toHaveCount(0);
    await expect(signUp.companyName).toBeVisible();
    const marked = await page.locator('input').evaluateAll((inputs) =>
      inputs.filter((i) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(i).borderColor)).length);
    actual(`Still on Sign Up; ${marked} field(s) with a red border; message: "${await signUp.messageText() || 'none'}".`);
  });
});
