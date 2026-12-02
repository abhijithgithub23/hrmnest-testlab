// ------------------------------------------------------------------
// npm run dev: starts Test Lab and starts it again by itself when its code changes
// (tester's request, 30-Nov-2026: no more stopping and starting Test Lab by hand after every change).
//   Watched:     server/, config/, dashboard/server.js, package.json, and new commits / pulls (.git/logs/HEAD).
//   Not watched: dashboard/public (pages are read from disk on every request: refresh the browser),
//                tests/ (read again for every run), data/, reports/, .env (read again for every run).
// A restart never cuts a run short: Test Lab finishes the runs in progress first, then restarts
// (dashboard/server.js, "restart when idle"). Sign-ins are kept (sessions live in the database).
// If Test Lab stops on an error at start-up (e.g. a typo in the code), the next saved change starts it again;
// if it stops on an error after running a while, it starts again by itself after 3 s.
// Without watching: npm run dashboard:once.
// ------------------------------------------------------------------
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SERVER = path.join(ROOT, 'dashboard', 'server.js');
const CODE = (name) => /\.(js|json)$/.test(name);

// Folders are watched (not single files): editors and git replace files, which ends a watch on the file itself.
const WATCHED = [
  { dir: 'server', recursive: true, match: CODE },
  { dir: 'config', recursive: true, match: CODE },
  { dir: 'dashboard', recursive: false, match: (n) => n === 'server.js' },
  { dir: '.', recursive: false, match: (n) => n === 'package.json' },
  { dir: '.git/logs', recursive: false, match: (n) => n === 'HEAD' },    // commit, pull, checkout: new build number
];

let child = null;
let restartAsked = false;
let stopping = false;
let timer = null;
let changed = new Set();

function start() {
  restartAsked = false;
  const startedAt = Date.now();
  child = spawn(process.execPath, [SERVER], { cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
  // a message to a Test Lab that is already closing must not stop the watcher (2-Dec-2026: two quick saves →
  // "Channel closed" crashed it); the 'exit' handler below starts Test Lab again
  child.on('error', (err) => console.error(`Test Lab process: ${err.message}`));
  child.on('exit', (code, signal) => {
    child = null;
    if (stopping) return;
    if (restartAsked) return start();
    // It ran for a while and then stopped on an error (audit 1-Dec-2026): start it again, so Test Lab is not left
    // down until someone saves a change. Stopping right at start-up (a typo in the code) still waits for a change.
    if (Date.now() - startedAt > 15_000) {
      console.log(`\nTest Lab stopped (${signal || `exit code ${code}`}) after running a while: starting it again in 3 s …`);
      timer = setTimeout(() => { if (!child && !stopping) start(); }, 3000);
      return;
    }
    console.log(`\nTest Lab stopped (${signal || `exit code ${code}`}). It starts again when you save a change; Ctrl+C to quit.`);
  });
}

function onChange(file) {
  changed.add(file);
  clearTimeout(timer);
  timer = setTimeout(() => {                 // one restart for a burst of saves (git pull, save all)
    const files = [...changed]; changed = new Set();
    const list = files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : '');
    if (!child) { console.log(`\nCode changed (${list}): starting Test Lab …`); return start(); }
    if (!restartAsked) console.log(`\nCode changed (${list}): restarting Test Lab …`);
    restartAsked = true;
    // with a callback a closed channel is reported there, not thrown as an unhandled 'error' event
    if (child.connected) child.send({ type: 'restart' }, () => { /* already on its way out */ });
  }, 400);
}

for (const w of WATCHED) {
  const dir = path.join(ROOT, w.dir);
  if (!fs.existsSync(dir)) continue;          // e.g. a copy of the folder without git
  fs.watch(dir, { recursive: w.recursive }, (_event, name) => {
    if (name && w.match(path.basename(String(name)))) onChange(path.join(w.dir, String(name)));
  }).on('error', (err) => console.error(`Not watching ${w.dir}: ${err.message}`));
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopping = true;
    if (!child) process.exit(0);
    child.once('exit', () => process.exit(0));
    child.kill(sig);                          // harmless when the terminal already sent it to Test Lab too
  });
}

console.log('Test Lab restarts by itself when its code changes (never during a run). Ctrl+C to quit.');
start();
