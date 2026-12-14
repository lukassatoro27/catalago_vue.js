<script setup lang="ts">
import {ref,computed,watch} from 'vue';
import {RouterLink} from 'vue-router';
import {ShoppingBag,Trash2,Minus,Plus,ArrowRight,ArrowLeft,LockKeyhole} from 'lucide-vue-next';
import {cartEntries,setCartQuantity,removeFromCart,canPurchase} from '../lib/cart';
import {getEcommerceProduct,price,money,imageUrl,type Product} from '../lib/catalog';
import StoreHeader from '../components/StoreHeader.vue';
import StoreFooter from '../components/StoreFooter.vue';
const products=ref<Record<string,Product>>({}),loading=ref(true),error=ref('');
watch(()=>cartEntries.value.map(p=>p.id).join(','),async(_,__,onCleanup)=>{
 let active=true;onCleanup(()=>{active=false});loading.value=true;error.value='';
 try{const results=await Promise.all(cartEntries.value.map(p=>getEcommerceProduct(p.id)));if(!active)return;products.value=Object.fromEntries(results.filter((p):p is Product=>!!p).map(p=>[p.id,p]));}
 catch{if(active)error.value='Não foi possível atualizar os produtos. Atualize a página para tentar novamente.';}
 finally{if(active)loading.value=false;}
},{immediate:true});
const subtotal=computed(()=>cartEntries.value.reduce((s,line)=>s+(products.value[line.id]?price(products.value[line.id])*line.quantity:0),0));
const ready=computed(()=>!loading.value&&!error.value&&cartEntries.value.length>0&&cartEntries.value.every(line=>products.value[line.id]&&canPurchase(products.value[line.id],line.quantity)));
function quantity(id:string,event:Event){try{setCartQuantity(id,Number((event.target as HTMLInputElement).value));error.value='';}catch(e){error.value=e instanceof Error?e.message:'Quantidade inválida.';}}
function adjustQuantity(id:string,delta:number){
 const line=cartEntries.value.find(item=>item.id===id);if(!line)return;
 const next=line.quantity+delta;
 if(next<=0){removeFromCart(id);error.value='';return;}
 if(delta>0&&(!products.value[id]||!canPurchase(products.value[id],next)))return;
 try{setCartQuantity(id,next);error.value='';}catch(e){error.value=e instanceof Error?e.message:'Quantidade inválida.';}
}
</script>
<template>
<StoreHeader />
<main id="conteudo" class="container shopping-cart-page">
 <RouterLink to="/catalogo" class="back"><ArrowLeft :size="16"/> Continuar comprando</RouterLink>
 <div class="shopping-page-title"><ShoppingBag :size="28"/><div><h1>Minha cesta</h1><p>Confira seus presentes antes de finalizar.</p></div></div>
 <p v-if="error" class="notice error" role="alert">{{error}}</p>
 <p v-if="loading" class="notice" role="status">Atualizando os produtos da sua cesta...</p>
 <section v-else-if="!cartEntries.length" class="checkout-panel shopping-empty"><ShoppingBag :size="48"/><h2>Sua cesta está vazia</h2><p>Escolha um presente para transformar o dia de alguém.</p><RouterLink to="/catalogo" class="btn primary">Explorar presentes <ArrowRight :size="16"/></RouterLink></section>
 <div v-else class="checkout-grid">
  <section class="checkout-panel"><article v-for="line in cartEntries" :key="line.id" class="shopping-cart-line">
   <template v-if="products[line.id]"><RouterLink :to="`/catalogo/produto/${products[line.id].slug}`"><img :src="imageUrl(products[line.id].imagem_url)" :alt="products[line.id].nome"/></RouterLink><div class="shopping-cart-line-copy"><RouterLink :to="`/catalogo/produto/${products[line.id].slug}`"><strong>{{products[line.id].nome}}</strong></RouterLink><p>{{money(price(products[line.id]))}} por unidade</p><label :for="`qty-${line.id}`">Quantidade</label><div class="cart-quantity-controls"><button type="button" class="shopping-icon-button" :aria-label="`Diminuir quantidade de ${products[line.id].nome}`" @click="adjustQuantity(line.id,-1)"><Minus :size="20"/></button><input :id="`qty-${line.id}`" type="number" min="1" :max="products[line.id].estoque??999" :value="line.quantity" @change="quantity(line.id,$event)"/><button type="button" class="shopping-icon-button" :disabled="!canPurchase(products[line.id],line.quantity+1)" :aria-label="`Aumentar quantidade de ${products[line.id].nome}`" @click="adjustQuantity(line.id,1)"><Plus :size="20"/></button></div><p v-if="!canPurchase(products[line.id],line.quantity)" class="notice error">Quantidade indisponível. Ajuste sua cesta para continuar.</p></div><strong>{{money(price(products[line.id])*line.quantity)}}</strong></template>
   <p v-else class="notice error">Este produto não está mais disponível. Remova-o para continuar.</p>
   <button type="button" class="shopping-icon-button cart-remove-button" title="Remover produto" :aria-label="`Remover ${products[line.id]?.nome||'produto'} da cesta`" @click="removeFromCart(line.id)"><Trash2 :size="22"/></button>
  </article></section>
  <aside class="checkout-panel checkout-summary"><h2>Resumo da compra</h2><p>Produtos <strong>{{money(subtotal)}}</strong></p><p>Entrega normal <strong class="shop-free-shipping">GRÁTIS</strong></p><div class="checkout-total">Subtotal <strong>{{money(subtotal)}}</strong></div><p>Você pode aplicar seu cupom na próxima etapa.</p><RouterLink v-if="ready" to="/checkout" class="btn primary full">Finalizar compra <ArrowRight :size="17"/></RouterLink><button v-else class="btn primary full" disabled>Confira sua cesta</button><small><LockKeyhole :size="14"/> Pagamento com Pix ou cartão.</small></aside>
 </div>
</main><StoreFooter />
</template>
