import {db} from './supabase';
import {invokePayment} from './payment';
import {parseDailyBlockConfig,parseSundayBlockConfig,type DailyBlockConfig,type ExpressDeliverySettings} from './delivery';

export type CheckoutConfig={clockOffset:number;sundayEnabled:boolean;daily:DailyBlockConfig;express:ExpressDeliverySettings|null;expressKnown:boolean;sellerId:string|null};
export const defaultCheckoutConfig=():CheckoutConfig=>({clockOffset:0,sundayEnabled:false,daily:{enabled:false,validDate:null},express:null,expressKnown:false,sellerId:null});
export async function loadCheckoutConfig(previous?:CheckoutConfig):Promise<CheckoutConfig>{
 const config={...(previous||defaultCheckoutConfig())};
 const results=await Promise.allSettled([
  invokePayment<{now:string}>('get-server-time',{}).then(data=>({...data,receivedAt:Date.now()})),
  db().from('system_settings').select('key,value').in('key',['bloquear_vendas_domingo','bloquear_vendas_hoje']),
  db().from('express_delivery_settings').select('*').order('created_at',{ascending:false}).limit(1).maybeSingle(),
  db().from('profiles').select('id').eq('role','vendedor').limit(1).maybeSingle(),
 ]);
 const [time,settings,express,seller]=results;
 if(time.status==='fulfilled'&&Number.isFinite(Date.parse(time.value?.now)))config.clockOffset=Date.parse(time.value.now)-time.value.receivedAt;
 if(settings.status==='fulfilled'&&!settings.value.error){
  for(const row of settings.value.data||[]){
   if(row.key==='bloquear_vendas_domingo')config.sundayEnabled=parseSundayBlockConfig(row.value);
   if(row.key==='bloquear_vendas_hoje')config.daily=parseDailyBlockConfig(row.value);
  }
 }
 if(express.status==='fulfilled'&&!express.value.error){config.express=express.value.data;config.expressKnown=true;}
 if(seller.status==='fulfilled'&&!seller.value.error&&typeof seller.value.data?.id==='string')config.sellerId=seller.value.data.id;
 // These are the same public settings read by Shopping. A missing reading
 // never changes server settings; create_order/payment remain authoritative.
 return config;
}
