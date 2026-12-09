import {parsePixResult, type PixResult} from './checkout';

export const PIX_RESUME_KEY = 'catalogo_sdf_pix_resume';
export type PixResumeReference = {
  orderId: string;
  resumeToken: string;
  paymentId: string | null;
  createdAt: number;
};
export type ResumeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type RecoveryState =
  | {kind: 'paid' | 'cancelled'; orderId: string; paymentStatus: string}
  | {kind: 'pending'; orderId: string; paymentStatus: string; pix: PixResult; expiresAt: string | null}
  | {kind: 'unavailable'; orderId: string; paymentStatus: string; reason: 'expired' | 'missing_pix' | 'invalid_pix'};

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function storageOrNull(): ResumeStorage | null {
  try {return typeof localStorage === 'undefined' ? null : localStorage;} catch {return null;}
}
function identifier(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value) ? value : null;
}
function paymentIdentifier(value: unknown): string | null {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  return identifier(value);
}
function reference(value: unknown): PixResumeReference | null {
  const row = object(value);
  const orderId = identifier(row.orderId);
  const resumeToken = typeof row.resumeToken === 'string' && /^[A-Za-z0-9._~+/=-]{1,512}$/.test(row.resumeToken) ? row.resumeToken : null;
  const paymentId = row.paymentId == null ? null : paymentIdentifier(row.paymentId);
  if (!orderId || !resumeToken || (row.paymentId != null && !paymentId) ||
      typeof row.createdAt !== 'number' || !Number.isSafeInteger(row.createdAt) || row.createdAt <= 0) return null;
  // Whitelist only the recovery reference. Never persist the full response,
  // order items, identity, address, card data or the Pix bitmap.
  return {orderId, resumeToken, paymentId, createdAt: row.createdAt};
}

export function savePixResume(value: {
  orderId: string; resumeToken: string; paymentId?: string | number | null; createdAt?: number;
}, storage: ResumeStorage | null = storageOrNull()): boolean {
  const input = object(value);
  const safe = reference({...input, createdAt: input.createdAt === undefined ? Date.now() : input.createdAt});
  if (!storage || !safe) return false;
  try {storage.setItem(PIX_RESUME_KEY, JSON.stringify(safe)); return true;} catch {return false;}
}

export function getPixResume(storage: ResumeStorage | null = storageOrNull()): PixResumeReference | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PIX_RESUME_KEY);
    if (!raw) return null;
    const safe = reference(JSON.parse(raw));
    if (!safe) storage.removeItem(PIX_RESUME_KEY);
    return safe;
  } catch {
    try {storage.removeItem(PIX_RESUME_KEY);} catch { /* Storage may be blocked. */ }
    return null;
  }
}

export function clearPixResume(expectedOrderId?: string, storage: ResumeStorage | null = storageOrNull()): void {
  if (!storage) return;
  // A late response from another tab must not remove a newer order's ref.
  if (expectedOrderId && getPixResume(storage)?.orderId !== expectedOrderId) return;
  try {storage.removeItem(PIX_RESUME_KEY);} catch { /* Storage may be blocked. */ }
}

/**
 * Only consume the authorized recover-checkout contract for the requested
 * order. This parser never interprets can_regenerate/dbUpdated as payment
 * evidence or permission to create another charge.
 */
export function getRecoveryState(value: unknown, expectedOrderId: string): RecoveryState {
  const outer = object(value);
  const data = outer.data == null ? outer : object(outer.data);
  const orderId = identifier(data.order_id);
  if (!identifier(expectedOrderId) || !orderId || orderId !== expectedOrderId) {
    throw new Error('A resposta não corresponde ao pedido solicitado. Consulte o atendimento.');
  }
  if (data.error || data.success === false || data.ok === false) {
    throw new Error('Não foi possível recuperar a situação deste pedido. Consulte o atendimento.');
  }
  const paymentStatus = typeof data.payment_status === 'string' ? data.payment_status.trim().toLowerCase() : '';
  const orderStatus = typeof data.order_status === 'string' ? data.order_status.trim().toLowerCase() : '';
  const paidStatus = ['paid', 'approved', 'pago', 'completed'].includes(paymentStatus);
  const failedStatus = ['failed', 'rejected', 'recusado', 'cancelled', 'canceled', 'cancelado', 'refunded', 'charged_back'].includes(paymentStatus);
  const cancelled = data.cancelled === true || ['cancelled', 'canceled', 'cancelado'].includes(orderStatus);
  const paid = data.paid === true || paidStatus;
  if (paid && (cancelled || failedStatus)) {
    throw new Error('A situação retornada está inconsistente. Consulte o atendimento antes de realizar outro pagamento.');
  }
  if (paid) return {kind: 'paid', orderId, paymentStatus};
  if (cancelled) return {kind: 'cancelled', orderId, paymentStatus};

  const pixData = object(data.pix);
  if (!Object.keys(pixData).length) {
    return {kind: 'unavailable', orderId, paymentStatus, reason: data.pix_expired === true ? 'expired' : 'missing_pix'};
  }
  if (failedStatus || !paymentIdentifier(pixData.payment_id ?? pixData.id)) {
    return {kind: 'unavailable', orderId, paymentStatus, reason: 'invalid_pix'};
  }
  try {
    const parsed = parsePixResult(pixData);
    if (parsed.paid) return {kind: 'paid', orderId, paymentStatus: 'approved'};
    if ('terminal' in parsed) return {kind: 'unavailable', orderId, paymentStatus, reason: 'invalid_pix'};
    if ('expired' in parsed) return {kind: 'unavailable', orderId, paymentStatus, reason: 'expired'};
    const expiry = pixData.expiration_date ?? pixData.date_of_expiration;
    const expiresAt = typeof expiry === 'string' && Number.isFinite(Date.parse(expiry)) ? expiry : null;
    return {kind: 'pending', orderId, paymentStatus, pix: parsed.pix, expiresAt};
  } catch {
    return {kind: 'unavailable', orderId, paymentStatus, reason: 'invalid_pix'};
  }
}
