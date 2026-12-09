<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue';
import {getPaymentErrorMessage, mercadoPagoSdk, type CardPaymentController, type CardPaymentFormData} from '../lib/payment';

const props = defineProps<{
  amount: number;
  email: string;
  disabled?: boolean;
  maxInstallments?: number;
  submitPayment: (formData: CardPaymentFormData) => Promise<void>;
}>();
const containerId = `mp-card-payment-${crypto.randomUUID()}`;
const loading = ref(true), ready = ref(false), submitting = ref(false), error = ref('');
const blocked = computed(() => Boolean(props.disabled) || submitting.value);
let controller: CardPaymentController | null = null;
let mounted = false, generation = 0;
let lifecycle: Promise<void> = Promise.resolve();

async function dispose() {
  const current = controller;
  controller = null;
  if (current) {
    try {await current.unmount();} catch { /* No card data or SDK errors are logged. */ }
  }
}

function renderBrick() {
  const version = ++generation;
  ready.value = false;
  loading.value = true;
  error.value = '';
  const amount = props.amount, email = props.email.trim();
  const active = () => mounted && version === generation;
  // Serial teardown/create prevents an old unmount from removing a newer Brick.
  lifecycle = lifecycle.then(async () => {
    await dispose();
    if (!active()) return;
    if (!Number.isFinite(amount) || amount <= 0 || !email) throw Error('Confira o valor do pedido e o e-mail antes de pagar.');
    const mp = await mercadoPagoSdk();
    if (!active()) return;
    await nextTick();
    if (!active()) return;
    const created = await mp.bricks().create('cardPayment', containerId, {
      initialization: {amount, payer: {email}},
      customization: {paymentMethods: {
        types: {excluded: ['debit_card', 'prepaid_card']}, minInstallments: 1,
        ...(Number.isSafeInteger(props.maxInstallments) && Number(props.maxInstallments)>0 ? {maxInstallments: props.maxInstallments} : {}),
      }},
      callbacks: {
        onReady: () => {
          if (!active()) return;
          ready.value = true;
          loading.value = false;
        },
        onError: () => {
          if (!active()) return;
          loading.value = false;
          error.value = ready.value ? 'Confira os dados do cartão e tente novamente.' : 'Não foi possível carregar o formulário de cartão. Tente novamente.';
        },
        onSubmit: async formData => {
          if (!active() || blocked.value) throw Error('Aguarde a operação em andamento.');
          submitting.value = true;
          error.value = '';
          try {
            if (!Number.isSafeInteger(formData.installments) || formData.installments<1 ||
                (props.maxInstallments && formData.installments>props.maxInstallments)) throw Error('Escolha uma quantidade de parcelas disponível para este pedido.');
            // Forward the tokenized SDK payload unchanged; the parent uses the confirmed order total.
            await props.submitPayment(formData);
          } catch (cause) {
            if (active()) error.value = getPaymentErrorMessage(cause, 'Não foi possível processar o cartão. Confira o pedido e tente novamente.');
            throw cause;
          } finally {
            submitting.value = false;
          }
        },
      },
    });
    if (!active()) {
      try {await created.unmount();} catch { /* Stale controller only. */ }
      return;
    }
    controller = created;
  }).catch(cause => {
    if (!active()) return;
    loading.value = false;
    error.value = getPaymentErrorMessage(cause, 'Não foi possível carregar o formulário de cartão. Tente novamente.');
  });
}

onMounted(() => {mounted = true; renderBrick();});
watch(() => [props.amount, props.email, props.maxInstallments] as const, () => {if (mounted) renderBrick();});
onBeforeUnmount(() => {
  mounted = false;
  ++generation;
  // A pending creation sees the invalid generation and unmounts itself.
  lifecycle = lifecycle.then(dispose);
});
</script>

<template>
  <div class="card-payment" :aria-busy="loading || submitting">
    <p v-if="loading" role="status">Carregando formulário de cartão...</p>
    <p v-if="error" class="notice error" role="alert">{{error}}</p>
    <fieldset :disabled="blocked" :inert="blocked" class="card-payment-fields" :class="{blocked}">
      <legend class="sr-only">Pagamento por cartão</legend>
      <div :id="containerId"></div>
    </fieldset>
    <p v-if="submitting" role="status">Processando o pagamento. Aguarde a confirmação.</p>
    <button v-if="error && !ready && !loading" type="button" class="btn" :disabled="blocked" @click="renderBrick">Carregar formulário novamente</button>
  </div>
</template>

<style scoped>
.card-payment-fields{border:0;padding:0;margin:0;min-width:0}
.card-payment-fields.blocked{pointer-events:none;opacity:.7}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
</style>
