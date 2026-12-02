// ------------------------------------------------------------------
// Browser types a run can use, and whether each is installed on THIS computer.
// Used by the shared Test Lab (runs on its own computer) and by Test Lab Runner (scripts/runner.js), which tells
// the shared Test Lab what the tester's computer has. No database here.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const BROWSER_NAMES = { chromium: 'Chromium', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };

/** Is this browser type available on this computer? */
function browserInstalled(b) {
  const pf = process.env.ProgramFiles || 'C:\\Program Files'; const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'; const local = process.env.LOCALAPPDATA || '';
  if (b === 'chromium') return true;
  if (b === 'chrome') return [pf, pf86, local].some((d) => d && fs.existsSync(path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')));
  if (b === 'edge') return [pf86, pf].some((d) => fs.existsSync(path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')));
  if (b === 'firefox') {
    const dir = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(local, 'ms-playwright');
    // Firefox also needs Microsoft's Visual C++ Redistributable (msvcp140_1.dll) on Windows
    const vcRuntime = process.platform !== 'win32' || fs.existsSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'msvcp140_1.dll'));
    try { return vcRuntime && fs.readdirSync(dir).some((n) => /^firefox-\d+$/.test(n)); } catch { return false; }
  }
  return false;
}

/** The browser types installed on this computer, e.g. ['chromium', 'chrome']. */
function installedBrowsers() { return Object.keys(BROWSER_NAMES).filter(browserInstalled); }

module.exports = { BROWSER_NAMES, browserInstalled, installedBrowsers };
