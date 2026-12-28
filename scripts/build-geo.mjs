// Gera as páginas estáticas de produto (JSON-LD), sitemap.xml e llms.txt a partir de data/products.json.
// __SITE_URL__ é trocado pela URL do CloudFront no deploy (infra/lib/store-stack.ts).
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const U = "__SITE_URL__";
const products = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8"));

// Só entra no site o enriquecimento que uma pessoa revisou ("revisado": true em data/enrichment.json)
const enrFile = new URL("data/enrichment.json", root);
const enriquecimento = existsSync(enrFile) ? JSON.parse(readFileSync(enrFile, "utf8")) : {};
const enr = (p) => (enriquecimento[p.id]?.revisado ? enriquecimento[p.id] : null);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const brl = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
const km = (n) => `${n.toLocaleString("pt-BR")} km`;
const nome = (p) => `${p.marca} ${p.modelo} ${p.versao} ${p.anoFabricacao}/${p.anoModelo}`;
const resumo = (p) =>
  `${nome(p)}, cor ${p.cor}, câmbio ${p.cambio}, combustível ${p.combustivel}, ${km(p.quilometragem)} rodados.`;

function jsonLd(p) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: nome(p),
    sku: String(p.id),
    brand: { "@type": "Brand", name: p.marca },
    image: p.imagens.map((i) => `${U}/${i}`),
    description: `${resumo(p)} Destaques informados: ${p.destaques.join("; ")}.`,
    additionalProperty: [
      { "@type": "PropertyValue", name: "Ano de fabricação", value: String(p.anoFabricacao) },
      { "@type": "PropertyValue", name: "Ano do modelo", value: String(p.anoModelo) },
      { "@type": "PropertyValue", name: "Quilometragem", value: String(p.quilometragem), unitText: "km" },
      { "@type": "PropertyValue", name: "Combustível", value: p.combustivel },
      { "@type": "PropertyValue", name: "Câmbio", value: p.cambio },
      { "@type": "PropertyValue", name: "Cor", value: p.cor },
    ],
    ...(enr(p) ? { keywords: enr(p).palavrasChave.join(", ") } : {}),
    offers: {
      "@type": "Offer",
      url: `${U}/produto-${p.id}.html`,
      price: p.preco.toFixed(2),
      priceCurrency: "BRL",
      availability: "https://schema.org/InStock",
      itemCondition: p.quilometragem > 0 ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
    },
  };
}

function faqJsonLd(p) {
  const e = enr(p);
  if (!e) return "";
  const ld = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: e.perguntasFrequentes.map((f) => ({ "@type": "Question", name: f.pergunta, acceptedAnswer: { "@type": "Answer", text: f.resposta } })),
  };
  return `\n  <script type="application/ld+json">\n${JSON.stringify(ld, null, 2)}\n  </script>`;
}

function faqHtml(p) {
  const e = enr(p);
  if (!e) return "";
  return `
            <h2>Resumo</h2>
            <p>${esc(e.resumo)}</p>
            <h2>Perguntas frequentes</h2>
${e.perguntasFrequentes.map((f) => `            <details>
              <summary>${esc(f.pergunta)}</summary>
              <p>${esc(f.resposta)}</p>
            </details>`).join("\n")}`;
}

function page(p) {
  const alt = (n) => esc(`${p.marca} ${p.modelo} - foto ${n + 1}`);
  const imgs = `          <img id="foto-principal" src="${esc(p.imagens[0])}" alt="${alt(0)}" width="800" height="600" fetchpriority="high">`;
  const thumbs = p.imagens
    .map((i, n) => `          <a class="gallery-thumb${n === 0 ? " is-active" : ""}" href="${esc(i)}"><img src="${esc(i)}" alt="${alt(n)}" width="200" height="150"></a>`)
    .join("\n");
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(nome(p))} | Kriss Veículos</title>
  <meta name="description" content="${esc(`${resumo(p)} ${brl(p.preco)}.`)}">
  <link rel="canonical" href="${U}/produto-${p.id}.html">
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="Kriss Veículos">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:title" content="${esc(nome(p))}">
  <meta property="og:description" content="${esc(`${brl(p.preco)} · ${km(p.quilometragem)} · ${p.cambio} · ${p.combustivel} · ${p.cor}`)}">
  <meta property="og:url" content="${U}/produto-${p.id}.html">
  <meta property="og:image" content="${U}/${p.imagens[0]}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/png" href="assets/favicon.png">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;600;700&family=Barlow+Condensed:wght@700;800&display=swap">
  <link rel="stylesheet" href="css/style.css">
  <script src="js/chat.js" defer></script>
  <script src="js/gallery.js" defer></script>
  <script type="application/ld+json">
${JSON.stringify(jsonLd(p), null, 2)}
  </script>${faqJsonLd(p)}
</head>
<body>
  <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="index.html">KRISS VEÍCULOS</a>
      <nav class="main-nav" aria-label="Navegação principal">
        <a href="index.html">Início</a>
        <a href="index.html#catalogo">Estoque</a>
      </nav>
    </div>
  </header>

  <main id="conteudo" class="detail-main">
    <div class="container">
      <a class="back-link" href="index.html#catalogo">← Voltar para o estoque</a>
      <div class="product-detail">
        <div class="product-gallery">
          <div class="gallery-main">
${imgs}
          </div>
          <div class="gallery-thumbnails">
${thumbs}
          </div>
        </div>
        <section class="detail-info">
          <h1>${esc(`${p.marca} ${p.modelo}`)}</h1>
          <p class="detail-version">${esc(p.versao)}</p>
          <p class="detail-year">${p.anoFabricacao}/${p.anoModelo}</p>
          <strong class="detail-price">${brl(p.preco).replace(/,00$/, "")}</strong>
          <a class="button button-primary button-wide" href="checkout.html?id=${p.id}">Simular compra</a>
          <dl class="spec-list">
            <div><dt>Quilometragem</dt><dd>${km(p.quilometragem)}</dd></div>
            <div><dt>Câmbio</dt><dd>${esc(p.cambio)}</dd></div>
            <div><dt>Combustível</dt><dd>${esc(p.combustivel)}</dd></div>
            <div><dt>Cor</dt><dd>${esc(p.cor)}</dd></div>
          </dl>
        </section>
        <section class="vehicle-description">
          <div class="vehicle-description-text">
            <h2>Sobre o veículo</h2>
            <p>${esc(p.descricao)}</p>
            <h2>Destaques</h2>
            <ul>
${p.destaques.map((d) => `              <li>${esc(d)}</li>`).join("\n")}
            </ul>${faqHtml(p)}
          </div>
        </section>
      </div>
    </div>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <p>© 2026 Kriss Veículos</p>
      <a href="como-fiz/">Como este projeto foi feito</a>
    </div>
  </footer>
</body>
</html>
`;
}

for (const p of products) writeFileSync(new URL(`site/produto-${p.id}.html`, root), page(p));

writeFileSync(
  new URL("site/sitemap.xml", root),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${U}/</loc></url>
${products.map((p) => `  <url><loc>${U}/produto-${p.id}.html</loc></url>`).join("\n")}
</urlset>
`
);

writeFileSync(
  new URL("site/llms.txt", root),
  `# Kriss Veículos

> Loja online de carros usados. Cada veículo tem página própria com ficha técnica e preço; a compra é feita por simulação, um carro por vez.

## Estoque

${products.map((p) => `- [${nome(p)}](${U}/produto-${p.id}.html): ${brl(p.preco)}, ${km(p.quilometragem)}, câmbio ${p.cambio}, ${p.combustivel}, cor ${p.cor}`).join("\n")}

## Para agentes

- Manifesto de descoberta: ${U}/.well-known/ucp
- Catálogo completo em JSON: GET /vehicles na API indicada no manifesto
- Sitemap: ${U}/sitemap.xml
`
);
console.log(`GEO: ${products.length} páginas, sitemap.xml e llms.txt gerados`);
