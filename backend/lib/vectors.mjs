/** Produto interno; os embeddings já vêm normalizados (Titan com normalize: true), então equivale ao cosseno. */
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Ordena os itens ({ id: vetor }) por similaridade com a consulta e devolve os k melhores. */
export function topK(query, items, k = 5) {
  return Object.entries(items)
    .map(([id, vec]) => ({ id, score: dot(query, vec) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Palavras genéricas que não distinguem um veículo de outro
const STOP = new Set(["carro", "carros", "veiculo", "veiculos", "modelo", "com", "para", "por", "que", "uma", "uns", "mais", "mil", "reais", "ate", "tem", "quero", "procuro", "algum", "algo", "das", "dos", "nos", "nas", "cambio", "cor", "ano", "combustivel"]);
const termos = (q) => (norm(q).match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 2 && !STOP.has(t));
const casa = (texto, t) => texto.includes(t.length > 4 ? t.slice(0, -1) : t); // "branca" casa com "branco"

/** Fração dos termos úteis da consulta presentes nos atributos do veículo (reserva sem IA e reforço da busca híbrida). */
export function lexicalScores(query, vehicles, { descricao = true } = {}) {
  const textos = vehicles.map((v) => ({ id: String(v.id), texto: norm([v.marca, v.modelo, v.versao, v.cor, v.cambio, v.combustivel, v.anoModelo, v.anoFabricacao, descricao ? v.descricao : ""].join(" ")) }));
  // Na busca híbrida só contam termos que existem em algum veículo (cor, marca, câmbio, ano...);
  // palavras descritivas como "família" ou "barato" não diluem a pontuação.
  const ts = termos(query).filter((t) => descricao || textos.some((x) => casa(x.texto, t)));
  if (!ts.length) return [];
  return textos
    .map(({ id, texto }) => ({ id, score: ts.filter((t) => casa(texto, t)).length / ts.length }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

export const PESO_LEXICAL = 0.35;

/** Extrai uma faixa de preço da consulta: "até 50 mil", "abaixo de R$ 60.000", "acima de 70 mil". */
export function faixaDePreco(query) {
  const q = norm(query);
  const valor = (m) => Number(m[2].replace(/\./g, "").replace(",", ".")) * (m[3] ? 1000 : 1);
  const max = q.match(/(ate|abaixo de|menos de|no maximo)\s*(?:r\$\s*)?(\d[\d.,]*)\s*(mil)?/);
  const min = q.match(/(acima de|mais de|a partir de|no minimo)\s*(?:r\$\s*)?(\d[\d.,]*)\s*(mil)?/);
  const faixa = {};
  if (max && valor(max) >= 1000) faixa.max = valor(max);
  if (min && valor(min) >= 1000) faixa.min = valor(min);
  return faixa;
}

/** Busca híbrida: similaridade semântica + bônus por atributos citados na consulta (cor, marca, câmbio...). */
export function hibrido(queryVec, queryText, items, vehicles, k = 5) {
  const lex = new Map(lexicalScores(queryText, vehicles, { descricao: false }).map((r) => [r.id, r.score]));
  const lexMax = Math.max(0, ...lex.values()); // 0 = a consulta não cita nenhum atributo da ficha
  const ou = /\bou\b/.test(norm(queryText)); // "2023 ou 2024": basta casar com um dos termos
  const faixa = faixaDePreco(queryText);
  const preco = new Map(vehicles.map((v) => [String(v.id), v.preco]));
  const fora = (id) => preco.get(id) !== undefined && ((faixa.max && preco.get(id) > faixa.max) || (faixa.min && preco.get(id) < faixa.min));
  const todos = Object.entries(items)
    .map(([id, vec]) => {
      const semantico = dot(queryVec, vec);
      const lexical = lex.get(id) ?? 0;
      return { id, score: semantico + PESO_LEXICAL * lexical, semantico, lexical, lexMax, ou, fora: Boolean(fora(id)), faixa: Boolean(faixa.max || faixa.min) };
    })
    .sort((a, b) => b.score - a.score);
  // Faixa de preço pedida: tira quem está fora ANTES de cortar no top-k (senão um veículo válido pode ficar de fora)
  return (faixa.max || faixa.min ? todos.filter((r) => !r.fora) : todos).slice(0, k);
}

/**
 * Define quais resultados exibir:
 * - fora da faixa de preço pedida: nunca;
 * - consulta cita atributos da ficha (cor, marca, câmbio...): só quem tem TODOS eles
 *   (com "ou", quem tem qualquer um);
 * - senão: limite de score semântico (ou, se só houve preço, todos dentro da faixa).
 */
export const relevante = (r, minScore) => {
  if (r.fora) return false;
  if (r.lexMax > 0) return r.ou ? r.lexical > 0 : r.lexical >= 1;
  return r.faixa ? true : r.score >= minScore;
};

/** A consulta cita atributos, mas nenhum veículo tem todos (ex.: "prata automático" num estoque sem esse carro). */
export const semCorrespondencia = (results) => results.length > 0 && results[0].lexMax > 0 && results[0].lexMax < 1 && !results[0].ou;

/** Para cada atributo citado que existe no estoque, quantos veículos o têm: base das sugestões. */
export function sugestoes(query, vehicles) {
  const textos = vehicles.map((v) => norm([v.marca, v.modelo, v.versao, v.cor, v.cambio, v.combustivel, v.anoModelo, v.anoFabricacao].join(" ")));
  const originais = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const vistos = new Set();
  return termos(query)
    .map((t) => ({ termo: originais.find((o) => norm(o) === t) ?? t, qtd: textos.filter((x) => casa(x, t)).length, chave: t }))
    .filter((x) => x.qtd > 0 && !vistos.has(x.chave) && vistos.add(x.chave))
    .map(({ termo, qtd }) => ({ termo, qtd }));
}
