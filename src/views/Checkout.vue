<script setup lang="ts">
import {ref,computed,onMounted,onUnmounted,watch,nextTick} from 'vue';
import {RouterLink,useRoute,useRouter} from 'vue-router';
import {ArrowLeft,LockKeyhole,MapPin,UserRound,Clock,ShoppingBag,Check,Tag,MessageSquare,CheckCircle2,AlertCircle,QrCode,CreditCard,Copy,RefreshCw,X,LoaderCircle} from 'lucide-vue-next';
import {db} from '../lib/supabase';
import {getEcommerceProduct,money,price,imageUrl,type Product} from '../lib/catalog';
import {invokePayment,PaymentInvocationError,type CardPaymentFormData} from '../lib/payment';
import {validateCoupon,calculateCoupon,normalizeCouponCode,type Coupon} from '../lib/coupons';
import CardPayment from '../components/CardPayment.vue';
import CheckoutPaymentDialog from '../components/CheckoutPaymentDialog.vue';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
import {cartEntries,setCartQuantity,canPurchase,consumeCart} from '../lib/cart';
import {isValidCPF,isValidPhone} from '../lib/identity';
import {defaultCheckoutConfig,loadCheckoutConfig} from '../lib/checkoutConfig';
import {getTodayStrSP,getEarliestDeliveryDate,getTomorrowStrSP,getValidPeriodsForDate,getPeriodDisplayRange,validateCutoffAtSubmit,validatePeriodAtSubmit,isSundaySalesBlocked,isDailySalesBlocked,isExpressDeliveryDisabled,selectedShipping,type DeliveryPeriod} from '../lib/delivery';
import {savePixResume,getPixResume,clearPixResume,getRecoveryState} from '../lib/recovery';
import {parsePixResult,paymentStage,paymentData,createdOrderData,verifyOrderTotal,type PaymentStage} from '../lib/checkout';

const route=useRoute();const router=useRouter();const product=ref<Product|null>(null);const loading=ref(true);const busy=ref(false);const error=ref('');const step=ref(1);
const isMobile=ref(typeof window!=='undefined'&&typeof window.matchMedia==='function'?window.matchMedia('(max-width: 767px)').matches:false);
const paymentOpen=ref(false),cepBusy=ref(false),cepError=ref('');
const fieldErrors=ref<Record<string,string>>({}),touched=ref<Record<string,boolean>>({});
const formElement=ref<HTMLFormElement|null>(null);
const stepTitles=['Sua cartinha','Endereço de entrega','Data e horário','Seus dados','Revisão e pagamento'];
const fieldLabels:Record<string,string>={buyerName:'Nome Completo',email:'E-mail',cpf:'CPF',buyerPhone:'Telefone / WhatsApp',recipientName:'Nome Recebedor',recipientPhone:'Telefone de quem vai receber',zipCode:'CEP',street:'Rua/Avenida',number:'Número',neighborhood:'Bairro',deliveryDate:'Data de Entrega',deliveryPeriod:'Período de Entrega'};
const fieldsByStep:Record<number,string[]>={2:['recipientName','recipientPhone','zipCode','street','number','neighborhood'],3:['deliveryDate','deliveryPeriod'],4:['buyerName','email','cpf','buyerPhone']};
const errorList=computed(()=>Object.entries(fieldErrors.value).filter(([,message])=>message));
let mobileMedia:MediaQueryList|null=null,cepTimer:ReturnType<typeof setTimeout>|null=null,checkingCep='';
const onViewportChange=(event:MediaQueryListEvent)=>{isMobile.value=event.matches;};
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
onUnmounted(()=>{disposed=true;stopMonitoring();if(clockTimer)clearInterval(clockTimer);if(cepTimer)clearTimeout(cepTimer);mobileMedia?.removeEventListener?.('change',onViewportChange);document.removeEventListener('visibilitychange',onVisible);});
function onVisible(){if(document.visibilityState==='visible'){clockTick.value=Date.now();if(paymentAttempted.value)void checkStatus(true);}}
function acceptPaymentStatus(data:unknown){
 const status=paymentStage(data);
 if(status==='idle')return false;
 paymentState.value=status;
 if(status==='approved'){
  if(disposed)return false;
  const receipt={orderId:orderId.value,total:confirmedTotal.value,method:method.value,date:form.value.deliveryDate,period:selectedPeriod.value?.period_name,items:orderLines.value.map(line=>({name:line.product.nome,quantity:line.quantity}))};
  paymentUncertain.value=false;result.value='Pagamento confirmado! Seu pedido foi recebido.';clearPixResume(orderId.value);pendingResume.value=getPixResume();if(fromCart.value)consumeCart(orderLines.value.map(line=>({id:line.product.id,quantity:line.quantity})));stopMonitoring();
  paymentOpen.value=false;void router.replace({path:'/compra-confirmada',state:{receipt}});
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
function authorizedPaymentAmount(){if(confirmedTotal.value===null||!Number.isFinite(confirmedTotal.value)||confirmedTotal.value<=0||!orderId.value)throw Error("O valor do pagamento ainda não foi confirmado pelo servidor.");return confirmedTotal.value;}
async function authorizeFirst(action:'check'|'reserve', userId:string|null, id:string|null=null){
 const c=coupon.value;if(!c?.is_first_purchase)throw Error('Cupom de primeira compra não selecionado.');
 if(form.value.cpf.replace(/\D/g,'').length!==11)throw Error('Informe o CPF do comprador na etapa Seus Dados antes de aplicar este cupom.');
 if(eligibleSubtotal.value<=0)throw Error('Este produto não é elegível para o benefício.');
 const r=await invokePayment<any>('validate-first-purchase',{cpf:form.value.cpf.replace(/\D/g,''),email:form.value.email||null,phone:form.value.buyerPhone||null,userId,orderId:id,cartSubtotal:eligibleSubtotal.value,action});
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
onMounted(async()=>{
 if(typeof window.matchMedia==='function'){mobileMedia=window.matchMedia('(max-width: 767px)');isMobile.value=mobileMedia.matches;mobileMedia.addEventListener?.('change',onViewportChange);}
 try{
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
watch(()=>form.value.zipCode,(value,previous)=>{
 if(digits(value)===digits(previous)||orderId.value)return;
 cepRequestId++;cepValidated.value=false;cepBusy.value=false;checkingCep='';cepError.value='';standardShipping.value=null;expressPrice.value=0;useExpress.value=false;form.value.city='';form.value.state='';periodId.value='';
 if(cepTimer)clearTimeout(cepTimer);
 if(digits(value).length===8)cepTimer=setTimeout(()=>{cepTimer=null;void checkCep();},600);
},{flush:'sync'});
watch(()=>getTodayStrSP(now.value),(date,previous)=>{if(date!==previous&&!orderId.value){form.value.zipCode='';form.value.deliveryDate='';periodId.value='';}});
watch(step,()=>{if(isMobile.value)void nextTick(()=>{document.getElementById('checkout-step-title')?.focus({preventScroll:true});document.getElementById('checkout-progress')?.scrollIntoView?.({block:'start',behavior:'smooth'});});});
watch(()=>form.value.deliveryDate,()=>{if(touched.value.deliveryDate&&!orderId.value)validateField('deliveryDate');});
watch(periodId,()=>{if(touched.value.deliveryPeriod&&!orderId.value)validateField('deliveryPeriod');});
function formatValue(field:string,value:string){
 const d=value.replace(/\D/g,'');
 if(field==='cpf')return d.slice(0,11).replace(/^(\d{3})(\d)/,'$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/,'$1.$2.$3').replace(/\.(\d{3})(\d)/,'.$1-$2');
 if(field==='zipCode')return d.slice(0,8).replace(/^(\d{5})(\d)/,'$1-$2');
 if(field==='buyerPhone'||field==='recipientPhone'){
  const phone=d.slice(0,11);if(phone.length<=2)return phone?`(${phone}`:'';
  const local=phone.slice(2),split=phone.length===11?5:4;
  return `(${phone.slice(0,2)}) ${local.length>split?local.slice(0,split)+'-'+local.slice(split):local}`;
 }
 return value;
}
function inputField(field:keyof typeof form.value,event:Event){
 form.value[field]=formatValue(field,(event.target as HTMLInputElement).value);
 if(touched.value[field]&&field!=='zipCode')validateField(field);
}
function fieldMessage(field:string):string{
 const value=field==='deliveryPeriod'?periodId.value:String(form.value[field as keyof typeof form.value]??'');
 if(!value.trim())return 'Este campo é obrigatório.';
 if(field==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))return 'Informe um e-mail válido.';
 if(field==='cpf'&&!isValidCPF(value))return 'Informe um CPF válido.';
 if((field==='buyerPhone'||field==='recipientPhone')&&!isValidPhone(value))return 'Informe um telefone com DDD e 10 ou 11 dígitos.';
 if(field==='zipCode'&&(digits(value).length!==8||!cepValidated.value))return cepError.value||'Aguarde a confirmação de um CEP atendido.';
 if(field==='deliveryDate'){
  if(!cepValidated.value)return 'Valide o CEP antes de escolher a entrega.';
  const timestamp=new Date(Date.now()+config.value.clockOffset);
  if(value<getTodayStrSP(timestamp))return 'Selecione uma data de entrega válida.';
  if(isDailySalesBlocked(config.value.daily,timestamp)&&value===getTodayStrSP(timestamp))return 'As entregas de hoje estão pausadas. Escolha uma data futura.';
  const cutoff=validateCutoffAtSubmit(value,timestamp);if(!cutoff.ok)return cutoff.reason;
 }
 if(field==='deliveryPeriod'&&(!selectedPeriod.value||!availablePeriods.value.some(p=>String(p.id)===value)))return 'Selecione um período disponível para essa data.';
 return '';
}
function validateField(field:string){const message=fieldMessage(field);if(message)fieldErrors.value[field]=message;else delete fieldErrors.value[field];return !message;}
function blurField(field:string){touched.value[field]=true;if(field==='zipCode'&&digits(form.value.zipCode).length===8){if(cepTimer)clearTimeout(cepTimer);cepTimer=null;void checkCep();return;}validateField(field);}
async function focusFirstError(){
 await nextTick();await nextTick();
 const element=Array.from(formElement.value?.querySelectorAll<HTMLElement>('[aria-invalid="true"]')||[]).find(item=>!item.closest('[hidden]'));
 element?.focus({preventScroll:true});element?.scrollIntoView?.({behavior:'smooth',block:'center'});
}
function validateFields(fields:string[]){let valid=true;for(const field of fields){touched.value[field]=true;if(!validateField(field))valid=false;}if(!valid)void focusFirstError();return valid;}
function goStep(target:number){if(busy.value||orderId.value)return;error.value='';step.value=Math.min(5,Math.max(1,target));}
function nextMobile(current:number){if(busy.value||orderId.value)return;error.value='';if(!validateFields(fieldsByStep[current]||[]))return;if(current===3&&!validPeriod()){error.value=deliveryError();return;}step.value=Math.min(5,current+1);}
function skipMessage(){if(busy.value||orderId.value)return;form.value.cartinha='';goStep(2);}
function openPayment(){if(orderId.value&&confirmedTotal.value!==null)paymentOpen.value=true;}
function closePayment(){if(!busy.value)paymentOpen.value=false;}
function chooseTomorrow(){if(orderId.value||busy.value)return;form.value.deliveryDate=getTomorrowStrSP(new Date(Date.now()+config.value.clockOffset));periodId.value='';delete fieldErrors.value.deliveryDate;delete fieldErrors.value.deliveryPeriod;goStep(3);}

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
async function checkCep(){
 if(busy.value||orderId.value)return;
 if(cepTimer)clearTimeout(cepTimer);cepTimer=null;
 const cep=digits(form.value.zipCode);
 if(cep.length!==8){touched.value.zipCode=true;validateField('zipCode');return;}
 if(cepValidated.value||(cepBusy.value&&checkingCep===cep))return;
 const requestId=++cepRequestId;checkingCep=cep;cepBusy.value=true;cepError.value='';cepValidated.value=false;standardShipping.value=null;
 try{const r=await invokePayment<any>('validate-delivery-cep',{cep});
  if(disposed||requestId!==cepRequestId||cep!==digits(form.value.zipCode))return;
  if(!r.valid||!r.served||!r.city||!r.state)throw Error(r.message||'CEP não atendido ou frete indisponível.');
  form.value.city=r.city;form.value.state=r.state;form.value.street=r.street||form.value.street;form.value.neighborhood=r.neighborhood||form.value.neighborhood;
  standardShipping.value=0;expressPrice.value=Number.isFinite(Number(r.expressPrice))&&Number(r.expressPrice)>0?Number(r.expressPrice):0;cepValidated.value=true;delete fieldErrors.value.zipCode;
 }catch(e){if(!disposed&&requestId===cepRequestId){cepError.value=e instanceof Error?e.message:String(e);fieldErrors.value.zipCode=cepError.value;touched.value.zipCode=true;}}
 finally{if(requestId===cepRequestId){cepBusy.value=false;checkingCep='';}}
}

async function createOrder(){
 if(busy.value||couponBusy.value||cepBusy.value)return;
 if(orderId.value){openPayment();return;}
 error.value='';
 const required=[...fieldsByStep[4],...fieldsByStep[2],...fieldsByStep[3]];
 if(!validateFields(required)){
  if(isMobile.value){const first=required.find(field=>fieldErrors.value[field]);step.value=fieldsByStep[2].includes(first||'')?2:fieldsByStep[3].includes(first||'')?3:4;void focusFirstError();}
  return;
 }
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
  const {data,error:rpcError}=await db().rpc('create_order_catalogo',payload);
  if(rpcError){
    console.error('Checkout.create_order_catalogo',{code:rpcError.code,message:rpcError.message,details:rpcError.details,hint:rpcError.hint});
    if(rpcError.message?.includes('COUPON_MISMATCH'))throw Error('Não foi possível confirmar o desconto deste cupom. A regra do pedido difere da validação do cupom; o atendimento precisa conferir o cadastro antes de prosseguir.');
    if(rpcError.message?.includes('FREIGHT_MISMATCH'))throw Error('O valor do frete não foi confirmado pelo servidor. Entre em contato com o atendimento para conferir a tarifa de entrega. Nenhum pagamento foi iniciado.');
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
  step.value=5;paymentOpen.value=true;
  if(form.value.cartinha){void db().functions.invoke('sync-ecommerce-cartinha',{body:{order_id:orderId.value}}).catch(()=>{});}
 }catch(e){error.value=orderId.value?`Pedido ${orderId.value} registrado, mas o pagamento está bloqueado: ${e instanceof Error?e.message:String(e)} Entre em contato com o atendimento; não refaça o pedido.`:(e instanceof Error?e.message:String(e))}finally{busy.value=false;}}
async function generatePix(){
 if(!paymentOpen.value||busy.value||!orderId.value||confirmedTotal.value===null||pix.value||paymentLocked.value)return;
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
 if(!paymentOpen.value)throw Error('Abra a janela de pagamento para continuar.');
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
<main id="conteudo" class="container shopping-checkout-exact">
 <RouterLink :to="fromCart?'/carrinho':'/catalogo'" class="shopping-checkout-back"><ArrowLeft :size="16"/> {{fromCart?'Voltar à cesta':'Voltar ao catálogo'}}</RouterLink>
 <h1 v-if="!isMobile" class="shopping-checkout-title"><ShoppingBag :size="28"/> Finalizar Compra</h1>
 <p v-if="loading" class="shopping-checkout-notice" role="status"><LoaderCircle :size="18" class="shopping-spin"/> Preparando sua compra...</p>
 <div v-if="error&&!paymentOpen" class="shopping-checkout-notice is-error" role="alert"><AlertCircle :size="20"/><span>{{error}}</span></div>
 <div v-if="errorList.length&&!isMobile&&!orderId" class="shopping-checkout-errors" role="alert">
  <strong><AlertCircle :size="18"/> Preencha os seguintes campos corretamente:</strong>
  <ul><li v-for="[field,message] in errorList" :key="field">{{fieldLabels[field]||field}}: {{message}}</li></ul>
 </div>
 <div v-if="pendingResume&&!orderId" class="shopping-checkout-resume">
  <CheckCircle2 :size="20"/><p>Você tem um pagamento Pix em andamento. Retome para concluir sem refazer o pedido.</p>
  <RouterLink to="/retomar-pagamento" class="shopping-checkout-button is-primary">Retomar pagamento</RouterLink>
  <button type="button" class="shopping-checkout-link" @click="pendingResume=null">Agora não</button>
 </div>
 <div v-if="sundayBlocked&&!orderId" class="shopping-checkout-notice is-warning"><AlertCircle :size="20"/><p>As vendas estão pausadas neste domingo. Você pode continuar consultando os produtos e falar com nosso atendimento.</p></div>
 <div v-if="dailyBlocked&&!orderId" class="shopping-checkout-notice is-warning"><Clock :size="20"/><p>As entregas de hoje estão pausadas. Escolha uma data futura para receber seu pedido.</p></div>
 <template v-if="product&&!loading">
  <div v-if="isMobile" id="checkout-progress" class="shopping-mobile-progress">
   <div><span>Etapa {{step}} de 5</span><button v-if="step>1&&!orderId" type="button" @click="goStep(step-1)">Voltar</button></div>
   <h1 id="checkout-step-title" tabindex="-1">{{stepTitles[step-1]}}</h1>
   <div class="shopping-progress-track" role="progressbar" aria-label="Progresso da compra" :aria-valuenow="step" aria-valuemin="1" aria-valuemax="5"><span :style="{width:`${step*20}%`}"></span></div>
  </div>
  <form ref="formElement" class="shopping-checkout-form" novalidate @submit.prevent="createOrder">
   <fieldset class="shopping-checkout-main" :disabled="busy||couponBusy||Boolean(orderId)">
    <section class="shopping-form-card shopping-customer-card" :hidden="isMobile&&step!==4" aria-labelledby="customer-title">
     <h2 id="customer-title"><UserRound :size="20"/> Seus Dados</h2>
     <p class="shopping-guest-note"><CheckCircle2 :size="17"/><span>Sem cadastro obrigatório. Informe seus dados para identificar e acompanhar seu pedido.</span></p>
     <div class="shopping-field-grid two-columns">
      <div class="shopping-field"><label for="buyerName">Nome Completo <span>*</span></label><input id="buyerName" v-model="form.buyerName" name="buyerName" autocomplete="section-buyer name" :aria-invalid="Boolean(fieldErrors.buyerName)" :aria-describedby="fieldErrors.buyerName?'buyerName-error':undefined" @blur="blurField('buyerName')"/><p v-if="fieldErrors.buyerName" id="buyerName-error" class="shopping-field-error">{{fieldErrors.buyerName}}</p></div>
      <div class="shopping-field"><label for="email">E-mail <span>*</span></label><input id="email" v-model="form.email" name="email" type="email" autocomplete="section-buyer email" :aria-invalid="Boolean(fieldErrors.email)" :aria-describedby="fieldErrors.email?'email-error':undefined" @blur="blurField('email')"/><p v-if="fieldErrors.email" id="email-error" class="shopping-field-error">{{fieldErrors.email}}</p></div>
      <div class="shopping-field"><label for="cpf">CPF <span>*</span></label><input id="cpf" name="cpf" :value="form.cpf" inputmode="numeric" maxlength="14" placeholder="000.000.000-00" :aria-invalid="Boolean(fieldErrors.cpf)" :aria-describedby="fieldErrors.cpf?'cpf-error':undefined" @input="inputField('cpf',$event)" @blur="blurField('cpf')"/><p v-if="fieldErrors.cpf" id="cpf-error" class="shopping-field-error">{{fieldErrors.cpf}}</p></div>
      <div class="shopping-field"><label for="buyerPhone">Telefone / WhatsApp <span>*</span></label><input id="buyerPhone" name="buyerPhone" :value="form.buyerPhone" type="tel" inputmode="tel" maxlength="15" placeholder="(19) 99999-9999" autocomplete="section-buyer tel" :aria-invalid="Boolean(fieldErrors.buyerPhone)" :aria-describedby="fieldErrors.buyerPhone?'buyerPhone-error':undefined" @input="inputField('buyerPhone',$event)" @blur="blurField('buyerPhone')"/><p v-if="fieldErrors.buyerPhone" id="buyerPhone-error" class="shopping-field-error">{{fieldErrors.buyerPhone}}</p></div>
     </div>
     <div v-if="isMobile" class="shopping-mobile-actions"><button type="button" class="shopping-checkout-button is-primary" @click="nextMobile(4)">Revisar pedido</button><button type="button" class="shopping-checkout-button is-outline" @click="goStep(3)">Voltar</button></div>
    </section>

    <section class="shopping-form-card shopping-delivery-card" :hidden="isMobile&&step!==2&&step!==3" aria-labelledby="delivery-title">
     <h2 id="delivery-title"><MapPin v-if="!isMobile" :size="20"/> {{isMobile?(step===2?'Endereço de entrega':'Data e horário'):'Entrega'}}</h2>
     <div class="shopping-delivery-address" :hidden="isMobile&&step!==2">
      <div class="shopping-field-grid two-columns">
       <div class="shopping-field"><label for="recipientName">Nome Recebedor <span>*</span></label><input id="recipientName" v-model="form.recipientName" name="recipientName" autocomplete="section-recipient name" :aria-invalid="Boolean(fieldErrors.recipientName)" :aria-describedby="fieldErrors.recipientName?'recipientName-error':undefined" @blur="blurField('recipientName')"/><p v-if="fieldErrors.recipientName" id="recipientName-error" class="shopping-field-error">{{fieldErrors.recipientName}}</p></div>
       <div class="shopping-field"><label for="recipientPhone">Telefone de quem vai receber <span>*</span></label><input id="recipientPhone" name="recipientPhone" :value="form.recipientPhone" type="tel" inputmode="tel" maxlength="15" placeholder="(19) 99999-9999" autocomplete="section-recipient tel" :aria-invalid="Boolean(fieldErrors.recipientPhone)" :aria-describedby="fieldErrors.recipientPhone?'recipientPhone-error':undefined" @input="inputField('recipientPhone',$event)" @blur="blurField('recipientPhone')"/><p v-if="fieldErrors.recipientPhone" id="recipientPhone-error" class="shopping-field-error">{{fieldErrors.recipientPhone}}</p></div>
      </div>
      <div class="shopping-field-grid three-columns">
       <div class="shopping-field"><label for="zipCode">CEP <span>*</span></label><div class="shopping-input-status"><input id="zipCode" name="zipCode" :value="form.zipCode" inputmode="numeric" maxlength="9" autocomplete="section-recipient postal-code" placeholder="Digite seu CEP" :aria-busy="cepBusy" :aria-invalid="Boolean(fieldErrors.zipCode)" :aria-describedby="fieldErrors.zipCode?'zipCode-error':undefined" @input="inputField('zipCode',$event)" @blur="blurField('zipCode')"/><LoaderCircle v-if="cepBusy" :size="17" class="shopping-spin"/></div><p v-if="fieldErrors.zipCode" id="zipCode-error" class="shopping-field-error">{{fieldErrors.zipCode}}</p></div>
       <div class="shopping-field spans-two"><label for="street">Rua/Avenida <span>*</span></label><input id="street" v-model="form.street" name="street" autocomplete="section-recipient address-line1" :aria-invalid="Boolean(fieldErrors.street)" :aria-describedby="fieldErrors.street?'street-error':undefined" @blur="blurField('street')"/><p v-if="fieldErrors.street" id="street-error" class="shopping-field-error">{{fieldErrors.street}}</p></div>
      </div>
      <div class="shopping-field-grid three-columns">
       <div class="shopping-field"><label for="number">Número <span>*</span></label><input id="number" v-model="form.number" name="number" :aria-invalid="Boolean(fieldErrors.number)" :aria-describedby="fieldErrors.number?'number-error':undefined" @blur="blurField('number')"/><p v-if="fieldErrors.number" id="number-error" class="shopping-field-error">{{fieldErrors.number}}</p></div>
       <div class="shopping-field"><label for="complement">Complemento</label><input id="complement" v-model="form.complement" name="complement" autocomplete="section-recipient address-line2" placeholder="Apartamento, bloco..."/></div>
       <div class="shopping-field"><label for="neighborhood">Bairro <span>*</span></label><input id="neighborhood" v-model="form.neighborhood" name="neighborhood" :aria-invalid="Boolean(fieldErrors.neighborhood)" :aria-describedby="fieldErrors.neighborhood?'neighborhood-error':undefined" @blur="blurField('neighborhood')"/><p v-if="fieldErrors.neighborhood" id="neighborhood-error" class="shopping-field-error">{{fieldErrors.neighborhood}}</p></div>
      </div>
      <div v-if="cepValidated" class="shopping-checkout-notice is-success" role="status"><CheckCircle2 :size="17"/><span>Entrega para <strong>{{form.city}}/{{form.state}}</strong> — cidade atendida. Entrega normal grátis.</span></div>
      <div v-else-if="cepBusy" class="shopping-checkout-notice" role="status"><LoaderCircle :size="17" class="shopping-spin"/><span>Consultando CEP e confirmando cidade atendida…</span></div>
      <div v-else-if="cepError" class="shopping-checkout-notice is-error"><AlertCircle :size="17"/><div><p>{{cepError}}</p><button type="button" class="shopping-checkout-link" @click="checkCep">Consultar CEP novamente</button></div></div>
      <div v-if="isMobile" class="shopping-mobile-actions"><button type="button" class="shopping-checkout-button is-primary" :disabled="cepBusy" @click="nextMobile(2)">Continuar</button><button type="button" class="shopping-checkout-button is-outline" @click="goStep(1)">Voltar</button></div>
     </div>
     <div class="shopping-delivery-schedule" :hidden="isMobile&&step!==3">
      <fieldset v-if="expressAvailable" class="shopping-shipping-selection shopping-express-panel" :disabled="!cepValidated||cepBusy"><legend>Quer receber mais rápido?</legend>
       <button type="button" class="shopping-express-toggle" :class="{selected:useExpress}" :aria-pressed="useExpress" @click="useExpress=!useExpress">
        <span class="shopping-express-main"><span class="shopping-express-title"><span aria-hidden="true">⚡</span> Entrega expressa <span class="shopping-express-pill">Até 3 horas*</span></span><small>{{useExpress?'Expressa selecionada — clique para voltar ao frete grátis':'Opcional · Adicional de '+money(expressPrice)}}</small></span>
        <span class="shopping-express-action">{{useExpress?'✓ Selecionada':'Selecionar'}} <strong>+ {{money(expressPrice)}}</strong></span>
       </button>
       <p class="shopping-express-terms">*Prazo sujeito à aprovação do pagamento, à disponibilidade e à confirmação do horário pela loja.</p>
      </fieldset>
      <div class="shopping-field"><label for="deliveryDate">Data de Entrega <span>*</span></label><input id="deliveryDate" v-model="form.deliveryDate" name="deliveryDate" type="date" :min="earliestDate" :disabled="!cepValidated||cepBusy" :aria-invalid="Boolean(fieldErrors.deliveryDate)" :aria-describedby="fieldErrors.deliveryDate?'deliveryDate-error':undefined" @blur="blurField('deliveryDate')"/><p v-if="fieldErrors.deliveryDate" id="deliveryDate-error" class="shopping-field-error">{{fieldErrors.deliveryDate}}</p></div>
      <div class="shopping-period-field"><h3 id="periods-label"><Clock :size="16"/> Período de Entrega <span>*</span></h3>
       <p v-if="!cepValidated" class="shopping-checkout-notice">Informe um CEP válido de uma cidade atendida para liberar a data e o período de entrega.</p>
       <p v-else-if="!form.deliveryDate" class="shopping-checkout-notice">Escolha a data para consultar os períodos disponíveis.</p>
       <div v-else-if="!availablePeriods.length" class="shopping-checkout-notice is-warning"><p>Não há períodos de entrega disponíveis nessa data. Selecione outra data ou fale com nosso atendimento.</p><button type="button" class="shopping-checkout-link" @click="chooseTomorrow">Agendar para amanhã</button></div>
       <fieldset v-else class="shopping-period-options" aria-labelledby="periods-label" :aria-invalid="Boolean(fieldErrors.deliveryPeriod)" :aria-describedby="fieldErrors.deliveryPeriod?'deliveryPeriod-error':undefined" tabindex="-1">
        <label v-for="p in availablePeriods" :key="p.id" class="shopping-period-option" :class="{selected:periodId===String(p.id)}"><input v-model="periodId" type="radio" name="deliveryPeriod" :value="String(p.id)"/><span>{{p.period_name}}</span><small>{{getPeriodDisplayRange(p)}}</small></label>
       </fieldset>
       <p v-if="fieldErrors.deliveryPeriod" id="deliveryPeriod-error" class="shopping-field-error">{{fieldErrors.deliveryPeriod}}</p>
      </div>
      <div v-if="isMobile" class="shopping-mobile-actions"><button type="button" class="shopping-checkout-button is-primary" @click="nextMobile(3)">Continuar para seus dados</button><button type="button" class="shopping-checkout-button is-outline" @click="goStep(2)">Voltar</button></div>
     </div>
    </section>

    <section class="shopping-form-card shopping-message-card" :hidden="isMobile&&step!==1" aria-labelledby="message-title">
     <h2 id="message-title"><MessageSquare :size="20"/> Mensagem Especial (Cartinha)</h2>
     <label for="cartinha" class="shopping-cartinha-label">Escreva uma mensagem especial para acompanhar seu presente. <span>Opcional.</span></label>
     <textarea id="cartinha" v-model="form.cartinha" name="cartinha" rows="5" placeholder="De: ...&#10;Para: ...&#10;Mensagem: ..."></textarea>
     <div v-if="isMobile" class="shopping-mobile-actions"><button type="button" class="shopping-checkout-button is-primary" @click="nextMobile(1)">Continuar para entrega</button><button type="button" class="shopping-checkout-button is-outline" @click="skipMessage">Continuar sem mensagem</button></div>
    </section>
   </fieldset>

   <aside class="shopping-checkout-sidebar" :hidden="isMobile&&step!==5">
    <div v-if="isMobile" class="shopping-mobile-review">
     <section class="shopping-review-card"><header><h2>Mensagem</h2><button type="button" :disabled="Boolean(orderId)" aria-label="Editar mensagem" @click="goStep(1)">Editar</button></header><p class="preserve-lines">{{form.cartinha||'Sem mensagem'}}</p></section>
     <section class="shopping-review-card"><header><h2>Entrega</h2><button type="button" :disabled="Boolean(orderId)" aria-label="Editar endereço de entrega" @click="goStep(2)">Editar</button></header><p>{{form.recipientName}} · {{form.recipientPhone}}</p><p>{{form.street}}, {{form.number}}{{form.complement?' — '+form.complement:''}}</p><p>{{form.neighborhood}} · {{form.city}}/{{form.state}}</p><p>CEP: {{form.zipCode}}</p></section>
     <section class="shopping-review-card"><header><h2>Data e horário</h2><button type="button" :disabled="Boolean(orderId)" aria-label="Editar data e horário" @click="goStep(3)">Editar</button></header><p>{{form.deliveryDate.split('-').reverse().join('/')}} · {{selectedPeriod?.period_name}}</p><p>{{selectedPeriod?getPeriodDisplayRange(selectedPeriod):''}} · {{useExpress?'Entrega Expressa':'Entrega Normal'}}</p></section>
     <section class="shopping-review-card"><header><h2>Seus dados</h2><button type="button" :disabled="Boolean(orderId)" aria-label="Editar dados do comprador" @click="goStep(4)">Editar</button></header><p>{{form.buyerName}}</p><p>{{form.email}}</p><p>{{form.buyerPhone}}</p></section>
    </div>
    <section class="shopping-form-card shopping-coupon-card" aria-labelledby="coupon-title">
     <h2 id="coupon-title"><Tag :size="20"/> Cupom de Desconto</h2>
     <div v-if="!coupon" class="shopping-coupon-entry"><Tag :size="18"/><label class="shopping-sr-only" for="catalog-coupon-code">Tem um cupom de desconto?</label><input id="catalog-coupon-code" v-model="couponInput" :disabled="busy||couponBusy||Boolean(orderId)" maxlength="80" placeholder="Tem um cupom?" autocomplete="off" @input="couponInput=couponInput.toUpperCase()" @keydown.enter.prevent="applyCoupon"/><button type="button" :disabled="busy||couponBusy||Boolean(orderId)||!couponInput.trim()" @click="applyCoupon">{{couponBusy?'Validando…':'Aplicar'}}</button></div>
     <div v-else class="shopping-coupon-applied catalog-coupon-applied"><CheckCircle2 :size="22"/><div><strong>Cupom {{coupon.code}} aplicado</strong><span>Desconto de {{money(previewDiscount)}}</span></div><button type="button" aria-label="Remover cupom" :disabled="busy||couponBusy||Boolean(orderId)" @click="removeCoupon"><X :size="17"/></button></div>
     <p v-if="couponMessage" class="shopping-coupon-feedback" role="status">{{couponMessage}}</p>
    </section>
    <section class="shopping-form-card shopping-order-summary" aria-labelledby="summary-title">
     <h2 id="summary-title">Resumo da Compra</h2>
     <div class="shopping-summary-row"><span>Subtotal dos Itens</span><strong>{{money(subtotal)}}</strong></div>
     <div class="shopping-summary-row shopping-summary-shipping"><span>{{useExpress?'Entrega expressa':'Entrega'}}</span><strong>{{useExpress?money(shipping??0):'GRÁTIS'}}</strong></div>
     <div v-if="coupon" class="shopping-summary-row shopping-summary-discount"><span><Tag :size="14"/> Cupom ({{coupon.code}})</span><strong>− {{money(previewDiscount)}}</strong></div>
     <div class="shopping-summary-total checkout-total"><span>Total</span><strong>{{money(orderId?paymentTotal:total)}}</strong></div>
     <button type="submit" class="shopping-checkout-button is-primary shopping-payment-cta" :disabled="busy||cepBusy||couponBusy||(sundayBlocked&&!orderId)||Boolean(orderId&&confirmedTotal===null)"><LoaderCircle v-if="busy" :size="18" class="shopping-spin"/> {{busy?'Estamos conferindo seu pedido…':sundayBlocked&&!orderId?'Pedidos pausados aos domingos':orderId?(paymentState==='approved'?'Ver confirmação':orderClosed?'Ver situação do pedido':'Retomar pagamento'):'Ir para Pagamento'}}</button>
     <p class="shopping-summary-security"><CheckCircle2 :size="14"/> Compra segura</p><p class="shopping-summary-footnote">Seu pedido será confirmado após a aprovação do pagamento.</p>
     <button v-if="isMobile&&!orderId" type="button" class="shopping-checkout-button is-outline" @click="goStep(4)">Voltar</button>
     <RouterLink v-if="!orderId" :to="fromCart?'/carrinho':'/catalogo'" class="shopping-summary-edit">{{fromCart?'Editar itens da cesta':'Continuar comprando'}}</RouterLink>
     <p v-if="orderId" class="shopping-summary-order">Pedido #{{orderId.slice(0,8).toUpperCase()}}</p>
    </section>
   </aside>
  </form>
 </template>
</main>
<StoreFooter />
<CheckoutPaymentDialog :open="paymentOpen" :busy="busy" @close="closePayment">
 <template v-if="orderId&&confirmedTotal!==null">
  <div class="shopping-payment-order"><span>Pedido #{{orderId.slice(0,8).toUpperCase()}}</span><strong>{{money(paymentTotal)}}</strong></div>
  <p v-if="coupon" class="shopping-payment-discount">Cupom {{coupon.code}} incluído no total: − {{money(previewDiscount)}}</p>
  <div v-if="error" class="shopping-checkout-notice is-error" role="alert"><AlertCircle :size="18"/><span>{{error}}</span></div>
  <div v-if="paymentState!=='approved'&&!orderClosed" class="shopping-payment-methods">
   <button type="button" class="is-pix" :class="{selected:method==='pix'}" :aria-pressed="method==='pix'" :disabled="busy||paymentLocked" @click="method='pix'"><QrCode :size="24"/><span>PIX</span></button>
   <button type="button" class="is-card" :class="{selected:method==='card'}" :aria-pressed="method==='card'" :disabled="busy||paymentLocked" @click="method='card'"><CreditCard :size="24"/><span>Cartão de Crédito</span></button>
  </div>
  <template v-if="paymentState==='approved'"><div class="shopping-payment-approved"><CheckCircle2 :size="44"/><h3>Pagamento confirmado!</h3><p>Seu pedido foi recebido. Obrigado por escolher a Shopping de Flores.</p></div><RouterLink to="/catalogo" class="shopping-checkout-button is-primary">Voltar à loja</RouterLink></template>
  <div v-else-if="orderClosed" class="shopping-checkout-notice is-warning"><AlertCircle :size="20"/><p>Este pedido não está disponível para um novo pagamento. Fale com o atendimento para continuar.</p></div>
  <template v-else-if="method==='pix'">
   <div v-if="pix" class="shopping-pix-result pix-result"><h3>Pagamento Pix</h3><p class="shopping-pix-status"><Clock :size="15"/> Aguardando confirmação</p><div v-if="pix.qr_code" class="shopping-pix-image"><img :src="pix.qr_code" alt="QR Code para pagamento Pix"/></div><p v-else>Use o código Pix Copia e Cola abaixo.</p><label for="checkout-pix-code">Pix Copia e Cola</label><div class="shopping-pix-copy"><input id="checkout-pix-code" :value="pix.pix_code" readonly/><button type="button" aria-label="Copiar código Pix" @click="copyPix"><Copy :size="18"/></button></div><p class="shopping-pix-help">Abra o aplicativo do seu banco, pague e volte para acompanhar a confirmação.</p></div>
   <div v-else-if="!paymentLocked" class="shopping-pix-start"><QrCode :size="48"/><h3>Pague com Pix</h3><p>Escaneie o QR Code ou use o Pix Copia e Cola.</p><strong>{{money(paymentTotal)}}</strong><button type="button" class="shopping-checkout-button is-primary" :disabled="busy||paymentLocked" @click="generatePix"><LoaderCircle v-if="busy" :size="18" class="shopping-spin"/>{{busy?'Gerando Pix…':'Gerar QR Code PIX'}}</button></div>
   <p v-else class="shopping-checkout-notice">Acompanhe a situação deste pedido antes de iniciar outro pagamento.</p>
  </template>
  <CardPayment v-else-if="method==='card'&&!paymentLocked" :amount="paymentTotal" :email="form.email" :max-installments="maxInstallments" :disabled="!paymentOpen||busy||paymentLocked" :submit-payment="payCard"/>
  <p v-if="result" class="shopping-payment-status" :class="{'is-approved':paymentState==='approved'}" role="status">{{result}}</p>
  <button v-if="paymentAttempted&&paymentState!=='approved'&&!orderClosed" type="button" class="shopping-checkout-button is-outline" :disabled="busy" @click="checkStatus(false)"><RefreshCw :size="16" :class="{'shopping-spin':busy}"/> Consultar situação do pagamento</button>
  <p class="shopping-payment-security"><LockKeyhole :size="14"/> Pagamento processado pelo Mercado Pago.</p>
 </template>
</CheckoutPaymentDialog>
</template>
