import { buildIndex, ranking, weights, fields, assignment, eligibility, validateLLM } from '../core.mjs';
import { evaluation, demoRoles, fixtureHistory, demoId } from '../sample.mjs';
import { validateRows, csv } from '../imports.mjs';
import { SimulatedInbox } from '../adapter.mjs';
import assert from 'node:assert/strict';

const history = fixtureHistory(10000);
const titles = new Set(history.map(doc => doc.title));
assert.ok(evaluation.length >= 100);
assert.ok(evaluation.every(doc => !titles.has(doc.title)));
const start = performance.now();
const index = buildIndex(demoRoles, history);
const init = performance.now() - start;
const settings = { weights, fields, institution: demoId };
const begin = performance.now();
let first = 0, top3 = 0, falsePriority = 0, review = 0;
const timings = [];
for (const row of evaluation) {
  const tick = performance.now();
  const result = ranking(row, demoRoles, index, settings);
  timings.push(performance.now() - tick);
  first += Number(result.level !== '분류 불가' && result.all[0]?.id === row.role);
  top3 += Number(result.level !== '분류 불가' && result.all.some(item => item.id === row.role));
  falsePriority += Number(result.level === '우선 추천' && result.all[0]?.id !== row.role);
  review += Number(result.level !== '우선 추천');
}
const duration = performance.now() - begin;
assert.equal(ranking({ title: 'zzzz QQQQ' }, demoRoles, index, settings).level, '분류 불가');
const transfer = { ...demoRoles[0], changes: [{ date: '2040-01-01', name: '가상 담당 1', personId: 'P-NEW' }] };
assert.equal(assignment(transfer, '2039-12-31').personId, 'P1');
assert.equal(assignment(transfer, '2040-01-01').personId, 'P-NEW');
assert.ok(eligibility({ ...transfer, active: false }, demoId));
assert.ok(eligibility({ ...transfer, cardActive: false }, demoId));
assert.ok(eligibility({ ...transfer, personActive: false }, demoId, '2039-12-31'));
assert.throws(() => validateLLM('invalid JSON', demoRoles));
const answer = { summary: '', reason: '', deadline: '', request: '', review: false, collaboration: [],
  roleId: 'W01', personId: 'P1', cardId: 'CARD-15' };
assert.throws(() => validateLLM(JSON.stringify(answer), demoRoles));
assert.equal(validateLLM(JSON.stringify({ ...answer, cardId: 'CARD-1' }), demoRoles).roleId, 'W01');
assert.throws(() => validateRows('history', [], new Map([['id', 0], ['title', 0], ['role', 1]]), { history, roles: demoRoles }, demoId, false));
assert.equal(validateRows('history', [['train-1', '중복', 'W01']], new Map([['id', 0], ['title', 1], ['role', 2]]),
  { history, roles: demoRoles }, demoId, false).duplicates, 1);
assert.ok(csv([['=42']]).includes("'=42"));
assert.equal((await new SimulatedInbox([{ id: 'test', body: 'secret' }]).list())[0].body, undefined);
await assert.rejects(new SimulatedInbox([]).dispatch({ status: 'review' }, demoRoles[0]));
timings.sort((a, b) => a - b);
console.log(JSON.stringify({
  evaluation: evaluation.length, training: history.length, first, top3, falsePriority, review,
  indexMs: +init.toFixed(2), meanMs: +(duration / evaluation.length).toFixed(2),
  p95Ms: +timings[Math.floor(timings.length * .95)].toFixed(2),
  processRssMiB: +(process.memoryUsage().rss / 1048576).toFixed(2)
}, null, 2));
