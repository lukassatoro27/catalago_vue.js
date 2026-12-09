<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { Instagram, MessageCircle, MapPin, CreditCard, ShieldCheck } from 'lucide-vue-next';
import { SHOPPING_BRAND } from '../lib/storefront';
</script>
<template>
  <footer class="shop-footer">
    <div class="shop-container shop-footer-grid">
      <div class="shop-footer-brand"><RouterLink to="/"><img :src="SHOPPING_BRAND.footerLogo" alt="Shopping de Flores — tudo para momentos inesquecíveis" width="180" height="60" loading="lazy" /></RouterLink><p>Tudo para momentos inesquecíveis.</p><div class="shop-footer-social"><a :href="SHOPPING_BRAND.instagram" aria-label="Instagram do Shopping de Flores" target="_blank" rel="noopener"><Instagram :size="21" /></a><a :href="SHOPPING_BRAND.whatsapp" aria-label="Atendimento pelo WhatsApp" target="_blank" rel="noopener"><MessageCircle :size="21" /></a></div></div>
      <div><h2>Flores e presentes</h2><nav aria-label="Links do catálogo"><RouterLink to="/#produtos">Todos os produtos</RouterLink><RouterLink :to="{ path: '/', query: { categoria: 'buques' }, hash: '#produtos' }">Buquês de flores</RouterLink><RouterLink :to="{ path: '/', query: { categoria: 'cestas' }, hash: '#produtos' }">Cestas para presente</RouterLink><RouterLink :to="{ path: '/', query: { categoria: 'presentes' }, hash: '#produtos' }">Presentes</RouterLink></nav></div>
      <div><h2>Institucional</h2><nav aria-label="Informações da loja"><a :href="`${SHOPPING_BRAND.site}/about`">Sobre nós</a><a :href="`${SHOPPING_BRAND.site}/contact`">Fale conosco</a><a :href="`${SHOPPING_BRAND.site}/legal/privacy`">Política de privacidade</a><a :href="`${SHOPPING_BRAND.site}/legal/terms`">Termos e condições</a></nav></div>
      <div><h2>Atendimento</h2><a class="shop-footer-contact" :href="SHOPPING_BRAND.whatsapp" target="_blank" rel="noopener"><MessageCircle :size="18" />{{ SHOPPING_BRAND.phone }}</a><p class="shop-footer-address"><MapPin :size="18" />{{ SHOPPING_BRAND.address }}</p><div class="shop-footer-seals"><span><CreditCard :size="17" />Pix e cartão</span><span><ShieldCheck :size="17" />Pagamento protegido</span></div></div>
    </div>
    <div class="shop-container shop-footer-bottom"><span>© {{ new Date().getFullYear() }} Shopping de Flores. Todos os direitos reservados.</span><span>Floricultura em Campinas</span></div>
  </footer>
</template>
