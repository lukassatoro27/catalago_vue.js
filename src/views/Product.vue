<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { ChevronRight, ChevronDown, ShoppingCart, Gift, Leaf, Truck, CreditCard, ShieldCheck, MapPin, Maximize2, X, Flower2 } from 'lucide-vue-next';
import { type Product, price, money, imageUrl, getEcommerceProduct } from '../lib/catalog';
import { addToCart } from '../lib/cart';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
const route = useRoute(), router = useRouter(), item = ref<Product | null>(null), error = ref(''), cartError = ref(''), selected = ref(0), zoomDialog = ref<HTMLDialogElement | null>(null);
const images = computed(() => item.value ? [item.value.imagem_url, item.value.imagem_2_url, item.value.imagem_3_url].filter(Boolean) : []);
const unavailable = computed(() => !item.value || !item.value.ativo || item.value.estoque === 0);
const installments = computed(() => item.value && Number.isInteger(item.value.max_installments) && Number(item.value.max_installments) > 1 ? Number(item.value.max_installments) : null);
watch(() => route.params.slug, async (slug, _, onCleanup) => {
  let active = true; onCleanup(() => { active = false; }); item.value = null; error.value = ''; cartError.value = ''; selected.value = 0;
  try { const result = await getEcommerceProduct(String(slug)); if (!active) return; item.value = result; if (!result) error.value = 'Produto não encontrado ou indisponível.'; }
  catch { if (active) error.value = 'Não foi possível carregar o produto. Volte ao catálogo e tente novamente.'; }
}, { immediate: true });
function buy() {
  if (!item.value || unavailable.value) return;
  try { addToCart(item.value); void router.push('/carrinho'); }
  catch (cause) { cartError.value = cause instanceof Error ? cause.message : 'Não foi possível adicionar o produto. Tente novamente.'; }
}
</script>

<template>
  <div class="shopping-product-page"><StoreHeader /><main id="conteudo" class="shop-detail-main"><div class="shop-container shop-detail-container">
    <nav class="shop-breadcrumb" aria-label="Navegação estrutural"><RouterLink to="/">Início</RouterLink><ChevronRight :size="14" /><RouterLink to="/#produtos">{{ item?.categoria || 'Flores e presentes' }}</RouterLink><template v-if="item"><ChevronRight :size="14" /><span>{{ item.nome }}</span></template></nav>
    <div v-if="error" class="shop-empty-state" role="alert"><Flower2 :size="44" /><h1>Não encontramos este produto</h1><p>{{ error }}</p><RouterLink class="shop-button shop-button-primary" to="/#produtos">Voltar ao catálogo</RouterLink></div>
    <div v-else-if="!item" class="shop-loading" role="status"><span class="shop-spinner"></span>Carregando produto...</div>
    <div v-else class="shop-detail-grid"><div class="shop-detail-gallery"><button v-if="images.length" type="button" class="shop-detail-image" aria-label="Ampliar foto do produto" @click="zoomDialog?.showModal()"><img :src="imageUrl(images[selected])" :alt="item.nome" width="600" height="600" /><span><Maximize2 :size="19" /></span></button><div v-else class="shop-detail-image shop-image-placeholder"><Flower2 :size="70" /><span>Imagem indisponível</span></div><div v-if="images.length > 1" class="shop-detail-thumbnails"><button v-for="(image, index) in images" :key="index" type="button" :aria-label="`Ver foto ${index + 1}`" :aria-pressed="selected === index" @click="selected = index"><img :src="imageUrl(image)" alt="" width="70" height="70" /></button></div></div>
      <div class="shop-detail-copy"><span v-if="item.categoria" class="shop-category-badge"><Leaf :size="14" />{{ item.categoria }}</span><h1>{{ item.nome }}</h1><section class="shop-detail-price-panel" aria-label="Preço e compra"><div class="shop-detail-price"><del v-if="price(item) < item.preco">{{ money(item.preco) }}</del><strong>{{ money(price(item)) }}</strong><small class="shop-free-shipping">✓ FRETE GRÁTIS na entrega normal</small><small v-if="installments">Parcelamento em até {{ installments }}x. Consulte as condições no pagamento.</small></div><RouterLink v-if="!unavailable" class="shop-detail-delivery" :to="`/checkout/${item.id}`"><MapPin :size="19" /><span>Consulte entrega para seu endereço</span><ChevronRight :size="16" /></RouterLink><button type="button" class="shop-button shop-button-primary shop-detail-buy" :disabled="unavailable" @click="buy"><ShoppingCart :size="21" />{{ unavailable ? 'Esgotado' : 'Adicionar à cesta' }}</button><p v-if="cartError" class="notice error" role="alert">{{ cartError }}</p><div class="shop-payment-note"><CreditCard :size="17" /><span>Pix ou cartão · Aplique seu cupom no checkout</span></div></section>
        <details class="shop-description" open><summary>Descrição do produto <ChevronDown :size="20" /></summary><p>{{ item.descricao || 'Escolha este presente e personalize sua mensagem na próxima etapa.' }}</p></details>
        <div class="shop-detail-benefits"><span><Leaf :size="19" />Flores e presentes</span><span><Gift :size="19" />Mensagem personalizada</span><span><CreditCard :size="19" />Pix ou cartão</span><span><Truck :size="19" />Frete grátis na entrega normal</span></div><div class="shop-detail-seals"><span><ShieldCheck :size="16" />Pagamento protegido</span><span><MapPin :size="16" />Loja online 24 horas</span></div>
      </div>
    </div>
  </div></main><StoreFooter /><div v-if="item" class="shop-mobile-buy"><div><small>Valor do produto</small><strong>{{ money(price(item)) }}</strong></div><button type="button" class="shop-button shop-button-primary" :disabled="unavailable" @click="buy"><ShoppingCart :size="19" />{{ unavailable ? 'Esgotado' : 'Adicionar à cesta' }}</button></div>
    <dialog ref="zoomDialog" class="shop-zoom-dialog" @click="event => { if (event.target === zoomDialog) zoomDialog?.close(); }"><button type="button" class="shop-zoom-close shop-icon-button" aria-label="Fechar imagem ampliada" @click="zoomDialog?.close()"><X :size="26" /></button><img v-if="item && images.length" :src="imageUrl(images[selected])" :alt="item.nome" /></dialog>
  </div>
</template>
