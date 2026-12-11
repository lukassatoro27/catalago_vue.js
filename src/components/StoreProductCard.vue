<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { ShoppingCart, Flower2 } from 'lucide-vue-next';
import { imageUrl, money, price, type Product } from '../lib/catalog';
import { addToCart } from '../lib/cart';
const props = defineProps<{ product: Product }>();
const router = useRouter(), error = ref('');
const unavailable = computed(() => !props.product.ativo || props.product.estoque === 0);
const installments = computed(() => Number.isInteger(props.product.max_installments) && Number(props.product.max_installments) > 1 ? Number(props.product.max_installments) : null);
function buy() {
  if (unavailable.value) return;
  try { addToCart(props.product); void router.push('/carrinho'); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : 'Não foi possível adicionar o produto.'; }
}
</script>
<template>
  <article class="shop-product-card">
    <RouterLink class="shop-product-photo" :class="{ unavailable }" :to="`/catalogo/produto/${product.slug || product.id}`" :aria-label="`Ver ${product.nome}`"><img v-if="product.imagem_url" :src="imageUrl(product.imagem_url)" :alt="product.nome" width="400" height="400" loading="lazy" decoding="async" /><div v-else class="shop-image-placeholder"><Flower2 :size="56" /><span>Imagem indisponível</span></div><span v-if="unavailable" class="shop-offer shop-stock-label">Esgotado</span><span v-else-if="price(product) < product.preco" class="shop-offer">OFERTA</span></RouterLink>
    <div class="shop-product-content"><RouterLink class="shop-product-name" :to="`/catalogo/produto/${product.slug || product.id}`">{{ product.nome }}</RouterLink><span class="shop-product-category">{{ product.exclusivo_umbler ? 'Exclusivo Umbler · ' : '' }}{{ product.categoria || 'Flores e presentes' }}</span><div class="shop-product-price"><del v-if="price(product) < product.preco">{{ money(product.preco) }}</del><strong>{{ money(price(product)) }}</strong><small v-if="installments">Em até {{ installments }}x no cartão</small><small>Frete calculado no checkout</small></div><button type="button" class="shop-button shop-button-primary shop-product-buy" :disabled="unavailable" @click="buy"><ShoppingCart :size="18" />{{ unavailable ? 'Esgotado' : 'Comprar' }}</button><p v-if="error" class="shop-card-error" role="alert">{{ error }}</p></div>
  </article>
</template>
