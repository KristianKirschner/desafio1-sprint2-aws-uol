/*
 * Autenticação com Amazon Cognito (Hosted UI + Authorization Code + PKCE), sem dependências.
 * Configuração vem de /config.json, gerado pelo CDK no deploy (API, clientId e domínio do Cognito).
 * Expõe window.Auth para as demais páginas.
 */
(() => {
  const LS_TOKENS = "kriss.tokens";
  const SS_PKCE = "kriss.pkce";
  const SS_RETURN = "kriss.returnTo";

  let config = null;

  const b64url = (buf) =>
    btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const randomString = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

  async function sha256(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  }

  function parseJwt(token) {
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(payload))));
    } catch {
      return null;
    }
  }

  const readTokens = () => {
    try { return JSON.parse(localStorage.getItem(LS_TOKENS)); } catch { return null; }
  };
  const saveTokens = (t) => localStorage.setItem(LS_TOKENS, JSON.stringify(t));
  const clearTokens = () => localStorage.removeItem(LS_TOKENS);

  const redirectUri = () => new URL("callback.html", window.location.href).href;

  const ready = (async () => {
    try {
      const res = await fetch("config.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      config = await res.json();
    } catch (err) {
      console.warn("config.json indisponível — login e simulações desativados.", err);
    }
    return config;
  })();

  async function tokenRequest(params) {
    const res = await fetch(`${config.cognito.domain}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: config.cognito.clientId, ...params }),
    });
    if (!res.ok) throw new Error(`Falha no token endpoint (HTTP ${res.status})`);
    return res.json();
  }

  async function login(returnTo = window.location.href) {
    await ready;
    if (!config) return;
    const verifier = randomString(48);
    const state = randomString(16);
    sessionStorage.setItem(SS_PKCE, JSON.stringify({ verifier, state }));
    sessionStorage.setItem(SS_RETURN, returnTo);

    const url = new URL(`${config.cognito.domain}/oauth2/authorize`);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: config.cognito.clientId,
      redirect_uri: redirectUri(),
      scope: "openid email profile",
      state,
      code_challenge_method: "S256",
      code_challenge: b64url(await sha256(verifier)),
    });
    window.location.assign(url.href);
  }

  /** Chamado por callback.html: troca o "code" pelos tokens e volta para a página de origem. */
  async function handleCallback() {
    await ready;
    const params = new URLSearchParams(window.location.search);
    const saved = JSON.parse(sessionStorage.getItem(SS_PKCE) || "null");
    if (params.get("error")) throw new Error(params.get("error_description") || params.get("error"));
    if (!saved || params.get("state") !== saved.state || !params.get("code")) {
      throw new Error("Resposta de login inválida. Tente entrar novamente.");
    }
    const t = await tokenRequest({
      grant_type: "authorization_code",
      code: params.get("code"),
      redirect_uri: redirectUri(),
      code_verifier: saved.verifier,
    });
    saveTokens({ id_token: t.id_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000 });
    sessionStorage.removeItem(SS_PKCE);
    const back = sessionStorage.getItem(SS_RETURN) || "index.html";
    sessionStorage.removeItem(SS_RETURN);
    window.location.replace(back);
  }

  /** Retorna um id_token válido (renova com o refresh_token quando preciso) ou null. */
  async function getIdToken() {
    await ready;
    const t = readTokens();
    if (!config || !t) return null;
    if (Date.now() < t.expires_at - 30_000) return t.id_token;
    if (!t.refresh_token) { clearTokens(); return null; }
    try {
      const r = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token });
      saveTokens({ ...t, id_token: r.id_token, expires_at: Date.now() + r.expires_in * 1000 });
      return r.id_token;
    } catch {
      clearTokens();
      return null;
    }
  }

  async function getUser() {
    const token = await getIdToken();
    const claims = token && parseJwt(token);
    return claims ? { sub: claims.sub, email: claims.email, name: claims.name || "" } : null;
  }

  async function logout() {
    await ready;
    clearTokens();
    if (!config) return window.location.assign("index.html");
    const url = new URL(`${config.cognito.domain}/logout`);
    url.search = new URLSearchParams({
      client_id: config.cognito.clientId,
      logout_uri: new URL("./", window.location.href).href,
    });
    window.location.assign(url.href);
  }

  /** Catálogo público (GET /vehicles). */
  window.loadCatalog = async () => {
    await ready;
    if (!config) throw new Error("config.json ausente");
    const res = await fetch(`${config.apiUrl}/vehicles`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  /** Busca semântica (GET /search). Devolve null se a API falhar, para a vitrine usar a busca por texto. */
  window.searchCatalog = async (q) => {
    await ready;
    if (!config) return null;
    try {
      const res = await fetch(`${config.apiUrl}/search?q=${encodeURIComponent(q)}`);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  async function apiFetch(path, options = {}) {
    await ready;
    const token = await getIdToken();
    if (!token) throw new Error("not-authenticated");
    const res = await fetch(`${config.apiUrl}${path}`, {
      ...options,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(options.headers || {}) },
    });
    let data = null;
    try { data = await res.json(); } catch { /* corpo vazio */ }
    if (!res.ok) {
      const err = new Error(data?.message || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /** Mostra "Entrar" ou "Minhas simulações / Sair" no menu do cabeçalho. */
  async function renderNav() {
    const nav = document.querySelector(".main-nav");
    if (!nav) return;
    const cfg = await ready;
    if (!cfg) return;
    const user = await getUser();
    const add = (text, attrs, onClick) => {
      const a = document.createElement("a");
      a.textContent = text;
      a.href = attrs.href || "#";
      if (attrs.title) a.title = attrs.title;
      if (onClick) a.addEventListener("click", (e) => { e.preventDefault(); onClick(); });
      nav.appendChild(a);
    };
    if (user) {
      add("Minhas simulações", { href: "minhas-simulacoes.html" });
      add("Sair", { title: user.email }, logout);
    } else {
      add("Entrar", {}, () => login());
    }
  }

  window.Auth = { ready, login, logout, handleCallback, getIdToken, getUser, apiFetch, getConfig: () => config };
  document.addEventListener("DOMContentLoaded", renderNav);
})();
