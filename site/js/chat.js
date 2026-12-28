// Widget do assistente virtual (RAG). Funciona em qualquer página: lê a API de config.json.
(() => {
  const MAX_HISTORY = 6;
  const history = [];
  let apiUrl = null;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  const toggle = el("button", "chat-toggle", "Assistente");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "chatPanel");

  const panel = el("section", "chat-panel");
  panel.id = "chatPanel";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Assistente virtual da Kriss Veículos");

  const header = el("div", "chat-header");
  header.append(el("strong", "", "Assistente Kriss"));
  const close = el("button", "chat-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Fechar assistente");
  header.append(close);

  const log = el("div", "chat-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");

  const form = el("form", "chat-form");
  const input = el("input");
  input.type = "text";
  input.maxLength = 500;
  input.placeholder = "Pergunte sobre os veículos ou a loja";
  input.setAttribute("aria-label", "Sua pergunta");
  input.autocomplete = "off";
  const send = el("button", "chat-send", "Enviar");
  send.type = "submit";
  form.append(input, send);

  panel.append(header, log, form);
  document.body.append(toggle, panel);

  function addMessage(role, text, extra) {
    const bubble = el("div", `chat-msg chat-msg-${role}`);
    bubble.append(el("p", "", text));
    if (extra?.fontes?.length) {
      const links = el("p", "chat-sources");
      links.append("Veículos citados: ");
      extra.fontes.forEach((f, i) => {
        const a = el("a", "", f.nome);
        a.href = f.url;
        links.append(a);
        if (i < extra.fontes.length - 1) links.append(" · ");
      });
      bubble.append(links);
    }
    if (extra?.aviso) bubble.append(el("p", "chat-note", "Confira os valores na página do veículo antes de decidir."));
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }

  function open(isOpen) {
    panel.hidden = !isOpen;
    toggle.setAttribute("aria-expanded", String(isOpen));
    if (isOpen) {
      if (!log.children.length) {
        addMessage("assistant", "Olá! Posso ajudar com os veículos do estoque, preços, quilometragem e como funciona a simulação de compra.");
      }
      input.focus();
    } else {
      toggle.focus();
    }
  }

  toggle.addEventListener("click", () => open(panel.hidden));
  close.addEventListener("click", () => open(false));
  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") open(false);
  });

  async function getApiUrl() {
    if (apiUrl) return apiUrl;
    const response = await fetch("config.json");
    apiUrl = (await response.json()).apiUrl;
    return apiUrl;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (message.length < 2) return;
    input.value = "";
    addMessage("user", message);
    send.disabled = true;
    const waiting = addMessage("assistant", "Digitando...");
    try {
      const response = await fetch(`${await getApiUrl()}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history: history.slice(-MAX_HISTORY) })
      });
      const data = await response.json();
      waiting.remove();
      if (!response.ok) {
        addMessage("assistant", data.error ?? "Não consegui responder agora. Tente novamente.");
      } else {
        addMessage("assistant", data.reply, data);
        history.push({ role: "user", text: message }, { role: "assistant", text: data.reply });
      }
    } catch {
      waiting.remove();
      addMessage("assistant", "Não consegui falar com o assistente agora. Tente novamente em instantes.");
    } finally {
      send.disabled = false;
      input.focus();
    }
  });
})();
