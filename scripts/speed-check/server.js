// npm run validate only: a stand-in app on this computer (never HRMNest): slow requests, a debounced search, polling, a sidebar.
const http = require('http');
const PORT = Number(process.env.SELFCHECK_PORT || 47811);
const hits = {};
const APP = `<!doctype html><html><body>
<nav><a href="/app/dashboard">Dashboard</a></nav>
<div id="ready">ready</div>
<button id="slow" onclick="fetch('/api/slow?ms=1200').then(() => { document.getElementById('out').innerHTML = '<p id=done>done</p>'; })">slow</button>
<input id="search" oninput="clearTimeout(window.t); window.t = setTimeout(() => fetch('/api/slow?ms=700').then(() => { document.getElementById('out').innerHTML = '<p id=result>result</p>'; }), 500)">
<button id="poll" onclick="setInterval(() => fetch('/api/slow?ms=100'), 300)">poll</button>
<div id="out"></div>
<script>if (location.search.includes('autoslow')) fetch('/api/slow?ms=1500').then(() => { document.getElementById('out').innerHTML = '<p id=done>done</p>'; });</script>
</body></html>`;
const PLAIN = '<!doctype html><html><body><p id="plain">no sidebar here</p></body></html>';
const DASH = '<!doctype html><html><body><nav><a href="/app/">Home</a></nav><p>Build Number 9.9.9</p></body></html>';
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  hits[url.pathname] = (hits[url.pathname] || 0) + 1;
  if (url.pathname === '/health') return res.end('ok');
  if (url.pathname === '/hits') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(hits)); }
  if (url.pathname === '/api/slow') return setTimeout(() => res.end('{}'), Number(url.searchParams.get('ms') || 0));
  res.setHeader('content-type', 'text/html');
  if (url.pathname === '/plain') return res.end(PLAIN);
  if (url.pathname === '/app/dashboard') return res.end(DASH);
  return res.end(APP);
}).listen(PORT, '127.0.0.1');
