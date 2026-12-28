const productGrid = document.querySelector("#productGrid");
const resultCount = document.querySelector("#resultCount");
const statusMessage = document.querySelector("#statusMessage");
const searchInput = document.querySelector("#searchInput");
const priceFilter = document.querySelector("#priceFilter");
const yearFilter = document.querySelector("#yearFilter");
const transmissionFilter = document.querySelector("#transmissionFilter");
const clearFiltersButton = document.querySelector("#clearFilters");
const sortSelect = document.querySelector("#sortSelect");

const state = {
  products: [],
  query: "",
  price: "todos",
  year: "todos",
  transmission: "todos",
  sort: "recentes",
  searching: false,
  semantic: null // { query, mode, scores: Map(id -> score) } da última busca semântica
};

const moneyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0
});

const numberFormatter = new Intl.NumberFormat("pt-BR");

function semanticActive() {
  return state.semantic && state.semantic.query === state.query.trim() && state.semantic.mode === "semantic";
}

function normalizeText(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function matchesSearch(product) {
  const query = normalizeText(state.query);
  if (!query) return true;
  if (semanticActive() && state.semantic.scores.has(product.id)) return true;

  const searchableText = [
    product.marca,
    product.modelo,
    product.versao,
    product.anoFabricacao,
    product.anoModelo,
    product.combustivel,
    product.cambio
  ].join(" ");

  return normalizeText(searchableText).includes(query);
}

function matchesPrice(product) {
  switch (state.price) {
    case "ate-45000":
      return product.preco <= 45000;
    case "45000-60000":
      return product.preco > 45000 && product.preco <= 60000;
    case "60000-75000":
      return product.preco > 60000 && product.preco <= 75000;
    case "acima-75000":
      return product.preco > 75000;
    default:
      return true;
  }
}

function matchesYear(product) {
  const year = product.anoModelo;

  switch (state.year) {
    case "ate-2015":
      return year <= 2015;
    case "2016-2019":
      return year >= 2016 && year <= 2019;
    case "2020-2022":
      return year >= 2020 && year <= 2022;
    case "2023-mais":
      return year >= 2023;
    default:
      return true;
  }
}

function matchesTransmission(product) {
  if (state.transmission === "todos") return true;
  return normalizeText(product.cambio) === state.transmission;
}


function getPrimaryImage(product) {
  return product.imagens?.[0] || "assets/images/sem-foto.svg";
}

function setImageFallback(image) {
  image.addEventListener("error", () => {
    if (image.dataset.fallbackApplied) return;
    image.dataset.fallbackApplied = "true";
    image.src = "assets/images/sem-foto.svg";
  });
}

function createProductCard(product, index) {
  const card = document.createElement("a");
  card.className = "product-card";
  card.href = `produto-${product.id}.html`;
  card.setAttribute("aria-label", `Ver ${product.marca} ${product.modelo} ${product.versao}`);

  const imageLoading = index === 0 ? "eager" : "lazy";
  const fetchPriority = index === 0 ? "high" : "auto";

  card.innerHTML = `
    <div class="product-image-wrap">
      <img
        src="${getPrimaryImage(product)}"
        alt="${product.marca} ${product.modelo}"
        width="800"
        height="600"
        loading="${imageLoading}"
        fetchpriority="${fetchPriority}"
        decoding="async"
      >
    </div>
    <div class="product-card-body">
      <h2>${product.marca} ${product.modelo}</h2>
      <p class="product-version">${product.versao}</p>
      <ul class="product-tags">
        <li>${product.anoFabricacao}/${product.anoModelo}</li>
        <li>${numberFormatter.format(product.quilometragem)} km</li>
        <li>${product.cambio}</li>
        <li>${product.combustivel}</li>
      </ul>
      <strong class="product-price">${moneyFormatter.format(product.preco)}</strong>
    </div>
  `;

  setImageFallback(card.querySelector("img"));
  return card;
}

function getFilteredProducts() {
  return state.products.filter(
    (product) =>
      matchesSearch(product) &&
      matchesPrice(product) &&
      matchesYear(product) &&
      matchesTransmission(product)
  );
}

function sortProducts(products) {
  const sortedProducts = [...products];

  // Com busca semântica ativa e a ordenação padrão, mostra os mais relevantes primeiro
  if (semanticActive() && state.sort === "recentes") {
    const score = (p) => state.semantic.scores.get(p.id) ?? -1;
    return sortedProducts.sort((a, b) => score(b) - score(a));
  }

  switch (state.sort) {
    case "menor-preco":
      return sortedProducts.sort((a, b) => a.preco - b.preco);
    case "maior-preco":
      return sortedProducts.sort((a, b) => b.preco - a.preco);
    case "menor-km":
      return sortedProducts.sort((a, b) => a.quilometragem - b.quilometragem);
    case "maior-km":
      return sortedProducts.sort((a, b) => b.quilometragem - a.quilometragem);
    default:
      return sortedProducts.sort(
        (a, b) =>
          b.anoModelo - a.anoModelo ||
          b.anoFabricacao - a.anoFabricacao ||
          a.quilometragem - b.quilometragem
      );
  }
}

/** Nenhum veículo tem todos os atributos pedidos: explica e oferece buscar por cada atributo. */
function showSuggestions(suggestions) {
  statusMessage.replaceChildren(document.createTextNode("Nenhum veículo atende a todos os critérios da busca. Veja por: "));
  suggestions.forEach((s, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-button";
    button.textContent = `${s.termo} (${s.qtd} ${s.qtd === 1 ? "veículo" : "veículos"})`;
    button.addEventListener("click", () => {
      searchInput.value = s.termo;
      searchInput.dispatchEvent(new Event("input"));
      searchInput.focus();
    });
    statusMessage.appendChild(button);
    if (i < suggestions.length - 1) statusMessage.appendChild(document.createTextNode(" · "));
  });
}

function renderProducts() {
  const filteredProducts = sortProducts(getFilteredProducts());

  productGrid.replaceChildren();
  resultCount.textContent = `${filteredProducts.length} ${filteredProducts.length === 1 ? "veículo encontrado" : "veículos encontrados"}`;

  if (!filteredProducts.length) {
    statusMessage.hidden = false;
    if (semanticActive() && state.semantic.sugestoes.length) {
      showSuggestions(state.semantic.sugestoes);
      return;
    }
    statusMessage.textContent = state.searching
      ? "Buscando por significado..."
      : "Nenhum veículo encontrado com os filtros selecionados.";
    return;
  }

  statusMessage.hidden = true;
  filteredProducts.forEach((product, index) => {
    productGrid.appendChild(createProductCard(product, index));
  });
}

let searchTimer;
searchInput.addEventListener("input", (event) => {
  state.query = event.target.value;
  renderProducts(); // resposta imediata pela busca por texto

  clearTimeout(searchTimer);
  const query = state.query.trim();
  state.searching = query.length >= 3;
  if (!state.searching) return;
  searchTimer = setTimeout(async () => {
    const data = await window.searchCatalog(query);
    if (state.query.trim() !== query) return; // o usuário já digitou outra coisa
    state.searching = false;
    if (!data) { renderProducts(); return; } // falhou: fica só a busca por texto
    state.semantic = {
      query,
      mode: data.mode,
      sugestoes: data.semCorrespondencia ? data.sugestoes : [],
      scores: new Map(data.results.filter((r) => r.relevante).map((r) => [r.id, r.score]))
    };
    renderProducts();
  }, 400);
});

priceFilter.addEventListener("change", (event) => {
  state.price = event.target.value;
  renderProducts();
});

yearFilter.addEventListener("change", (event) => {
  state.year = event.target.value;
  renderProducts();
});

transmissionFilter.addEventListener("change", (event) => {
  state.transmission = event.target.value;
  renderProducts();
});

sortSelect.addEventListener("change", (event) => {
  state.sort = event.target.value;
  renderProducts();
});

clearFiltersButton.addEventListener("click", () => {
  state.query = "";
  state.semantic = null;
  state.price = "todos";
  state.year = "todos";
  state.transmission = "todos";

  searchInput.value = "";
  priceFilter.value = "todos";
  yearFilter.value = "todos";
  transmissionFilter.value = "todos";
  renderProducts();
  searchInput.focus();
});

async function loadProducts() {
  try {
    state.products = await window.loadCatalog();
    renderProducts();
  } catch (error) {
    console.error("Falha ao carregar catálogo:", error);
    resultCount.textContent = "Estoque indisponível";
    statusMessage.hidden = false;
    statusMessage.textContent = "Não foi possível carregar os veículos.";
  }
}

loadProducts();

document.querySelectorAll("[data-busca]").forEach((chip) => {
  chip.addEventListener("click", () => {
    searchInput.value = chip.dataset.busca;
    searchInput.dispatchEvent(new Event("input"));
    document.querySelector("#catalogo").scrollIntoView();
  });
});
