import {computed,ref} from 'vue';
import {type Product,price} from './catalog';

export type CartEntry={id:string;quantity:number};
const KEY='catalogo_sdf_cart';
export function normalizeCart(value:unknown):CartEntry[]{
 if(!Array.isArray(value))return [];
 const entries=new Map<string,CartEntry>();
 for(const row of value.slice(0,100)){
  if(!row||typeof row.id!=='string'||!row.id.trim()||row.id.length>200||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>999)continue;
  if(!entries.has(row.id))entries.set(row.id,{id:row.id,quantity:row.quantity});
 }
 return [...entries.values()];
}
function read():CartEntry[]{try{return normalizeCart(JSON.parse(localStorage.getItem(KEY)||'[]'));}catch{return [];}}
export const cartEntries=ref<CartEntry[]>(read());
export const cartCount=computed(()=>cartEntries.value.reduce((n,item)=>n+item.quantity,0));
function commit(entries:CartEntry[]){cartEntries.value=entries;try{localStorage.setItem(KEY,JSON.stringify(entries));}catch{/* A cesta continua funcionando durante a sessão. */}}
export function canPurchase(product:Product,quantity=1):boolean{
 return product.ativo&&Number.isFinite(price(product))&&price(product)>0&&Number.isSafeInteger(quantity)&&quantity>0&&quantity<=999&&(product.estoque==null||quantity<=product.estoque);
}
export function addToCart(product:Product,quantity=1){
 const existing=cartEntries.value.find(p=>p.id===product.id);const next=(existing?.quantity||0)+quantity;
 if(!canPurchase(product,next))throw Error('Quantidade indisponível para este produto.');
 commit(existing?cartEntries.value.map(p=>p.id===product.id?{...p,quantity:next}:p):[...cartEntries.value,{id:product.id,quantity}]);
}
export function setCartQuantity(id:string,quantity:number){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>999)throw Error('Informe uma quantidade de 1 a 999.');
 commit(cartEntries.value.map(p=>p.id===id?{...p,quantity}:p));
}
export function removeFromCart(id:string){commit(cartEntries.value.filter(p=>p.id!==id));}
export function clearCart(){commit([]);}
export function consumeCart(items:CartEntry[]){
 const purchased=new Map(items.map(p=>[p.id,p.quantity]));
 commit(cartEntries.value.map(p=>({...p,quantity:p.quantity-(purchased.get(p.id)||0)})).filter(p=>p.quantity>0));
}
