<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { Search, SlidersHorizontal, Gift, Truck, Clock, CreditCard, Sun, Package, MessageCircle, Heart, ArrowRight, ShoppingCart } from 'lucide-vue-next';
import { configured } from '../lib/supabase';
import { price, listEcommerceProducts, ecommerceCategories, type Product, type Category } from '../lib/catalog';
import { cartCount } from '../lib/cart';
import { loadStorefront, SHOPPING_BRAND, SHOPPING_MENU, type StorefrontData } from '../lib/storefront';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
import StoreProductCard from '../components/StoreProductCard.vue';
import StoreProductCarousel from '../components/StoreProductCarousel.vue';
import StoreBanner from '../components/StoreBanner.vue';

const route = useRoute(), router = useRouter();
const products = ref<Product[]>([]), cats = ref<Category[]>([]), error = ref(''), loading = ref(true);
const search = ref(''), selectedCategory = ref('all'), sort = ref('featured'), limit = ref(24);
const storefront = ref<StorefrontData>({ banners: [], categories: [], menu: SHOPPING_MENU });
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
watch(() => route.query, query => {
  search.value = typeof query.q === 'string' ? query.q : '';
  selectedCategory.value = typeof query.categoria === 'string' ? query.categoria : 'all';
  sort.value = 'featured';
}, { immediate: true });
const groupFilter = computed(() => typeof route.query.grupo === 'string' ? route.query.grupo : '');
const featuredOnly = computed(() => route.query.destaque === 'true');
const exclusiveOnly = computed(() => route.query.exclusivo === 'true');
const offersOnly = computed(() => route.query.oferta === 'true');
const category = computed(() => {
  const raw = selectedCategory.value;
  if (raw === 'all') return raw;
  const direct = cats.value.find(item => item.id === raw || item.slug === raw);
  if (direct) return direct.id;
  const mapped = SHOPPING_MENU.find(item => item.slug === raw || item.categorySlug === raw);
  const registered = storefront.value.categories.find(item => mapped?.categoryId != null
    ? item.id === mapped.categoryId : item.slug === (mapped?.categorySlug || raw));
  return registered?.name || raw;
});
const filtered = computed(() => {
  const words = normalize(search.value).split(/\s+/).filter(Boolean);
  const result = products.value.filter(product => (category.value === 'all' || (product.categorias || [product.categoria]).includes(category.value))
    && (!exclusiveOnly.value || product.exclusivo_umbler)
    && (!groupFilter.value || product.carrossel_categoria === groupFilter.value)
    && (!featuredOnly.value || product.destaque)
    && (!offersOnly.value || price(product) < product.preco)
    && words.every(word => normalize([product.nome, product.categoria, product.descricao, ...(product.categorias || [])].join(' ')).includes(word)));
  return result.sort((a, b) => sort.value === 'low' ? price(a) - price(b) : sort.value === 'high' ? price(b) - price(a) : sort.value === 'name' ? a.nome.localeCompare(b.nome, 'pt-BR') : Number(b.destaque) - Number(a.destaque));
});
const visible = computed(() => filtered.value.slice(0, limit.value));
const showHome = computed(() => !search.value && category.value === 'all' && sort.value === 'featured' && !groupFilter.value && !featuredOnly.value && !offersOnly.value && !exclusiveOnly.value);
const featured = computed(() => products.value.filter(product => product.destaque).sort((a, b) => price(a) - price(b)).slice(0, 15));
const exclusiveOffers = computed(() => products.value.filter(p => p.exclusivo_umbler));
const offers = computed(() => products.value.filter(product => price(product) < product.preco).sort((a, b) => price(a) - price(b)).slice(0, 15));
const carouselOrder = ['Temáticos', 'Mais comprados', 'Buquê de flores', 'Cestas de presentes', 'Arranjos em vaso', 'Casamento', 'Condolências', 'Corporativo'];
const categoryGroups = computed(() => {
  const groupNames = [...new Set(products.value.map(product => product.carrossel_categoria?.trim()).filter((value): value is string => !!value && !['nenhum', 'none'].includes(value.toLowerCase())))];
  if (groupNames.length) return groupNames.sort((a, b) => {
    const left = carouselOrder.indexOf(a), right = carouselOrder.indexOf(b);
    return (left < 0 ? 100 : left) - (right < 0 ? 100 : right) || a.localeCompare(b, 'pt-BR');
  }).map(name => ({ key: name, title: name === 'Temáticos' ? 'Conheça nossas criações únicas no mercado de flores' : name, group: true, products: products.value.filter(product => product.carrossel_categoria === name).sort((a, b) => price(a) - price(b)).slice(0, 15) }));
  return cats.value.map(item => ({ key: item.id, title: item.nome, group: false, products: products.value.filter(product => (product.categorias || [product.categoria]).includes(item.id)).sort((a, b) => price(a) - price(b)).slice(0, 15) })).filter(group => group.products.length > 1).slice(0, 6);
});
const topBanners = computed(() => storefront.value.banners.filter(banner => ['top', 'topo'].includes(banner.type)));
const middleBanners = computed(() => storefront.value.banners.filter(banner => ['middle', 'meio'].includes(banner.type)));
const catalogTitle = computed(() => search.value ? `Resultados para “${search.value}”` : category.value !== 'all' ? category.value : groupFilter.value || (featuredOnly.value ? 'Destaques da Loja' : offersOnly.value ? 'Produtos em oferta' : 'Todos os produtos'));
watch([search, category, sort, groupFilter, featuredOnly, offersOnly, exclusiveOnly], () => { limit.value = 24; });

async function loadProducts() {
  loading.value = true; error.value = '';
  if (!configured) { error.value = 'Não foi possível conectar ao catálogo. Tente novamente em instantes.'; loading.value = false; return; }
  try { const result = await listEcommerceProducts(); products.value = result; cats.value = ecommerceCategories(result); }
  catch { error.value = 'Não foi possível carregar os produtos. Tente novamente.'; }
  finally { loading.value = false; }
}
onMounted(() => {
  void loadProducts();
  if (configured) void loadStorefront().then(data => { storefront.value = data; }).catch(() => { /* Os produtos continuam disponíveis sem banners. */ });
});
function clear() { search.value = ''; selectedCategory.value = 'all'; sort.value = 'featured'; void router.replace({ path: '/', hash: '#produtos' }); }
function viewCategory(value: string) { void router.push({ path: '/', query: value === 'all' ? {} : { categoria: value }, hash: '#produtos' }); }
function viewGroup(key: string, group: boolean) { void router.push({ path: '/', query: group ? { grupo: key } : { categoria: key }, hash: '#produtos' }); }
</script>

<template>
  <div class="shopping-store-page">
    <StoreHeader :menu="storefront.menu" />
    <main id="conteudo" class="shop-main">
      <h1 class="sr-only">Loja online 24 horas — Shopping de Flores</h1>
      <StoreBanner v-if="showHome" :banners="topBanners" />
      <div v-if="showHome && !topBanners.length" class="shop-welcome"><div class="shop-container"><span><Gift :size="20" />Flores e presentes</span><h2>Tudo para momentos inesquecíveis.</h2><p>Escolha um presente para surpreender quem você ama.</p></div></div>
      <div class="shop-container">
        <div v-if="loading" class="shop-loading" role="status"><span class="shop-spinner"></span>Carregando produtos...</div>
        <template v-if="!loading && !error && showHome">
          <StoreProductCarousel v-if="exclusiveOffers.length" title="Ofertas Exclusivas Umbler" :products="exclusiveOffers" @view-all="router.push({ path: '/', query: { exclusivo: 'true' }, hash: '#produtos' })" />
          <StoreProductCarousel v-if="offers.length" title="Ofertas da Loja" :products="offers" @view-all="router.push({ path: '/', query: { oferta: 'true' }, hash: '#produtos' })" />
          <StoreProductCarousel v-if="featured.length" title="Destaques da Loja" :products="featured" @view-all="router.push({ path: '/', query: { destaque: 'true' }, hash: '#produtos' })" />
          <template v-for="(group, index) in categoryGroups" :key="group.key"><StoreProductCarousel :title="group.title" :products="group.products" @view-all="viewGroup(group.key, group.group)" /><StoreBanner v-if="index === 0" :banners="middleBanners" /></template>
        </template>
        <section id="produtos" class="shop-catalog-section" aria-labelledby="catalog-heading">
          <div class="shop-section-heading"><h2 id="catalog-heading">{{ catalogTitle }}</h2><span class="shop-filter-label"><SlidersHorizontal :size="18" />Encontre seu presente</span></div>
          <div class="shop-filters"><label class="shop-catalog-search"><span class="sr-only">Buscar no catálogo</span><Search :size="19" /><input v-model="search" type="search" placeholder="Buscar flores e presentes..." /></label><label><span class="sr-only">Categoria</span><select :value="category" @change="event => viewCategory((event.target as HTMLSelectElement).value)"><option value="all">Todas as categorias</option><option v-if="category !== 'all' && !cats.some(item => item.id === category)" :value="category">{{ category }}</option><option v-for="item in cats" :key="item.id" :value="item.id">{{ item.nome }}</option></select></label><label><span class="sr-only">Ordenação</span><select v-model="sort"><option value="featured">Destaques</option><option value="low">Menor preço</option><option value="high">Maior preço</option><option value="name">Nome A–Z</option></select></label></div>
          <div v-if="!loading && !error" class="shop-results"><span aria-live="polite">{{ filtered.length }} {{ filtered.length === 1 ? 'produto encontrado' : 'produtos encontrados' }}</span><button v-if="!showHome" type="button" class="shop-text-link" @click="clear">Limpar filtros</button></div>
          <div v-if="error" class="shop-empty-state" role="alert"><Gift :size="36" /><h3>Não foi possível abrir o catálogo</h3><p>{{ error }}</p><button type="button" class="shop-button shop-button-primary" @click="loadProducts">Tentar novamente</button></div>
          <div v-else-if="!loading && !filtered.length" class="shop-empty-state"><Search :size="36" /><h3>Nenhum produto encontrado</h3><p>Experimente outro nome ou escolha uma categoria.</p><button type="button" class="shop-button shop-button-primary" @click="clear">Ver todos os produtos</button></div>
          <div v-else class="shop-product-grid"><StoreProductCard v-for="product in visible" :key="product.id" :product="product" /></div>
          <button v-if="limit < filtered.length" type="button" class="shop-button shop-button-outline shop-load-more" @click="limit += 24">Ver mais produtos <ArrowRight :size="18" /></button>
        </section>
      </div>
      <section id="entrega" class="shop-about"><div class="shop-container"><div class="shop-about-heading"><span>NOSSA HISTÓRIA</span><h2>Sua floricultura online</h2><p>Mais do que flores, entregamos sentimentos.</p></div><div class="shop-about-grid"><div class="shop-about-copy"><h3>Um presente, muitos sentimentos.</h3><p>Buquês, arranjos florais, cestas e presentes para transformar momentos simples em memórias inesquecíveis.</p><div class="shop-about-benefits"><div><Truck :size="22" /><span><strong>Sua entrega</strong>Consulte a disponibilidade de entrega no checkout.</span></div><div><CreditCard :size="22" /><span><strong>Pix e cartão</strong>Escolha a forma de pagamento ao finalizar a compra.</span></div><div><Heart :size="22" /><span><strong>Mensagem personalizada</strong>Complete o presente com uma mensagem especial.</span></div></div><a :href="SHOPPING_BRAND.whatsapp" class="shop-button shop-button-primary" target="_blank" rel="noopener">Fale com nossa equipe <MessageCircle :size="19" /></a></div><div class="shop-online-panel"><Clock :size="48" /><h3>Loja online 24 horas</h3><p>Compre a qualquer hora, de onde estiver. Escolha a data e o horário de entrega disponíveis no checkout.</p></div></div></div></section>
    </main>
    <StoreFooter />
    <nav class="shop-bottom-nav" aria-label="Atalhos da loja"><RouterLink :to="{ path: '/', query: { categoria: 'buques' }, hash: '#produtos' }"><Sun :size="23" /><span>Buquês</span></RouterLink><RouterLink :to="{ path: '/', query: { categoria: 'cestas' }, hash: '#produtos' }"><Package :size="23" /><span>Cestas</span></RouterLink><RouterLink to="/#produtos"><Gift :size="23" /><span>Presentes</span></RouterLink><RouterLink to="/carrinho" class="shop-cart-nav"><ShoppingCart :size="23" /><span>Carrinho</span><b v-if="cartCount">{{ cartCount > 9 ? '9+' : cartCount }}</b></RouterLink></nav>
  </div>
</template>
