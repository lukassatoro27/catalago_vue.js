import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {parse,compileScript} from '@vue/compiler-sfc';
import ts from 'typescript';

// All customer/order/coupon/SDK data below are synthetic. PROMO90 is just a
// sample code: these tests do not assert its rate or eligibility in production.
// jsdom does not load external resources; fetch is explicitly prohibited.
const dom=new JSDOM('<!doctype html><html><body></body></html>',{
  url:'https://catalog.example.test/',pretendToBeVisual:true
});
for(const name of ['window','document','navigator','Node','Document','DocumentFragment','ShadowRoot','Element','HTMLElement','SVGElement','Event','CustomEvent','history','location']){
  Object.defineProperty(globalThis,name,{configurable:true,value:name==='window'?dom.window:dom.window[name]});
}
globalThis.fetch=async()=>{throw Error('Network is forbidden in checkout integration tests.');};
const require=createRequire(import.meta.url);
// Import the DOM runtime only after document/window exist.
const Vue=require('vue');
const Router=require('vue-router');
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PRODUCT_ID='10000000-0000-4000-8000-000000000001';
const SECOND_PRODUCT_ID='10000000-0000-4000-8000-000000000002';
const ORDER_ID='order-test-0001';
const FUTURE_DATE='2099-12-31';
const SERVER_TIME='2026-12-09T15:00:00.000Z';

function fixture(responses={}){
  const state={calls:[],queries:[],sdk:[],unmounted:0,statusChecks:0,serverMismatch:false};
  const product={id:PRODUCT_ID,slug:'produto-de-teste',nome:'Produto de teste',preco:100,promo_preco:null,
    imagem:'https://catalog.example.test/fixture.png',ativo:true,categorias:['Teste'],estoque:20,max_installments:3};
  const products=[product,{...product,id:SECOND_PRODUCT_ID,slug:'outro-produto',nome:'Outro produto de teste',preco:50}];
  const coupon={code:'PROMO90',discount_type:'percentage',discount_value:10,max_discount:10,active:true,
    is_first_purchase:false,require_cpf_validation:false,allow_promotional_products:null,
    start_date:null,expiry_date:null,min_value:null,copy_count:null,use_count:null,final_use_count:null};
  const period={id:'period-test',period_name:'Tarde',start_time:'13:00',end_time:'18:00',is_active:true};
  const pix={status:'pending',payment_id:'pix-test',pix_code:'000201LOCAL_TEST_ONLY',qr_code:'aGVsbG8=',resume_token:'local-resume-test'};
  const db={
    auth:{async getSession(){return {data:{session:null},error:null};}},
    from(table){
      const filters=[];
      const queryState={table,select:null,filters,order:[],limit:null};
      const result=()=>{
        state.queries.push(queryState);
        if(table==='produtos_novo'){
          const identifier=filters.find(([field])=>['id','slug'].includes(field));
          assert.ok(identifier);assert.ok(filters.some(([field,value])=>field==='ativo'&&value===true));
          return {data:products.find(item=>item[identifier[0]]===identifier[1])||null,error:null};
        }
        if(table==='delivery_periods')return {data:[period],error:null};
        if(table==='coupons'){
          assert.ok(filters.some(([field,value])=>field==='code'&&value==='PROMO90'));
          return {data:Object.fromEntries(queryState.select.split(',').map(field=>[field,coupon[field]])),error:null};
        }
        if(table==='system_settings'){
          assert.equal(queryState.select,'key,value');
          assert.deepEqual(Array.from(filters.find(([field])=>field==='key')[1]),['bloquear_vendas_domingo','bloquear_vendas_hoje']);
          return {data:[{key:'bloquear_vendas_domingo',value:'false'},{key:'bloquear_vendas_hoje',value:'{"enabled":false}'}],error:null};
        }
        if(table==='express_delivery_settings'){
          assert.equal(queryState.limit,1);assert.equal(queryState.order[0][0],'created_at');
          return {data:{is_disabled:false,disabled_from:null,disabled_until:null},error:null};
        }
        if(table==='profiles'){
          assert.equal(queryState.select,'id');assert.equal(queryState.limit,1);
          assert.ok(filters.some(([field,value])=>field==='role'&&value==='vendedor'));
          return {data:{id:'seller-test'},error:null};
        }
        throw Error(`Unexpected table ${table}`);
      };
      return {
        select(fields){queryState.select=fields;return this;},
        eq(field,value){filters.push([field,value]);return this;},in(field,value){filters.push([field,value]);return this;},
        order(...args){queryState.order.push(args);return this;},limit(value){queryState.limit=value;return this;},
        async maybeSingle(){return result();},then(resolve,reject){return Promise.resolve(result()).then(resolve,reject);}
      };
    },
    async rpc(name,payload){
      state.calls.push({name,payload});assert.equal(name,'create_order_catalogo');
      // Simulated server computes from its own fixture prices and freight, not
      // from the browser's p_total_amount or metadata.subtotal.
      const subtotal=payload.p_items.reduce((sum,item)=>sum+products.find(product=>product.id===item.product_id).preco*item.quantity,0);
      const freight=payload.p_delivery_type==='express'?35:20;
      const discount=payload.p_metadata.coupon_code==='PROMO90'?Math.min((subtotal+freight)*0.1,10):0;
      return {data:{id:ORDER_ID,total_amount:subtotal+freight-discount+(state.serverMismatch?10:0),
        metadata:{coupon_code:discount?'PROMO90':null,discount_amount:discount}},error:null};
    },
    functions:{async invoke(name,{body}){
      state.calls.push({name,payload:body});
      if(Object.hasOwn(responses,name)){
        const response=responses[name];
        return {data:await (typeof response==='function'?response(body,state):response),error:null};
      }
      const data={
        'get-server-time':{now:SERVER_TIME},
        'validate-delivery-cep':{valid:true,served:true,shippingCost:20,expressPrice:35,city:'Campinas',state:'SP',street:'Rua de Teste',neighborhood:'Bairro de Teste'},
        'get-mp-public-key':{publicKey:'PUBLIC_KEY_LOCAL_TEST'},
        'generate-pix':pix,
        'process-payment':{status:'approved',payment_id:'card-test'},
        'sync-ecommerce-cartinha':{success:true},
        'verify-mp-payment':{order_id:ORDER_ID,payment_status:'paid'}
      };
      if(name==='recover-checkout')return {data:++state.statusChecks===1
        ? {order_id:ORDER_ID,paid:false,payment_status:'pending',pix}
        : {order_id:ORDER_ID,paid:true,payment_status:'paid'},error:null};
      assert.ok(Object.hasOwn(data,name),`Unexpected invocation ${name}`);
      return {data:data[name],error:null};
    }}
  };
  dom.window.MercadoPago=class {
    constructor(key,options){assert.equal(key,'PUBLIC_KEY_LOCAL_TEST');assert.equal(options.locale,'pt-BR');}
    bricks(){return {create:async(name,containerId,settings)=>{
      assert.equal(name,'cardPayment');
      state.sdk.push({containerId,settings});
      const host=document.getElementById(containerId);assert.ok(host);
      const submit=document.createElement('button');submit.type='button';submit.textContent='Pagar cartão simulado';
      submit.addEventListener('click',()=>{
        state.submission=settings.callbacks.onSubmit({
          token:'card-token-local-test',payment_method_id:'visa',issuer_id:1234,installments:2,
          payer:{email:'comprador@example.test',identification:{type:'CPF',number:'12345678909'}},
          transaction_amount:1 // The real parent must use the confirmed order total instead.
        });
        state.submission.catch(error=>{state.submitError=error;});
      });
      host.appendChild(submit);settings.callbacks.onReady();
      return {async unmount(){state.unmounted++;host.replaceChildren();}};
    }};}
  };
  return {state,db};
}

function sourceLoader(db){
  const cache=new Map();
  const context=vm.createContext({
    window:dom.window,document,navigator,console,Error,Date,Intl,URL,URLSearchParams,
    localStorage:dom.window.localStorage,
    crypto:{randomUUID},setTimeout,clearTimeout,setInterval,clearInterval,fetch:globalThis.fetch
  });
  function load(filename){
    if(filename.endsWith('.css'))return {};
    if(filename.endsWith('/lib/supabase.ts'))return {db:()=>db};
    // Decorative store chrome is outside the payment interaction under test.
    if(/\/components\/Store(?:Header|Footer)\.vue$/.test(filename))return {__esModule:true,default:{render:()=>null}};
    if(cache.has(filename))return cache.get(filename).exports;
    let source=readFileSync(filename,'utf8');
    if(filename.endsWith('.vue')){
      const {descriptor,errors}=parse(source,{filename});assert.equal(errors.length,0);
      source=compileScript(descriptor,{id:path.basename(filename),inlineTemplate:true}).content;
    }
    const output=ts.transpileModule(source,{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
    }).outputText;
    const module={exports:{}};cache.set(filename,module);
    const localRequire=specifier=>{
      if(specifier==='vue')return Vue;
      if(specifier==='vue-router')return Router;
      if(specifier==='lucide-vue-next')return require(specifier);
      assert.ok(specifier.startsWith('.'),`Unexpected dependency ${specifier}`);
      let target=path.resolve(path.dirname(filename),specifier);
      if(!path.extname(target))target+='.ts';
      assert.ok(target.startsWith(path.join(ROOT,'src')+path.sep));
      return load(target);
    };
    vm.runInContext(`(function(require,module,exports){${output}\n})`,context,{filename})(localRequire,module,module.exports);
    return module.exports;
  }
  return load;
}

async function flush(){for(let i=0;i<8;i++){await Vue.nextTick();await new Promise(resolve=>setImmediate(resolve));}}
const visible=node=>Boolean(node)&&!node.closest('[hidden],dialog:not([open])');
const text=()=>{
  const copy=document.body.cloneNode(true);
  copy.querySelectorAll('[hidden],dialog:not([open])').forEach(node=>node.remove());
  return copy.textContent.replace(/\s+/g,' ').trim();
};
const button=label=>[...document.querySelectorAll('button')].find(node=>visible(node)&&label.test((node.getAttribute('aria-label')||node.textContent).trim()));
async function click(label){
  const element=button(label);assert.ok(element,`Button missing: ${label}. DOM: ${text()}`);
  assert.equal(element.matches(':disabled'),false,`Button disabled: ${label}`);
  element.click();await flush();
}
async function fill(label,value,{blur=false}={}){
  const caption=[...document.querySelectorAll('label')].find(node=>visible(node)&&node.textContent.trim().startsWith(label));
  const element=document.getElementById(label)||caption?.control||caption?.querySelector('input,select,textarea');
  assert.ok(element,`Field missing: ${label}`);assert.ok(visible(element),`Field hidden: ${label}`);
  assert.equal(element.matches(':disabled'),false,`Field disabled: ${label}`);element.value=value;
  element.dispatchEvent(new dom.window.Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}));await flush();
  if(blur){element.dispatchEvent(new dom.window.Event('blur'));await flush();}
}
async function mount(t,{serverMismatch=false,responses={},cart=null,mobile=false}={}){
  dom.window.localStorage.clear();
  Object.defineProperty(dom.window,'innerWidth',{configurable:true,value:mobile?390:1280});
  dom.window.matchMedia=query=>({media:query,matches:mobile&&query==='(max-width: 767px)',addEventListener(){},removeEventListener(){}});
  if(cart)dom.window.localStorage.setItem('catalogo_sdf_cart',JSON.stringify(cart));
  const {state,db}=fixture(responses);state.serverMismatch=serverMismatch;
  const load=sourceLoader(db);
  const Checkout=load(path.join(ROOT,'src/views/Checkout.vue')).default;
  document.body.innerHTML='<div id="app"></div>';
  const router=Router.createRouter({history:Router.createMemoryHistory(),routes:[
    {path:'/',component:{render:()=>null}},
    {path:'/catalogo',component:{render:()=>null}},
    {path:'/carrinho',component:{render:()=>null}},
    {path:'/retomar-pagamento',component:{render:()=>null}},
    {path:'/checkout',component:Checkout},
    {path:'/checkout/:id',component:Checkout}
  ]});
  await router.push(cart?'/checkout':`/checkout/${PRODUCT_ID}`);await router.isReady();
  const app=Vue.createApp({render:()=>Vue.h(Router.RouterView)});
  const errors=[];app.config.errorHandler=error=>errors.push(error);
  app.use(router);app.mount('#app');await flush();
  t.after(async()=>{app.unmount();await flush();document.body.replaceChildren();assert.equal(errors.length,0,errors[0]?.stack);});
  assert.match(text(),mobile?/Sua cartinha/:/Finalizar Compra/);
  assert.equal(document.querySelector('dialog').open,false);
  assert.equal(button(/Consultar situação/),undefined);
  assert.equal(state.calls.filter(call=>call.name==='get-server-time').length,1);
  for(const table of ['system_settings','express_delivery_settings','profiles'])assert.ok(state.queries.some(query=>query.table===table));
  return state;
}

async function deliveryAddress(){
  await fill('recipientName','Destinatário de Teste');
  await fill('recipientPhone','19999990000');
  await fill('zipCode','13000000',{blur:true});await fill('number','123');
}
async function chooseDelivery({express=false}={}){
  await fill('deliveryDate',FUTURE_DATE);
  const period=document.querySelector('input[name="deliveryPeriod"][value="period-test"]');
  assert.ok(period);assert.ok(visible(period));period.click();await flush();
  if(express){
    const toggle=document.querySelector('.shopping-express-toggle');
    assert.ok(toggle);assert.ok(visible(toggle));toggle.click();await flush();assert.equal(toggle.getAttribute('aria-pressed'),'true');
  }
}
async function deliveryAndDate(options={}){
  await deliveryAddress();await chooseDelivery(options);
}
async function buyerDetails(cpf='12345678909'){
  await fill('buyerName','Comprador de Teste');await fill('buyerPhone','19999990001');
  await fill('email','comprador@example.test');await fill('cpf',cpf);
}
async function reviewWithCoupon(state){
  await deliveryAndDate();await buyerDetails();
  await fill('Tem um cupom de desconto?','promo90');await click(/^Aplicar$/);
  assert.match(document.querySelector('.catalog-coupon-applied').textContent,/PROMO90/);
  assert.match(document.querySelector('.checkout-total').textContent,/90,00/);
  assert.equal(button(/Consultar situação/),undefined);
  assert.equal(state.calls.filter(call=>['generate-pix','process-payment'].includes(call.name)).length,0);
}

test('DOM: delivery, buyer, capped coupon and Pix pending → approved',async t=>{
  const state=await mount(t);await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);
  assert.equal(document.querySelector('dialog').open,true);assert.match(text(),/Finalizar Pagamento/);assert.equal(button(/Consultar situação/),undefined);
  const created=state.calls.find(call=>call.name==='create_order_catalogo').payload;
  assert.equal(created.p_user_id,null);assert.equal(created.p_total_amount,90);
  assert.equal(created.p_metadata.coupon_code,'PROMO90');assert.equal(created.p_metadata.discount_amount,10);
  assert.equal(created.p_metadata.subtotal,100);assert.equal(created.p_metadata.shipping_cost,0);
  assert.equal(created.p_seller_id,'seller-test');
  assert.equal(state.calls.filter(call=>call.name==='get-server-time').length,2);
  await click(/^Gerar QR Code PIX$/);
  assert.match(text(),/Aguardando a confirmação/);assert.doesNotMatch(text(),/Pagamento confirmado!/);
  assert.equal(document.querySelector('#checkout-pix-code').value,'000201LOCAL_TEST_ONLY');
  assert.equal(button(/^Cartão de Crédito$/).disabled,true);
  assert.equal(state.calls.find(call=>call.name==='generate-pix').payload.amount,90);
  await click(/^Consultar situação/);assert.doesNotMatch(text(),/Pagamento confirmado!/);
  await click(/^Consultar situação/);assert.match(text(),/Pagamento confirmado! Seu pedido foi recebido/);
  assert.equal(button(/Consultar situação/),undefined);assert.equal(button(/^Gerar QR Code PIX$/),undefined);
  assert.equal(state.calls.filter(call=>call.name==='generate-pix').length,1);
  const recoveries=state.calls.filter(call=>call.name==='recover-checkout');assert.equal(recoveries.length,2);
  for(const call of recoveries){assert.equal(call.payload.resumeToken,'local-resume-test');assert.equal(call.payload.orderId,ORDER_ID);}
  assert.equal(state.calls.some(call=>call.name==='check-payment-status'),false);
  assert.equal(dom.window.localStorage.getItem('catalogo_sdf_pix_resume'),null);
  assert.equal(document.querySelector('script[src]'),null);
});

test('DOM: divergent server total blocks payment and a duplicate order',async t=>{
  const state=await mount(t,{serverMismatch:true});await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);
  assert.match(document.querySelector('[role="alert"]').textContent,/pagamento está bloqueado/i);
  assert.equal(button(/^Gerar QR Code PIX$/),undefined);assert.equal(button(/^Cartão de Crédito$/),undefined);
  const confirm=button(/^Retomar pagamento$/);assert.equal(confirm.disabled,true);confirm.click();await flush();
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(state.calls.filter(call=>['generate-pix','process-payment'].includes(call.name)).length,0);
});

test('DOM: real CardPayment Brick forwards issuer, uses confirmed total and verifies the order',async t=>{
  const state=await mount(t,{responses:{'process-payment':{status:'pending',payment_id:'card-test'}}});
  await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);
  await click(/^Cartão de Crédito$/);assert.equal(state.sdk.length,1);
  assert.equal(state.sdk[0].settings.initialization.amount,90);
  assert.equal(state.sdk[0].settings.initialization.payer.email,'comprador@example.test');
  const paymentMethods=state.sdk[0].settings.customization.paymentMethods;
  assert.equal(paymentMethods.minInstallments,1);assert.equal(paymentMethods.maxInstallments,3);
  assert.deepEqual(Array.from(paymentMethods.types.excluded),['debit_card','prepaid_card']);
  assert.equal(button(/Consultar situação/),undefined);
  await click(/^Pagar cartão simulado$/);await state.submission;await flush();
  const paid=state.calls.find(call=>call.name==='process-payment').payload;
  assert.equal(paid.amount,90);assert.equal(paid.paymentMethodId,'visa');assert.equal(paid.issuerId,'1234');
  assert.equal(paid.installments,2);assert.equal(paid.token,'card-token-local-test');
  assert.match(paid.idempotencyKey,/^[0-9a-f-]{36}$/i);
  assert.doesNotMatch(text(),/Pagamento confirmado!/);
  await click(/^Consultar situação/);
  const verification=state.calls.find(call=>call.name==='verify-mp-payment');assert.ok(verification);
  assert.equal(verification.payload.order_id,ORDER_ID);assert.equal(Object.keys(verification.payload).length,1);
  assert.match(text(),/Pagamento confirmado!/);assert.equal(button(/Consultar situação/),undefined);
  assert.equal(state.calls.filter(call=>call.name==='process-payment').length,1);
  assert.equal(document.querySelector('input[autocomplete="cc-number"]'),null);
  assert.equal(document.querySelector('script[src]'),null);
});

test('DOM: explicit payment_created=false removes an old Pix and unlocks payment',async t=>{
  const state=await mount(t,{responses:{
    'recover-checkout':{error:'PAYMENT_NOT_CREATED',message:'Nenhuma cobrança foi criada.',payment_created:false}
  }});
  await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);await click(/^Gerar QR Code PIX$/);
  assert.ok(document.querySelector('#checkout-pix-code'));
  assert.equal(button(/^Cartão de Crédito$/).disabled,true);
  await click(/^Consultar situação/);
  assert.equal(document.querySelector('.pix-result'),null);
  assert.equal(button(/^Gerar QR Code PIX$/).disabled,false);
  assert.equal(button(/^Cartão de Crédito$/).disabled,false);
  assert.equal(button(/^PIX$/).disabled,false);
  assert.equal(button(/Consultar situação/),undefined);
  assert.match(text(),/O serviço confirmou que nenhuma cobrança foi criada/);
  assert.equal(state.calls.filter(call=>call.name==='generate-pix').length,1);
});

test('DOM: elapsed Pix stays locked despite can_regenerate and backend cancellation closes the order',async t=>{
  const state=await mount(t,{responses:{
    'generate-pix':{status:'pending',payment_id:'expired-test',pix_code:'000201LOCAL_EXPIRED_TEST',
      qr_code:'aGVsbG8=',resume_token:'expired-local-resume',expiration_date:'2000-01-01T00:00:00Z'},
    'recover-checkout':(_body,current)=>++current.statusChecks===1
      ? {order_id:ORDER_ID,paid:false,payment_status:'pending',pix_expired:true,can_regenerate:true,pix:null}
      : {order_id:ORDER_ID,paid:false,order_status:'cancelled',payment_status:'cancelled',cancelled:true}
  }});
  await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);await click(/^Gerar QR Code PIX$/);
  assert.equal(document.querySelector('.pix-result'),null);
  assert.match(text(),/O prazo informado para este Pix terminou/);
  assert.equal(button(/^Gerar QR Code PIX$/),undefined);
  assert.equal(button(/^Cartão de Crédito$/).disabled,true);
  assert.equal(button(/^PIX$/).disabled,true);
  await click(/^Consultar situação/);
  assert.equal(button(/^Gerar QR Code PIX$/),undefined);
  assert.equal(button(/^Cartão de Crédito$/).disabled,true);
  await click(/^Consultar situação/);
  assert.match(text(),/Este pedido foi cancelado/);
  assert.equal(button(/^Gerar QR Code PIX$/),undefined);
  assert.equal(button(/^Cartão de Crédito$/),undefined);
  assert.equal(button(/Consultar situação/),undefined);
  assert.equal(document.querySelector('.pix-result'),null);
  assert.equal(state.calls.filter(call=>call.name==='generate-pix').length,1);
  for(const call of state.calls.filter(call=>call.name==='recover-checkout'))assert.equal(call.payload.resumeToken,'expired-local-resume');
});

test('DOM: cart checkout keeps two products and quantities with free normal delivery',async t=>{
  const state=await mount(t,{cart:[{id:PRODUCT_ID,quantity:2},{id:SECOND_PRODUCT_ID,quantity:3}]});
  assert.match(document.querySelector('.shopping-checkout-back').textContent,/Voltar à cesta/);
  assert.equal(document.querySelector('.shopping-summary-edit').getAttribute('href'),'/carrinho');
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('catalogo_sdf_cart')),[{id:PRODUCT_ID,quantity:2},{id:SECOND_PRODUCT_ID,quantity:3}]);
  await deliveryAndDate();await buyerDetails();
  assert.match(document.querySelector('.checkout-total').textContent,/350,00/);
  await click(/^Ir para Pagamento$/);
  const created=state.calls.find(call=>call.name==='create_order_catalogo').payload;
  assert.equal(created.p_items.length,2);
  assert.equal(created.p_items[0].product_id,PRODUCT_ID);assert.equal(created.p_items[0].quantity,2);
  assert.equal(created.p_items[1].product_id,SECOND_PRODUCT_ID);assert.equal(created.p_items[1].quantity,3);
  assert.equal(created.p_metadata.subtotal,350);
  assert.equal(created.p_metadata.shipping_cost,0);assert.equal(created.p_metadata.express_shipping_cost,0);
  assert.equal(created.p_metadata.shipping_type,'business-days');assert.equal(created.p_delivery_type,'standard');
  assert.equal(created.p_metadata.coupon_code,null);assert.equal(created.p_metadata.discount_amount,0);
  assert.equal(created.p_total_amount,350);
  await click(/^Gerar QR Code PIX$/);await click(/^Consultar situação/);await click(/^Consultar situação/);
  assert.match(text(),/Pagamento confirmado!/);
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('catalogo_sdf_cart')),[]);
});

test('DOM: express replaces normal freight for the entire cart and subtotal excludes both',async t=>{
  const state=await mount(t,{cart:[{id:PRODUCT_ID,quantity:2},{id:SECOND_PRODUCT_ID,quantity:3}]});
  await deliveryAndDate({express:true});await buyerDetails();
  assert.match(document.querySelector('.checkout-total').textContent,/385,00/);
  await click(/^Ir para Pagamento$/);
  const created=state.calls.find(call=>call.name==='create_order_catalogo').payload;
  assert.equal(created.p_metadata.subtotal,350);
  assert.equal(created.p_metadata.shipping_cost,35);assert.equal(created.p_metadata.express_shipping_cost,35);
  assert.equal(created.p_metadata.shipping_type,'express');assert.equal(created.p_delivery_type,'express');
  assert.equal(created.p_total_amount,385);
  for(const item of created.p_items){assert.equal(item.shippingCost,0);assert.equal(item.expressPrice,35);assert.equal(item.deliveryType,'express');}
  assert.equal(state.calls.some(call=>['generate-pix','process-payment'].includes(call.name)),false);
});

test('DOM: invalid CPF blocks payment and never creates an order or charge',async t=>{
  const state=await mount(t);await deliveryAndDate();await buyerDetails('12345678900');
  await click(/^Ir para Pagamento$/);
  assert.match(document.querySelector('[role="alert"]').textContent,/CPF.*Informe um CPF válido/);
  assert.equal(document.getElementById('cpf').getAttribute('aria-invalid'),'true');
  assert.equal(document.querySelector('dialog').open,false);
  assert.equal(button(/Consultar situação/),undefined);
  assert.equal(state.calls.some(call=>['create_order_catalogo','generate-pix','process-payment'].includes(call.name)),false);
});

test('DOM: closing and reopening the payment dialog preserves the order and pending Pix',async t=>{
  const state=await mount(t);await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);
  const dialog=document.querySelector('dialog');assert.equal(dialog.open,true);
  await click(/^Fechar pagamento$/);assert.equal(dialog.open,false);
  assert.equal(button(/^Gerar QR Code PIX$/),undefined);
  await click(/^Retomar pagamento$/);assert.equal(dialog.open,true);
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(state.calls.filter(call=>call.name==='generate-pix').length,0);
  await click(/^Gerar QR Code PIX$/);
  const pixCode=document.getElementById('checkout-pix-code').value;
  await click(/^Fechar pagamento$/);assert.equal(dialog.open,false);
  assert.equal(button(/Consultar situação/),undefined);
  await click(/^Retomar pagamento$/);assert.equal(dialog.open,true);
  assert.equal(document.getElementById('checkout-pix-code').value,pixCode);
  assert.equal(button(/^Cartão de Crédito$/).disabled,true);
  assert.ok(button(/Consultar situação/));
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(state.calls.filter(call=>call.name==='generate-pix').length,1);
  assert.equal(state.calls.some(call=>call.name==='process-payment'),false);
});

test('DOM: desktop validates buyer, address and delivery together before creating the order',async t=>{
  const state=await mount(t);
  for(const id of ['buyerName','recipientName','deliveryDate','cartinha'])assert.ok(visible(document.getElementById(id)));
  assert.equal(document.getElementById('deliveryDate').disabled,true);
  await click(/^Ir para Pagamento$/);
  for(const id of ['buyerName','email','cpf','buyerPhone','recipientName','recipientPhone','zipCode','street','number','neighborhood','deliveryDate']){
    assert.equal(document.getElementById(id).getAttribute('aria-invalid'),'true',`${id} must be validated`);
  }
  assert.match(text(),/Período de Entrega: Este campo é obrigatório/);
  assert.equal(document.activeElement.id,'buyerName');
  assert.equal(state.calls.some(call=>call.name==='create_order_catalogo'),false);
  await buyerDetails();await deliveryAddress();await click(/^Ir para Pagamento$/);
  assert.equal(state.calls.some(call=>call.name==='create_order_catalogo'),false);
  assert.equal(document.getElementById('deliveryDate').getAttribute('aria-invalid'),'true');
  await chooseDelivery();await click(/^Ir para Pagamento$/);
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(document.querySelector('dialog').open,true);
});

test('DOM: mobile follows five steps and submits the edited address with the preserved message',async t=>{
  const state=await mount(t,{mobile:true});
  const step=number=>assert.equal(document.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'),String(number));
  step(1);assert.ok(visible(document.getElementById('cartinha')));
  assert.equal(visible(document.getElementById('buyerName')),false);
  await fill('cartinha','Mensagem de teste preservada.');await click(/^Continuar para entrega$/);
  step(2);await deliveryAddress();await click(/^Continuar$/);
  step(3);await chooseDelivery();await click(/^Continuar para seus dados$/);
  step(4);await buyerDetails();await click(/^Revisar pedido$/);
  step(5);assert.equal(visible(document.getElementById('number')),false);
  assert.match(text(),/Mensagem de teste preservada/);assert.match(text(),/Rua de Teste, 123/);
  await click(/^Editar endereço de entrega$/);step(2);
  await fill('number','456');await click(/^Continuar$/);step(3);
  assert.equal(document.getElementById('deliveryDate').value,FUTURE_DATE);
  assert.equal(document.querySelector('input[name="deliveryPeriod"]:checked').value,'period-test');
  await click(/^Continuar para seus dados$/);step(4);
  assert.equal(document.getElementById('buyerName').value,'Comprador de Teste');
  await click(/^Revisar pedido$/);step(5);
  assert.match(text(),/Rua de Teste, 456/);
  await click(/^Ir para Pagamento$/);
  assert.equal(document.querySelector('dialog').open,true);step(5);
  const created=state.calls.find(call=>call.name==='create_order_catalogo').payload;
  assert.equal(created.p_delivery_address.number,'456');
  assert.equal(created.p_metadata.cartinha,'Mensagem de teste preservada.');
  assert.equal(created.p_metadata.cpf,'12345678909');
  assert.equal(created.p_total_amount,100);
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(state.calls.some(call=>['generate-pix','process-payment'].includes(call.name)),false);
});

test('DOM: a delayed response for an old CEP cannot unlock the current delivery date',async t=>{
  const pending=new Map();
  const state=await mount(t,{responses:{'validate-delivery-cep':({cep})=>new Promise(resolve=>pending.set(cep,resolve))}});
  await fill('zipCode','13000000',{blur:true});
  assert.ok(pending.has('13000000'));assert.equal(document.getElementById('deliveryDate').disabled,true);
  await fill('zipCode','14000000',{blur:true});
  assert.ok(pending.has('14000000'));
  pending.get('13000000')({valid:true,served:true,shippingCost:20,expressPrice:35,city:'Campinas',state:'SP',street:'Rua anterior',neighborhood:'Bairro anterior'});
  await flush();
  assert.equal(document.getElementById('zipCode').value,'14000-000');
  assert.equal(document.getElementById('deliveryDate').disabled,true);
  assert.equal(document.getElementById('zipCode').getAttribute('aria-busy'),'true');
  assert.equal(document.getElementById('street').value,'');
  assert.match(document.querySelector('.shopping-summary-shipping').textContent,/A calcular/);
  assert.doesNotMatch(text(),/cidade atendida\. Entrega normal grátis/);
  pending.get('14000000')({valid:true,served:true,shippingCost:25,expressPrice:40,city:'Valinhos',state:'SP',street:'Rua atual',neighborhood:'Bairro atual'});
  await flush();
  assert.equal(document.getElementById('deliveryDate').disabled,false);
  assert.equal(document.getElementById('street').value,'Rua atual');
  assert.match(text(),/Valinhos\/SP/);
  assert.match(document.querySelector('.shopping-summary-shipping').textContent,/Grátis/);
  assert.equal(state.calls.filter(call=>call.name==='validate-delivery-cep').length,2);
  assert.equal(state.calls.some(call=>call.name==='create_order_catalogo'),false);
});

test('DOM: a late card callback cannot charge a closed dialog and reopening reuses the order',async t=>{
  const state=await mount(t);await reviewWithCoupon(state);await click(/^Ir para Pagamento$/);
  await click(/^Cartão de Crédito$/);assert.equal(state.sdk.length,1);
  const lateSubmit=state.sdk[0].settings.callbacks.onSubmit;
  await click(/^Fechar pagamento$/);
  assert.equal(document.querySelector('dialog').open,false);
  await assert.rejects(()=>lateSubmit({
    token:'late-card-token-local-test',payment_method_id:'visa',issuer_id:1234,installments:2,
    payer:{email:'comprador@example.test',identification:{type:'CPF',number:'12345678909'}}
  }),/Aguarde|Abra a janela de pagamento/);
  await flush();
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  assert.equal(state.calls.filter(call=>call.name==='process-payment').length,0);
  await click(/^Retomar pagamento$/);
  assert.equal(document.querySelector('dialog').open,true);
  assert.equal(state.sdk.length,1);
  await click(/^Pagar cartão simulado$/);await state.submission;await flush();
  assert.match(text(),/Pagamento confirmado!/);
  assert.equal(state.calls.filter(call=>call.name==='create_order_catalogo').length,1);
  const charges=state.calls.filter(call=>call.name==='process-payment');
  assert.equal(charges.length,1);assert.equal(charges[0].payload.orderId,ORDER_ID);
  assert.equal(charges[0].payload.token,'card-token-local-test');
  assert.equal(state.calls.some(call=>call.name==='generate-pix'),false);
});
