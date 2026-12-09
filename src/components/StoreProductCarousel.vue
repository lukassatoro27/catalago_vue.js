<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import type { Product } from '../lib/catalog';
import StoreProductCard from './StoreProductCard.vue';
const props = defineProps<{ title: string; products: Product[] }>();
defineEmits<{ viewAll: [] }>();
const strip = ref<HTMLElement | null>(null), canBack = ref(false), canNext = ref(false);
let observer: ResizeObserver | undefined;
function update() { const el = strip.value; if (!el) return; canBack.value = el.scrollLeft > 4; canNext.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 8; }
function move(direction: number) { const el = strip.value; if (!el) return; el.scrollBy({ left: direction * Math.max(el.clientWidth * .75, 200), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
onMounted(() => { update(); if (typeof ResizeObserver !== 'undefined' && strip.value) { observer = new ResizeObserver(update); observer.observe(strip.value); } });
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.products, async () => { await nextTick(); update(); });
</script>
<template><section v-if="products.length" class="shop-carousel" :aria-label="title"><div class="shop-section-heading"><h2>{{ title }}</h2><button type="button" class="shop-text-link" @click="$emit('viewAll')">Ver todos <span aria-hidden="true">→</span></button></div><div class="shop-carousel-frame"><button v-if="canBack" type="button" class="shop-carousel-arrow previous" :aria-label="`Produtos anteriores em ${title}`" @click="move(-1)"><ChevronLeft :size="22" /></button><div ref="strip" class="shop-product-strip" @scroll.passive="update"><div v-for="product in products" :key="product.id" class="shop-carousel-item"><StoreProductCard :product="product" /></div></div><button v-if="canNext" type="button" class="shop-carousel-arrow next" :aria-label="`Próximos produtos em ${title}`" @click="move(1)"><ChevronRight :size="22" /></button></div></section></template>
