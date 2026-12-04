const simStatus = document.querySelector("#simStatus");
const simList = document.querySelector("#simList");

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const paymentLabel = { avista: "À vista", financiamento: "Financiamento", boleto: "Boleto" };

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function proposalText(sim) {
  const p = sim.proposal;
  if (!p) return "Calculando proposta…";
  if (p.tipo === "financiamento") {
    return `${p.parcelas}x de ${money.format(p.valorParcela)} (entrada ${money.format(p.entrada)}, juros ${(p.taxaMensal * 100)
      .toFixed(2)
      .replace(".", ",")}% a.m.) — total ${money.format(p.totalPago)}`;
  }
  return `Total: ${money.format(p.totalPago)}`;
}

function render(items) {
  simList.innerHTML = items
    .map((sim) => {
      const done = sim.status === "PROCESSED";
      return `
        <article class="sim-card">
          <div class="sim-card-head">
            <h2>${escapeHtml(sim.vehicleLabel)}</h2>
            <span class="badge ${done ? "badge-done" : "badge-pending"}">${done ? "Proposta pronta" : "Processando…"}</span>
          </div>
          <p>${paymentLabel[sim.payment] || escapeHtml(sim.payment)} • preço anunciado ${money.format(sim.price)}</p>
          <p class="sim-proposal">${proposalText(sim)}</p>
          <small>Protocolo ${escapeHtml(sim.id)} • ${new Date(sim.createdAt).toLocaleString("pt-BR")}</small>
        </article>`;
    })
    .join("");
}

async function load(attempt = 0) {
  try {
    const { items } = await Auth.apiFetch("/simulations");
    simStatus.hidden = items.length > 0;
    simStatus.textContent = "Você ainda não fez nenhuma simulação.";
    render(items);
    // Enquanto houver itens aguardando o processamento assíncrono, consulta de novo (até ~30 s).
    if (items.some((i) => i.status !== "PROCESSED") && attempt < 10) {
      setTimeout(() => load(attempt + 1), 3000);
    }
  } catch (err) {
    simStatus.hidden = false;
    simStatus.textContent = "Não foi possível carregar suas simulações. Tente novamente em instantes.";
    console.error(err);
  }
}

async function init() {
  const config = await Auth.ready;
  if (!config) {
    simStatus.textContent = "Back-end não configurado (config.json ausente).";
    return;
  }
  const user = await Auth.getUser();
  if (!user) {
    simStatus.innerHTML = 'Entre para ver suas simulações. <a href="#" id="loginLink">Entrar ou criar conta</a>';
    document.querySelector("#loginLink").addEventListener("click", (e) => {
      e.preventDefault();
      Auth.login();
    });
    return;
  }
  load();
}

init();
