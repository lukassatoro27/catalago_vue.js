<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { storefrontLink, type StoreBanner } from '../lib/storefront';
const props = defineProps<{ banners: StoreBanner[] }>();
const index = ref(0);
watch(() => props.banners, () => { index.value = 0; });
const current = computed(() => props.banners[index.value]);
const href = computed(() => storefrontLink(current.value?.link_url || ''));
function move(amount: number) { index.value = (index.value + amount + props.banners.length) % props.banners.length; }
</script>
<template><section v-if="current" class="shop-banner" aria-roledescription="carrossel" aria-label="Destaques do Shopping de Flores"><RouterLink v-if="href.startsWith('/')" :to="href" class="shop-banner-link"><img :src="current.image_url" :alt="current.title || 'Flores e presentes do Shopping de Flores'" width="1920" height="600" fetchpriority="high" /></RouterLink><a v-else :href="href" class="shop-banner-link"><img :src="current.image_url" :alt="current.title || 'Flores e presentes do Shopping de Flores'" width="1920" height="600" fetchpriority="high" /></a><template v-if="banners.length > 1"><button type="button" class="shop-banner-arrow previous" aria-label="Banner anterior" @click="move(-1)"><ChevronLeft :size="24" /></button><button type="button" class="shop-banner-arrow next" aria-label="Próximo banner" @click="move(1)"><ChevronRight :size="24" /></button><div class="shop-banner-dots"><button v-for="(banner, i) in banners" :key="banner.id" type="button" :aria-label="`Mostrar banner ${i + 1}`" :aria-current="index === i ? 'true' : undefined" @click="index = i"></button></div></template></section></template>
