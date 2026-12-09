<script setup lang="ts">
import {ref,computed,onMounted,onUnmounted,watch} from 'vue';
import {RouterLink,useRoute} from 'vue-router';
import {ArrowLeft,LockKeyhole,Truck,UserRound,CalendarDays,ShoppingBag,Check,Tag} from 'lucide-vue-next';
import {db} from '../lib/supabase';
import {getEcommerceProduct,money,price,imageUrl,type Product} from '../lib/catalog';
import {invokePayment,PaymentInvocationError,type CardPaymentFormData} from '../lib/payment';
import {validateCoupon,calculateCoupon,normalizeCouponCode,type Coupon} from '../lib/coupons';
import CardPayment from '../components/CardPayment.vue';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
import {cartEntries,setCartQuantity,canPurchase,consumeCart} from '../lib/cart';
import {isValidCPF,isValidPhone} from '../lib/identity';
import {defaultCheckoutConfig,loadCheckoutConfig} from '../lib/checkoutConfig';
import {getTodayStrSP,getEarliestDeliveryDate,getTomorrowStrSP,getValidPeriodsForDate,getPeriodDisplayRange,validateCutoffAtSubmit,validatePeriodAtSubmit,isSundaySalesBlocked,isDailySalesBlocked,isExpressDeliveryDisabled,selectedShipping,type DeliveryPeriod} from '../lib/delivery';
import {savePixResume,getPixResume,clearPixResume,getRecoveryState} from '../lib/recovery';
import {parsePixResult,paymentStage,paymentData,createdOrderData,verifyOrderTotal,type PaymentStage} from '../lib/checkout';

const route=useRoute();const product=ref<Product|null>(null);const loading=ref(true);const busy=ref(false);const error=ref('');const step=ref(1);
const qty=ref(1);const cepValidated=ref(false);const standardShipping=ref<number|null>(null),expressPrice=ref(0),useExpress=ref(false);
const config=ref(defaultCheckoutConfig()),clockTick=ref(Date.now());
const now=computed(()=>new Date(clockTick.value+config.value.clockOffset));
const shipping=computed(()=>standardShipping.value===null?null:selectedShipping(standardShipping.value,expressPrice.value,useExpress.value).amount);
const periods=ref<DeliveryPeriod[]>([]);const periodId=ref('');
const basketProducts=ref<Array<{product:Product;quantity:number}>>([]);
const fromCart=computed(()=>!route.params.id);
const orderLines=computed(()=>fromCart.value?basketProducts.value:(product.value?[{product:product.value,quantity:qty.value}]:[]));
const maxInstallments=computed(()=>{const caps=orderLines.value.map(line=>line.product.max_installments).filter((n):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0);return caps.length?Math.min(...caps):undefined;});
const pendingResume=ref(getPixResume());
const expressAvailable=computed(()=>cepValidated.value&&expressPrice.value>0&&config.value.expressKnown&&!isExpressDeliveryDisabled(now.value,config.value.express));
let cepRequestId=0;let clockTimer:ReturnType<typeof setInterval>|null=null;
const paymentId=ref(''),orderClosed=ref(false);
const orderId=ref('');const pixResumeToken=ref('');const method=ref<'pix'|'card'>('pix');const pix=ref<{payment_id:string;qr_code:string;pix_code:string}|null>(null);const result=ref('');
const form=ref({cartinha:'',recipientName:'',recipientPhone:'',zipCode:'',street:'',number:'',complement:'',neighborhood:'',city:'',state:'',deliveryDate:'',buyerName:'',email:'',cpf:'',buyerPhone:''});
const paymentState=ref<PaymentStage>('idle');const paymentUncertain=ref(false);const cardAttemptKey=ref('');
const paymentAttempted=ref(false);let disposed=false;
const paymentLocked=computed(()=>orderClosed.value||paymentUncertain.value||['pending','processing','approved'].includes(paymentState.value));
let statusTimer:ReturnType<typeof setInterval>|null=null;let statusFailures=0;let statusStarted=0;
function stopMonitoring(){if(statusTimer){clearInterval(statusTimer);statusTimer=null;}}
function startMonitoring(){
 if(disposed)return;
 stopMonitoring();statusFailures=0;statusStarted=Date.now();
 statusTimer=setInterval(()=>{
  if(Date.now()-statusStarted>10*60*1000){stopMonitoring();return;}
  if(document.visibilityState==='hidden'||busy.value)return;
  void checkStatus(true);
 },7000);
}
onUnmounted(()=>{disposed=true;stopMonitoring();if(clockTimer)clearInterval(clockTimer);document.removeEventListener('visibilitychange',onVisible);});
function onVisible(){if(document.visibilityState==='visible'){clockTick.value=Date.now();if(paymentAttempted.value)void checkStatus(true);}}
function acceptPaymentStatus(data:unknown){
 const status=paymentStage(data);
 if(status==='idle')return false;
 paymentState.value=status;
 if(status==='approved'){
  paymentUncertain.value=false;result.value='Pagamento confirmado! Seu pedido foi recebido.';clearPixResume(orderId.value);pendingResume.value=getPixResume();if(fromCart.value)consumeCart(orderLines.value.map(line=>({id:line.product.id,quantity:line.quantity})));stopMonitoring();
 }else if(status==='pending'||status==='processing'){
  result.value=status==='pending'?'Pagamento aguardando confirmação.':'Pagamento em análise. Aguarde a confirmação.';
 }else{
  paymentUncertain.value=false;cardAttemptKey.value='';pix.value=null;stopMonitoring();
  result.value=status==='rejected'?'Pagamento recusado. Você pode escolher outra forma de pagamento.':'Pagamento cancelado ou expirado. Consulte o atendimento se você já realizou o pagamento.';
 }
 return true;
}
function handlePaymentFailure(cause:unknown){
 error.value=cause instanceof Error?cause.message:String(cause);
 // Only an explicit backend confirmation can establish that no charge was created.
 // A timeout, HTTP 400 by itself, or an unknown status cannot establish this.
 if(cause instanceof PaymentInvocationError&&cause.paymentCreated===false){
  paymentUncertain.value=false;paymentState.value='idle';paymentAttempted.value=false;cardAttemptKey.value='';pix.value=null;stopMonitoring();
  clearPixResume(orderId.value);pendingResume.value=getPixResume();
  result.value='O serviço confirmou que nenhuma cobrança foi criada. Confira os dados e tente novamente.';
 }else{
  paymentUncertain.value=true;
  result.value='Não foi possível confirmar o resultado. Consulte a situação do pedido antes de tentar outro pagamento.';
 }
}
const subtotal=computed(()=>Number(orderLines.value.reduce((sum,line)=>sum+price(line.product)*line.quantity,0).toFixed(2)));
const grossTotal=computed(()=>Number((subtotal.value+(shipping.value??0)).toFixed(2)));
const couponInput=ref('');const coupon=ref<Coupon|null>(null);const couponBusy=ref(false);const couponMessage=ref('');
const firstDiscount=ref(0);
const hasPromotionalProduct=computed(()=>orderLines.value.some(line=>price(line.product)<line.product.preco));
const eligibleSubtotal=computed(()=>coupon.value?.allow_promotional_products===false&&hasPromotionalProduct.value?0:grossTotal.value);
const previewDiscount=computed(()=>coupon.value ? (coupon.value.is_first_purchase ? firstDiscount.value : calculateCoupon(coupon.value,grossTotal.value)) : 0);
const total=computed(()=>Number((grossTotal.value-previewDiscount.value).toFixed(2)));
const confirmedTotal=ref<number|null>(null);
const paymentTotal=computed(()=>confirmedTotal.value??total.value);
function authorizedPaymentAmount(){if(confirmedTotal.value===null||!Number.isFinite(confirmedTotal.value)||confirmedTotal.value<=0||step.value!==5)throw Error("O valor do pagamento ainda não foi confirmado pelo servidor.");return confirmedTotal.value;}
async function authorizeFirst(action:'check'|'reserve', userId:string|null, id:string|null=null){
 const c=coupon.value;if(!c?.is_first_purchase)throw Error('Cupom de primeira compra não selecionado.');
 if(form.value.cpf.replace(/\D/g,'').length!==11)throw Error('Informe o CPF do comprador na etapa Seus Dados antes de aplicar este cupom.');
 if(eligibleSubtotal.value<=0)throw Error('Este produto não é elegível para o benefício.');
 const r=await invokePayment<any>('validate-first-purchase',{cpf:form.value.cpf,email:form.value.email||null,phone:form.value.buyerPhone||null,userId,orderId:id,cartSubtotal:eligibleSubtotal.value,action});
 const amount=Number(r.coupon?.discount_amount);
 if(!r.valid||!r.eligible||normalizeCouponCode(String(r.coupon?.code||''))!==c.code||!Number.isFinite(amount)||amount<=0||amount>eligibleSubtotal.value||(action==='reserve'&&!r.reservation))throw Error(r.message||'Não foi possível autorizar este cupom.');
 return amount;
}
async function applyCoupon(){
 if(busy.value||couponBusy.value||orderId.value)return;
 couponMessage.value='';couponBusy.value=true;firstDiscount.value=0;coupon.value=null;
 try{
 if(!cepValidated.value)throw Error('Valide o CEP antes de aplicar o cupom.');
 coupon.value=await validateCoupon(couponInput.value,grossTotal.value);
 if(coupon.value.require_cpf_validation&&!coupon.value.is_first_purchase)throw Error('Este cupom exige uma validação adicional não disponível no catálogo.');
 if(coupon.value.allow_promotional_products===false && hasPromotionalProduct.value)throw Error('Este cupom não permite produtos promocionais.');
 if(coupon.value.is_first_purchase){const {data,error}=await db().auth.getSession();if(error)throw error;firstDiscount.value=await authorizeFirst('check',data.session?.user.id??null);}
 couponInput.value=coupon.value.code;couponMessage.value=coupon.value.is_first_purchase?'Benefício de primeira compra validado sobre o total, incluindo a entrega.':'Cupom aplicado sobre o total, incluindo a entrega.';
 }catch(e){coupon.value=null;firstDiscount.value=0;couponMessage.value=e instanceof Error?e.message:String(e);}
 finally{couponBusy.value=false;}
}
function removeCoupon(){coupon.value=null;firstDiscount.value=0;couponInput.value='';couponMessage.value='Cupom removido.';}
watch([grossTotal,()=>form.value.cpf,()=>form.value.email,()=>form.value.buyerPhone],()=>{if(coupon.value&&!orderId.value){coupon.value=null;firstDiscount.value=0;couponMessage.value='Dados do pedido alterados. Aplique o cupom novamente.';}});

const selectedPeriod=computed(()=>periods.value.find(p=>String(p.id)===periodId.value));
const digits=(v:string)=>v.replace(/\D/g,'');
const sundayBlocked=computed(()=>isSundaySalesBlocked(config.value.sundayEnabled,now.value));
const dailyBlocked=computed(()=>isDailySalesBlocked(config.value.daily,now.value));
const earliestDate=computed(()=>dailyBlocked.value?getTomorrowStrSP(now.value):getEarliestDeliveryDate(now.value));
const availablePeriods=computed(()=>dailyBlocked.value&&form.value.deliveryDate===getTodayStrSP(now.value)?[]:getValidPeriodsForDate(periods.value,form.value.deliveryDate,now.value,form.value.city,form.value.state));
watch(availablePeriods,list=>{if(!orderId.value&&periodId.value&&!list.some(p=>String(p.id)===periodId.value))periodId.value='';});
watch(expressAvailable,available=>{if(!available&&!orderId.value)useExpress.value=false;});
onMounted(async()=>{try{
 const [selection,periodResult,loadedConfig]=await Promise.all([
  fromCart.value?Promise.all(cartEntries.value.map(async line=>{const p=await getEcommerceProduct(line.id);if(!p)throw Error('Um produto da cesta ficou indisponível. Volte à cesta para conferir.');return {product:p,quantity:line.quantity};})):getEcommerceProduct(String(route.params.id)).then(p=>p?[{product:p,quantity:1}]:[]),
  db().from('delivery_periods').select('*').order('start_time',{ascending:true}),
  loadCheckoutConfig(),
 ]);
 if(disposed)return;
 if(!selection.length)throw Error('Escolha um produto para iniciar sua compra.');
 basketProducts.value=selection;product.value=selection[0].product;config.value=loadedConfig;
 if(periodResult.error)throw periodResult.error;
 periods.value=(periodResult.data||[]).filter((p:DeliveryPeriod)=>p.is_active!==false&&p.ativo!==false);
 if(!periods.value.length)throw Error('Períodos de entrega indisponíveis.');
 clockTick.value=Date.now();clockTimer=setInterval(()=>{clockTick.value=Date.now();},60000);document.addEventListener('visibilitychange',onVisible);
}catch(e){error.value=e instanceof Error?e.message:String(e)}finally{loading.value=false;}});
watch(()=>form.value.zipCode,()=>{cepRequestId++;cepValidated.value=false;standardShipping.value=null;expressPrice.value=0;useExpress.value=false;form.value.city='';form.value.state='';});
function deliveryError():string{
 const timestamp=new Date(Date.now()+config.value.clockOffset);
 if(sundayBlocked.value)return 'As vendas estão pausadas neste domingo. Entre em contato com o atendimento.';
 if(!form.value.deliveryDate||form.value.deliveryDate<getTodayStrSP(timestamp))return 'Selecione uma data de entrega válida.';
 if(dailyBlocked.value&&form.value.deliveryDate===getTodayStrSP(timestamp))return 'As entregas de hoje estão pausadas. Escolha uma data futura.';
 const cutoff=validateCutoffAtSubmit(form.value.deliveryDate,timestamp);if(!cutoff.ok)return cutoff.reason;
 const period=validatePeriodAtSubmit(selectedPeriod.value,form.value.deliveryDate,timestamp,form.value.city,form.value.state);if(!period.ok)return period.reason;
 if(!selectedPeriod.value||!availablePeriods.value.some(p=>String(p.id)===periodId.value))return 'Selecione um período disponível.';
 if(useExpress.value&&!expressAvailable.value)return 'A entrega expressa não está disponível para esta data.';
 return '';
}
const validPeriod=()=>!deliveryError();
function paymentScheduleError():string{
 const timestamp=new Date(Date.now()+config.value.clockOffset);
 if(!form.value.deliveryDate||form.value.deliveryDate<getTodayStrSP(timestamp))return 'A data de entrega deste pedido já passou. Consulte o atendimento para ajustar a entrega antes de pagar.';
 if(isSundaySalesBlocked(config.value.sundayEnabled,timestamp))return 'Os pagamentos estão pausados neste domingo. Consulte o atendimento sobre seu pedido.';
 if(isDailySalesBlocked(config.value.daily,timestamp)&&form.value.deliveryDate===getTodayStrSP(timestamp))return 'As entregas de hoje estão pausadas. Consulte o atendimento para ajustar seu pedido.';
 const cutoff=validateCutoffAtSubmit(form.value.deliveryDate,timestamp);
 return cutoff.ok?'':`${cutoff.reason} Como seu pedido já foi registrado, consulte o atendimento para ajustar a entrega.`;
}
function updateQuantity(id:string,event:Event){
 const value=Number((event.target as HTMLInputElement).value),line=orderLines.value.find(l=>l.product.id===id);
 if(!line||!canPurchase(line.product,value)){error.value='Quantidade indisponível. Confira o estoque e tente novamente.';return;}
 if(fromCart.value){basketProducts.value=basketProducts.value.map(l=>l.product.id===id?{...l,quantity:value}:l);setCartQuantity(id,value);}else qty.value=value;
 error.value='';
}
async function checkCep(){if(busy.value||orderId.value)return;if(digits(form.value.zipCode).length!==8){error.value='Informe um CEP com 8 dígitos.';return;}
 const requestId=++cepRequestId,cep=digits(form.value.zipCode);error.value='';busy.value=true;cepValidated.value=false;standardShipping.value=null;
 try{const r=await invokePayment<any>('validate-delivery-cep',{cep});
  if(disposed||requestId!==cepRequestId||cep!==digits(form.value.zipCode))return;
  if(!r.valid||!r.served||r.shippingCost===null||r.shippingCost===undefined||!Number.isFinite(Number(r.shippingCost))||Number(r.shippingCost)<0||!r.city||!r.state)throw Error(r.message||'CEP não atendido ou frete indisponível.');
  form.value.city=r.city;form.value.state=r.state;form.value.street=r.street||form.value.street;form.value.neighborhood=r.neighborhood||form.value.neighborhood;
  standardShipping.value=Number(r.shippingCost);expressPrice.value=Number.isFinite(Number(r.expressPrice))&&Number(r.expressPrice)>0?Number(r.expressPrice):0;cepValidated.value=true;
 }catch(e){error.value=e instanceof Error?e.message:String(e)}finally{busy.value=false;}}
function next(){error.value='';if(step.value===1){if(!form.value.recipientName||!isValidPhone(form.value.recipientPhone)||!cepValidated.value||!form.value.street||!form.value.number||!form.value.neighborhood){error.value='Preencha os dados do destinatário e valide o CEP antes de continuar.';return;}}
 if(step.value===2){if(!form.value.deliveryDate||!validPeriod()){error.value=deliveryError()||'Selecione uma data e um período de entrega disponíveis.';return;}}
 if(step.value===3){if(!form.value.buyerName||!/^\S+@\S+\.\S+$/.test(form.value.email)||!isValidCPF(form.value.cpf)||!isValidPhone(form.value.buyerPhone)){error.value='Confira nome, email, CPF e telefone do comprador.';return;}}
 step.value=Math.min(4,step.value+1);}

async function createOrder(){if(busy.value||couponBusy.value||orderId.value)return;
 // Disponibilidade de venda é autorizada pelo backend, conforme a configuração da loja.
 // Não bloquear todo domingo no cliente quando a regra do servidor é configurável.
 error.value='';
 if(!product.value||!cepValidated.value||shipping.value===null||!validPeriod()){error.value='Confira CEP, frete, data e período antes de prosseguir.';return;}
 const quotedTotal=total.value;busy.value=true;
 try{
  config.value=await loadCheckoutConfig(config.value);clockTick.value=Date.now();
  const scheduleError=deliveryError();if(scheduleError)throw Error(scheduleError);
  if(!isValidCPF(form.value.cpf)||!isValidPhone(form.value.buyerPhone)||!isValidPhone(form.value.recipientPhone))throw Error('Confira o CPF e os telefones antes de continuar.');
  const previousLines=orderLines.value;
  const refreshed=await Promise.all(previousLines.map(async line=>{const fresh=await getEcommerceProduct(line.product.id);if(!fresh||!canPurchase(fresh,line.quantity))throw Error('Um produto ou quantidade ficou indisponível. Confira sua cesta.');return {product:fresh,quantity:line.quantity};}));
  const changed=refreshed.some((line,index)=>Math.abs(price(line.product)-price(previousLines[index].product))>0.001);
  basketProducts.value=refreshed;product.value=refreshed[0].product;
  if(changed)throw Error('Os preços foram atualizados. Confira o novo total e confirme novamente.');
  // Revalida no momento da compra; o banco faz a validação final e autoritativa.
  const previousTotal=quotedTotal;
  const {data:{session},error:sessionError}=await db().auth.getSession();
  if(sessionError)throw sessionError;
  const userId=session?.user.id??null;
  if(coupon.value){
    coupon.value=await validateCoupon(coupon.value.code,grossTotal.value);
    if(coupon.value.require_cpf_validation&&!coupon.value.is_first_purchase)throw Error('Cupom exige validação adicional.');
    if(coupon.value.allow_promotional_products===false && hasPromotionalProduct.value)throw Error('Este cupom não permite produtos promocionais.');
    if(coupon.value.is_first_purchase){
      firstDiscount.value=await authorizeFirst('check',userId);
      if(total.value!==previousTotal)throw Error('O desconto foi atualizado. Confira o total e confirme novamente.');
      firstDiscount.value=await authorizeFirst('reserve',userId);
    }
  }
  const discount=previewDiscount.value;
  const expectedTotal=Number((grossTotal.value-discount).toFixed(2));
  if(expectedTotal!==previousTotal)throw Error('O valor do pedido foi atualizado. Confira o total e confirme novamente.');
  if(expectedTotal<=0)throw Error('Pedido sem valor a pagar exige atendimento.');
  const p=selectedPeriod.value!;
  const freight=selectedShipping(standardShipping.value!,expressPrice.value,useExpress.value);
  const items=orderLines.value.map(({product:fresh,quantity})=>({id:fresh.id,product_id:fresh.id,product_name:fresh.nome,name:fresh.nome,image_url:fresh.imagem_url,price:price(fresh),quantity,size:null,addons:[],bouquet_composition:null,card:null,shippingCost:standardShipping.value,deliveryType:freight.deliveryType,expressPrice:freight.expressShipping}));
  const payload={
   p_user_id:userId,p_total_amount:expectedTotal,p_items:items,
   p_delivery_address:{name:form.value.recipientName,recipientName:form.value.recipientName,phone:form.value.recipientPhone,street:form.value.street,number:form.value.number,complement:form.value.complement,neighborhood:form.value.neighborhood,district:form.value.neighborhood,city:form.value.city,state:form.value.state,zipCode:digits(form.value.zipCode)},
   p_payment_method:'pending',p_delivery_type:freight.deliveryType,p_delivery_period:p.period_name,p_delivery_date:form.value.deliveryDate,
   p_buyer_phone:form.value.buyerPhone,p_recipient_phone:form.value.recipientPhone,p_seller_id:config.value.sellerId,
   p_metadata:{email:form.value.email,cpf:digits(form.value.cpf),buyer_name:form.value.buyerName,recipient_name:form.value.recipientName,delivery_date:form.value.deliveryDate,delivery_period:p.period_name,delivery_period_id:p.id,delivery_period_start:p.start_time,delivery_period_end:p.end_time,cartinha:form.value.cartinha||null,
    shipping_cost:freight.amount,express_shipping_cost:freight.expressShipping,shipping_type:freight.shippingType,delivery_type:freight.deliveryType,
    subtotal:subtotal.value,coupon_code:coupon.value?.code||null,discount_amount:discount,tax:0,origin:'catalogo_vue',attribution_consent:'denied'}
  };
  const {data,error:rpcError}=await db().rpc('create_order',payload);
  if(rpcError){
    console.error('Checkout.create_order',{code:rpcError.code,message:rpcError.message,details:rpcError.details,hint:rpcError.hint});
    if(rpcError.message?.includes('COUPON_MISMATCH'))throw Error('Não foi possível confirmar o desconto deste cupom. A regra do pedido difere da validação do cupom; o atendimento precisa conferir o cadastro antes de prosseguir.');
    throw Error(rpcError.message||'Não foi possível criar o pedido.');
  }
  const created=createdOrderData(data);
  // Guardar o ID imediatamente: se a conferência falhar, não duplicar pedidos ao tentar novamente.
  orderId.value=String(created.id);
  // A RPC retorna o registro inserido pelo servidor. Não exige SELECT público em orders.
  let persisted=created;
  if(created.total_amount==null || !created.metadata){
    const lookup=await db().from('orders').select('id,total_amount,metadata').eq('id',orderId.value).maybeSingle();
    if(lookup.error||!lookup.data)throw Error('Não foi possível confirmar o valor autorizado do pedido.');
    persisted=lookup.data;
  }
  const official=verifyOrderTotal(persisted,expectedTotal,coupon.value?.code||null,discount);
  if(coupon.value?.is_first_purchase){const bound=await authorizeFirst('reserve',userId,orderId.value);if(Math.abs(bound-discount)>0.009)throw Error('Reserva do benefício divergente.');}
  confirmedTotal.value=official;
  step.value=5;
  if(form.value.cartinha){void db().functions.invoke('sync-ecommerce-cartinha',{body:{order_id:orderId.value}}).catch(()=>{});}
 }catch(e){error.value=orderId.value?`Pedido ${orderId.value} registrado, mas o pagamento está bloqueado: ${e instanceof Error?e.message:String(e)} Entre em contato com o atendimento; não refaça o pedido.`:(e instanceof Error?e.message:String(e))}finally{busy.value=false;}}
async function generatePix(){
 if(busy.value||!orderId.value||confirmedTotal.value===null||pix.value||paymentLocked.value)return;
 busy.value=true;error.value='';
 try{
  const scheduleError=paymentScheduleError();if(scheduleError){error.value=scheduleError;return;}
  paymentAttempted.value=true;
  const r=await invokePayment<unknown>('generate-pix',{orderId:orderId.value,amount:authorizedPaymentAmount(),description:`Pedido Catálogo #${orderId.value}`,userEmail:form.value.email,...(pixResumeToken.value?{resumeToken:pixResumeToken.value}:{})});
  const raw=paymentData(r);if(typeof raw.resume_token==='string')pixResumeToken.value=raw.resume_token;
  if(pixResumeToken.value){savePixResume({orderId:orderId.value,resumeToken:pixResumeToken.value,paymentId:raw.payment_id?String(raw.payment_id):null});pendingResume.value=getPixResume();}
  paymentId.value=String(raw.payment_id||'');
  const parsed=parsePixResult(r);
  if(parsed.paid){pixResumeToken.value=parsed.resume_token;acceptPaymentStatus({status:'approved'});return;}
  if('terminal' in parsed){acceptPaymentStatus({status:parsed.terminal});return;}
  if('expired' in parsed){
   // The device clock cannot establish cancellation or authorize another charge.
   pix.value=null;paymentState.value='pending';paymentUncertain.value=true;
   result.value='O prazo informado para este Pix terminou. Consulte a situação do pagamento antes de gerar outro código.';
   startMonitoring();return;
  }
  pixResumeToken.value=parsed.pix.resume_token||pixResumeToken.value;
  pix.value=parsed.pix;paymentUncertain.value=false;paymentState.value='pending';
  result.value='Pix gerado. Aguardando a confirmação do pagamento.';startMonitoring();
 }catch(e){
  handlePaymentFailure(e);
 }finally{busy.value=false;}
}
async function payCard(formData:CardPaymentFormData){
 if(busy.value||paymentLocked.value||!orderId.value||confirmedTotal.value===null)throw Error('Aguarde a confirmação do pagamento atual.');
 if(!formData.token||!formData.payment_method_id)throw Error('Não foi possível validar este cartão.');
 busy.value=true;error.value='';result.value='';
 try{
  const scheduleError=paymentScheduleError();if(scheduleError){error.value=scheduleError;return;}
  paymentAttempted.value=true;
  if(!cardAttemptKey.value)cardAttemptKey.value=crypto.randomUUID();
  const r=await invokePayment<unknown>('process-payment',{
   orderId:orderId.value,token:formData.token,amount:authorizedPaymentAmount(),
   installments:Number(formData.installments)||1,paymentMethodId:formData.payment_method_id,
   ...(formData.issuer_id!=null?{issuerId:String(formData.issuer_id)}:{}),
   payer:{...formData.payer,email:formData.payer?.email||form.value.email},
   idempotencyKey:cardAttemptKey.value,
  });
  const cardData=paymentData(r);paymentId.value=String(cardData.payment_id||cardData.id||'');
  if(!acceptPaymentStatus(r)){
   paymentUncertain.value=true;result.value='Solicitação recebida. Consulte a situação para confirmar o resultado.';
  }else if(['pending','processing'].includes(paymentState.value)){startMonitoring();}
 }catch(e){
  handlePaymentFailure(e);
  throw e;
 }finally{busy.value=false;}
}
async function copyPix(){
 if(!pix.value)return;
 try{await navigator.clipboard.writeText(pix.value.pix_code);result.value='Código Pix copiado. Aguardando a confirmação do pagamento.';}
 catch{error.value='Selecione e copie o código Pix no campo abaixo.';}
}
async function checkStatus(silent=false){
 if(!orderId.value||!paymentAttempted.value||busy.value||paymentState.value==='approved'||disposed)return;
 busy.value=true;if(!silent)error.value='';
 try{
  let r:unknown;
  if(pixResumeToken.value){
   const recovery=await invokePayment<unknown>('recover-checkout',{orderId:orderId.value,resumeToken:pixResumeToken.value});
   const recovered=getRecoveryState(recovery,orderId.value);
   if(recovered.kind==='paid'){acceptPaymentStatus({status:'approved'});return;}
   statusFailures=0;
   if(recovered.kind==='cancelled'){orderClosed.value=true;pix.value=null;paymentState.value='cancelled';clearPixResume(orderId.value);pendingResume.value=getPixResume();stopMonitoring();result.value='Este pedido foi cancelado. Entre em contato com o atendimento.';return;}
   if(recovered.kind==='pending'){pix.value=recovered.pix;paymentState.value='pending';paymentUncertain.value=false;result.value='Pagamento aguardando confirmação.';return;}
   if(recovered.kind==='unavailable'){pix.value=null;paymentUncertain.value=true;result.value='O Pix precisa de conferência. Consulte a situação ou fale com o atendimento antes de iniciar outro pagamento.';return;}
   r=recovery;
  }else{
   r=await invokePayment<unknown>('verify-mp-payment',{order_id:orderId.value});
   const data=paymentData(r);
   if(data.payment_status==='failed'){orderClosed.value=true;paymentState.value='cancelled';stopMonitoring();result.value='O pagamento não foi concluído e o pedido foi encerrado. Entre em contato com o atendimento.';return;}
  }
  statusFailures=0;
  if(paymentData(r).payment_created===false){
   paymentState.value='idle';paymentUncertain.value=false;paymentAttempted.value=false;cardAttemptKey.value='';pix.value=null;stopMonitoring();
   result.value='O serviço confirmou que não existe cobrança para este pedido. Você pode escolher como pagar.';return;
  }
  if(!acceptPaymentStatus(r)&&!silent)result.value='A confirmação ainda não está disponível. Aguarde ou consulte o atendimento.';
 }catch(e){
  if(e instanceof PaymentInvocationError&&e.paymentCreated===false){handlePaymentFailure(e);return;}
  statusFailures++;
  if(!silent||statusFailures>=3){error.value=e instanceof Error?e.message:String(e);stopMonitoring();}
 }finally{busy.value=false;}
}
</script>
<template>
<StoreHeader />
<main id="conteudo" class="container checkout-shell shopping-checkout">
 <RouterLink :to="fromCart?'/carrinho':'/catalogo'" class="back"><ArrowLeft :size="16"/> {{fromCart?'Voltar à cesta':'Voltar ao catálogo'}}</RouterLink>
 <div class="shopping-page-title"><ShoppingBag :size="30"/><div><h1>Finalizar compra</h1><p>Falta pouco para transformar um momento em uma lembrança especial.</p></div><span class="shopping-secure-label"><LockKeyhole :size="16"/> Compra segura</span></div>
 <p v-if="loading" class="notice" role="status">Preparando sua compra...</p>
 <p v-if="error" class="notice error" role="alert">{{error}}</p>
 <div v-if="pendingResume&&!orderId" class="shopping-resume-banner"><div><strong>Você tem um Pix para acompanhar</strong><p>Consulte o pagamento anterior antes de iniciar outro pedido.</p></div><RouterLink to="/retomar-pagamento" class="btn outline">Retomar pagamento</RouterLink></div>
 <div v-if="sundayBlocked&&!orderId" class="notice">As vendas estão pausadas neste domingo. Fale com nosso atendimento.</div>
 <div v-if="product&&!loading" class="checkout-grid">
  <div class="checkout-main">
   <ol class="checkout-steps" aria-label="Etapas da compra"><li v-for="(label,index) in ['Entrega','Data','Comprador','Revisão','Pagamento']" :key="label" :class="{current:step===index+1,done:step>index+1}" :aria-current="step===index+1?'step':undefined"><b><Check v-if="step>index+1" :size="14"/><template v-else>{{index+1}}</template></b><span>{{label}}</span></li></ol>
   <fieldset v-if="step<5" :disabled="busy||couponBusy||Boolean(orderId)" class="checkout-fields">
    <section v-if="step===1" class="checkout-panel">
     <h2><Truck :size="21"/> 1. Entrega e cartinha</h2><p class="checkout-help">Para quem vamos entregar esse carinho?</p>
     <div class="checkout-two"><label>Nome de quem recebe *<input v-model="form.recipientName" autocomplete="name"/></label><label>Telefone de quem recebe *<input v-model="form.recipientPhone" type="tel" inputmode="tel" placeholder="(19) 99999-9999"/></label></div>
     <div class="checkout-two"><label>CEP *<input v-model="form.zipCode" inputmode="numeric" autocomplete="postal-code" maxlength="9" placeholder="00000-000"/></label><div class="checkout-cep"><button class="btn primary" type="button" :disabled="busy" @click="checkCep">{{busy?'Consultando CEP...':'Validar CEP'}}</button></div></div>
     <div v-if="cepValidated" class="shopping-delivery-confirmed"><Check :size="17"/><span>Entrega disponível em <strong>{{form.city}}/{{form.state}}</strong></span></div>
     <div class="checkout-two"><label>Rua *<input v-model="form.street" autocomplete="address-line1"/></label><label>Número *<input v-model="form.number"/></label></div>
     <div class="checkout-two"><label>Bairro *<input v-model="form.neighborhood"/></label><label>Complemento<input v-model="form.complement" placeholder="Apartamento, bloco, referência..."/></label></div>
     <label>Mensagem para acompanhar as flores<textarea v-model="form.cartinha" rows="3" placeholder="Escreva sua mensagem especial (opcional)"></textarea></label>
     <p class="checkout-help">A cidade e o valor da entrega são confirmados pelo CEP.</p>
     <button class="btn primary full" @click="next">Continuar →</button>
    </section>
    <section v-if="step===2" class="checkout-panel">
     <h2><CalendarDays :size="21"/> 2. Data e período de entrega</h2>
     <label>Data de entrega *<input v-model="form.deliveryDate" type="date" :min="earliestDate"/></label>
     <label>Período disponível *<select v-model="periodId"><option value="">Selecione</option><option v-for="p in availablePeriods" :key="p.id" :value="String(p.id)">{{p.period_name}} ({{getPeriodDisplayRange(p)}})</option></select></label>
     <p v-if="form.deliveryDate&&!availablePeriods.length" class="notice">Não há períodos disponíveis nessa data. Escolha uma data futura.</p>
     <fieldset class="shopping-shipping-options"><legend>Como prefere receber?</legend><label :class="{selected:!useExpress}"><input v-model="useExpress" type="radio" :value="false"/><span><strong>Entrega normal</strong><small>No período selecionado</small></span><b>{{money(standardShipping??0)}}</b></label><label v-if="expressAvailable" :class="{selected:useExpress}"><input v-model="useExpress" type="radio" :value="true"/><span><strong>Entrega expressa</strong><small>Disponibilidade confirmada para a entrega</small></span><b>{{money(expressPrice)}}</b></label></fieldset>
     <p class="checkout-help">Uma entrega, um frete. Ao escolher expressa, o valor dela substitui o normal.</p>
     <div class="checkout-actions"><button class="btn outline" @click="step=1">← Voltar</button><button class="btn primary" @click="next">Continuar →</button></div>
    </section>
    <section v-if="step===3" class="checkout-panel">
     <h2><UserRound :size="21"/> 3. Dados do comprador</h2><p class="checkout-help">Usamos esses dados para identificar e acompanhar sua compra.</p>
     <div class="checkout-two"><label>Nome completo *<input v-model="form.buyerName" autocomplete="name"/></label><label>Telefone *<input v-model="form.buyerPhone" type="tel" inputmode="tel" autocomplete="tel"/></label></div>
     <div class="checkout-two"><label>Email *<input v-model="form.email" type="email" autocomplete="email"/></label><label>CPF *<input v-model="form.cpf" inputmode="numeric" placeholder="000.000.000-00"/></label></div>
     <div class="checkout-actions"><button class="btn outline" @click="step=2">← Voltar</button><button class="btn primary" @click="next">Continuar →</button></div>
    </section>
    <section v-if="step===4" class="checkout-panel">
     <h2><Check :size="21"/> 4. Revisão do pedido</h2>
     <div class="shopping-review-block"><strong>Quem recebe</strong><p>{{form.recipientName}} · {{form.recipientPhone}}</p><p>{{form.street}}, {{form.number}}{{form.complement?' — '+form.complement:''}}</p><p>{{form.neighborhood}} · {{form.city}}/{{form.state}} · CEP {{form.zipCode}}</p></div>
     <div class="shopping-review-block"><strong>Quando entregar</strong><p>{{form.deliveryDate.split('-').reverse().join('/')}} · {{selectedPeriod?.period_name}} · {{useExpress?'Expressa':'Normal'}}</p></div>
     <div class="shopping-review-block"><strong>Comprador</strong><p>{{form.buyerName}} · {{form.email}}</p></div>
     <div class="shopping-review-block"><strong>Sua mensagem</strong><p>{{form.cartinha||'Sem mensagem'}}</p></div>
     <p class="checkout-help">Confira os dados. Na próxima etapa, escolha Pix ou cartão para pagar.</p>
     <div class="checkout-actions"><button class="btn outline" @click="step=3">← Voltar</button><button class="btn primary" :disabled="busy||couponBusy||Boolean(orderId)||sundayBlocked" @click="createOrder">{{busy?'Confirmando pedido...':'Confirmar e ir para pagamento →'}}</button></div>
    </section>
   </fieldset>
   <section v-if="step===5" class="checkout-panel">
    <h2><LockKeyhole :size="21"/> 5. Escolha como pagar</h2><p>Pedido <strong>#{{orderId.slice(0,8)}}</strong> · Total <strong>{{money(paymentTotal)}}</strong></p>
    <p v-if="coupon" class="catalog-coupon-discount">Cupom {{coupon.code}}: − {{money(previewDiscount)}} · desconto incluído no pagamento.</p>
    <div v-if="paymentState!=='approved'&&!orderClosed" class="checkout-methods"><button :disabled="busy||paymentLocked" :class="{selected:method==='pix'}" @click="method='pix'" type="button">Pix · QR Code</button><button :disabled="busy||paymentLocked" :class="{selected:method==='card'}" @click="method='card'" type="button">Cartão de crédito</button></div>
    <div v-if="method==='pix'&&paymentState!=='approved'&&!orderClosed"><div v-if="!pix"><p>Pague com o QR Code ou com Pix Copia e Cola.</p><button :disabled="busy||paymentLocked" class="btn primary full" @click="generatePix">{{busy?'Aguarde...':`Gerar Pix de ${money(paymentTotal)}`}}</button></div><div v-else class="pix-result"><img v-if="pix.qr_code" :src="pix.qr_code" alt="QR Code para pagamento Pix"/><p v-else>Use o código Pix Copia e Cola abaixo.</p><label>Pix copia e cola<textarea :value="pix.pix_code" readonly rows="4"></textarea></label><button class="btn primary" @click="copyPix">Copiar código Pix</button></div></div>
    <CardPayment v-else-if="method==='card'&&!paymentLocked" :amount="paymentTotal" :email="form.email" :max-installments="maxInstallments" :disabled="busy||paymentLocked" :submit-payment="payCard"/>
    <p v-else-if="paymentState!=='approved'&&!orderClosed" class="notice">Acompanhe o pagamento abaixo antes de iniciar uma nova cobrança.</p>
    <p v-if="result" class="notice" :class="{'shopping-payment-success':paymentState==='approved'}" role="status">{{result}}</p>
    <button v-if="paymentAttempted&&paymentState!=='approved'&&!orderClosed" class="btn outline" type="button" :disabled="busy" @click="checkStatus(false)">Consultar situação do pagamento</button>
    <RouterLink v-if="paymentState==='approved'" to="/catalogo" class="btn primary">Voltar à loja</RouterLink>
    <p class="checkout-help">A confirmação aparece aqui após o processamento do pagamento.</p>
   </section>
  </div>
  <aside class="checkout-panel checkout-summary"><h2>Resumo da compra</h2>
   <article v-for="line in orderLines" :key="line.product.id" class="shopping-summary-item"><img v-if="line.product.imagem_url" :src="imageUrl(line.product.imagem_url)" :alt="line.product.nome"/><div><strong>{{line.product.nome}}</strong><span>{{money(price(line.product))}} por unidade</span><label :for="`checkout-qty-${line.product.id}`">Quantidade</label><input :id="`checkout-qty-${line.product.id}`" type="number" min="1" :max="line.product.estoque??999" :value="line.quantity" :disabled="busy||couponBusy||step>=4" @change="updateQuantity(line.product.id,$event)"/></div></article>
   <p>Produtos <strong>{{money(subtotal)}}</strong></p><p>{{useExpress?'Entrega expressa':'Entrega'}} <strong>{{shipping===null?'A calcular':money(shipping)}}</strong></p>
   <div class="catalog-coupon"><label for="catalog-coupon-code"><Tag :size="15"/> Tem um cupom de desconto?</label><div class="catalog-coupon-row"><input id="catalog-coupon-code" v-model="couponInput" :disabled="busy||couponBusy||Boolean(orderId)" maxlength="80" placeholder="Código do cupom" autocomplete="off" @keyup.enter="applyCoupon"/><button type="button" class="btn primary" :disabled="busy||couponBusy||Boolean(orderId)||!couponInput.trim()" @click="applyCoupon">{{couponBusy?'Verificando...':'Aplicar'}}</button></div><p v-if="couponMessage" class="catalog-coupon-note" role="status">{{couponMessage}}</p><div v-if="coupon" class="catalog-coupon-applied"><span>✓ {{coupon.code}}</span><button type="button" class="shopping-text-button" :disabled="busy||couponBusy||Boolean(orderId)" @click="removeCoupon">Remover</button></div></div>
   <p v-if="coupon" class="catalog-coupon-discount">Desconto <strong>− {{money(previewDiscount)}}</strong></p><div class="checkout-total">Total a pagar <strong>{{money(orderId?paymentTotal:total)}}</strong></div>
   <small><LockKeyhole :size="14"/> Pagamento processado pelo Mercado Pago.</small>
  </aside>
 </div>
</main><StoreFooter />
</template>
<style scoped>
.checkout-fields { border: 0; padding: 0; margin: 0; min-width: 0; }
.checkout-fields:disabled { opacity: .8; }
.checkout-methods button:disabled { cursor: default; }
</style>
