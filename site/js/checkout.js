const summary = document.querySelector("#checkoutSummary");
const form = document.querySelector("#checkoutForm");
const successMessage = document.querySelector("#successMessage");
const backToProduct = document.querySelector("#backToProduct");
const financingFields = document.querySelector("#financingFields");
const downPaymentInput = document.querySelector("#downPayment");
const installmentsSelect = document.querySelector("#installments");
const financingPreview = document.querySelector("#financingPreview");
const authGate = document.querySelector("#authGate");
const loginButton = document.querySelector("#loginButton");
const formError = document.querySelector("#formError");
const submitButton = document.querySelector("#submitButton");
const successDetail = document.querySelector("#successDetail");
const paymentRadios = [...document.querySelectorAll('input[name="payment"]')];

let selectedProduct = null;

const moneyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2
});

const numberFormatter = new Intl.NumberFormat("pt-BR");

function getPrimaryImage(product) {
  return product.imagens?.[0] || "assets/images/sem-foto.svg";
}

function renderSummary(product) {
  backToProduct.href = `produto-${product.id}.html`;
  summary.innerHTML = `
    <img src="${getPrimaryImage(product)}" alt="${product.marca} ${product.modelo}" width="800" height="600" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='assets/images/sem-foto.svg'">
    <div class="summary-body">
      <h2>${product.marca} ${product.modelo}</h2>
      <p>${product.versao}</p>
      <p>${product.anoFabricacao}/${product.anoModelo} &nbsp;|&nbsp; ${numberFormatter.format(product.quilometragem)} km</p>
      <strong class="summary-price">${moneyFormatter.format(product.preco)}</strong>
    </div>
  `;
}

const MONTHLY_RATE = 0.0189;

function updateFinancingPreview() {
  if (!selectedProduct || financingFields.hidden) return;

  const entry = Math.min(selectedProduct.preco, Math.max(0, Number(downPaymentInput.value) || 0));
  const installments = Number(installmentsSelect.value);
  const financedAmount = Math.max(0, selectedProduct.preco - entry);
  const installmentValue =
    financedAmount === 0
      ? 0
      : (financedAmount * MONTHLY_RATE) / (1 - Math.pow(1 + MONTHLY_RATE, -installments));
  const totalPaid = entry + installmentValue * installments;

  financingPreview.innerHTML = `
    <span>Valor estimado (Tabela Price):</span>
    <strong>${installments}x de ${moneyFormatter.format(installmentValue)}</strong>
    <small>Taxa de 1,89% a.m. Total estimado: ${moneyFormatter.format(totalPaid)}.</small>
  `;
}

function updatePaymentFields() {
  const selectedPayment = paymentRadios.find((radio) => radio.checked)?.value;
  financingFields.hidden = selectedPayment !== "financiamento";
  updateFinancingPreview();
}

paymentRadios.forEach((radio) => radio.addEventListener("change", updatePaymentFields));
downPaymentInput.addEventListener("input", updateFinancingPreview);
installmentsSelect.addEventListener("change", updateFinancingPreview);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  formError.hidden = true;

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const data = new FormData(form);
  const payment = data.get("payment");
  const payload = {
    vehicleId: selectedProduct.id,
    name: data.get("name"),
    phone: data.get("phone"),
    email: data.get("email"),
    payment,
    ...(payment === "financiamento" && {
      downPayment: Number(data.get("downPayment")) || 0,
      installments: Number(data.get("installments"))
    })
  };

  submitButton.disabled = true;
  submitButton.textContent = "Enviando...";

  try {
    const result = await Auth.apiFetch("/simulations", { method: "POST", body: JSON.stringify(payload) });
    successDetail.textContent = `Protocolo ${result.id}. Estamos processando sua proposta.`;
    form.hidden = true;
    successMessage.hidden = false;
    successMessage.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (error) {
    console.error("Falha ao enviar simulação:", error);
    if (error.message === "not-authenticated" || error.status === 401) {
      showAuthState(null);
      return;
    }
    formError.textContent = "Não foi possível enviar sua simulação. Confira os dados e tente novamente.";
    formError.hidden = false;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Simular proposta";
  }
});

// Só usuários autenticados (Cognito) enviam simulações; o catálogo continua público.
function showAuthState(user) {
  if (!selectedProduct) return;
  const config = Auth.getConfig();
  if (!config) {
    authGate.hidden = false;
    authGate.querySelector("p").textContent = "Back-end indisponível no momento (configuração ausente).";
    loginButton.hidden = true;
    form.hidden = true;
    return;
  }
  authGate.hidden = Boolean(user);
  form.hidden = !user;
  if (user && !form.elements.email.value) form.elements.email.value = user.email || "";
  if (user && !form.elements.name.value) form.elements.name.value = user.name || "";
}

loginButton.addEventListener("click", () => Auth.login(window.location.href));

async function loadCheckout() {
  const id = Number(new URLSearchParams(window.location.search).get("id"));

  if (!id) {
    summary.innerHTML = '<div class="status-message">Escolha um veículo antes de continuar.</div>';
    form.hidden = true;
    return;
  }

  try {
    const products = await window.loadCatalog();
    selectedProduct = products.find((item) => item.id === id);

    if (!selectedProduct) {
      summary.innerHTML = '<div class="status-message">Veículo não encontrado.</div>';
      form.hidden = true;
      return;
    }

    downPaymentInput.max = selectedProduct.preco;
    renderSummary(selectedProduct);
    updateFinancingPreview();

    await Auth.ready;
    showAuthState(await Auth.getUser());
  } catch (error) {
    console.error("Falha ao carregar veículo para simulação:", error);
    summary.innerHTML = '<div class="status-message">Não foi possível carregar o veículo.</div>';
    form.hidden = true;
  }
}

loadCheckout();
