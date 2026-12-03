import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideClaim, planClaimChecks } from '../src/index.js';
import type { Claim, WeatherRecord } from '../src/index.js';
import { answered } from './fixtures.js';

const claim: Claim = {
  id: 'storm',
  policy: {
    number: 'P-1', insured: { legalName: 'AURUBIS AG', country: 'DE' }, cargo: 'Copper cathodes', sumInsuredUsd: 500_000, deductibleUsd: 10_000,
    period: { from: '2023-01-01', to: '2023-12-31' }, vessel: { name: 'CMA CGM JACQUES SAADE', imo: '9839131' }, perils: ['heavy_weather', 'water_ingress'],
  },
  claim: {
    claimant: { legalName: 'Aurubis AG', country: 'DE' }, lossDate: '2023-11-02', lossPlace: 'Le Havre, France', cause: 'heavy_weather', amountUsd: 412_000,
    vessel: { name: 'CMA CGM JACQUES SAADE', imo: 'IMO9839131' }, summary: 'A stack collapsed in heavy weather and two containers were lost overboard.',
  },
};
const weather = (gust: number): WeatherRecord => ({ source: 'test', url: 'https://example.org', place: { name: 'Le Havre', country: 'France', latitude: 49.5, longitude: 0.1 },
  days: [{ date: '2023-11-02', gustMaxKmh: gust, windMaxKmh: null, precipitationMm: 10 }], retrievedAt: '2026-12-03T00:00:00Z' });
const clean = [answered('registry:claimant', { active: true, legal_name: 'Aurubis AG' }), answered('sanctions:claimant', { matched: false }), answered('sanctions:vessel', { matched: false })];

test('a covered heavy-weather loss with a gale on record is paid, less the deductible', () => {
  const plan = planClaimChecks(claim);
  assert.deepEqual(plan.map((c) => c.id), ['registry:claimant', 'sanctions:claimant', 'sanctions:vessel', 'weather:loss', 'fraud:claim']);
  const d = decideClaim(claim, plan, clean, weather(126.7));
  assert.equal(d.decision, 'PAY');
  assert.equal(d.payableUsd, 402_000);
});

test('heavy weather on a calm day is referred, and a sanctioned vessel is denied', () => {
  const plan = planClaimChecks(claim);
  assert.deepEqual(decideClaim(claim, plan, clean, weather(42)).hits.map((h) => h.rule), ['C-WEATHER-CONTRADICTS']);
  const sanctioned = [...clean.slice(0, 2), answered('sanctions:vessel', { matched: true, lists: 'OFAC SDN' })];
  assert.equal(decideClaim(claim, plan, sanctioned, weather(126.7)).decision, 'DENY');
});

test('a required check without an answer refers the claim; a missing optional one does not', () => {
  const plan = planClaimChecks(claim);
  const d = decideClaim(claim, plan, clean.slice(1), weather(126.7));
  assert.deepEqual(d.hits.map((h) => h.rule), ['C-EVIDENCE-MISSING']);
  assert.equal(d.unknowns.length, 3);
});
