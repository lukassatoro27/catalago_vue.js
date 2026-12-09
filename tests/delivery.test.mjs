import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/delivery.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText;
const delivery = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const atSP = (hour, minute = 0, second = 0) => new Date(Date.UTC(2026, 10, 4, hour + 3, minute, second));
const periods = [
  {id: '1', period_name: 'Manhã', start_time: '08:00:00', end_time: '12:00:00'},
  {id: '2', period_name: 'Tarde', start_time: '12:00:00', end_time: '17:00:00'},
  {id: '3', period_name: 'Noite', start_time: '17:00:00', end_time: '21:00:00'},
];

test('Shopping uses inclusive minute cutoffs for morning, afternoon and night', () => {
  for (const [period, hour] of [['Manhã', 10], ['Tarde', 16], ['Noite', 18]]) {
    assert.equal(delivery.isPeriodAvailableForToday(period, atSP(hour, 0, 59), 'Campinas', 'SP'), true);
    assert.equal(delivery.isPeriodAvailableForToday(period, atSP(hour, 1), 'Campinas', 'SP'), false);
  }
  assert.equal(delivery.validateCutoffAtSubmit('2026-11-04', atSP(18)).ok, true);
  assert.equal(delivery.validateCutoffAtSubmit('2026-11-04', atSP(18, 1)).ok, false);
});

test('same-day night requires authoritative Campinas/SP; future night remains available', () => {
  const list = city => delivery.getValidPeriodsForDate(periods, '2026-11-04', atSP(17), city, 'SP');
  assert.deepEqual(list('Campinas').map(p => p.id), ['3']);
  assert.deepEqual(list('Valinhos'), []);
  assert.equal(delivery.isCampinasSP('  CAMPINAS ', 'sp'), true);
  assert.equal(delivery.isCampinasSP('Campinas', 'RJ'), false);
  assert.equal(delivery.validatePeriodAtSubmit(periods[2], '2026-11-04', atSP(17), 'Valinhos', 'SP').ok, false);
  assert.deepEqual(delivery.getValidPeriodsForDate(periods, '2026-11-05', atSP(21), 'Valinhos', 'SP'), periods);
});

test('date arithmetic follows Sao Paulo day boundaries and does not auto-replace past dates', () => {
  assert.equal(delivery.getTodayStrSP(new Date('2026-11-05T02:59:00Z')), '2026-11-04');
  assert.equal(delivery.getTodayStrSP(new Date('2026-11-05T03:00:00Z')), '2026-11-05');
  assert.equal(delivery.getEarliestDeliveryDate(atSP(18)), '2026-11-04');
  assert.equal(delivery.getEarliestDeliveryDate(atSP(18, 1)), '2026-11-05');
  assert.equal(delivery.getTomorrowStrSP(new Date('2026-12-31T22:00:00Z')), '2027-01-01');
  assert.equal(delivery.isPastDate('2026-11-03', atSP(9)), true);
  assert.equal(delivery.isPastDate('2026-11-04', atSP(9)), false);
});

test('canonical display times replace legacy row times; Amanhã is not a period option', () => {
  assert.deepEqual(periods.map(delivery.getPeriodDisplayRange), ['08:00 - 13:00', '13:00 - 18:00', '18:00 - 22:00']);
  const withTomorrow = [...periods, {id: '4', period_name: 'Amanhã'}];
  assert.deepEqual(delivery.getValidPeriodsForDate(withTomorrow, '2026-11-05', atSP(8), 'Campinas', 'SP'), periods);
  assert.deepEqual(delivery.getValidPeriodsForDate(periods, '2026-11-04', atSP(18, 1), 'Campinas', 'SP'), []);
});

test('Sunday pause is configurable; daily pause expires on the next Sao Paulo day', () => {
  const sunday = new Date('2026-11-08T12:00:00Z');
  assert.equal(delivery.isSundaySalesBlocked(true, sunday), true);
  assert.equal(delivery.isSundaySalesBlocked(false, sunday), false);
  assert.equal(delivery.isSundaySalesBlocked(true, new Date('2026-11-09T03:00:00Z')), false);
  assert.equal(delivery.parseSundayBlockConfig(' TRUE '), true);
  assert.equal(delivery.parseSundayBlockConfig('1'), false);
  const config = delivery.parseDailyBlockConfig('{"enabled":true,"valid_date":"2026-11-04"}');
  assert.equal(delivery.isDailySalesBlocked(config, atSP(12)), true);
  assert.equal(delivery.isDailySalesBlocked(config, new Date('2026-11-05T03:00:00Z')), false);
  assert.deepEqual(delivery.parseDailyBlockConfig('invalid'), {enabled: false, validDate: null});
});

test('express suspension supports global and inclusive open/closed date ranges', () => {
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-04', {is_disabled: false}), false);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-04', {is_disabled: true}), true);
  const range = {is_disabled: true, disabled_from: '2026-11-04', disabled_until: '2026-11-06'};
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-03', range), false);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-04', range), true);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-06', range), true);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-07', range), false);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-04', {is_disabled: true, disabled_until: '2026-11-04'}), true);
  assert.equal(delivery.isExpressDeliveryDisabled('2026-11-04', {is_disabled: true, disabled_from: '2026-11-04'}), true);
});

test('express replaces normal freight once and produces Shopping metadata types', () => {
  assert.deepEqual(delivery.selectedShipping(20, 35, false), {amount: 20, deliveryType: 'standard', expressShipping: 0, shippingType: 'business-days'});
  assert.deepEqual(delivery.selectedShipping(20, 35, true), {amount: 35, deliveryType: 'express', expressShipping: 35, shippingType: 'express'});
  assert.deepEqual(delivery.selectedShipping(20, 0, true), {amount: 20, deliveryType: 'standard', expressShipping: 0, shippingType: 'business-days'});
  assert.equal(delivery.selectedShipping(0, 35, false).amount, 0);
  assert.throws(() => delivery.selectedShipping(NaN, 35, false), /Frete/);
});
