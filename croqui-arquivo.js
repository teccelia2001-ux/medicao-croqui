/* Croqui baixado (⬇ Croqui, pedido 02/12/2026): página .html que abre sozinha em qualquer
   navegador, com o MESMO visor do app (croqui.js vai dentro do arquivo). No zoom o projeto é
   desenhado de novo, nítido, e os pontos, vãos e anotações ficam do mesmo tamanho na tela (ao
   aproximar, ficam menores em relação ao desenho). O projeto, os pontos e o pdf.js vão dentro
   do arquivo; sem o pdf.js dentro, ele vem da internet. Tocar num ponto mostra os serviços. */
(function () {
  // o visor guarda no "Banco" as imagens que já desenhou: aqui elas ficam só na memória
  const mem = new Map();
  window.Banco = {
    ler: async (k, padrao) => (mem.has(k) ? mem.get(k) : padrao),
    gravar: async (k, v) => { if (v == null) mem.delete(k); else mem.set(k, v); },
  };
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const D = JSON.parse($("cq-dados").textContent);

  const w = $("cq-pdfjs-worker");
  if (w) {
    window.PDFJS_WORKER = URL.createObjectURL(new Blob([w.textContent], { type: "text/javascript" }));
    w.remove();
  }
  const b64 = $("cq-projeto");
  const bin = atob(b64.textContent.trim());
  b64.remove();
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  const proj = { obraId: D.id, em: D.em, nome: D.nome, tipo: D.tipo, blob: new Blob([bytes], { type: D.tipo }) };

  const visor = new Croqui.Visor();
  $("cq-area").prepend(visor.el);
  let i = D.inicio || 0, sel = null;
  const giros = D.folhas.map((f) => f.giro || 0);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  function lista() {
    return D.folhas[i].lista.map((m) => m.id !== sel ? m : { ...m, classe: `${m.classe} ${m.classe.includes("cq-nota") ? "cq-nota-sel" : "cq-sel"}` });
  }
  function marcar() {
    const f = D.folhas[i];
    visor.marcas(lista());
    visor.camada({ linhas: f.linhas, tracos: f.tracos });
  }
  function barraFolhas() {
    const el = $("cq-folhas"), f = D.folhas[i], n = D.folhas.length;
    el.hidden = n < 2;
    if (n < 2) return;
    el.innerHTML = `<button type="button" data-acao="pag" data-p="${i - 1}" ${i <= 0 ? "disabled" : ""} aria-label="Folha anterior">‹</button>
      <span>Folha ${f.pag} de ${n}${f.rotulo ? ` <small class="cq-folha-nome">${esc(f.rotulo)}</small>` : ""}<small>${plural(f.qtd, "ponto", "pontos")}</small></span>
      <button type="button" data-acao="pag" data-p="${i + 1}" ${i >= n - 1 ? "disabled" : ""} aria-label="Próxima folha">›</button>`;
  }
  function barraBaixo() {
    const s = sel && D.info[sel];
    $("cq-baixo").innerHTML = s ? `<div class="cq-folha" role="dialog" aria-label="${esc(s.titulo)}">
        <div class="cq-folha-topo"><b>${esc(s.titulo)}</b>${s.valor ? `<b class="valor">${esc(s.valor)}</b>` : ""}<button type="button" class="remover" data-acao="fechar" aria-label="Fechar">×</button></div>
        ${s.itens?.length ? `<ul class="arq-itens">${s.itens.map((it) => `<li><b>${esc(it.q)}</b><span>${esc(it.op)} · ${esc(it.nome)} <small>${esc(it.cod)}</small></span></li>`).join("")}</ul>` : s.nota ? "" : `<p class="cq-obs">Sem serviços lançados.</p>`}
        ${s.obs ? `<p class="cq-obs">${esc(s.obs)}</p>` : ""}
        ${s.fotos ? `<small class="sub">${plural(s.fotos, "foto", "fotos")} (estão na medição em PDF)</small>` : ""}
      </div>`
      : `<div class="cq-barra arq-barra"><div class="rodape-total"><span>Total da obra</span><b>${esc(D.total)}</b></div><small class="sub">Croqui baixado em ${esc(D.baixado)}</small></div>`;
  }
  async function mostrar(n) {
    i = Math.max(0, Math.min(D.folhas.length - 1, n));
    sel = null;
    barraFolhas();
    barraBaixo();
    try {
      await visor.carregar(proj, D.folhas[i].pag, giros[i]);
    } catch (e) {
      visor.msg(e.message || "Não deu para abrir o projeto.");
      return;
    }
    marcar();
  }

  visor.onMarca = (id) => { sel = id; marcar(); barraBaixo(); };
  visor.onVazio = () => { if (sel) { sel = null; marcar(); barraBaixo(); } };
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-acao]");
    if (!b || b.disabled) return;
    switch (b.dataset.acao) {
      case "pag": return mostrar(Number(b.dataset.p));
      case "zoom": return visor.zoom(Number(b.dataset.f));
      case "ajustar": return visor.ajustar();
      case "girar":
        giros[i] = (giros[i] + 90) % 360;
        await visor.carregar(proj, D.folhas[i].pag, giros[i]);
        return marcar();
      case "fechar":
        sel = null;
        marcar();
        return barraBaixo();
    }
  });
  mostrar(i);
})();
