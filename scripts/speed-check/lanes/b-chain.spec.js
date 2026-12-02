const { test, run } = require('./log');
test('C-001 stand-in case', run('C-001'));
test('C-002 stand-in case', run('C-002', 1200));   // runs alone in its place
test('C-003 stand-in case', run('C-003'));
