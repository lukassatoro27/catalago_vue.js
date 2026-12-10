<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from 'vue';
import {RouterLink, useRoute, useRouter} from 'vue-router';
import {getPaymentErrorMessage, invokePayment} from '../lib/payment';
import {clearPixResume, getPixResume, getRecoveryState, savePixResume, type RecoveryState} from '../lib/recovery';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';

const route = useRoute();
const router = useRouter();
const reference = ref(getPixResume());
const state = ref<RecoveryState | null>(null);
const busy = ref(false), error = ref(''), note = ref(''), monitoring = ref(false);
const now = ref(Date.now());
const requestedId = computed(() => typeof route.query.orderId === 'string' ? route.query.orderId : null);
const matchesReference = computed(() => Boolean(reference.value && (!requestedId.value || requestedId.value === reference.value.orderId)));
const terminal = computed(() => state.value?.kind === 'paid' || state.value?.kind === 'cancelled');
const currentPix = computed(() => {
  const current = state.value;
  if (current?.kind !== 'pending') return null;
  return current.expiresAt && Date.parse(current.expiresAt) <= now.value ? null : current.pix;
});
const expired = computed(() => state.value?.kind === 'unavailable' && state.value.reason === 'expired' ||
  state.value?.kind === 'pending' && Boolean(state.value.expiresAt && Date.parse(state.value.expiresAt) <= now.value));
let disposed = false, failures = 0, startedAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;

function stopMonitoring() {
  if (timer) clearInterval(timer);
  timer = null;
  monitoring.value = false;
}
function startMonitoring() {
  if (disposed || !matchesReference.value || terminal.value) return;
  stopMonitoring();
  startedAt = Date.now();
  monitoring.value = true;
  timer = setInterval(() => {
    now.value = Date.now();
    if (now.value - startedAt >= 10 * 60 * 1000) {stopMonitoring(); return;}
    if (document.visibilityState !== 'hidden') void refresh(true);
  }, 7000);
}
async function refresh(silent = false) {
  const saved = reference.value;
  if (disposed || busy.value || !saved || !matchesReference.value || terminal.value) return;
  busy.value = true;
  now.value = Date.now();
  if (!silent) {error.value = ''; note.value = '';}
  try {
    const response = await invokePayment<unknown>('recover-checkout', {
      orderId: saved.orderId, resumeToken: saved.resumeToken,
    });
    if (disposed || reference.value?.orderId !== saved.orderId || !matchesReference.value) return;
    const recovered = getRecoveryState(response, saved.orderId);
    state.value = recovered;
    error.value = '';
    failures = 0;
    if (recovered.kind === 'paid' || recovered.kind === 'cancelled') {
      clearPixResume(saved.orderId);
      stopMonitoring();
      if (recovered.kind === 'paid') void router.replace({path:'/compra-confirmada',state:{receipt:{orderId:saved.orderId,method:'pix'}}});
    } else if (recovered.kind === 'pending') {
      // Keep the server-issued secret already held by this browser. The
      // recovery response does not issue a new resume token.
      reference.value = {...saved, paymentId: recovered.pix.payment_id || saved.paymentId};
      savePixResume(reference.value);
    }
  } catch (cause) {
    if (disposed) return;
    failures++;
    if (!silent || failures >= 3) {
      error.value = getPaymentErrorMessage(cause, 'Não foi possível consultar este pedido. Tente novamente ou fale com o atendimento.');
    }
    if (failures >= 3) stopMonitoring();
  } finally {
    if (!disposed) busy.value = false;
  }
}
async function copyPix() {
  const code = currentPix.value?.pix_code;
  if (!code) return;
  try {await navigator.clipboard.writeText(code); note.value = 'Código Pix copiado. Aguarde a confirmação do pagamento.';}
  catch {note.value = 'Selecione e copie o código no campo Pix Copia e Cola.';}
}
function onVisible() {
  now.value = Date.now();
  if (document.visibilityState === 'visible') void refresh(true);
}
onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  if (matchesReference.value) {void refresh(); startMonitoring();}
});
onUnmounted(() => {
  disposed = true;
  stopMonitoring();
  document.removeEventListener('visibilitychange', onVisible);
});
</script>

<template>
  <StoreHeader />
  <main id="conteudo" class="container resume-shell shopping-checkout">
    <RouterLink class="back" to="/">← Voltar ao catálogo</RouterLink>
    <div class="eyebrow">SHOPPING DE FLORES</div>
    <h1>Retomar pagamento</h1>
    <p class="resume-intro">Acompanhe o pedido que você começou neste navegador.</p>
    <section class="checkout-panel resume-panel" aria-live="polite">
      <template v-if="!reference">
        <h2>Nenhum Pix salvo neste navegador</h2>
        <p>Se você já criou um pedido, consulte o atendimento para localizar o pagamento antes de fazer uma nova compra.</p>
      </template>
      <template v-else-if="!matchesReference">
        <h2>Confira a referência do pedido</h2>
        <p>O pedido deste link não corresponde ao pagamento salvo neste navegador. Consulte o atendimento para recuperar o pedido correto.</p>
      </template>
      <template v-else>
        <p class="resume-order">Pedido <strong>#{{ reference.orderId.slice(0, 8) }}</strong></p>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
        <template v-if="state?.kind === 'paid'">
          <h2>Pagamento confirmado</h2>
          <p>O sistema confirmou o pagamento deste pedido. Não é necessário pagar novamente.</p>
        </template>
        <template v-else-if="state?.kind === 'cancelled'">
          <h2>Pedido cancelado</h2>
          <p>Este pedido não está disponível para pagamento. Se você já pagou ou precisa continuar a compra, fale com o atendimento.</p>
        </template>
        <template v-else-if="currentPix">
          <h2>Seu Pix está aguardando confirmação</h2>
          <p>Use o código já emitido para este pedido.</p>
          <div class="pix-result">
            <img v-if="currentPix.qr_code" :src="currentPix.qr_code" alt="QR Code do Pix já emitido" />
            <p v-else>Use o Pix Copia e Cola abaixo.</p>
            <label>Pix Copia e Cola<textarea :value="currentPix.pix_code" rows="4" readonly></textarea></label>
            <button class="btn primary" type="button" @click="copyPix">Copiar código Pix</button>
          </div>
        </template>
        <template v-else-if="state">
          <h2>{{ expired ? 'O prazo informado para o Pix terminou' : 'Pagamento em conferência' }}</h2>
          <p>Não há um código disponível para exibir. Consulte a situação do pedido ou fale com o atendimento antes de realizar outro pagamento.</p>
        </template>
        <p v-else role="status">{{ busy ? 'Consultando o pagamento salvo...' : 'Consulte a situação do pagamento para continuar.' }}</p>
        <p v-if="note" class="notice" role="status">{{ note }}</p>
        <button v-if="!terminal" class="btn full" type="button" :disabled="busy" @click="refresh(false)">
          {{ busy ? 'Consultando...' : 'Consultar situação do pagamento' }}
        </button>
        <p v-if="!terminal" class="resume-help">{{ monitoring ? 'A confirmação será consultada automaticamente enquanto esta página estiver aberta.' : 'Você pode consultar novamente pelo botão acima.' }}</p>
      </template>
    </section>
  </main>
  <StoreFooter />
</template>

<style scoped>
.resume-shell{max-width:760px;padding-top:32px;padding-bottom:64px}
.resume-intro{margin:8px 0 24px;color:var(--muted,#59635c)}
.resume-panel{display:grid;gap:16px}
.resume-panel h2,.resume-panel p{margin:0}
.resume-order{color:var(--muted,#59635c)}
.resume-help{font-size:.875rem;color:var(--muted,#59635c)}
.pix-result{display:grid;gap:14px}
.pix-result img{width:min(100%,280px);height:auto;justify-self:center;border-radius:12px;background:#fff;padding:12px}
.pix-result label{display:grid;gap:8px;font-weight:600}
.pix-result textarea{width:100%;resize:vertical;font-weight:400;overflow-wrap:anywhere}
</style>
