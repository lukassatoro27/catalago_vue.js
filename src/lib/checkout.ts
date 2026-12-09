export type PaymentStage = 'idle' | 'pending' | 'processing' | 'approved' | 'rejected' | 'cancelled';

function record(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

export function paymentData(value: unknown): Record<string, any> {
  const outer = record(value);
  return outer.data && typeof outer.data === 'object' ? record(outer.data) : outer;
}

export function paymentStage(value: unknown): PaymentStage {
  const data = paymentData(value);
  const status = String(data.payment_status || data.status || data.mapped_status || '').toLowerCase();
  if (['approved', 'paid', 'pago'].includes(status)) return 'approved';
  if (['authorized', 'aprovado', 'in_process', 'in_mediation', 'em_analise'].includes(status)) return 'processing';
  if (['pending', 'pendente'].includes(status)) return 'pending';
  if (['rejected', 'recusado'].includes(status)) return 'rejected';
  if (['cancelled', 'canceled', 'cancelado', 'expired'].includes(status)) return 'cancelled';
  // Generating a code, receiving an ID or a generic success flag is not proof of payment.
  return 'idle';
}

export type PixResult = {
  payment_id: string;
  qr_code: string;
  pix_code: string;
  resume_token: string;
};

export function parsePixResult(value: unknown): { paid: true; resume_token: string } | { paid: false; terminal: 'rejected' | 'cancelled'; resume_token: string } | { paid: false; expired: true; resume_token: string } | { paid: false; pix: PixResult } {
  const data = paymentData(value);
  const resumeToken = typeof data.resume_token === 'string' ? data.resume_token : '';
  if (paymentStage(value) === 'approved') return { paid: true, resume_token: resumeToken };
  const stage = paymentStage(value);
  const expiry = data.expiration_date || data.date_of_expiration;
  if (stage === 'cancelled' || stage === 'rejected') return { paid: false, terminal: stage, resume_token: resumeToken };
  if (typeof expiry === 'string' && Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) <= Date.now()) {
    // Hide an outdated code, but only the backend can confirm cancellation.
    return { paid: false, expired: true, resume_token: resumeToken };
  }

  const transaction = record(record(data.point_of_interaction).transaction_data);
  const copy = data.pix_code || data.qr_code_text || data.copy_paste || transaction.qr_code ||
    (data.qr_code_base64 ? data.qr_code : '');
  // The local Edge snapshot calls the image qr_code and the text pix_code.
  // The Mercado Pago API calls them qr_code_base64 and qr_code respectively.
  const image = data.qr_code_base64 || transaction.qr_code_base64 ||
    (data.pix_code ? data.qr_code : '');
  if (typeof copy !== 'string' || !copy.trim().startsWith('000201')) {
    throw new Error('O pagamento não retornou o QR Code completo. Consulte a situação do pedido antes de tentar novamente.');
  }
  const cleanImage = typeof image === 'string' ? image.trim() : '';
  const rawBase64 = cleanImage.replace(/^data:image\/(?:png|jpeg);base64,/, '').replace(/\s/g, '');
  const usableImage = rawBase64 && /^[A-Za-z0-9+/]+={0,2}$/.test(rawBase64) && !cleanImage.startsWith('000201');
  return { paid: false, pix: {
    payment_id: String(data.payment_id || data.id || ''),
    qr_code: usableImage ? `data:image/png;base64,${rawBase64}` : '',
    pix_code: copy.trim(),
    resume_token: resumeToken,
  } };
}

export function createdOrderData(value: unknown): Record<string, any> {
  const data = Array.isArray(value) && value.length === 1 ? record(value[0]) : record(value);
  if (typeof data.id !== 'string' || !data.id.trim()) {
    throw new Error('A confirmação do pedido não trouxe um identificador válido. Consulte o atendimento antes de reenviar.');
  }
  return data;
}

export function verifyOrderTotal(
  value: unknown,
  expectedTotal: number,
  expectedCoupon: string | null,
  expectedDiscount: number,
): number {
  const data = record(value);
  const official = typeof data.total_amount === 'number' || typeof data.total_amount === 'string'
    ? Number(data.total_amount) : NaN;
  const metadata = record(data.metadata);
  const code = String(metadata.coupon_code || '').trim().toUpperCase();
  const discount = Number(metadata.discount_amount ?? 0);
  const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);
  if (!Number.isFinite(official) || official <= 0 || !Number.isFinite(discount) ||
      !Number.isFinite(expectedTotal) || !Number.isFinite(expectedDiscount) ||
      cents(official) !== cents(expectedTotal) || cents(discount) !== cents(expectedDiscount) ||
      code !== (expectedCoupon || '').trim().toUpperCase()) {
    throw new Error('O valor ou o cupom confirmado pelo servidor difere da revisão do pedido. O pagamento permanece bloqueado para conferência.');
  }
  return official;
}
