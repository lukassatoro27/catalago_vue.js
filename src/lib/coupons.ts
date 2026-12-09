import {db} from './supabase';

export type Coupon = {
  code:string;
  is_first_purchase:boolean;
  require_cpf_validation:boolean;
  max_discount:number|null;
  allow_promotional_products:boolean|null;
  start_date:string|null;
  discount_type:string;
  discount_value:number;
  active:boolean;
  expiry_date:string|null;
  min_value:number|null;
  copy_count:number|null;
  use_count:number|null;
  final_use_count:number|null;
};

const COUPON_FIELDS=['code','discount_type','discount_value','active','expiry_date','min_value','copy_count','use_count','final_use_count'];
const OPTIONAL_COUPON_DEFAULTS={
  is_first_purchase:false,
  require_cpf_validation:false,
  max_discount:null,
  allow_promotional_products:null,
  start_date:null
} satisfies Pick<Coupon,'is_first_purchase'|'require_cpf_validation'|'max_discount'|'allow_promotional_products'|'start_date'>;
type OptionalCouponField=keyof typeof OPTIONAL_COUPON_DEFAULTS;
type CouponLookupError={code?:string;message?:string};

export function normalizeCouponCode(value:string):string { return value.trim().toUpperCase(); }

function numberValue(value:unknown, message:string):number {
  // Supabase numeric columns may arrive as JSON numbers or decimal strings.
  // null and an empty string are not a zero-valued coupon.
  if((typeof value!=='number' && typeof value!=='string') ||
     (typeof value==='string' && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())))throw Error(message);
  const result=Number(value);
  if(!Number.isFinite(result)||result<0)throw Error(message);
  return result;
}

function cents(value:unknown, message:string):number {
  const numeric=numberValue(value,message);
  const result=Math.round((numeric+Number.EPSILON*Math.max(1,numeric))*100);
  if(!Number.isSafeInteger(result))throw Error(message);
  return result;
}

function optionalNumber(value:unknown, message:string):number|null {
  return value==null?null:numberValue(value,message);
}

function couponRules(coupon:Coupon){
  if(coupon.discount_type!=='percentage'&&coupon.discount_type!=='fixed'){
    throw Error('Este cupom possui uma modalidade de desconto não reconhecida. Consulte o atendimento.');
  }
  const value=numberValue(coupon.discount_value,'O valor de desconto deste cupom é inválido.');
  if(coupon.discount_type==='percentage'&&value>100)throw Error('O percentual de desconto deste cupom é inválido.');
  const maximum=coupon.max_discount==null?null:cents(coupon.max_discount,'O limite de desconto deste cupom é inválido.');
  return {type:coupon.discount_type,value,maximum};
}

function optionalDate(value:unknown):string|null {
  if(value==null)return null;
  if(typeof value!=='string'||!value.trim()||!Number.isFinite(Date.parse(value))){
    throw Error('A validade deste cupom precisa ser conferida pelo atendimento.');
  }
  return value;
}

function optionalFlag(value:unknown):boolean {
  if(value==null)return false;
  if(typeof value!=='boolean')throw Error('As regras deste cupom precisam ser conferidas pelo atendimento.');
  return value;
}

function lookupError(error:CouponLookupError):Error {
  if(['42703','42P01','PGRST204','PGRST205'].includes(error.code||'')){
    return Error('A consulta de cupons precisa ser atualizada no servidor. Informe o código ao atendimento.');
  }
  if(['42501','PGRST301','PGRST302','PGRST303'].includes(error.code||'')){
    return Error('A consulta de cupons não está autorizada no momento. Tente novamente ou fale com o atendimento.');
  }
  if(error.code==='PGRST116')return Error('Não foi possível identificar esse cupom com segurança. Consulte o atendimento.');
  return Error('Não foi possível consultar o cupom agora. Tente novamente.');
}

function missingOptionalField(error:CouponLookupError):OptionalCouponField|null {
  // Only these explicit PostgreSQL/PostgREST missing-column messages establish
  // that a known optional rule is absent. Hints and generic errors cannot do so.
  const message=error.message||'';
  const match=error.code==='42703'
    ? /^column (?:(?:"?public"?\.)?"?coupons"?\.)?"?([a-z_][a-z0-9_]*)"? does not exist\.?$/i.exec(message)
    : error.code==='PGRST204'
      ? /^Could not find the '([a-z_][a-z0-9_]*)' column of '(?:public\.)?coupons' in the schema cache\.?$/i.exec(message)
      : null;
  const field=match?.[1];
  return field&&Object.hasOwn(OPTIONAL_COUPON_DEFAULTS,field)?field as OptionalCouponField:null;
}

async function findCoupon(code:string) {
  const optionalFields=Object.keys(OPTIONAL_COUPON_DEFAULTS) as OptionalCouponField[];
  let fields=[...COUPON_FIELDS,...optionalFields];
  const absent=new Set<OptionalCouponField>();
  for(let retries=0;retries<=optionalFields.length;retries++){
    const {data,error}=await db().from('coupons').select(fields.join(',')).eq('code',code).maybeSingle();
    if(!error){
      if(!data)return null;
      // A successful SELECT must include every requested column; do not turn a
      // malformed response into false flags or an unlimited discount.
      const raw:unknown=data;
      if(typeof raw!=='object'||Array.isArray(raw))throw lookupError({code:'PGRST204'});
      const record=raw as Record<string,unknown>;
      if(fields.some(field=>!Object.hasOwn(record,field)))throw lookupError({code:'PGRST204'});
      const defaults=Object.fromEntries([...absent].map(field=>[field,OPTIONAL_COUPON_DEFAULTS[field]]));
      return {...record,...defaults};
    }
    const missing=missingOptionalField(error);
    if(!missing||absent.has(missing)||retries===optionalFields.length)throw lookupError(error);
    absent.add(missing);
    fields=fields.filter(field=>field!==missing);
  }
  throw lookupError({code:'PGRST204'});
}

export async function validateCoupon(code:string, cartTotal:number):Promise<Coupon> {
  const normalized=normalizeCouponCode(code);
  if(!normalized)throw Error('Informe um código de cupom.');
  const cartCents=cents(cartTotal,'O valor do pedido é inválido para validar o cupom.');
  const data=await findCoupon(normalized);
  if(!data)throw Error('Cupom não encontrado.');
  if(data.active!==true)throw Error('Este cupom está inativo.');
  if(typeof data.code!=='string'||normalizeCouponCode(data.code)!==normalized)throw Error('Não foi possível identificar esse cupom com segurança. Consulte o atendimento.');
  const coupon:Coupon={
    code:normalizeCouponCode(data.code),
    active:true,
    discount_type:typeof data.discount_type==='string'?data.discount_type:'',
    is_first_purchase:optionalFlag(data.is_first_purchase),
    require_cpf_validation:optionalFlag(data.require_cpf_validation),
    allow_promotional_products:data.allow_promotional_products==null?null:optionalFlag(data.allow_promotional_products),
    start_date:optionalDate(data.start_date),
    expiry_date:optionalDate(data.expiry_date),
    discount_value:numberValue(data.discount_value,'O valor de desconto deste cupom é inválido.'),
    max_discount:optionalNumber(data.max_discount,'O limite de desconto deste cupom é inválido.'),
    min_value:optionalNumber(data.min_value,'O valor mínimo deste cupom é inválido.'),
    copy_count:optionalNumber(data.copy_count,'O limite de utilizações deste cupom é inválido.'),
    use_count:optionalNumber(data.use_count,'O registro de utilizações deste cupom é inválido.'),
    final_use_count:optionalNumber(data.final_use_count,'O registro de utilizações deste cupom é inválido.')
  };
  couponRules(coupon);
  const now=Date.now();
  if(coupon.expiry_date && Date.parse(coupon.expiry_date)<now)throw Error('Este cupom expirou.');
  if(coupon.start_date && Date.parse(coupon.start_date)>now)throw Error('Este cupom ainda não está disponível.');
  const minimum=coupon.min_value??0;
  if(cartCents<cents(minimum,'O valor mínimo deste cupom é inválido.'))throw Error(`Valor mínimo para este cupom: R$ ${minimum.toFixed(2).replace('.',',')}.`);
  if((coupon.copy_count??0)>0 && (coupon.use_count??0)>=(coupon.copy_count??0))throw Error('Este cupom atingiu o limite de utilizações.');
  return coupon;
}
export function calculateCoupon(coupon:Coupon, amount:number):number {
  // This preview uses the base supplied by checkout and cannot replace server
  // validation of the coupon, its incidence base and the order/payment total.
  const base=cents(amount,'O valor do pedido é inválido para calcular o desconto.');
  const {type,value,maximum}=couponRules(coupon);
  const raw=type==='percentage'?base*(value/100):cents(value,'O valor de desconto deste cupom é inválido.');
  const rounded=Math.round(raw+Number.EPSILON*Math.max(1,raw));
  return Math.min(base,rounded,maximum??base)/100;
}
