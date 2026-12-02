// npm run validate only: each stand-in case notes when it starts and ends (and which employee login it holds)
const fs = require('fs');
const P = require('path').resolve(__dirname, '..', '..', '..');
const { test } = require(`${P}/utils/fixtures`);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
/** The body of a stand-in case: test('P-001 stand-in case', run('P-001')) — titles stay literal, as lanes read them */
const run = (id, ms = 700) => async () => {
  const { loginIndex } = require(`${P}/utils/loginPool`);
  const emp = /^E-/.test(id) ? loginIndex('US13', 'EMPLOYEE') + 1 : 0;
  fs.appendFileSync(process.env.LANES_LOG, `start ${id} ${Date.now()} ${emp}\n`);
  await nap(ms);
  fs.appendFileSync(process.env.LANES_LOG, `end ${id} ${Date.now()} ${emp}\n`);
};
module.exports = { test, run };
