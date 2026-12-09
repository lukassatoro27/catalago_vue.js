import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Compile the production module and inject only its database dependency. No
// Supabase session, credentials, network request or payment is used by this test.
const source=readFileSync(new URL('../src/lib/coupons.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;

const coupon=(overrides={})=>({
  code:'PROMO90', // A sample code, not a claim about the production discount rate.
  discount_type:'percentage',discount_value:10,active:true,
  is_first_purchase:false,require_cpf_validation:false,max_discount:null,
  allow_promotional_products:null,start_date:null,expiry_date:null,min_value:null,
  copy_count:null,use_count:null,final_use_count:null,...overrides
});

function load(result={data:coupon(),error:null}){
  const calls=[];
  let selectedFields=[];
  const query={
    select(fields){calls.push(['select',fields]);selectedFields=fields.split(',');return this;},
    eq(field,value){calls.push(['eq',field,value]);return this;},
    async maybeSingle(){calls.push(['maybeSingle']);return typeof result==='function'?result({fields:[...selectedFields],calls}):result;}
  };
  const module={exports:{}};
  const context={module,exports:module.exports,Date,require(id){
    assert.equal(id,'./supabase');
    return {db:()=>({from(table){calls.push(['from',table]);return query;}})};
  }};
  vm.runInNewContext(compiled,context,{filename:'coupons.ts',timeout:1000});
  return {api:module.exports,calls};
}

test('PROMO90 uses the stored sample rate, never the digits in its code',async()=>{
  const {api,calls}=load();
  const found=await api.validateCoupon(' promo90 ',120);
  assert.equal(found.code,'PROMO90');
  assert.equal(api.calculateCoupon(found,120),12);
  assert.deepEqual(calls.find(call=>call[0]==='eq'),['eq','code','PROMO90']);
});

test('percentage coupon honors its maximum discount',()=>{
  const {api}=load();
  assert.equal(api.calculateCoupon(coupon({discount_value:20,max_discount:10}),200),10);
});

test('fixed coupon honors its cap and cannot exceed the calculation base',()=>{
  const {api}=load();
  assert.equal(api.calculateCoupon(coupon({discount_type:'fixed',discount_value:30,max_discount:10}),200),10);
  assert.equal(api.calculateCoupon(coupon({discount_type:'fixed',discount_value:300}),80),80);
});

test('currency rounding happens in cents for fixed and percentage discounts',()=>{
  const {api}=load();
  assert.equal(api.calculateCoupon(coupon({discount_value:10}),100.05),10.01);
  assert.equal(api.calculateCoupon(coupon({discount_type:'fixed',discount_value:1.005}),200),1.01);
});

test('maximum null means no extra cap; zero remains an explicit cap',()=>{
  const {api}=load();
  assert.equal(api.calculateCoupon(coupon({max_discount:null}),200),20);
  assert.equal(api.calculateCoupon(coupon({max_discount:0}),200),0);
});

test('invalid coupon values and percentages are rejected',async(t)=>{
  const {api}=load();
  for(const value of [null,'',true,-1,NaN,Infinity]){
    await t.test(String(value),()=>assert.throws(()=>api.calculateCoupon(coupon({discount_value:value}),100),/valor de desconto.*inválido/i));
  }
  assert.throws(()=>api.calculateCoupon(coupon({discount_value:101}),100),/percentual.*inválido/i);
});

test('unknown discount types are not silently treated as a fixed amount',()=>{
  const {api}=load();
  assert.throws(()=>api.calculateCoupon(coupon({discount_type:'unknown'}),100),/modalidade.*não reconhecida/i);
});

test('invalid maximum and calculation bases are rejected',()=>{
  const {api}=load();
  assert.throws(()=>api.calculateCoupon(coupon({max_discount:-1}),100),/limite de desconto.*inválido/i);
  for(const value of [-1,NaN,Infinity,null,'',Number.MAX_SAFE_INTEGER]){
    assert.throws(()=>api.calculateCoupon(coupon(),value),/valor do pedido.*inválido/i);
  }
});

test('decimal strings returned for numeric database columns are supported',async()=>{
  const {api}=load({data:coupon({discount_value:'12.5',max_discount:'10.00',min_value:'50.00'}),error:null});
  const found=await api.validateCoupon('PROMO90',200);
  assert.equal(found.discount_value,12.5);
  assert.equal(api.calculateCoupon(found,200),10);
});

test('invalid coupon value is rejected during lookup, before showing applied',async()=>{
  for(const value of [null,'',-1,101]){
    const {api}=load({data:coupon({discount_value:value}),error:null});
    await assert.rejects(()=>api.validateCoupon('PROMO90',100),/desconto.*inválido/i);
  }
});

test('inactive, expired and not-yet-started coupons remain blocked',async()=>{
  const cases=[
    [coupon({active:false}),/inativo/i],
    [coupon({expiry_date:'2000-01-01T00:00:00Z'}),/expirou/i],
    [coupon({start_date:'2099-01-01T00:00:00Z'}),/ainda não está disponível/i]
  ];
  for(const [record,message] of cases){
    const {api}=load({data:record,error:null});
    await assert.rejects(()=>api.validateCoupon('PROMO90',100),message);
  }
});

test('minimum and usage limit rules are preserved',async()=>{
  const {api:minimum}=load({data:coupon({min_value:100}),error:null});
  await assert.rejects(()=>minimum.validateCoupon('PROMO90',99.99),/Valor mínimo.*100,00/);
  const {api:limit}=load({data:coupon({copy_count:5,use_count:5}),error:null});
  await assert.rejects(()=>limit.validateCoupon('PROMO90',100),/limite de utilizações/i);
});

test('unparseable dates and rule flags do not silently bypass validation',async()=>{
  const {api:date}=load({data:coupon({expiry_date:'not-a-date'}),error:null});
  await assert.rejects(()=>date.validateCoupon('PROMO90',100),/validade.*conferida/i);
  const {api:flag}=load({data:coupon({require_cpf_validation:'false'}),error:null});
  await assert.rejects(()=>flag.validateCoupon('PROMO90',100),/regras.*conferidas/i);
});

test('empty input and absent coupons have distinct feedback',async()=>{
  const {api,calls}=load({data:null,error:null});
  await assert.rejects(()=>api.validateCoupon(' ',100),/Informe um código/i);
  assert.equal(calls.length,0);
  await assert.rejects(()=>api.validateCoupon('PROMO90',100),/Cupom não encontrado/i);
});

test('schema, permission and generic lookup errors are useful without leaking details',async()=>{
  const cases=[
    ['42703',/atualizada no servidor/i],
    ['PGRST205',/atualizada no servidor/i],
    ['42501',/não está autorizada/i],
    ['PGRST116',/identificar esse cupom com segurança/i],
    ['NETWORK',/consultar o cupom agora/i]
  ];
  for(const [code,message] of cases){
    const {api}=load({data:null,error:{code,message:'INTERNAL_SECRET_DETAIL'}});
    await assert.rejects(()=>api.validateCoupon('PROMO90',100),error=>{
      assert.match(error.message,message);
      assert.equal(error.message.includes('INTERNAL_SECRET_DETAIL'),false);
      return true;
    });
  }
});

test('Shopping schema without the five optional fields removes only each explicitly missing column',async()=>{
  const optional=['is_first_purchase','require_cpf_validation','max_discount','allow_promotional_products','start_date'];
  const base=['code','discount_type','discount_value','active','expiry_date','min_value','copy_count','use_count','final_use_count'];
  const {api,calls}=load(({fields})=>{
    const missing=optional.find(field=>fields.includes(field));
    if(missing){
      const postgres=optional.indexOf(missing)%2===0;
      return {data:null,error:{
        code:postgres?'42703':'PGRST204',
        message:postgres?`column coupons.${missing} does not exist`:`Could not find the '${missing}' column of 'coupons' in the schema cache`
      }};
    }
    return {data:Object.fromEntries(fields.map(field=>[field,coupon()[field]])),error:null};
  });
  const found=await api.validateCoupon('PROMO90',120);
  const selections=calls.filter(call=>call[0]==='select').map(call=>call[1].split(','));
  assert.equal(selections.length,6);
  for(let attempt=0;attempt<selections.length;attempt++)assert.deepEqual(selections[attempt],[...base,...optional.slice(attempt)]);
  assert.equal(found.is_first_purchase,false);
  assert.equal(found.require_cpf_validation,false);
  assert.equal(found.max_discount,null);
  assert.equal(found.allow_promotional_products,null);
  assert.equal(found.start_date,null);
  assert.equal(api.calculateCoupon(found,120),12);
});

test('an absent start_date does not discard the CPF, first-purchase or maximum-discount rules',async()=>{
  const record=coupon({is_first_purchase:true,require_cpf_validation:true,max_discount:10,allow_promotional_products:false});
  const {api,calls}=load(({fields})=>fields.includes('start_date')
    ? {data:null,error:{code:'42703',message:'column "public"."coupons"."start_date" does not exist'}}
    : {data:Object.fromEntries(fields.map(field=>[field,record[field]])),error:null});
  const found=await api.validateCoupon('PROMO90',120);
  assert.equal(calls.filter(call=>call[0]==='select').length,2);
  assert.equal(found.start_date,null);
  assert.equal(found.is_first_purchase,true);
  assert.equal(found.require_cpf_validation,true);
  assert.equal(found.allow_promotional_products,false);
  assert.equal(found.max_discount,10);
  assert.equal(api.calculateCoupon(found,120),10);
});

test('a missing required column blocks validation instead of reducing the Shopping contract',async()=>{
  for(const error of [
    {code:'42703',message:'column coupons.discount_value does not exist'},
    {code:'PGRST204',message:"Could not find the 'min_value' column of 'coupons' in the schema cache"}
  ]){
    const {api,calls}=load({data:null,error});
    await assert.rejects(()=>api.validateCoupon('PROMO90',120),/atualizada no servidor/i);
    assert.equal(calls.filter(call=>call[0]==='select').length,1);
  }
});

test('permission, generic and ambiguous errors never remove coupon rules or retry',async()=>{
  for(const error of [
    {code:'42501',message:'permission denied for table coupons; start_date'},
    {code:'NETWORK',message:'column coupons.start_date does not exist'},
    {code:'42703',message:'unknown column'},
    {code:'42703',message:'column another_table.start_date does not exist'},
    {code:'42703',message:'column coupons.start_date does not exist; column coupons.max_discount does not exist'},
    {code:'PGRST204',message:'start_date'},
    {code:'PGRST204',message:"Could not find the 'start_date' column of 'another_table' in the schema cache"}
  ]){
    const {api,calls}=load({data:null,error});
    await assert.rejects(()=>api.validateCoupon('PROMO90',120));
    assert.equal(calls.filter(call=>call[0]==='select').length,1);
  }
});

test('a repeated error about an already removed field stops without dropping another rule',async()=>{
  const {api,calls}=load({data:null,error:{code:'42703',message:'column "start_date" does not exist'}});
  await assert.rejects(()=>api.validateCoupon('PROMO90',120),/atualizada no servidor/i);
  const selections=calls.filter(call=>call[0]==='select');
  assert.equal(selections.length,2);
  assert.equal(selections[1][1].includes('start_date'),false);
  assert.equal(selections[1][1].includes('max_discount'),true);
});

test('a successful response cannot silently omit a requested optional rule',async()=>{
  const record=coupon();
  delete record.require_cpf_validation;
  const {api,calls}=load({data:record,error:null});
  await assert.rejects(()=>api.validateCoupon('PROMO90',120),/atualizada no servidor/i);
  assert.equal(calls.filter(call=>call[0]==='select').length,1);
});
