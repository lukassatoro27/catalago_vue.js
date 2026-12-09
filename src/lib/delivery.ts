/**
 * Delivery rules from the Shopping source snapshot (19 November 2026).
 * Active route: App.jsx -> CheckoutPage.jsx, with deliveryCutoff.js,
 * dailySalesBlock.js, sundaySalesBlock.js and CartContext.jsx.
 * These helpers do not call the backend. Pass the server-adjusted `now`
 * when available; create_order and payment functions remain authoritative.
 * The active Shopping flow supports standard/express, not store pickup.
 */
export const TIMEZONE = 'America/Sao_Paulo';
export const CUTOFF_HOUR = 18;
export const MANHA_CUTOFF_HOUR = 10;
export const TARDE_CUTOFF_HOUR = 16;
export type DeliveryType = 'standard' | 'express';
export type DeliveryPeriod = {
  id: string | number;
  period_name: string;
  start_time?: string | null;
  end_time?: string | null;
  is_active?: boolean | null;
  ativo?: boolean | null;
};
export type DeliveryValidation = {ok: true} | {ok: false; reason: string};
export type DailyBlockConfig = {enabled: boolean; validDate: string | null};
export type ExpressDeliverySettings = {
  is_disabled?: boolean;
  disabled_from?: string | null;
  disabled_until?: string | null;
  reason?: string | null;
};

export function normalizeCityName(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getCampinasParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (name: string) => parts.find(part => part.type === name)?.value ?? '';
  return {dateStr: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), minute: Number(get('minute'))};
}

export const getTodayStrSP = (now = new Date()) => getCampinasParts(now).dateStr;
export const getTodayStr = getTodayStrSP;
export function getTomorrowStrSP(now = new Date()): string {
  // Fixed UTC noon, as in Shopping's dailySalesBlock helper, avoids using
  // the device's own calendar timezone for date arithmetic.
  const noon = new Date(`${getTodayStrSP(now)}T12:00:00Z`);
  noon.setUTCDate(noon.getUTCDate() + 1);
  return getTodayStrSP(noon);
}
export const getTomorrowStr = getTomorrowStrSP;

export function isSameDayDeliveryAvailable(now = new Date()): boolean {
  const {hour, minute} = getCampinasParts(now);
  // The active source uses inclusive minute precision: 18:00 qualifies,
  // 18:01 does not. Do not replace this with an hour >= 18 comparison.
  return hour * 60 + minute <= CUTOFF_HOUR * 60;
}
export function getEarliestDeliveryDate(now = new Date()): string {
  return isSameDayDeliveryAvailable(now) ? getTodayStrSP(now) : getTomorrowStrSP(now);
}
export function isPastDate(date: string | null | undefined, now = new Date()): boolean {
  return Boolean(date?.trim()) && date!.trim() < getTodayStrSP(now);
}
export function isCampinasSP(city: unknown, state: unknown): boolean {
  return normalizeCityName(city) === 'campinas' && String(state ?? '').trim().toUpperCase() === 'SP';
}
export function getPeriodKey(name: unknown): 'manha' | 'tarde' | 'noite' | 'other' {
  const key = normalizeCityName(name);
  return key === 'manha' || key === 'tarde' || key === 'noite' ? key : 'other';
}
const CANONICAL_PERIOD_TIMES = {
  manha: {start: '08:00', end: '13:00'},
  tarde: {start: '13:00', end: '18:00'},
  noite: {start: '18:00', end: '22:00'},
};
export function getCanonicalPeriodTimes(name: unknown): {start: string; end: string} | null {
  const key = getPeriodKey(name);
  return key === 'other' ? null : {...CANONICAL_PERIOD_TIMES[key]};
}
export function getPeriodDisplayRange(period: DeliveryPeriod | null | undefined): string {
  if (!period) return '';
  const times = getCanonicalPeriodTimes(period.period_name);
  if (times) return `${times.start} - ${times.end}`;
  const format = (time: string | null | undefined) => {
    if (!time) return '';
    const [hour, minute = '00'] = time.split(':');
    return `${hour}:${minute}`;
  };
  return `${format(period.start_time)} - ${format(period.end_time)}`;
}

export function isPeriodAvailableForToday(name: unknown, now = new Date(), city: unknown = null, state: unknown = null): boolean {
  const {hour, minute} = getCampinasParts(now);
  const minutes = hour * 60 + minute;
  switch (getPeriodKey(name)) {
    case 'manha': return minutes <= MANHA_CUTOFF_HOUR * 60;
    case 'tarde': return minutes <= TARDE_CUTOFF_HOUR * 60;
    case 'noite': return isCampinasSP(city, state) && minutes <= CUTOFF_HOUR * 60;
    default: return true;
  }
}

export function getValidPeriodsForDate<T extends DeliveryPeriod>(
  periods: readonly T[], date: string, now = new Date(), city: unknown = null, state: unknown = null,
): T[] {
  // CheckoutPage removes the legacy option "Amanhã": the customer chooses
  // a calendar date, then a period. Future dates retain the other periods.
  const visible = periods.filter(period => normalizeCityName(period.period_name) !== 'amanha');
  if (date !== getTodayStrSP(now)) return visible;
  if (!isSameDayDeliveryAvailable(now)) return [];
  return visible.filter(period => isPeriodAvailableForToday(period.period_name, now, city, state));
}

export function validateCutoffAtSubmit(date: string | null | undefined, now = new Date()): DeliveryValidation {
  if (date === getTodayStrSP(now) && !isSameDayDeliveryAvailable(now)) {
    return {ok: false, reason: 'A entrega no mesmo dia encerrou às 18:00. Selecione uma nova data de entrega (a partir do dia seguinte).'};
  }
  return {ok: true};
}
export function validatePeriodAtSubmit(
  period: DeliveryPeriod | null | undefined, date: string | null | undefined,
  now = new Date(), city: unknown = null, state: unknown = null,
): DeliveryValidation {
  if (!period || !date || date !== getTodayStrSP(now)) return {ok: true};
  const cutoff = validateCutoffAtSubmit(date, now);
  if (!cutoff.ok) return cutoff;
  if (isPeriodAvailableForToday(period.period_name, now, city, state)) return {ok: true};
  const key = getPeriodKey(period.period_name);
  if (key === 'noite' && !isCampinasSP(city, state)) {
    return {ok: false, reason: 'A entrega no período Noite para hoje está disponível somente para Campinas/SP. Selecione outra data ou outro período.'};
  }
  const hour = key === 'manha' ? MANHA_CUTOFF_HOUR : key === 'tarde' ? TARDE_CUTOFF_HOUR : CUTOFF_HOUR;
  return {ok: false, reason: `O período de ${period.period_name} não está mais disponível para entrega hoje (limite ${hour}h). Selecione outro período ou uma data futura.`};
}

export function parseSundayBlockConfig(value: unknown): boolean {
  return String(value ?? '').trim().toLowerCase() === 'true';
}
export function isSundaySalesBlocked(enabled: boolean, now = new Date()): boolean {
  return enabled && new Intl.DateTimeFormat('en-US', {timeZone: TIMEZONE, weekday: 'short'}).format(now) === 'Sun';
}
export function parseDailyBlockConfig(raw: unknown): DailyBlockConfig {
  let value = raw;
  if (typeof value === 'string') {
    try {value = JSON.parse(value);} catch {return {enabled: false, validDate: null};}
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {enabled: false, validDate: null};
  const config = value as Record<string, unknown>;
  return {
    enabled: parseSundayBlockConfig(config.enabled),
    validDate: typeof config.valid_date === 'string' ? config.valid_date : null,
  };
}
export function isDailySalesBlocked(config: DailyBlockConfig | null | undefined, now = new Date()): boolean {
  return Boolean(config?.enabled && config.validDate === getTodayStrSP(now));
}

export function isExpressDeliveryDisabled(date: Date | string, settings: ExpressDeliverySettings | null | undefined): boolean {
  if (!settings?.is_disabled) return false;
  if (!settings.disabled_from && !settings.disabled_until) return true;
  // Preserve the source helper's ISO-day comparison. For a chosen calendar
  // date pass YYYY-MM-DD; the source uses the UTC ISO day for a Date input.
  const instant = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(instant.getTime())) return true;
  const day = instant.toISOString().slice(0, 10);
  return (!settings.disabled_from || day >= settings.disabled_from) &&
    (!settings.disabled_until || day <= settings.disabled_until);
}

export function selectedShipping(normal: number, express: number, useExpress: boolean): {
  amount: number; deliveryType: DeliveryType; expressShipping: number; shippingType: 'business-days' | 'express';
} {
  if (!Number.isFinite(normal) || normal < 0 || !Number.isFinite(express) || express < 0) {
    throw new Error('Frete não confirmado. Valide o CEP novamente.');
  }
  // CartContext + CheckoutPage: one order, one freight. An express price
  // replaces the normal freight; it is not added or multiplied by quantity.
  const effectiveExpress = useExpress && express > 0;
  return {
    amount: effectiveExpress ? express : normal,
    deliveryType: effectiveExpress ? 'express' : 'standard',
    expressShipping: effectiveExpress ? express : 0,
    shippingType: effectiveExpress ? 'express' : 'business-days',
  };
}
