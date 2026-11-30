/* Conversa com o Supabase (projeto setor_de_qualidade) por fetch puro, sem biblioteca:
   login do supervisor, catálogo, envio das obras, do projeto (croqui) e das fotos.
   Login e catálogo são os mesmos da Medição de Campo; as obras ficam em
   medicao_croqui_obras e os arquivos no bucket medicao-croqui.
   A chave daqui é a "anon/publishable": ela é pública por natureza. Quem protege os
   dados são as regras (RLS) de supabase/01_estrutura.sql. */
(function () {
  const CFG = window.NUVEM_CONFIG || {};
  const PRAZO = 30000;
  const CHAVE_SESSAO = "croqui_sessao";

  const configurada = () => !!(CFG.url && CFG.chave);

  function lerSessao() {
    try { return JSON.parse(localStorage.getItem(CHAVE_SESSAO) || "null"); } catch (e) { return null; }
  }
  function gravarSessao(s) {
    try {
      if (s) localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s));
      else localStorage.removeItem(CHAVE_SESSAO);
    } catch (e) { /* sem espaço */ }
  }

  class ErroNuvem extends Error {
    constructor(msg, status) { super(msg); this.status = status; }
  }

  async function chamar(caminho, { metodo = "GET", corpo, cabecalhos = {}, autenticado = true, bruto = false, cache } = {}) {
    const h = { apikey: CFG.chave, ...cabecalhos };
    if (autenticado) h.Authorization = `Bearer ${await token()}`;
    if (corpo !== undefined && !(corpo instanceof Blob) && !h["Content-Type"]) h["Content-Type"] = "application/json";
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), PRAZO);
    let r;
    try {
      r = await fetch(CFG.url + caminho, {
        method: metodo,
        headers: h,
        body: corpo === undefined ? undefined : corpo instanceof Blob ? corpo : JSON.stringify(corpo),
        signal: ctl.signal,
        ...(cache ? { cache } : {}),
      });
    } catch (e) {
      throw new ErroNuvem("Sem conexão com o banco.", 0);
    } finally {
      clearTimeout(t);
    }
    if (!r.ok) {
      let msg = `Erro ${r.status}`;
      try {
        const j = await r.json();
        msg = j.msg || j.message || j.error_description || j.error || msg;
      } catch (e) { /* sem corpo */ }
      throw new ErroNuvem(msg, r.status);
    }
    if (bruto) return r;
    const texto = await r.text();
    return texto ? JSON.parse(texto) : null;
  }

  // ---------------------------------------------------------------- sessão
  let renovando = null;
  async function token() {
    const s = lerSessao();
    if (!s) throw new ErroNuvem("Entre de novo.", 401);
    if (s.expira_em - 60 > Date.now() / 1000) return s.access_token;
    if (!renovando) {
      renovando = chamar("/auth/v1/token?grant_type=refresh_token", {
        metodo: "POST", corpo: { refresh_token: s.refresh_token }, autenticado: false,
      })
        .then((r) => {
          gravarSessao({ ...s, access_token: r.access_token, refresh_token: r.refresh_token, expira_em: r.expires_at || Date.now() / 1000 + r.expires_in });
          return r.access_token;
        })
        .catch((e) => {
          if (e.status === 400 || e.status === 401) gravarSessao(null);
          throw e;
        })
        .finally(() => (renovando = null));
    }
    return renovando;
  }

  async function entrar(email, senha) {
    const r = await chamar("/auth/v1/token?grant_type=password", {
      metodo: "POST", corpo: { email, password: senha }, autenticado: false,
    }).catch((e) => {
      if (e.status === 400) throw new ErroNuvem("E-mail ou senha incorretos.", 400);
      throw e;
    });
    gravarSessao({
      access_token: r.access_token, refresh_token: r.refresh_token,
      expira_em: r.expires_at || Date.now() / 1000 + r.expires_in,
      user: { id: r.user.id, email: r.user.email },
    });
    const perfil = await meuPerfil().catch((e) => {
      gravarSessao(null);
      throw e;
    });
    if (!perfil) {
      gravarSessao(null);
      throw new ErroNuvem("Sua conta ainda não está liberada para a medição.", 403);
    }
    if (!perfil.ativo) {
      gravarSessao(null);
      throw new ErroNuvem("Seu acesso à medição está desativado.", 403);
    }
    return perfil;
  }

  function sair() {
    const s = lerSessao();
    gravarSessao(null);
    if (s) chamar("/auth/v1/logout", { metodo: "POST", cabecalhos: { Authorization: `Bearer ${s.access_token}` }, autenticado: false }).catch(() => {});
  }

  async function meuPerfil() {
    const s = lerSessao();
    const r = await chamar(`/rest/v1/medicao_supervisores?user_id=eq.${s.user.id}&select=*`);
    return r[0] || null;
  }

  // ---------------------------------------------------------------- catálogo
  async function catalogo() {
    const servicos = [];
    for (let de = 0; ; de += 1000) {
      const parte = await chamar(`/rest/v1/medicao_servicos?select=id,departamento,codigo,descricao,operacao,us&order=id&limit=1000&offset=${de}`);
      servicos.push(...parte);
      if (parte.length < 1000) break;
    }
    const us = await chamar("/rest/v1/medicao_valor_us?select=ano,departamento,valor");
    const valor_us = {};
    us.forEach((u) => ((valor_us[u.ano] ||= {})[u.departamento] = u.valor));
    return { gerado_em: new Date().toISOString(), valor_us, servicos };
  }

  // ---------------------------------------------------------------- supervisores
  const supervisores = () => chamar("/rest/v1/medicao_supervisores?select=*&order=nome");
  const alterarSupervisor = (id, campos) =>
    chamar(`/rest/v1/medicao_supervisores?user_id=eq.${id}`, { metodo: "PATCH", corpo: campos, cabecalhos: { Prefer: "return=minimal" } });
  // funções do banco (supabase/03_usuarios.sql): só o administrador consegue
  const criarUsuario = (email, senha, nome, admin) =>
    chamar("/rest/v1/rpc/medicao_criar_usuario", { metodo: "POST", corpo: { p_email: email, p_senha: senha, p_nome: nome, p_admin: admin } });
  const trocarSenha = (userId, senha) =>
    chamar("/rest/v1/rpc/medicao_trocar_senha", { metodo: "POST", corpo: { p_user_id: userId, p_senha: senha } });
  // supabase/02_excluir_usuario.sql (deste app): não exclui quem tem obra nem o próprio administrador
  const excluirUsuario = (userId) =>
    chamar("/rest/v1/rpc/medicao_excluir_usuario", { metodo: "POST", corpo: { p_user_id: userId } });

  // ---------------------------------------------------------------- obras
  const listarObras = () => chamar("/rest/v1/medicao_croqui_obras_lista?select=*&order=atualizada_em.desc&limit=500");
  const baixarObra = async (id) => (await chamar(`/rest/v1/medicao_croqui_obras?id=eq.${id}&select=*`))[0] || null;
  const apagarObra = (id) => chamar(`/rest/v1/medicao_croqui_obras?id=eq.${id}`, { metodo: "DELETE", cabecalhos: { Prefer: "return=minimal" } });

  const caminhoFoto = (obraId, fotoId) => `${obraId}/${fotoId}.jpg`;
  const enviarFoto = (obraId, foto) =>
    chamar(`/storage/v1/object/medicao-croqui/${caminhoFoto(obraId, foto.id)}`, {
      metodo: "POST", corpo: foto.blob, cabecalhos: { "Content-Type": "image/jpeg", "x-upsert": "true" },
    });
  // sem cache do navegador: a foto com a faixa refeita fica no mesmo endereço da antiga
  const baixarFoto = async (obraId, fotoId) =>
    (await chamar(`/storage/v1/object/authenticated/medicao-croqui/${caminhoFoto(obraId, fotoId)}`, { bruto: true, cache: "no-store" })).blob();
  /** quando a obra mudou no banco (leve: só a data), para os dois aparelhos ao mesmo tempo */
  const versaoObra = async (id) => (await chamar(`/rest/v1/medicao_croqui_obras?id=eq.${id}&select=atualizada_em`, { cache: "no-store" }))[0]?.atualizada_em || null;
  /** fotos da obra no banco, com a data de chegada (as do modo só fotos têm o ponto no nome) */
  const listarFotosInfo = async (obraId) =>
    (await chamar("/storage/v1/object/list/medicao-croqui", { metodo: "POST", corpo: { prefix: `${obraId}/`, limit: 1000 } }))
      .filter((o) => /\.jpg$/.test(o.name))
      .map((o) => ({ id: o.name.replace(/\.jpg$/, ""), criada_em: o.created_at || null }));
  const listarFotos = async (obraId) =>
    (await chamar("/storage/v1/object/list/medicao-croqui", { metodo: "POST", corpo: { prefix: `${obraId}/`, limit: 1000 } }))
      .map((o) => o.name.replace(/\.jpg$/, ""));
  // projeto da obra (PDF ou imagem do croqui): projetos/<obra_id>.<ext>, no mesmo bucket
  const caminhoProjeto = (obraId, tipo) => `projetos/${obraId}.${tipo === "application/pdf" ? "pdf" : tipo === "image/png" ? "png" : "jpg"}`;
  async function enviarProjeto(obraId) {
    const proj = await Banco.obterProjeto(obraId);
    if (!proj || proj.enviado) return proj;
    await chamar(`/storage/v1/object/medicao-croqui/${caminhoProjeto(obraId, proj.tipo)}`, {
      metodo: "POST", corpo: proj.blob, cabecalhos: { "Content-Type": proj.tipo, "x-upsert": "true" },
    });
    proj.enviado = true;
    await Banco.salvarProjeto(proj);
    return proj;
  }
  const baixarProjeto = async (obraId, tipo) =>
    (await chamar(`/storage/v1/object/authenticated/medicao-croqui/${caminhoProjeto(obraId, tipo)}`, { bruto: true, cache: "no-store" })).blob();

  // ---------------------------------------------------------------- da Medição de Campo
  // O administrador traz obras da Medição de Campo (mesmo banco, tabela medicao_obras e fotos
  // em medicao-fotos/<obra>/). Fotos primeiro, depois a obra (supabase/06_trazer_da_campo.sql).
  const listarObrasCampo = () => chamar("/rest/v1/medicao_obras_lista?select=*&order=atualizada_em.desc&limit=500");
  async function nomesNaPasta(bucket, pasta) {
    const nomes = [];
    for (let de = 0; ; de += 1000) {
      const parte = await chamar(`/storage/v1/object/list/${bucket}`, { metodo: "POST", corpo: { prefix: `${pasta}/`, limit: 1000, offset: de } });
      nomes.push(...parte.filter((o) => o.id && o.name).map((o) => o.name));
      if (parte.length < 1000) break;
    }
    return nomes;
  }
  async function copiarFotoDaCampo(obraId, nome) {
    const chave = `${obraId}/${nome}`;
    try {
      await chamar("/storage/v1/object/copy", { metodo: "POST", corpo: { bucketId: "medicao-fotos", sourceKey: chave, destinationBucket: "medicao-croqui", destinationKey: chave } });
    } catch (e) {
      if (e.status === 0 || e.status === 401) throw e;
      // banco sem cópia entre pastas: baixa e sobe de novo
      const blob = await (await chamar(`/storage/v1/object/authenticated/medicao-fotos/${chave}`, { bruto: true, cache: "no-store" })).blob();
      await chamar(`/storage/v1/object/medicao-croqui/${chave}`, { metodo: "POST", corpo: blob, cabecalhos: { "Content-Type": "image/jpeg", "x-upsert": "true" } });
    }
  }
  /** copia as fotos que faltam e depois a obra. `andando(feitas, total)` a cada foto.
   *  Devolve { fotos, copiadas, ja } (ja = a obra já estava no Croqui) */
  async function trazerDaCampo(obraId, andando = () => {}) {
    const daCampo = await nomesNaPasta("medicao-fotos", obraId);
    const aqui = new Set(await nomesNaPasta("medicao-croqui", obraId));
    const faltam = daCampo.filter((n) => !aqui.has(n));
    let copiadas = 0, falhas = 0;
    for (const nome of faltam) {
      try { await copiarFotoDaCampo(obraId, nome); copiadas++; } catch (e) {
        if (e.status === 0 || e.status === 401) throw e;
        falhas++;
      }
      andando(copiadas + falhas, faltam.length);
    }
    // sem todas as fotos a obra não vem (o supervisor abriria pontos com foto faltando)
    if (falhas) throw new ErroNuvem(`${falhas === 1 ? "1 foto não copiou" : `${falhas} fotos não copiaram`}. Toque de novo em Trazer: as que já vieram não copiam outra vez.`, 500);
    const r = await chamar("/rest/v1/rpc/croqui_trazer_da_campo", { metodo: "POST", corpo: { p_id: obraId } }).catch((e) => {
      if (e.status === 404 || /croqui_trazer_da_campo/.test(e.message || "")) throw new ErroNuvem("Falta rodar no Supabase o arquivo supabase/06_trazer_da_campo.sql.", e.status);
      throw e;
    });
    return { fotos: daCampo.length, copiadas, ja: r === "ja" };
  }

  /** Sobe toda foto da obra que ainda não está no banco, inclusive a de ponto ou foto
   *  excluída: foto tirada nunca é apagada, nem do celular nem do banco. */
  async function enviarFotos(obraId) {
    const fotos = await Banco.fotosDaObra(obraId);
    for (const f of fotos) {
      if (f.enviada) continue;
      await enviarFoto(obraId, f);
      f.enviada = true;
      await Banco.salvarFoto(f);
    }
    return fotos;
  }

  /** Manda uma obra: primeiro as fotos que faltam, depois o documento. */
  let temColunaFora = true;
  /** o ponto como texto, com as chaves em ordem (o banco devolve as chaves em outra ordem) */
  function assinaturaPonto(p) {
    const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])])) : v;
    return JSON.stringify(canon(p));
  }
  /** como cada ponto estava na última versão que este aparelho viu no banco */
  const basePontos = (pontos) => Object.fromEntries((pontos || []).map((p) => [p.id, assinaturaPonto(p)]));

  async function enviarObra(obra, totais) {
    await enviarProjeto(obra.id);
    const fotosLocais = await enviarFotos(obra.id);
    const usadas = new Set(obra.pontos.flatMap((p) => p.fotos));
    const infos = {};
    for (const f of fotosLocais) {
      if (!usadas.has(f.id)) continue;
      // faixa_em: quando a faixa da foto foi refeita; quem tem a antiga guardada baixa de novo
      infos[f.id] = { pontoId: f.pontoId, criada_em: f.criada_em, gps: f.gps || null, largura: f.largura, altura: f.altura, faixa_em: f.faixa_em || null };
    }
    // foto que veio do banco e ainda não foi baixada neste aparelho
    for (const id of usadas) if (!infos[id] && obra.fotos_info?.[id]) infos[id] = obra.fotos_info[id];
    const enviadoEm = obra.atualizada_em;
    const corpo = {
        id: obra.id, numero: obra.numero, local: obra.local || null, municipio: obra.municipio || null,
        departamento: obra.departamento, equipe: obra.equipe || null, obs: obra.obs || null,
        // anotações, rascunho e os (P) lidos vão junto do projeto (a tabela não tem coluna própria)
        pontos: obra.pontos, fotos: infos, projeto: obra.projeto ? { ...obra.projeto, anotacoes: obra.anotacoes || null, rotulos: obra.rotulos || null, pontos_fora: obra.pontos_fora || null } : null,
        total: totais.valor, total_us: totais.us,
        qtd_pontos: obra.pontos.filter((p) => !p.geral && !p.vao).length, criada_em: obra.criada_em, atualizada_em: obra.atualizada_em,
    };
    // pontos excluídos de propósito: coluna própria (supabase/05), que vale também sem projeto.
    // Banco ainda sem a coluna: manda sem ela (a lista segue dentro do projeto)
    const subir = (c) => chamar("/rest/v1/medicao_croqui_obras?on_conflict=id", {
      metodo: "POST", cabecalhos: { Prefer: "resolution=merge-duplicates,return=minimal" }, corpo: c,
    });
    if (temColunaFora) {
      try {
        await subir({ ...corpo, pontos_fora: obra.pontos_fora || null });
      } catch (e) {
        if (!/pontos_fora/.test(e.message || "")) throw e;
        temColunaFora = false;
        await subir(corpo);
      }
    } else await subir(corpo);
    // só marca como enviada se ninguém mexeu na obra enquanto ela subia
    const atual = await Banco.obterObra(obra.id);
    if (atual && atual.atualizada_em === enviadoEm) {
      atual.base_em = enviadoEm; // a versão do banco agora é esta
      atual.base_pontos = basePontos(obra.pontos);
      atual.pendente = false;
      atual.enviada_em = new Date().toISOString();
      atual.fotos_info = infos;
      atual.erro_envio = null;
      await Banco.salvarObra(atual, { envio: true });
    }
  }

  window.Nuvem = {
    configurada, ErroNuvem, lerSessao, entrar, sair, meuPerfil, catalogo, supervisores, alterarSupervisor, criarUsuario, trocarSenha, excluirUsuario,
    assinaturaPonto, basePontos,
    listarObras, baixarObra, apagarObra, enviarObra, enviarFotos, baixarFoto, listarFotos, listarFotosInfo, versaoObra, enviarProjeto, baixarProjeto,
    listarObrasCampo, trazerDaCampo,
  };
})();
