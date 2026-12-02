import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { loadCases, renderEmail, replay, score, truthOf } from '../src/workload.js';

const cases = loadCases(resolve(import.meta.dirname, '../../..'));

test('the true reading of every frozen case scores exact and reproduces Triad\'s recorded decision', () => {
  assert.equal(cases.length, 40);
  for (const c of cases) {
    assert.ok(score(truthOf(c), truthOf(c)).exact, c.name);
    const r = replay(c, truthOf(c));
    assert.equal(r.decision, c.recorded.decision, `${c.name}: ${r.problem ?? ''}`);
    assert.equal(r.rebuy, 0, c.name);
  }
});

test('every requested value appears in the email, and the account on record only in the quoted thread', () => {
  for (const c of cases) {
    const email = renderEmail(c);
    const t = truthOf(c);
    for (const v of [t.payout?.address, t.payout?.holderName, t.pickupParty?.legalName, t.consignee?.legalName, t.vessel?.imo, ...t.documents.map((d) => d.reference)]) {
      if (v) assert.ok(email.includes(v), `${c.name}: ${v}`);
    }
    assert.ok(email.split('\n').filter((l) => l.includes(c.shipment.payout.address)).every((l) => l.startsWith('>')), c.name);
  }
});

test('a misread party is a wrong field, and its checks are not taken from the record; a missed change is missed', () => {
  const c = cases.find((x) => x.recorded.plan.some((p) => p.id === 'registry:pickup_party'))!;
  const t = truthOf(c);
  const misread = { ...t, pickupParty: { ...t.pickupParty!, legalName: `${t.pickupParty!.legalName} Ltd` } };
  assert.deepEqual(score(t, misread).wrong, ['pickupParty.legalName']);
  assert.ok(replay(c, misread).rebuy > 0);
  const payout = cases.find((x) => x.instruction.changes.payout)!;
  assert.deepEqual(score(truthOf(payout), { ...truthOf(payout), payout: null }).missed, ['payout']);
  assert.deepEqual(score(truthOf(c), { ...t, vessel: { name: 'Other', imo: 'IMO1234567' } }).invented, ['vessel']);
});
