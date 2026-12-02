const { test, run } = require('./log');
test('A-001 stand-in case', run('A-001', 300));
test('A-002 stand-in case', run('A-002', 300));
test('A-003 stand-in case', run('A-003', 300));   // never chosen: must not run
