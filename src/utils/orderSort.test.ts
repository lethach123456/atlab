import assert from 'node:assert/strict';
import test from 'node:test';
import type { DentalOrder } from '../types/dental';
import {
  compareDentalOrders,
  DEFAULT_ORDER_SORT_DIRECTION,
  DEFAULT_ORDER_SORT_FIELD,
  sortDentalOrders,
  sortOrdersForInvoicePdf,
} from './orderSort';

const order = (overrides: Partial<DentalOrder> & { id: string }): DentalOrder => ({
  clinicName: 'Lăng Cô',
  monthYear: '11/2026',
  totalAmount: 1_000_000,
  warrantyCode: overrides.id,
  patientName: 'An',
  phone: '',
  clinicAddress: '',
  material: 'Zirconia',
  warrantyPeriod: '15 năm',
  warrantyYears: 15,
  orderDate: '01/11/2026',
  teeth: '11',
  teethCount: 1,
  toothForm: '',
  unitPrice: 1_000_000,
  status: '',
  createdAt: 100,
  ...overrides,
});

test('default sort is createdAt desc with numeric id as tie-breaker', () => {
  assert.equal(DEFAULT_ORDER_SORT_FIELD, 'createdAt');
  assert.equal(DEFAULT_ORDER_SORT_DIRECTION, 'desc');

  const older = order({ id: 'b', createdAt: 10 });
  const newer = order({ id: 'a', createdAt: 20 });
  const sameNewerId = order({ id: 'order_2', createdAt: 20 });
  const sameOlderId = order({ id: 'order_10', createdAt: 20 });
  const sorted = sortDentalOrders([older, sameOlderId, sameNewerId, newer]);
  assert.deepEqual(sorted.map((row) => row.id), ['order_10', 'order_2', 'a', 'b']);
  assert.ok(compareDentalOrders(newer, older) < 0);
  assert.ok(compareDentalOrders(sameOlderId, sameNewerId) < 0);
});

test('direction also flips the id tie-breaker, and input is not mutated', () => {
  const first = order({ id: 'order_2', createdAt: 20 });
  const second = order({ id: 'order_10', createdAt: 20 });
  const input = [first, second];
  const asc = sortDentalOrders(input, 'createdAt', 'asc');
  assert.deepEqual(asc.map((row) => row.id), ['order_2', 'order_10']);
  assert.deepEqual(input.map((row) => row.id), ['order_2', 'order_10']);
  const desc = sortDentalOrders(input, 'createdAt', 'desc');
  assert.deepEqual(desc.map((row) => row.id), ['order_10', 'order_2']);
});

test('orderDate, amount, teeth, and Vietnamese name fields match the Orders screen rules', () => {
  const late = order({ id: 'late', orderDate: '15/11/2026', createdAt: 1 });
  const early = order({ id: 'early', orderDate: '02/11/2026', createdAt: 9 });
  assert.deepEqual(sortDentalOrders([late, early], 'orderDate', 'desc').map((row) => row.id), ['late', 'early']);

  const cheap = order({ id: 'cheap', totalAmount: 100, teethCount: 8 });
  const pricey = order({ id: 'pricey', totalAmount: 500, teethCount: 2 });
  assert.deepEqual(sortDentalOrders([cheap, pricey], 'totalAmount', 'desc').map((row) => row.id), ['pricey', 'cheap']);
  assert.deepEqual(sortDentalOrders([cheap, pricey], 'teethCount', 'desc').map((row) => row.id), ['cheap', 'pricey']);

  const a = order({ id: '1', patientName: 'Ấn', clinicName: 'Tâm An', warrantyCode: 'BH-2' });
  const b = order({ id: '2', patientName: 'An', clinicName: 'Lăng Cô', warrantyCode: 'BH-10' });
  assert.deepEqual(sortDentalOrders([a, b], 'patientName', 'asc').map((row) => row.id), ['2', '1']);
  assert.deepEqual(sortDentalOrders([a, b], 'clinicName', 'asc').map((row) => row.id), ['2', '1']);
  assert.deepEqual(sortDentalOrders([a, b], 'warrantyCode', 'asc').map((row) => row.id), ['2', '1']);
  assert.deepEqual(sortDentalOrders([a, b], 'id', 'asc').map((row) => row.id), ['1', '2']);
});

test('invoice PDF rows sort by orderDate asc, then warrantyCode, then createdAt, then id', () => {
  const late = order({ id: 'z', orderDate: '05/11/2026', warrantyCode: 'UC11510', createdAt: 1 });
  const earlyB = order({ id: 'b', orderDate: '01/11/2026', warrantyCode: 'UC11506', createdAt: 5 });
  const earlyA = order({ id: 'a', orderDate: '01/11/2026', warrantyCode: 'UC11503', createdAt: 9 });
  const midDash = order({ id: 'd', orderDate: '03/11/2026', warrantyCode: 'T11-052', createdAt: 2 });
  const midDashFirst = order({ id: 'c', orderDate: '03/11/2026', warrantyCode: 'T11-051', createdAt: 8 });
  const sameCodeNewer = order({ id: 'e2', orderDate: '02/11/2026', warrantyCode: 'NS1', createdAt: 20 });
  const sameCodeOlder = order({ id: 'e1', orderDate: '02/11/2026', warrantyCode: 'NS1', createdAt: 3 });
  const missing = order({ id: 'missing', orderDate: '', warrantyCode: 'ZZ', createdAt: 1 });
  const invalid = order({ id: 'bad', orderDate: 'không rõ', warrantyCode: 'AA', createdAt: 1 });
  const input = [late, earlyB, missing, midDash, sameCodeNewer, invalid, earlyA, midDashFirst, sameCodeOlder];
  const sorted = sortOrdersForInvoicePdf(input);
  assert.deepEqual(sorted.map((row) => row.id), ['a', 'b', 'e1', 'e2', 'c', 'd', 'z', 'bad', 'missing']);
  assert.deepEqual(input.map((row) => row.id), ['z', 'b', 'missing', 'd', 'e2', 'bad', 'a', 'c', 'e1']);
});
