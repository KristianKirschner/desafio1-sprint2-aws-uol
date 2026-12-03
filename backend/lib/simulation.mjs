// Lógica pura (sem AWS SDK) para facilitar testes unitários.

export const PAYMENT_TYPES = ["avista", "financiamento", "boleto"];
export const INSTALLMENT_OPTIONS = [12, 24, 36, 48];

const PHONE_RE = /^\(?\d{2}\)?\s?9?\d{4}-?\d{4}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Valida o corpo recebido do front-end e devolve { value } ou { errors }.
 * O preço do veículo NUNCA vem do cliente: é buscado no catálogo.
 */
export function validateRequest(body, catalog) {
  const errors = [];
  const b = body && typeof body === "object" ? body : {};

  const name = String(b.name ?? "").trim();
  const phone = String(b.phone ?? "").trim();
  const email = String(b.email ?? "").trim();
  const payment = String(b.payment ?? "");
  const vehicleId = Number(b.vehicleId);

  if (name.length < 3 || name.length > 120) errors.push("name");
  if (!PHONE_RE.test(phone)) errors.push("phone");
  if (!EMAIL_RE.test(email) || email.length > 160) errors.push("email");
  if (!PAYMENT_TYPES.includes(payment)) errors.push("payment");

  const vehicle = catalog.find((p) => p.id === vehicleId);
  if (!vehicle) errors.push("vehicleId");

  let downPayment = 0;
  let installments = 0;
  if (payment === "financiamento") {
    downPayment = Number(b.downPayment ?? 0);
    installments = Number(b.installments);
    if (!Number.isFinite(downPayment) || downPayment < 0) errors.push("downPayment");
    if (vehicle && downPayment > vehicle.preco) errors.push("downPayment");
    if (!INSTALLMENT_OPTIONS.includes(installments)) errors.push("installments");
  }

  if (errors.length) return { errors: [...new Set(errors)] };
  return { value: { name, phone, email, payment, vehicle, downPayment, installments } };
}

export function vehicleLabel(v) {
  return `${v.marca} ${v.modelo} ${v.versao} ${v.anoFabricacao}/${v.anoModelo}`;
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Tabela Price: PMT = PV * i / (1 - (1+i)^-n) */
export function calculateProposal({ price, payment, downPayment = 0, installments = 0 }, monthlyRate) {
  if (payment !== "financiamento") {
    return { tipo: payment, totalPago: round2(price) };
  }
  const financed = Math.max(0, price - downPayment);
  const i = monthlyRate;
  const pmt = i === 0 ? financed / installments : (financed * i) / (1 - Math.pow(1 + i, -installments));
  return {
    tipo: payment,
    valorFinanciado: round2(financed),
    entrada: round2(downPayment),
    parcelas: installments,
    taxaMensal: i,
    valorParcela: round2(pmt),
    totalPago: round2(downPayment + pmt * installments),
  };
}

export const json = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});
