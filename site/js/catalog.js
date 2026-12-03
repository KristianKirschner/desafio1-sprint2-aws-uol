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
  sort: "recentes"
};

const moneyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2
});

const numberFormatter = new Intl.NumberFormat("pt-BR");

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
  card.href = `produto.html?id=${product.id}`;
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
      <p class="product-meta">${product.anoFabricacao}/${product.anoModelo} &nbsp;|&nbsp; ${numberFormatter.format(product.quilometragem)} km</p>
      <p class="product-meta">${product.cambio} &nbsp;|&nbsp; ${product.combustivel}</p>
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

function renderProducts() {
  const filteredProducts = sortProducts(getFilteredProducts());

  productGrid.replaceChildren();
  resultCount.textContent = `${filteredProducts.length} ${filteredProducts.length === 1 ? "veículo encontrado" : "veículos encontrados"}`;

  if (!filteredProducts.length) {
    statusMessage.hidden = false;
    statusMessage.textContent = "Nenhum veículo encontrado com os filtros selecionados.";
    return;
  }

  statusMessage.hidden = true;
  filteredProducts.forEach((product, index) => {
    productGrid.appendChild(createProductCard(product, index));
  });
}

searchInput.addEventListener("input", (event) => {
  state.query = event.target.value;
  renderProducts();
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
    const response = await fetch("data/products.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    state.products = await response.json();
    renderProducts();
  } catch (error) {
    console.error("Falha ao carregar catálogo:", error);
    resultCount.textContent = "Estoque indisponível";
    statusMessage.hidden = false;
    statusMessage.textContent = "Não foi possível carregar os veículos.";
  }
}

loadProducts();
