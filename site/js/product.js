const detailContainer = document.querySelector("#productDetail");

const moneyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2
});

const numberFormatter = new Intl.NumberFormat("pt-BR");
const fallbackImage = "assets/images/sem-foto.svg";

function showNotFound() {
  detailContainer.innerHTML = `
    <div class="empty-state">
      <h1>Veículo não encontrado</h1>
      <p>O veículo selecionado não está disponível no estoque.</p>
      <a class="button button-primary" href="index.html#catalogo">Voltar para o estoque</a>
    </div>
  `;
}

function setImageFallback(image) {
  image.addEventListener("error", () => {
    if (image.dataset.fallbackApplied) return;
    image.dataset.fallbackApplied = "true";
    image.src = fallbackImage;
  });
}

function setupGallery(product) {
  const mainImage = document.querySelector("#galleryMainImage");
  const thumbnailButtons = [...document.querySelectorAll(".gallery-thumb")];

  setImageFallback(mainImage);
  thumbnailButtons.forEach((button) => setImageFallback(button.querySelector("img")));

  thumbnailButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const imageIndex = Number(button.dataset.index);
      const imagePath = product.imagens[imageIndex];

      mainImage.dataset.fallbackApplied = "";
      mainImage.src = imagePath;
      mainImage.alt = `${product.marca} ${product.modelo} - foto ${imageIndex + 1}`;

      thumbnailButtons.forEach((item) => {
        item.classList.remove("is-active");
        item.removeAttribute("aria-current");
      });

      button.classList.add("is-active");
      button.setAttribute("aria-current", "true");
    });
  });
}

function renderProduct(product) {
  document.title = `${product.marca} ${product.modelo} | Kriss Veículos`;

  const images = product.imagens?.length ? product.imagens : [fallbackImage];
  const thumbnails = images.map((image, index) => `
    <button
      class="gallery-thumb ${index === 0 ? "is-active" : ""}"
      type="button"
      data-index="${index}"
      aria-label="Ver foto ${index + 1} de ${product.marca} ${product.modelo}"
      ${index === 0 ? 'aria-current="true"' : ""}
    >
      <img
        src="${image}"
        alt=""
        width="200"
        height="150"
        loading="lazy"
        decoding="async"
      >
    </button>
  `).join("");

  detailContainer.innerHTML = `
    <div class="product-gallery">
      <div class="gallery-main">
        <img
          id="galleryMainImage"
          src="${images[0]}"
          alt="${product.marca} ${product.modelo} - foto 1"
          width="800"
          height="600"
          loading="eager"
          fetchpriority="high"
          decoding="async"
        >
      </div>
      <div class="gallery-thumbnails" aria-label="Fotos do veículo">
        ${thumbnails}
      </div>
    </div>

    <section class="detail-info">
      <h1>${product.marca} ${product.modelo}</h1>
      <p class="detail-version">${product.versao}</p>
      <p class="detail-year">${product.anoFabricacao}/${product.anoModelo}</p>

      <strong class="detail-price">${moneyFormatter.format(product.preco)}</strong>

      <a class="button button-primary button-wide" href="checkout.html?id=${product.id}">Simular compra</a>

      <dl class="spec-list">
        <div><dt>Quilometragem</dt><dd>${numberFormatter.format(product.quilometragem)} km</dd></div>
        <div><dt>Câmbio</dt><dd>${product.cambio}</dd></div>
        <div><dt>Combustível</dt><dd>${product.combustivel}</dd></div>
        <div><dt>Cor</dt><dd>${product.cor}</dd></div>
      </dl>
    </section>

    <section class="vehicle-description">
      <div class="vehicle-description-text">
        <h2>Sobre o veículo</h2>
        <p>${product.descricao}</p>
      </div>

      <div class="vehicle-highlights">
        <h3>Destaques</h3>
        <ul>
          ${(product.destaques || []).map((item) => `<li>${item}</li>`).join("")}
        </ul>
      </div>
    </section>
  `;

  setupGallery(product);
}

async function loadProduct() {
  const id = Number(new URLSearchParams(window.location.search).get("id"));
  if (!id) return showNotFound();

  try {
    const response = await fetch("data/products.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const products = await response.json();
    const product = products.find((item) => item.id === id);

    product ? renderProduct(product) : showNotFound();
  } catch (error) {
    console.error("Falha ao carregar veículo:", error);
    detailContainer.innerHTML = '<div class="status-message">Não foi possível carregar os detalhes do veículo.</div>';
  }
}

loadProduct();
