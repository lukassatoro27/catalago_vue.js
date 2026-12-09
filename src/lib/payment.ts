import {db} from './supabase';

export type CardPaymentFormData = {
  token: string;
  payment_method_id: string;
  issuer_id?: string | number;
  installments: number;
  payer: {email?: string; first_name?: string; last_name?: string; identification?: {type?: string; number?: string}};
  transaction_amount?: number;
};
export type CardPaymentController = {unmount: () => void | Promise<void>};
type CardPaymentSettings = {
  initialization: {amount: number; payer: {email: string}};
  customization?: {paymentMethods: {types: {excluded: string[]}; minInstallments: number; maxInstallments?: number}};
  callbacks: {onReady: () => void; onError: (error: unknown) => void; onSubmit: (data: CardPaymentFormData) => Promise<void>};
};
export type MercadoPagoInstance = {
  bricks: () => {create: (name: 'cardPayment', containerId: string, settings: CardPaymentSettings) => Promise<CardPaymentController>};
};
type MercadoPagoConstructor = new (key: string, options: {locale: string}) => MercadoPagoInstance;
type SafeErrorContext = Readonly<{functionName: string; status?: number; code?: string; field?: string; paymentCreated?: false}>;
type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

// Keep a short public reason, never a raw response, stack, credential or card payload.
export function getPaymentErrorMessage(error: unknown, fallback = 'Não foi possível concluir a operação. Tente novamente.'): string {
  const value = typeof error === 'string' ? error : object(error).message;
  if (typeof value !== 'string' || !value.trim()) return fallback;
  if (/<\/?(?:html|script|body|pre)\b|traceback|\n\s*at\s|"stack"\s*:/i.test(value)) return fallback;
  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [oculto]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[oculto]')
    .replace(/\b(?:sb_secret_|sbp_|APP_USR-|TEST-)[A-Za-z0-9_-]{8,}/gi, '[oculto]')
    .replace(/\b(access_token|refresh_token|service_role|api_key|password|secret|token|card_number|security_code|cvv)["']?\s*[=:]\s*["']?[^\s,"';}]+/gi, '$1=[oculto]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 400);
}
function errorCode(value: unknown): string | undefined {
  return typeof value === 'string' && /^(?:[A-Z][A-Z0-9_]{1,63}|cc_[a-z_]{2,64})$/.test(value) ? value : undefined;
}
export class PaymentInvocationError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly paymentCreated?: false;
  readonly context: SafeErrorContext;
  constructor(message: string, context: SafeErrorContext) {
    super(message);
    this.name = 'PaymentInvocationError';
    this.code = context.code;
    this.status = context.status;
    this.paymentCreated = context.paymentCreated;
    this.context = Object.freeze({...context});
  }
}
function publicError(name: string, payload: unknown, status?: number, sdkError?: unknown): PaymentInvocationError {
  const data = object(payload), nested = object(data.error);
  const code = errorCode(data.code) || errorCode(nested.code) || errorCode(data.error);
  const fieldValue = data.field ?? nested.field;
  const field = typeof fieldValue === 'string' && /^[a-z][a-z0-9_.]{0,63}$/i.test(fieldValue) ? fieldValue : undefined;
  const fallback = status === 401 || status === 403
    ? 'Não foi possível autorizar esta operação. Atualize a página e tente novamente.'
    : status === 404 ? 'Este serviço está indisponível no momento. Entre em contato com o atendimento.'
      : 'Não foi possível concluir a operação. Tente novamente.';
  let candidate: unknown = data.message ?? nested.message ?? (typeof data.error === 'string' && !errorCode(data.error) ? data.error : undefined);
  if (candidate === undefined && !status) {
    const sdk = object(sdkError);
    candidate = sdk.name === 'FunctionsFetchError' || sdk.name === 'FunctionsRelayError'
      ? 'Não foi possível conectar ao serviço. Verifique sua conexão e tente novamente.' : sdk.message;
  }
  return new PaymentInvocationError(getPaymentErrorMessage(candidate, fallback), {
    functionName: /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(name) ? name : 'payment',
    ...(status ? {status} : {}), ...(code ? {code} : {}), ...(field ? {field} : {}),
    ...(data.payment_created === false ? {paymentCreated: false as const} : {}),
  });
}

// Perform the invocation once. Payments must not be retried automatically.
export async function invokePayment<T = Record<string, unknown>>(name: string, body: Record<string, unknown>): Promise<T> {
  const {data, error} = await db().functions.invoke(name, {body});
  if (error) {
    const context = object(error).context;
    let payload: unknown, status: number | undefined;
    // FunctionsHttpError.context is a Response. Preserve its original body.
    if (context && typeof object(context).json === 'function') {
      const response = context as Response;
      status = Number.isInteger(response.status) && response.status >= 400 ? response.status : undefined;
      try {payload = await (typeof response.clone === 'function' ? response.clone() : response).json();}
      catch { /* HTML/empty HTTP failures never become customer-facing text. */ }
    }
    throw publicError(name, payload, status, error);
  }
  const response = object(data);
  if (response.error || response.ok === false || response.success === false) throw publicError(name, data);
  return data as T;
}

let mpPromise: Promise<MercadoPagoInstance> | null = null;
let sdkScriptPromise: Promise<void> | null = null;
function loadSdkScript(): Promise<void> {
  const w = window as typeof window & {MercadoPago?: MercadoPagoConstructor};
  if (w.MercadoPago) return Promise.resolve();
  if (sdkScriptPromise) return sdkScriptPromise;
  sdkScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      if (error) {script.remove(); reject(error);} else resolve();
    };
    const timer = setTimeout(() => finish(Error('O formulário de cartão demorou para carregar. Tente novamente.')), 15000);
    script.src = 'https://sdk.mercadopago.com/js/v2';
    script.async = true;
    script.onload = () => finish(w.MercadoPago ? undefined : Error('Não foi possível carregar o formulário de cartão.'));
    script.onerror = () => finish(Error('Não foi possível carregar o formulário de cartão. Verifique sua conexão.'));
    document.head.appendChild(script);
  }).catch(error => {sdkScriptPromise = null; throw error;});
  return sdkScriptPromise;
}
export async function mercadoPagoSdk(): Promise<MercadoPagoInstance> {
  if (mpPromise) return mpPromise;
  mpPromise = (async () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') throw Error('O formulário de cartão precisa ser aberto no navegador.');
    const {publicKey} = await invokePayment<{publicKey: string}>('get-mp-public-key', {});
    if (typeof publicKey !== 'string' || !publicKey.trim()) throw Error('O pagamento por cartão está indisponível no momento.');
    await loadSdkScript();
    const Constructor = (window as typeof window & {MercadoPago?: MercadoPagoConstructor}).MercadoPago;
    if (!Constructor) throw Error('Não foi possível carregar o formulário de cartão.');
    return new Constructor(publicKey.trim(), {locale: 'pt-BR'});
  })().catch(error => {mpPromise = null; throw error;});
  return mpPromise;
}
