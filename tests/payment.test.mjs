import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/payment.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText;
function isolated(invoke, browser = {}) {
  const module = {exports: {}};
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require: name => {assert.equal(name, './supabase'); return {db: () => ({functions: {invoke}})};},
    setTimeout, clearTimeout, Response, ...browser,
  }, {filename: 'payment.ts'});
  return module.exports;
}

test('HTTP errors expose the business reason and safe context, keeping the Response readable', async () => {
  const response = Response.json({message: 'Cupom não aplicável a este pedido.', code: 'COUPON_MISMATCH', field: 'coupon_code', stack: 'private', access_token: 'private'}, {status: 422});
  let calls = 0;
  const api = isolated(async () => {calls++; return {data: null, error: {name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: response}};});
  await assert.rejects(api.invokePayment('validate-first-purchase', {}), error => {
    assert.equal(error.message, 'Cupom não aplicável a este pedido.');
    assert.equal(error.code, 'COUPON_MISMATCH');
    assert.equal(error.status, 422);
    assert.equal(JSON.stringify(error.context), JSON.stringify({functionName: 'validate-first-purchase', status: 422, code: 'COUPON_MISMATCH', field: 'coupon_code'}));
    assert.equal('access_token' in error, false);
    return true;
  });
  assert.equal(response.bodyUsed, false);
  assert.equal((await response.json()).code, 'COUPON_MISMATCH');
  assert.equal(calls, 1);
});
test('successful HTTP responses with a business error still reject with its code', async () => {
  const api = isolated(async () => ({data: {error: {code: 'INVALID_COUPON', message: 'Este cupom está inativo.'}, debug: {secret: 'private'}}, error: null}));
  await assert.rejects(api.invokePayment('validate-coupon', {}), error => {
    assert.equal(error.message, 'Este cupom está inativo.');
    assert.equal(error.code, 'INVALID_COUPON');
    assert.equal(error.status, undefined);
    assert.equal('debug' in error.context, false);
    return true;
  });
});
test('an explicit ok=false result is not returned as success', async () => {
  const api = isolated(async () => ({data: {ok: false, code: 'TOTAL_MISMATCH', message: 'O total do pedido foi atualizado.'}, error: null}));
  await assert.rejects(api.invokePayment('process-payment', {}), error => error.code === 'TOTAL_MISMATCH' && error.message === 'O total do pedido foi atualizado.');
});
test('only an explicit backend flag establishes that no charge was created', async () => {
  const explicit = isolated(async () => ({data: {error:'INVALID_TOKEN', message:'Cartão não validado.', payment_created:false}, error:null}));
  await assert.rejects(explicit.invokePayment('process-payment', {}), error => error.paymentCreated === false);
  const unknown = isolated(async () => ({data:null, error:{context:Response.json({error:'INVALID_TOKEN'}, {status:400})}}));
  await assert.rejects(unknown.invokePayment('process-payment', {}), error => error.paymentCreated === undefined);
});
test('non-JSON HTTP errors do not expose HTML or the generic SDK status message', async () => {
  const api = isolated(async () => ({data: null, error: {message: 'Edge Function returned a non-2xx status code', context: new Response('<html>private stack</html>', {status: 500})}}));
  await assert.rejects(api.invokePayment('generate-pix', {}), error => {
    assert.equal(error.status, 500);
    assert.equal(error.message, 'Não foi possível concluir a operação. Tente novamente.');
    return true;
  });
});
test('public messages redact credentials and discard stack traces', () => {
  const api = isolated(async () => ({}));
  const result = api.getPaymentErrorMessage('Falha Bearer abc.def.ghi access_token=tokenprivado APP_USR-123456789-abcdefghi');
  assert.ok(!result.includes('abc.def.ghi'));
  assert.ok(!result.includes('tokenprivado'));
  assert.ok(!result.includes('APP_USR-'));
  assert.ok(!api.getPaymentErrorMessage('Falha: {"access_token":"another-private-token"}').includes('another-private-token'));
  assert.equal(api.getPaymentErrorMessage('Failure\n at private/path.js:42', 'Falha segura.'), 'Falha segura.');
});
test('success preserves request payload and returned data and invokes only once', async () => {
  const body = Object.freeze({orderId: 'order-test', amount: 108, token: 'opaque-card-token'});
  const data = {payment_id: 'payment-test', status: 'pending'}, calls = [];
  const api = isolated(async (name, options) => {calls.push({name, body: options.body}); return {data, error: null};});
  assert.equal(await api.invokePayment('process-payment', body), data);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body, body);
  assert.equal(calls[0].name, 'process-payment');
});
test('network errors are not retried automatically', async () => {
  let calls = 0;
  const api = isolated(async () => {calls++; return {data: null, error: {name: 'FunctionsFetchError', message: 'Failed to fetch'}};});
  await assert.rejects(api.invokePayment('generate-pix', {}), error => error.message.includes('conectar ao serviço'));
  assert.equal(calls, 1);
});
test('SDK recovers from a failed public-key request, then shares its instance', async () => {
  let calls = 0, instances = 0;
  const window = {MercadoPago: function (key, options) {instances++; this.key = key; this.locale = options.locale; this.bricks = () => ({});}};
  const api = isolated(async () => {
    calls++;
    return calls === 1 ? {data: null, error: {context: Response.json({message: 'Temporariamente indisponível.'}, {status: 503})}}
      : {data: {publicKey: 'PUBLIC_TEST_KEY'}, error: null};
  }, {window, document: {}});
  await assert.rejects(api.mercadoPagoSdk(), /Temporariamente indisponível/);
  const [first, second] = await Promise.all([api.mercadoPagoSdk(), api.mercadoPagoSdk()]);
  assert.equal(first, second);
  assert.equal(first.locale, 'pt-BR');
  assert.equal(calls, 2);
  assert.equal(instances, 1);
});
test('failed SDK download is removed and manual retry loads a fresh script', async () => {
  const window = {};
  let scripts = 0, removed = 0;
  const document = {
    createElement: tag => {assert.equal(tag, 'script'); return {remove: () => {removed++;}};},
    head: {appendChild: script => {
      scripts++;
      assert.equal(script.src, 'https://sdk.mercadopago.com/js/v2');
      queueMicrotask(() => {
        if (scripts === 1) script.onerror();
        else {window.MercadoPago = function () {this.bricks = () => ({});}; script.onload();}
      });
    }},
  };
  const api = isolated(async () => ({data: {publicKey: 'PUBLIC_TEST_KEY'}, error: null}), {window, document});
  await assert.rejects(api.mercadoPagoSdk(), /carregar o formulário/);
  assert.ok(await api.mercadoPagoSdk());
  assert.equal(scripts, 2);
  assert.equal(removed, 1);
});
