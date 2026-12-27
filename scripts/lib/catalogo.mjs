// Funções compartilhadas pelos scripts de enriquecimento, embeddings e avaliação.
export const nome = (p) => `${p.marca} ${p.modelo} ${p.versao} ${p.anoFabricacao}/${p.anoModelo}`;

/** Texto que representa o veículo na busca: ficha + enriquecimento revisado (se houver). */
export function textoEmbedding(p, enr) {
  const base = `${nome(p)}. Cor ${p.cor}, câmbio ${p.cambio}, combustível ${p.combustivel}, ${p.quilometragem} km, categoria ${p.categoria}, preço R$ ${p.preco}. ${p.descricao} Destaques: ${p.destaques.join("; ")}.`;
  if (!enr?.revisado) return base;
  return `${base} ${enr.resumo} Indicado para: ${enr.indicadoPara.join("; ")}. Palavras-chave: ${enr.palavrasChave.join(", ")}.`;
}

export const textoEnriquecimento = (e) =>
  [e.resumo, ...e.indicadoPara, ...e.palavrasChave, ...e.perguntasFrequentes.flatMap((f) => [f.pergunta, f.resposta])].join(" ");

// Afirmações que o modelo costuma inventar e que não estão na ficha
const PROIBIDAS = ["garantia", "consumo", "km/l", "laudo", "ipva", "único dono", "unico dono", "airbag", "ar-condicionado", "ar condicionado", "direção hidráulica", "revisões", "revisado", "zero km", "financiamento", "desconto", "abs"];
const normNumeros = (s) => s.replace(/(?<=\d)[.,](?=\d{3}\b)/g, "");
const numeros = (s) => new Set(normNumeros(s).match(/\d+/g) ?? []);

/** Confere o texto gerado contra a ficha. Devolve a lista de problemas (vazia = passou). */
export function problemas(p, enr) {
  const fonte = JSON.stringify(p).toLowerCase();
  const texto = textoEnriquecimento(enr).toLowerCase();
  const out = [];
  const permitidos = numeros(fonte);
  for (const n of numeros(texto)) if (!permitidos.has(n)) out.push(`número fora da ficha: ${n}`);
  for (const w of PROIBIDAS) {
    const re = new RegExp(`(^|[^a-zà-ú])${w.replace(/[/.-]/g, "\\$&")}([^a-zà-ú]|$)`, "i");
    if (re.test(texto) && !re.test(fonte)) out.push(`afirmação fora da ficha: "${w}"`);
  }
  return out;
}

export function formaValida(e) {
  return (
    e && typeof e.resumo === "string" &&
    Array.isArray(e.indicadoPara) && Array.isArray(e.palavrasChave) &&
    Array.isArray(e.perguntasFrequentes) && e.perguntasFrequentes.every((f) => f.pergunta && f.resposta)
  );
}
