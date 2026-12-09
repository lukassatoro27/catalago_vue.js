import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/checkout.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { paymentStage, parsePixResult, createdOrderData, verifyOrderTotal } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

test('Pix local Edge and native Mercado Pago have distinct image/text contracts', () => {
  const image = 'aW1hZ2Vt';
  const pix = '000201PIX-TESTE';
  for (const response of [
    { qr_code: image, pix_code: pix, payment_id: '11', resume_token: 'recovery' },
    { data: { qr_code_base64: image, qr_code: pix, id: '11' } },
    { point_of_interaction: { transaction_data: { qr_code_base64: image, qr_code: pix } }, id: '11' },
  ]) {
    const parsed = parsePixResult(response);
    assert.equal(parsed.paid, false);
    assert.equal(parsed.pix.qr_code, `data:image/png;base64,${image}`);
    assert.equal(parsed.pix.pix_code, pix);
  }
});

test('already approved Pix does not require another QR code', () => {
  assert.deepEqual(parsePixResult({ already_paid: true, status: 'approved', resume_token: 'r' }), { paid: true, resume_token: 'r' });
  assert.throws(() => parsePixResult({ already_paid: true }), /QR Code/);
});

test('unknown, pending and authorized responses are never classified as paid', () => {
  assert.equal(paymentStage({ success: true, id: '1' }), 'idle');
  assert.equal(paymentStage({ status: 'pending' }), 'pending');
  assert.equal(paymentStage({ status: 'authorized', mapped_status: 'aprovado' }), 'processing');
  assert.equal(paymentStage({ data: { payment_status: 'pago' } }), 'approved');
  assert.equal(paymentStage({ status: 'rejected' }), 'rejected');
});

test('copy/paste Pix remains usable if only the bitmap is invalid or absent', () => {
  assert.equal(parsePixResult({ qr_code: '000201123456', pix_code: '000201123456' }).pix.qr_code, '');
  assert.equal(parsePixResult({ qr_code: 'https://example.invalid/image.png', pix_code: '000201ABC' }).pix.qr_code, '');
  assert.equal(parsePixResult({ pix_code: '000201ABC', resume_token: 'r' }).pix.resume_token, 'r');
  assert.throws(() => parsePixResult({ qr_code_base64: 'aW1hZ2Vt' }), /QR Code/);
});

test('cancelled, rejected or expired Pix is not displayed as payable', () => {
  for(const status of ['cancelled','rejected']) {
    const result = parsePixResult({ status, qr_code:'aW1hZ2Vt', pix_code:'000201ABC' });
    assert.equal(result.terminal, status);
    assert.equal('pix' in result, false);
  }
  const overdue = parsePixResult({status:'pending', pix_code:'000201ABC', expiration_date:'2000-01-01T00:00:00Z'});
  assert.equal(overdue.expired, true);
  assert.equal('pix' in overdue, false);
  assert.equal('terminal' in overdue, false, 'the local clock cannot authorize a new charge');
});

test('order return accepts object or exactly one row and rejects ambiguous responses', () => {
  assert.equal(createdOrderData({ id: 'order-1' }).id, 'order-1');
  assert.equal(createdOrderData([{ id: 'order-1' }]).id, 'order-1');
  assert.throws(() => createdOrderData([{ id: 'a' }, { id: 'b' }]), /identificador/);
  assert.throws(() => createdOrderData({ total_amount: 10 }), /identificador/);
});

test('payment remains blocked if server total or coupon differs', () => {
  const order = { total_amount: '108.00', metadata: { coupon_code: 'PROMO90', discount_amount: 12 } };
  assert.equal(verifyOrderTotal(order, 108, 'promo90', 12), 108);
  assert.throws(() => verifyOrderTotal(order, 110, 'PROMO90', 10), /difere/);
  assert.throws(() => verifyOrderTotal(order, 108, null, 12), /difere/);
  assert.throws(() => verifyOrderTotal({ ...order, total_amount: null }, 108, 'PROMO90', 12), /difere/);
  assert.throws(() => verifyOrderTotal({ ...order, metadata: { coupon_code: 'OUTRO', discount_amount: 12 } }, 108, 'PROMO90', 12), /difere/);
});
