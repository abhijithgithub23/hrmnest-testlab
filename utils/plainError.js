// ------------------------------------------------------------------
// Turns a Playwright error into one plain sentence for testers (docs/LANGUAGE-STANDARD.md, section 6).
// Used by reporters/summary-reporter.js for the "Actual result" of a failed test when the test did not
// record its own. The raw error is still stored as the technical detail; this only adds the readable line.
//
//   locator.click: Timeout 15000ms exceeded … waiting for getByRole('button', { name: 'Save' })
//     → Could not click the "Save" button: it did not appear within 15 seconds.
//   page.goto: net::ERR_CONNECTION_REFUSED at https://us13…
//     → HRMNest could not be reached: the server refused the connection (ERR_CONNECTION_REFUSED).
//
// Returns '' when the error is not one of the known kinds; the caller then keeps its own wording.
// ------------------------------------------------------------------

const ACTION_VERBS = {
  click: 'click', dblclick: 'double-click', tap: 'tap', fill: 'type into', type: 'type into', pressSequentially: 'type into',
  press: 'press a key in', check: 'tick', uncheck: 'untick', setChecked: 'tick or untick', selectOption: 'choose an option in',
  hover: 'point at', focus: 'go to', clear: 'clear', setInputFiles: 'upload a file in', dragTo: 'drag',
  waitFor: 'find', textContent: 'read', innerText: 'read', inputValue: 'read', getAttribute: 'read', scrollIntoViewIfNeeded: 'scroll to',
};

const NETWORK = {
  ERR_NAME_NOT_RESOLVED: 'the server address could not be found',
  ERR_CONNECTION_REFUSED: 'the server refused the connection',
  ERR_CONNECTION_RESET: 'the connection was cut off',
  ERR_CONNECTION_CLOSED: 'the connection was closed',
  ERR_CONNECTION_TIMED_OUT: 'the server did not answer in time',
  ERR_TIMED_OUT: 'the server did not answer in time',
  ERR_INTERNET_DISCONNECTED: 'this computer is not connected to the network',
  ERR_NETWORK_CHANGED: 'the network changed during the test',
  ERR_ABORTED: 'the page load was stopped',
  ERR_CERT_AUTHORITY_INVALID: 'the server\'s security certificate is not trusted',
  ERR_CERT_DATE_INVALID: 'the server\'s security certificate has expired',
};

const seconds = (ms) => {
  const s = Math.round(Number(ms) / 1000);
  return s === 1 ? '1 second' : `${s} seconds`;
};
const unquote = (v) => String(v || '').trim().replace(/^"([\s\S]*)"$/, '$1');

/** Why an action timed out, read from Playwright's call log. */
function timeoutReason(text) {
  if (/intercepts pointer events/i.test(text)) return 'something else on the page was covering it';
  if (/element is not enabled|element is disabled/i.test(text)) return 'it stayed disabled';
  if (/element is not visible/i.test(text)) return 'it was on the page but stayed hidden';
  if (/element is not stable/i.test(text)) return 'it kept moving';
  if (/element is not editable/i.test(text)) return 'it could not be typed into';
  if (/element is outside of the viewport/i.test(text)) return 'it could not be scrolled into view';
  if (/element was detached|not attached/i.test(text)) return 'it disappeared from the page';
  return null;
}

/**
 * The plain sentence for one error, or ''. describe(locatorText) turns a Playwright locator into words
 * ("the \"Save\" button"); the reporter passes its own describeLocator.
 */
function plainError(errorText, describe = (l) => l) {
  const sentence = explain(errorText, describe);
  return sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : '';
}

function explain(errorText, describe) {
  const text = String(errorText || '').replace(/\u001b\[[0-9;]*m/g, '');
  if (!text.trim()) return '';
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const pick = (re) => { const l = lines.find((x) => re.test(x)); return l ? l.replace(re, '').trim() : ''; };
  // A test can give its check a message: Playwright prints it first, before the "expect(…)" line
  const first = (lines[0] || '').replace(/^(Error|TimeoutError):\s*/, '');
  const custom = first && !/^(expect\(|locator\.|page\.|frame\.|Timed out|Test timeout|Error:|net::)/.test(first) && lines.slice(1).some((l) => /^expect\(/.test(l)) ? first : '';
  const lead = custom ? `${custom.replace(/[.:]$/, '')}: ` : '';

  // the browser closed under the test
  if (/Target (page, context or browser )?(has been |is )?closed|Browser has been closed|browser has disconnected/i.test(text)) {
    return 'The browser window closed before the test finished (it was closed, the run was stopped, or the browser crashed).';
  }
  // HRMNest could not be reached
  const net = text.match(/net::(ERR_[A-Z_]+)/);
  if (net) {
    const url = (text.match(/ at (https?:\/\/\S+)/) || [])[1];
    const host = url ? url.replace(/^https?:\/\/([^/]+).*$/, '$1') : 'HRMNest';
    return `${host} could not be reached: ${NETWORK[net[1]] || 'the network request failed'} (${net[1]}).`;
  }
  // several elements matched where the test expected one
  const strict = text.match(/strict mode violation:\s*(.+?) resolved to (\d+) elements/);
  if (strict) {
    return `The test expected one ${describe(strict[1])} on the page but found ${strict[2]}, so it could not tell which one to use. This usually needs a fix in the test, not in HRMNest.`;
  }
  // an action ran out of time: locator.click: Timeout 15000ms exceeded.
  const act = text.match(/(?:locator|page|frame|elementHandle)\.(\w+): (?:Test )?[Tt]imeout (?:of )?(\d+)ms exceeded/);
  if (act) {
    const [, action, ms] = act;
    const testLimit = /Test timeout/.test(act[0]);
    if (action === 'goto' || action === 'waitForURL' || action === 'waitForLoadState' || action === 'reload') {
      const url = (text.match(/navigating to "([^"]+)"/) || [])[1];
      return `The page ${url ? `${url.replace(/^https?:\/\/[^/]+/, '')} ` : ''}did not finish loading within ${seconds(ms)}.`;
    }
    const waiting = (text.match(/waiting for (?:locator\()?((?:getBy|locator)[^\n]+?)\)?(?:\n|$)/) || [])[1] || pick(/^Locator:\s*/);
    const target = waiting ? describe(waiting.trim()) : 'the element';
    const verb = ACTION_VERBS[action] || action;
    const why = timeoutReason(text) || (testLimit ? `the test's time limit of ${seconds(ms)} ran out first` : `it did not appear within ${seconds(ms)}`);
    return `${lead}Could not ${verb} ${target}: ${why}.`;
  }
  // the whole test ran out of time
  const testTimeout = text.match(/Test timeout of (\d+)ms exceeded/);
  if (testTimeout) {
    return `The test did not finish within its time limit of ${seconds(testTimeout[1])}. A page was slow, or a step kept waiting for something that never appeared.`;
  }
  // a yes/no check that came out the other way: expect(received).toBeTruthy() … Received: false
  const truthy = /expect\(received\)\.(not\.)?(toBeTruthy|toBeFalsy|toBe\((true|false)\))/.test(text);
  const received = pick(/^Received(?: string| value| array)?:\s*/i);
  if (truthy && /^(true|false|null|undefined|0|"")$/.test(received)) {
    return custom ? `Not met: ${custom.replace(/[.:]$/, '')}.` : 'A yes/no check in the test came out the other way.';
  }
  // a value compared with the expected one: Expected: "12" / Received: "0"
  const expectedValue = pick(/^Expected(?: string| value| array)?:\s*/i);
  const expectedPattern = pick(/^Expected pattern:\s*/i);
  const expectedPart = pick(/^Expected substring:\s*/i);
  if (received && (expectedValue || expectedPattern || expectedPart) && !/element\(s\) not found/i.test(text)) {
    const locator = pick(/^Locator:\s*/i);
    const subject = /toHaveURL/.test(text) ? 'The page address was' : /toHaveTitle/.test(text) ? 'The page title was'
      : locator ? `${describe(locator)} showed` : 'The value was';
    const wanted = expectedPattern ? `text matching ${expectedPattern}` : expectedPart ? `text containing "${unquote(expectedPart)}"` : `"${unquote(expectedValue)}"`;
    const negated = /\.not\./.test(text);
    return negated
      ? `${lead}${subject} "${unquote(received)}", which the test expected NOT to see.`
      : `${lead}${subject} "${unquote(received)}" instead of ${wanted}.`;
  }
  return '';
}

module.exports = { plainError };
