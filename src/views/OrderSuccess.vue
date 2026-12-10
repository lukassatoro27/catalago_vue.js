<script setup lang="ts">
import {RouterLink} from 'vue-router';
import {CheckCircle2, ShoppingBag, MessageCircle, Copy, ShieldCheck} from 'lucide-vue-next';
import {ref} from 'vue';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
import {SHOPPING_BRAND} from '../lib/storefront';
import {money} from '../lib/catalog';
type Receipt={orderId:string;total?:number|null;method?:string;date?:string;period?:string;items?:{name:string;quantity:number}[]};
// Navigation state is a presentation snapshot of the existing approved flow,
// not a payment authorization or a source of financial truth.
const candidate=window.history.state?.receipt as Receipt|undefined;
const receipt=candidate&&typeof candidate.orderId==='string'&&candidate.orderId?candidate:null;
const copied=ref(false);
async function copy(){if(!receipt)return;try{await navigator.clipboard.writeText(receipt.orderId);copied.value=true;}catch{copied.value=false;}}
</script>
<template>
<StoreHeader/>
<main class="success-shell" id="conteudo">
<section v-if="receipt" class="success-card" aria-labelledby="success-title">
<div class="success-mark"><CheckCircle2 :size="52" :stroke-width="1.7"/></div>
<p class="success-eyebrow">PAGAMENTO CONFIRMADO</p>
<h1 id="success-title">Compra realizada com sucesso!</h1>
<p class="success-intro">Recebemos seu pagamento e seu pedido. Nossa equipe cuidará de cada detalhe com muito carinho.</p>
<div class="success-details">
<div class="success-row"><span>Número do pedido</span><strong class="success-id">{{receipt.orderId}} <button type="button" class="success-copy" @click="copy" aria-label="Copiar número do pedido"><Copy :size="16"/></button></strong></div>
<p v-if="copied" role="status">Número copiado!</p>
<div v-if="receipt.method" class="success-row"><span>Forma de pagamento</span><strong>{{receipt.method==='pix'?'Pix':'Cartão'}}</strong></div>
<div v-if="receipt.date" class="success-row"><span>Data de entrega</span><strong>{{receipt.date.split('-').reverse().join('/')}}</strong></div>
<div v-if="receipt.period" class="success-row"><span>Período de entrega</span><strong>{{receipt.period}}</strong></div>
<div v-for="(item,i) in receipt.items||[]" :key="i" class="success-row"><span>{{item.name}}</span><strong>{{item.quantity}} un.</strong></div>
<div v-if="typeof receipt.total==='number'" class="success-row success-total"><span>Total pago</span><strong>{{money(receipt.total)}}</strong></div>
</div>
<p class="success-safe"><ShieldCheck :size="20"/> Não é necessário realizar outro pagamento.</p>
<a :href="SHOPPING_BRAND.whatsapp" target="_blank" rel="noopener" class="success-action primary"><MessageCircle :size="20"/> Falar com nossa equipe</a>
<RouterLink to="/catalogo" class="success-action"><ShoppingBag :size="20"/> Continuar comprando</RouterLink>
</section>
<section v-else class="success-card"><h1>Consulte seu pedido</h1><p>Não há uma confirmação disponível nesta navegação. Consulte o pagamento ou fale com nossa equipe.</p><RouterLink class="success-action primary" to="/retomar-pagamento">Consultar pagamento</RouterLink><a :href="SHOPPING_BRAND.whatsapp" class="success-action">Falar com atendimento</a></section>
<p class="success-signature">Shopping de Flores · Tudo para momentos inesquecíveis.</p>
</main><StoreFooter/>
</template>
<style scoped>
.success-shell{background:#f6f4ef;min-height:65vh;padding:40px 16px 56px;color:#2f5d50}.success-card{max-width:650px;margin:auto;background:white;border:1px solid #e0e8e3;border-radius:20px;padding:clamp(20px,5vw,44px);text-align:center;box-shadow:0 10px 36px #2f5d5010}.success-mark{display:grid;place-items:center;width:90px;height:90px;margin:0 auto 20px;border-radius:50%;background:#e6f5ed;color:#21874a}.success-eyebrow{font-size:.75rem;letter-spacing:.12em;font-weight:700;color:#21874a}.success-card h1{font-size:clamp(24px,4vw,34px);line-height:1.15;margin:12px 0}.success-intro{color:#515151;line-height:1.6}.success-details{margin:24px 0;text-align:left;border:1px solid #e1e8e4;border-radius:12px;padding:8px 16px}.success-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #edf0ed;color:#515151}.success-row:last-child{border:0}.success-row strong{color:#2f5d50;text-align:right}.success-id{font-size:.8rem;overflow-wrap:anywhere}.success-copy{border:0;background:transparent;color:#038c8c;cursor:pointer;vertical-align:middle;padding:6px}.success-total{font-size:1.2rem}.success-safe{display:flex;align-items:center;justify-content:center;gap:8px;font-size:.9rem}.success-action{display:flex;align-items:center;justify-content:center;gap:10px;padding:14px;margin-top:12px;border:1px solid #038c8c;border-radius:10px;color:#038c8c;text-decoration:none;font-weight:600}.success-action.primary{background:#038c8c;color:white}.success-signature{text-align:center;font-size:.85rem;margin-top:24px}
</style>
