import OrderSuccess from './views/OrderSuccess.vue';
import {createApp} from 'vue';import {createRouter,createWebHistory} from 'vue-router';import App from './App.vue';import Store from './views/Store.vue';import Product from './views/Product.vue';import Login from './views/Login.vue';import Admin from './views/Admin.vue';import Checkout from './views/Checkout.vue';import Cart from './views/Cart.vue';import ResumePayment from './views/ResumePayment.vue';import {configured,isAdmin} from './lib/supabase';import './style.css';import './checkout-shopping.css';
const router=createRouter({history:createWebHistory(),scrollBehavior(to,from,saved){if(saved)return saved;if(to.hash)return {el:to.hash,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'};if(to.path!==from.path)return {top:0};},routes:[
{path:'/',component:Store},{path:'/catalogo',component:Store},{path:'/catalogo/produto/:slug',component:Product},
{path:'/carrinho',component:Cart},{path:'/checkout',component:Checkout},{path:'/checkout/:id',component:Checkout},{path:'/retomar-pagamento',component:ResumePayment},{path:'/compra-confirmada',component:OrderSuccess},
{path:'/produtos',component:Store},{path:'/produto/:slug',component:Product},
{path:'/admin/catalogo/login',component:Login},{path:'/admin/catalogo/:section?',component:Admin,meta:{admin:true}},
{path:'/admin',redirect:'/admin/catalogo'},{path:'/admin/dashboard',redirect:'/admin/catalogo'},
{path:'/:pathMatch(.*)*',redirect:'/'}]});
router.beforeEach(async(to)=>{if(to.meta.admin){if(!configured)return '/admin/catalogo/login';try{if(!(await isAdmin()))return {path:'/admin/catalogo/login',query:{returnTo:to.fullPath}};}catch{return '/admin/catalogo/login';}}});
createApp(App).use(router).mount('#app');
