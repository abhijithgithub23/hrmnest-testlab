// ------------------------------------------------------------------
// A fake Azure DevOps Server on this computer, for checks only: `npm run validate` and the
// browser check. Test Lab is never pointed at the real ADO by a check.
//
// It answers the calls Test Lab makes, the way Azure DevOps Server does (REST API 7.0):
// connectionData, the project, the Bug type's states and fields, area paths, attachments,
// creating and changing bugs, WIQL queries and reading bugs. It knows one token only.
// Switches for the hard cases: firstStateOnly (new bugs may only start in "New"),
// loseNextCreateAnswer (the bug is created but the answer never arrives),
// maxAttachmentBytes (bigger attachments are refused).
//
// By hand:  node scripts/fake-ado.js [port]   → prints the project address and the token.
// ------------------------------------------------------------------
const http = require('http');

const PROJECT = 'HRMNest Project';
const STATES = ['New', 'Ready To Work', 'Active', 'Resolved', 'QA', 'UAT', 'Closed'];
const AREAS = { name: PROJECT, children: [{ name: 'QA', children: [{ name: 'Test Lab' }] }, { name: 'Mobile' }] };
const FIELDS = [
  { referenceName: 'System.Title', name: 'Title', alwaysRequired: true },
  { referenceName: 'System.State', name: 'State', alwaysRequired: true, defaultValue: 'New' },
  { referenceName: 'System.AreaPath', name: 'Area Path', alwaysRequired: true },
  { referenceName: 'System.Tags', name: 'Tags' },
  { referenceName: 'System.AssignedTo', name: 'Assigned To' },
  { referenceName: 'System.Description', name: 'Description' },
  { referenceName: 'Microsoft.VSTS.TCM.ReproSteps', name: 'Repro Steps' },
  { referenceName: 'Microsoft.VSTS.Common.Priority', name: 'Priority', allowedValues: [1, 2, 3, 4] },
  { referenceName: 'Microsoft.VSTS.Common.Severity', name: 'Severity', allowedValues: ['1 - Critical', '2 - High', '3 - Medium', '4 - Low'] },
  { referenceName: 'Microsoft.VSTS.Build.FoundIn', name: 'Found In' },
  { referenceName: 'Microsoft.VSTS.Build.IntegrationBuild', name: 'Integration Build' },
];
const allAreaPaths = (node = AREAS, prefix = '') => { const p = prefix ? `${prefix}\\${node.name}` : node.name; return [p, ...(node.children || []).flatMap((c) => allAreaPaths(c, p))]; };

function startFakeAdo({ port = 0, token = 'fake-ado-token-for-validation', userName = 'Validation Tester' } = {}) {
  // refuseStates: states a change may not move a bug to (like an ADO rule that needs a field Test Lab does not fill)
  const state = { items: new Map(), attachments: new Map(), nextId: 5001, requests: [], firstStateOnly: false, loseNextCreateAnswer: false, maxAttachmentBytes: Infinity, refuseStates: new Set() };
  /** A developer changes a bug in ADO (as on the ADO web page): new revision, changed by them. */
  state.devChange = (id, fields, by = 'Dev One') => {
    const item = state.items.get(Number(id));
    Object.assign(item.fields, fields, { 'System.ChangedBy': { displayName: by, uniqueName: `${by.toLowerCase().replace(/\s+/g, '.')}@example.test` }, 'System.ChangedDate': new Date().toISOString() });
    item.rev++;
    return item;
  };
  let base = '';

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const pathName = decodeURIComponent(url.pathname);
      const version = url.searchParams.get('api-version') || '';
      const raw = Buffer.concat(chunks);
      state.requests.push({ method: req.method, path: pathName, version });
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      const refuse = (status, message, extra = {}) => send(status, { message, typeKey: extra.typeKey || 'FakeAdoException', ...extra });

      // the token, sent as Basic ":token" like Azure DevOps expects a personal access token
      if (req.headers.authorization !== `Basic ${Buffer.from(`:${token}`).toString('base64')}`) {
        res.writeHead(401, { 'Content-Type': 'text/html', 'WWW-Authenticate': 'Basic realm="fake"' }); return res.end('<html>Sign in</html>');
      }
      const proj = `/Netstratum/${PROJECT}`;
      // this server speaks 7.0 at most (like Azure DevOps Server 2022), so Test Lab must step down from 7.1
      if (version.startsWith('7.1')) return refuse(400, 'VS800006: The requested REST API version of 7.1 is out of range for this server. The latest REST API version this server supports is 7.0.', { typeKey: 'VssVersionOutOfRangeException' });

      if (req.method === 'GET' && pathName === '/Netstratum/_apis/connectionData') {
        return send(200, { authenticatedUser: { id: 'fake-user-1', providerDisplayName: userName }, deploymentType: 'onPremises' });
      }
      if (req.method === 'GET' && pathName === `/Netstratum/_apis/projects/${PROJECT}`) return send(200, { id: 'fake-project-1', name: PROJECT });
      if (req.method === 'GET' && pathName === `${proj}/_apis/wit/workitemtypes/Bug/states`) {
        // a preview call on this server: without "-preview" it is refused, like the real one
        if (!version.endsWith('-preview')) return refuse(400, 'VS402331: The -preview flag must be supplied in the api-version for such requests.', { typeKey: 'VssInvalidPreviewVersionException' });
        return send(200, { count: STATES.length, value: STATES.map((name) => ({ name, category: 'InProgress', color: '007acc' })) });
      }
      if (req.method === 'GET' && pathName === `${proj}/_apis/wit/workitemtypes/Bug/fields`) return send(200, { count: FIELDS.length, value: FIELDS });
      if (req.method === 'GET' && pathName === `${proj}/_apis/wit/classificationnodes/areas`) return send(200, AREAS);

      if (req.method === 'POST' && pathName === `${proj}/_apis/wit/attachments`) {
        if (raw.length > state.maxAttachmentBytes) return refuse(400, `VS402902: The attachment exceeds the maximum size of ${state.maxAttachmentBytes} bytes.`);
        const id = `att-${state.attachments.size + 1}`;
        state.attachments.set(id, { fileName: url.searchParams.get('fileName'), bytes: raw.length });
        return send(201, { id, url: `${base}/Netstratum/_apis/wit/attachments/${id}` });
      }

      const itemOut = (item) => ({ id: item.id, rev: item.rev, fields: item.fields, relations: item.relations, _links: { html: { href: `${base}${encodeURI(proj)}/_workitems/edit/${item.id}` } } });
      const applyOps = (item, ops) => {
        for (const op of ops) {
          if (op.op === 'test' && op.path === '/rev' && op.value !== item.rev) return `TF26071: This work item has been changed by someone else since you opened it (rev ${item.rev}).`;
          if (op.op === 'add' && op.path === '/relations/-') item.relations.push(op.value);
          else if (op.op === 'add' && op.path.startsWith('/fields/')) item.fields[op.path.slice(8)] = op.value;
        }
        return null;
      };
      if (req.method === 'POST' && pathName === `${proj}/_apis/wit/workitems/$Bug`) {
        if (!String(req.headers['content-type'] || '').startsWith('application/json-patch+json')) return refuse(415, 'Use application/json-patch+json.');
        const item = { id: state.nextId, rev: 1, fields: { 'System.WorkItemType': 'Bug', 'System.State': 'New', 'System.CreatedBy': userName, 'System.ChangedBy': { displayName: userName }, 'System.TeamProject': PROJECT }, relations: [] };
        applyOps(item, JSON.parse(raw.toString('utf8') || '[]'));
        const wanted = item.fields['System.State'];
        if (!item.fields['System.Title']) return refuse(400, 'TF401320: Rule Error for field Title. Error code: Required.', { customProperties: { FieldReferenceName: 'System.Title' } });
        if (!allAreaPaths().includes(item.fields['System.AreaPath'])) return refuse(400, 'TF401347: Invalid tree name given for work item -1, field System.AreaPath.');
        if (!STATES.includes(wanted) || (state.firstStateOnly && wanted !== 'New')) {
          return refuse(400, 'TF401320: Rule Error for field State. Error code: Required, InvalidListValue, HasValues, LimitedToValues.', { customProperties: { FieldReferenceName: 'System.State' } });
        }
        item.fields['System.ChangedDate'] = new Date().toISOString();
        state.items.set(item.id, item); state.nextId++;
        if (state.loseNextCreateAnswer) { state.loseNextCreateAnswer = false; return req.socket.destroy(); }   // created, but the answer is lost
        return send(200, itemOut(item));
      }
      const one = pathName.match(new RegExp(`^${proj}/_apis/wit/workitems/(\\d+)$`));
      if (req.method === 'PATCH' && one) {
        const item = state.items.get(Number(one[1])); if (!item) return refuse(404, `TF401232: Work item ${one[1]} does not exist.`);
        const copy = JSON.parse(JSON.stringify(item));
        const ops = JSON.parse(raw.toString('utf8') || '[]');
        const problem = applyOps(copy, ops);
        if (problem) return refuse(412, problem);
        const newState = copy.fields['System.State'];
        if (!STATES.includes(newState) || (newState !== item.fields['System.State'] && state.refuseStates.has(newState))) {
          return refuse(400, 'TF401320: Rule Error for field State. Error code: Required, InvalidListValue.', { customProperties: { FieldReferenceName: 'System.State' } });
        }
        // a comment (System.History) belongs to this revision only; keep every one, like the bug's Discussion in ADO
        const comment = ops.find((o) => o.path === '/fields/System.History');
        if (comment) copy.comments = [...(item.comments || []), comment.value];
        copy.rev = item.rev + 1; copy.fields['System.ChangedDate'] = new Date().toISOString();
        state.items.set(item.id, copy);
        return send(200, itemOut(copy));
      }
      if (req.method === 'POST' && pathName === `${proj}/_apis/wit/wiql`) {
        // understands the query Test Lab sends: tag test-lab, an exact title, created by me
        const query = JSON.parse(raw.toString('utf8') || '{}').query || '';
        const title = (query.match(/\[System\.Title\] = '((?:[^']|'')*)'/) || [])[1]?.replace(/''/g, "'");
        const hits = [...state.items.values()].filter((i) => String(i.fields['System.Tags'] || '').split(';').map((t) => t.trim()).includes('test-lab')
          && (title === undefined || i.fields['System.Title'] === title) && (!/@me/.test(query) || i.fields['System.CreatedBy'] === userName));
        return send(200, { queryType: 'flat', workItems: hits.map((i) => ({ id: i.id, url: `${base}/_apis/wit/workItems/${i.id}` })) });
      }
      if (req.method === 'GET' && (pathName === `${proj}/_apis/wit/workitems` || pathName === '/Netstratum/_apis/wit/workitems')) {
        const ids = String(url.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean);
        const wanted = url.searchParams.get('fields') ? url.searchParams.get('fields').split(',') : null;
        const unknown = (wanted || []).find((f) => !FIELDS.some((x) => x.referenceName === f) && !['System.Id', 'System.Rev', 'System.ChangedDate', 'System.ChangedBy', 'System.CreatedBy'].includes(f));
        if (unknown) return refuse(400, `TF51535: Cannot find field ${unknown}.`);
        // like ADO: a missing (deleted) item fails the call, unless errorPolicy=Omit asks for an empty entry instead
        const omit = /^omit$/i.test(url.searchParams.get('errorPolicy') || '');
        const missing = ids.find((id) => !state.items.has(id));
        if (missing && !omit) return refuse(404, `TF401232: Work item ${missing} does not exist, or you do not have permissions to read it.`);
        return send(200, { count: ids.length, value: ids.map((id) => state.items.get(id) || null).map((i) => (i ? { id: i.id, rev: i.rev,
          fields: wanted ? Object.fromEntries(wanted.filter((f) => f in i.fields).map((f) => [f, i.fields[f]])) : i.fields } : null)) });
      }
      return refuse(404, `The fake ADO does not know ${req.method} ${pathName}.`);
    });
  });

  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    base = `http://127.0.0.1:${server.address().port}`;
    resolve({ projectUrl: `${base}/Netstratum/HRMNest%20Project`, token, state, close: () => new Promise((r) => server.close(r)) });
  }));
}

if (require.main === module) {
  startFakeAdo({ port: Number(process.argv[2]) || 4699 }).then((f) => {
    console.log(`Fake ADO for checks (not the real ADO)\n  project address: ${f.projectUrl}\n  token:           ${f.token}`);
  });
}

module.exports = { startFakeAdo };
