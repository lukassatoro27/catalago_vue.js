<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { Search, Menu, X, MapPin, MessageCircle, Sun, Leaf, Sparkles, Sprout, Gift, Star, Package, Heart, ShoppingCart } from 'lucide-vue-next';
import { SHOPPING_BRAND, SHOPPING_MENU, type StoreMenuItem } from '../lib/storefront';
import { cartCount } from '../lib/cart';

withDefaults(defineProps<{ menu?: StoreMenuItem[] }>(), { menu: () => SHOPPING_MENU });
const route = useRoute(), router = useRouter();
const query = ref(''), mobileSearch = ref(false), menuDialog = ref<HTMLDialogElement | null>(null);
const icons = { sun: Sun, leaf: Leaf, sparkles: Sparkles, sprout: Sprout, gift: Gift, star: Star, package: Package, heart: Heart };
watch(() => route.query.q, value => { query.value = typeof value === 'string' ? value : ''; }, { immediate: true });
watch(() => route.fullPath, () => { menuDialog.value?.close(); mobileSearch.value = false; });
function search() {
  router.push({ path: '/', query: query.value.trim() ? { q: query.value.trim() } : {}, hash: '#produtos' });
}
</script>

<template>
  <a class="shop-skip-link" href="#conteudo">Pular para o conteúdo</a>
  <header class="shop-header">
    <div class="shop-header-inner">
      <div class="shop-mobile-tools">
        <button class="shop-icon-button" type="button" aria-label="Abrir categorias" @click="menuDialog?.showModal()"><Menu :size="24" /></button>
        <button class="shop-icon-button" type="button" aria-label="Buscar produtos" :aria-expanded="mobileSearch" aria-controls="shop-mobile-search" @click="mobileSearch = !mobileSearch"><Search :size="23" /></button>
      </div>
      <RouterLink to="/" class="shop-logo" aria-label="Shopping de Flores — início"><img :src="SHOPPING_BRAND.logo" alt="Shopping de Flores" width="120" height="60" /></RouterLink>
      <form class="shop-header-search" role="search" @submit.prevent="search">
        <label class="sr-only" for="shop-desktop-query">Buscar produtos</label>
        <input id="shop-desktop-query" v-model="query" type="search" placeholder="Digite um produto e clique no ícone de busca." />
        <button type="submit" aria-label="Buscar"><Search :size="18" /></button>
      </form>
      <div class="shop-header-actions">
        <RouterLink to="/#entrega" class="shop-delivery-link" title="Informações de entrega"><MapPin :size="24" /><span>Entrega em<strong>Campinas e região</strong></span></RouterLink>
        <a :href="SHOPPING_BRAND.whatsapp" class="shop-icon-button" aria-label="Atendimento pelo WhatsApp" title="Fale conosco" target="_blank" rel="noopener"><MessageCircle :size="25" /></a>
        <RouterLink to="/carrinho" class="shop-icon-button shop-cart-link" :aria-label="`Carrinho, ${cartCount} produtos`"><ShoppingCart :size="26" /><b v-if="cartCount">{{ cartCount > 9 ? '9+' : cartCount }}</b></RouterLink>
      </div>
    </div>
    <form v-if="mobileSearch" id="shop-mobile-search" class="shop-mobile-search" role="search" @submit.prevent="search">
      <label class="sr-only" for="shop-mobile-query">Buscar produtos</label><input id="shop-mobile-query" v-model="query" type="search" placeholder="O que você está procurando?" autofocus /><button type="submit" aria-label="Buscar"><Search :size="20" /></button>
    </form>
  </header>
  <nav class="shop-category-nav" aria-label="Categorias de presentes">
    <div class="shop-category-inner"><RouterLink v-for="item in menu" :key="item.key" :to="{ path: '/', query: { categoria: item.slug }, hash: '#produtos' }"><component :is="icons[item.icon]" :size="18" /><span>{{ item.label }}</span></RouterLink><RouterLink v-if="!menu.length" to="/#produtos"><Gift :size="18" />Todos os produtos</RouterLink></div>
  </nav>
  <dialog ref="menuDialog" class="shop-menu-dialog" @click="event => { if (event.target === menuDialog) menuDialog?.close(); }">
    <div class="shop-menu-heading"><strong>Flores e presentes</strong><button class="shop-icon-button" type="button" aria-label="Fechar categorias" @click="menuDialog?.close()"><X :size="23" /></button></div>
    <nav aria-label="Menu de categorias"><RouterLink to="/#produtos"><Gift :size="20" />Todos os produtos</RouterLink><RouterLink v-for="item in menu" :key="item.key" :to="{ path: '/', query: { categoria: item.slug }, hash: '#produtos' }"><component :is="icons[item.icon]" :size="20" />{{ item.label }}</RouterLink></nav>
    <a class="shop-menu-contact" :href="SHOPPING_BRAND.whatsapp" target="_blank" rel="noopener"><MessageCircle :size="20" />Fale conosco</a>
  </dialog>
</template>
