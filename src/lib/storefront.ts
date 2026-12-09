import { db } from './supabase';

// Identidade e URLs públicas da fonte Shopping de Flores (Header/Footer/seo).
export const SHOPPING_BRAND = {
  name: 'Shopping de Flores',
  site: 'https://shoppingdeflores.com',
  logo: 'https://horizons-cdn.hostinger.com/51e8ca54-086c-4e6b-8d18-ad5ff2de26af/3fc2ac3baef9b9193fc50b93c5304047.png',
  footerLogo: 'https://horizons-cdn.hostinger.com/51e8ca54-086c-4e6b-8d18-ad5ff2de26af/taga_adesivo_circle-M4Gx8.png',
  storePhoto: 'https://horizons-cdn.hostinger.com/51e8ca54-086c-4e6b-8d18-ad5ff2de26af/243e5f46341f488c1b7e6e78bfdf8488.jpg',
  instagram: 'https://www.instagram.com/shoppingdeflores/',
  whatsapp: 'https://wa.me/5519993614366',
  phone: '(19) 99361-4366',
  address: 'Av. da Saudade, 1297 · Ponte Preta · Campinas/SP',
} as const;

export type StoreMenuItem = {
  key: string; label: string; slug: string; categoryId: number | null;
  categorySlug?: string; icon: 'sun' | 'leaf' | 'sparkles' | 'sprout' | 'gift' | 'star' | 'package' | 'heart';
};
// Mesmos rótulos e IDs de config/menuCategories.js; não cria categorias.
export const SHOPPING_MENU: StoreMenuItem[] = [
  { key: 'buques', label: 'Buquês de flor', slug: 'buques', categoryId: 1, icon: 'sun' },
  { key: 'arranjos-em-vaso', label: 'Arranjos de Flor', slug: 'arranjos-em-vaso', categoryId: 3, icon: 'leaf' },
  { key: 'leve-mais', label: 'Leve +', slug: 'leve-mais', categoryId: 120, icon: 'sparkles' },
  { key: 'flor-de-vaso', label: 'Flor de Vaso', slug: 'flor-de-vaso', categoryId: 67, icon: 'sprout' },
  { key: 'presentes', label: 'Presentes', slug: 'presentes', categoryId: 65, icon: 'gift' },
  { key: 'arranjos', label: 'Arranjos', slug: 'arranjos', categoryId: 3, icon: 'star' },
  { key: 'cestas', label: 'Cestas de presente', slug: 'cestas', categoryId: 2, icon: 'package' },
  { key: 'especial', label: 'Especial', slug: 'especial', categoryId: null, categorySlug: 'especiais', icon: 'heart' },
];

export type StoreCategory = { id: number; name: string; slug: string; is_visible: boolean };
export type StoreBanner = { id: string; title: string; image_url: string; link_url: string; type: string };
export type StorefrontData = { banners: StoreBanner[]; categories: StoreCategory[]; menu: StoreMenuItem[] };

function publicImage(value: unknown): string {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}

/** Somente dados públicos de apresentação, nas mesmas tabelas da loja React. */
export async function loadStorefront(): Promise<StorefrontData> {
  const client = db();
  const [bannerResult, categoryResult, visibilityResult] = await Promise.allSettled([
    client.from('site_banners').select('id,type,title,image_url,link_url,active,display_order,created_at')
      .eq('active', true).order('display_order', { ascending: true }).order('created_at', { ascending: false }),
    client.from('categories').select('id,name,slug,is_visible').eq('is_visible', true).order('display_order'),
    client.from('categories_with_stats').select('id,slug').eq('effective_visible', true),
  ]);
  const banners: StoreBanner[] = bannerResult.status === 'fulfilled' && !bannerResult.value.error
    ? (bannerResult.value.data || []).flatMap(row => {
        const image = publicImage(row.image_url);
        return image ? [{ id: String(row.id), title: row.title || '', image_url: image, link_url: row.link_url || '', type: String(row.type || '').toLowerCase() }] : [];
      }) : [];
  const categories: StoreCategory[] = categoryResult.status === 'fulfilled' && !categoryResult.value.error
    ? (categoryResult.value.data || []).map(row => ({ id: Number(row.id), name: row.name, slug: row.slug || '', is_visible: row.is_visible !== false })) : [];
  let menu = SHOPPING_MENU;
  if (visibilityResult.status === 'fulfilled' && !visibilityResult.value.error) {
    const visible = visibilityResult.value.data || [];
    menu = SHOPPING_MENU.filter(item => item.categoryId != null
      ? visible.some(row => Number(row.id) === item.categoryId)
      : visible.some(row => row.slug === item.categorySlug));
  }
  return { banners, categories, menu };
}

/** Mantém destinos de produto/categoria no catálogo; demais links usam a loja oficial. */
export function storefrontLink(value: string): string {
  if (!value) return '/#produtos';
  try {
    const url = new URL(value, SHOPPING_BRAND.site);
    if (!['https:', 'http:'].includes(url.protocol)) return '/#produtos';
    if (url.hostname === 'shoppingdeflores.com' || url.hostname === 'www.shoppingdeflores.com') {
      const product = url.pathname.match(/^\/(?:produto|product)\/([^/]+)\/?$/);
      if (product) return `/catalogo/produto/${product[1]}`;
      const category = url.pathname.match(/^\/categoria\/([^/]+)\/?$/);
      if (category) return `/?categoria=${encodeURIComponent(decodeURIComponent(category[1]))}#produtos`;
      if (url.pathname === '/' || url.pathname === '/produtos') {
        return `/${url.search}#produtos`;
      }
    }
    return url.href;
  } catch { return '/#produtos'; }
}
