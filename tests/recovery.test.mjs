import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const compile = source => ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText;
const url = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const checkoutUrl = url(compile(readFileSync(new URL('../src/lib/checkout.ts', import.meta.url), 'utf8')));
const source = readFileSync(new URL('../src/lib/recovery.ts', import.meta.url), 'utf8');
const recovery = await import(url(compile(source).replace("from './checkout'", `from '${checkoutUrl}'`)));
const {PIX_RESUME_KEY, savePixResume, getPixResume, clearPixResume, getRecoveryState} = recovery;
const memory = () => {
  const values = new Map();
  return {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key)};
};
const ref = {orderId: 'order-1', resumeToken: 'server-issued-secret', paymentId: '12345', createdAt: 1700000000000};

test('resume storage persists only the minimal authorized reference and survives reload reads', () => {
  const storage = memory();
  assert.equal(PIX_RESUME_KEY, 'catalogo_sdf_pix_resume');
  assert.equal(savePixResume({...ref, email: 'private@example.invalid', cpf: 'DO-NOT-STORE', pix: {qr_code: 'DO-NOT-STORE'}}, storage), true);
  assert.deepEqual(JSON.parse(storage.getItem(PIX_RESUME_KEY)), ref);
  assert.deepEqual(getPixResume(storage), ref);
});

test('corrupt, incomplete and unsafe reference shapes are discarded', () => {
  for (const input of ['not JSON', '[]', '{}', JSON.stringify({...ref, resumeToken: ''}), JSON.stringify({...ref, createdAt: -1}), JSON.stringify({...ref, paymentId: {id: 'x'}}), JSON.stringify({...ref, orderId: '../other'})]) {
    const storage = memory(); storage.setItem(PIX_RESUME_KEY, input);
    assert.equal(getPixResume(storage), null);
    assert.equal(storage.getItem(PIX_RESUME_KEY), null);
  }
});

test('blocked storage is graceful and a stale tab cannot clear a different order', () => {
  const broken = {getItem: () => {throw Error('blocked');}, setItem: () => {throw Error('blocked');}, removeItem: () => {throw Error('blocked');}};
  assert.equal(getPixResume(broken), null);
  assert.equal(savePixResume(ref, broken), false);
  assert.doesNotThrow(() => clearPixResume(undefined, broken));
  const storage = memory(); savePixResume(ref, storage);
  clearPixResume('other-order', storage);
  assert.deepEqual(getPixResume(storage), ref);
  clearPixResume('order-1', storage);
  assert.equal(getPixResume(storage), null);
});

test('recovery requires the exact requested order before accepting payment or QR', () => {
  assert.throws(() => getRecoveryState({order_id: 'order-2', paid: true}, 'order-1'), /corresponde/);
  assert.throws(() => getRecoveryState({paid: true}, 'order-1'), /corresponde/);
  assert.throws(() => getRecoveryState({order_id: 'order-1', paid: true, cancelled: true}, 'order-1'), /inconsistente/);
  assert.equal(getRecoveryState({order_id: 'order-1', paid: true, payment_status: 'paid'}, 'order-1').kind, 'paid');
  assert.equal(getRecoveryState({order_id: 'order-1', cancelled: true, order_status: 'cancelled'}, 'order-1').kind, 'cancelled');
});

test('an existing Pix uses the shared bitmap and copy/paste contract', () => {
  const response = {order_id: 'order-1', paid: false, payment_status: 'pending', pix: {payment_id: 12345, status: 'pending', qr_code: 'aW1hZ2Vt', pix_code: '000201MOCK', expiration_date: '2099-01-01T00:00:00Z'}};
  const state = getRecoveryState(response, 'order-1');
  assert.equal(state.kind, 'pending');
  assert.equal(state.pix.payment_id, '12345');
  assert.equal(state.pix.qr_code, 'data:image/png;base64,aW1hZ2Vt');
  assert.equal(state.pix.pix_code, '000201MOCK');
  assert.equal(getRecoveryState({data: response}, 'order-1').kind, 'pending');
  assert.equal(getRecoveryState({...response, pix: {...response.pix, qr_code: null}}, 'order-1').pix.qr_code, '');
});

test('regeneration flags and database updates never prove payment or enable another charge', () => {
  for (const extra of [{can_regenerate: true}, {dbUpdated: true}, {pix_expired: true}, {payment_status: 'failed'}]) {
    const state = getRecoveryState({order_id: 'order-1', paid: false, pix: null, ...extra}, 'order-1');
    assert.equal(state.kind, 'unavailable');
    assert.equal('can_regenerate' in state, false);
  }
});

test('expired, terminal and invalid recovered Pix are not presented as payable', () => {
  const pix = {payment_id: '12345', status: 'pending', pix_code: '000201MOCK'};
  assert.equal(getRecoveryState({order_id: 'order-1', pix: {...pix, expiration_date: '2000-01-01T00:00:00Z'}}, 'order-1').reason, 'expired');
  assert.equal(getRecoveryState({order_id: 'order-1', pix: {...pix, status: 'cancelled'}}, 'order-1').kind, 'unavailable');
  assert.equal(getRecoveryState({order_id: 'order-1', pix: {...pix, pix_code: 'bad'}}, 'order-1').reason, 'invalid_pix');
});
