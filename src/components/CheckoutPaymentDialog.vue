<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { X } from 'lucide-vue-next';

const props = withDefaults(defineProps<{ open: boolean; busy?: boolean }>(), { busy: false });
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const componentId = useId();
const titleId = `checkout-payment-title-${componentId}`;
const descriptionId = `checkout-payment-description-${componentId}`;
let mounted = false;
let lockedBody: HTMLElement | null = null;
let previousOverflow = '';
let previousOverflowPriority = '';

function lockScroll() {
  if (lockedBody || typeof document === 'undefined' || !document.body) return;
  lockedBody = document.body;
  previousOverflow = lockedBody.style.getPropertyValue('overflow');
  previousOverflowPriority = lockedBody.style.getPropertyPriority('overflow');
  lockedBody.style.setProperty('overflow', 'hidden');
}

function unlockScroll() {
  if (!lockedBody) return;
  // Restore the previous inline style without replacing unrelated body styles.
  if (lockedBody.style.getPropertyValue('overflow') === 'hidden') {
    if (previousOverflow) lockedBody.style.setProperty('overflow', previousOverflow, previousOverflowPriority);
    else lockedBody.style.removeProperty('overflow');
  }
  lockedBody = null;
}

function closeElement(element: HTMLDialogElement) {
  if (!element.open) return;
  if (typeof element.close === 'function') {
    try { element.close(); } catch { /* Fallback for partial DOM implementations. */ }
  }
  if (element.open) element.removeAttribute('open');
}

function syncOpen() {
  const element = dialog.value;
  if (!mounted || !element) return;
  if (props.open) {
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        try { element.showModal(); } catch { /* SSR/test DOMs may not implement dialogs. */ }
      }
      if (!element.open) element.setAttribute('open', '');
    }
    lockScroll();
  } else {
    closeElement(element);
    unlockScroll();
  }
}

function requestClose() {
  if (!props.busy) emit('close');
}

function onCancel(event: Event) {
  // The parent owns visibility. Escape never bypasses the busy guard.
  event.preventDefault();
  requestClose();
}

function onBackdropClick(event: MouseEvent) {
  const element = dialog.value;
  if (!element || event.target !== element) return;
  const bounds = element.getBoundingClientRect();
  const outside = event.clientX < bounds.left || event.clientX > bounds.right
    || event.clientY < bounds.top || event.clientY > bounds.bottom;
  if (outside) requestClose();
}

function onNativeClose() {
  if (!mounted || dialog.value?.open) return;
  if (props.open && props.busy) {
    syncOpen();
    return;
  }
  unlockScroll();
  if (props.open) emit('close');
}

onMounted(() => { mounted = true; syncOpen(); });
watch(() => props.open, syncOpen, { flush: 'post' });
onBeforeUnmount(() => {
  mounted = false;
  if (dialog.value) closeElement(dialog.value);
  unlockScroll();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="checkout-payment-dialog"
    :aria-labelledby="titleId"
    :aria-describedby="descriptionId"
    :aria-busy="busy ? 'true' : undefined"
    @cancel="onCancel"
    @close="onNativeClose"
    @click="onBackdropClick"
  >
    <div class="checkout-payment-dialog-panel">
      <button
        type="button"
        class="checkout-payment-dialog-close"
        aria-label="Fechar pagamento"
        :disabled="busy"
        @click="requestClose"
      ><X :size="20" aria-hidden="true" /></button>
      <header class="checkout-payment-dialog-heading">
        <h2 :id="titleId">Finalizar Pagamento</h2>
        <p :id="descriptionId">Escolha a forma de pagamento via Mercado Pago.</p>
      </header>
      <!-- No v-if: closing the dialog keeps the Brick and payment state mounted. -->
      <div class="checkout-payment-dialog-content"><slot /></div>
    </div>
  </dialog>
</template>

<style scoped>
.checkout-payment-dialog {
  position: fixed;
  inset: 50% auto auto 50%;
  transform: translate(-50%, -50%);
  width: calc(100vw - 32px);
  max-width: 448px;
  max-height: calc(100vh - 32px);
  max-height: calc(100dvh - 32px);
  margin: 0;
  padding: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid #e5e7eb;
  border-radius: 16px;
  background: #fff;
  color: #111827;
  font: inherit;
  box-shadow: 0 20px 40px #0003;
}
.checkout-payment-dialog[open] { display: block; }
.checkout-payment-dialog::backdrop { background: rgb(0 0 0 / 80%); }
.checkout-payment-dialog-panel { position: relative; padding: 24px; }
.checkout-payment-dialog-heading { margin-bottom: 16px; text-align: center; }
.checkout-payment-dialog-heading h2 {
  margin: 0;
  padding: 6px 18px 0;
  color: #111827;
  font-family: inherit;
  font-size: 24px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -.02em;
}
.checkout-payment-dialog-heading p { margin: 7px 0 0; color: #6b7280; font-size: 14px; line-height: 1.5; }
.checkout-payment-dialog-close {
  position: absolute;
  top: 8px;
  right: 8px;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
}
.checkout-payment-dialog-close:hover:not(:disabled) { color: #111827; background: #f3f4f6; }
.checkout-payment-dialog-close:focus-visible { outline: 2px solid #008b8e; outline-offset: 2px; }
.checkout-payment-dialog-close:disabled { opacity: .4; cursor: not-allowed; }
.checkout-payment-dialog-content { min-width: 0; }
</style>
