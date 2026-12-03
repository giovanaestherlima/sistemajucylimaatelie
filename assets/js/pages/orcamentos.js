import {
  apiFetch,
  escHtml,
  formatarBRL,
  reaisInputParaCentavos,
  centavosParaReaisInput,
  formatarDataBR,
  formatarTiposAtendimento,
  LABELS_STATUS_ATENDIMENTO,
  LABELS_STATUS_ITEM,
  classeBadgeStatus,
  hojeISO,
  gerarChaveIdempotencia,
  compartilharOuAbrirPdf,
  compartilharWhatsAppDocumento,
  lerArquivoComoDataUrl,
  abrirComprovanteModal,
  ehFormaCartao,
} from '../api.js';

export function renderOrcamentosPage(container, appState, helpers) {
  let atendimentos = [];
  let clientes = [];
  let filtroStatus = 'TODOS';
  let filtroTipo = 'TODOS';
  let busca = '';
  let campoData = 'ENTREGA';
  let dataInicio = '';
  let dataFim = '';
  let mostrarMaisFiltros = false;
  let atendimentoAtivo = null;
  let modoPrint = null; // null | { modoRecibo: boolean }
  let erro = null;
  let sucesso = null;

  async function carregarDados() {
    try {
      const params = new URLSearchParams();
      if (filtroStatus !== 'TODOS') params.set('status', filtroStatus);
      if (filtroTipo !== 'TODOS') params.set('tipo', filtroTipo);
      if (busca.trim()) params.set('busca', busca.trim());
      if (dataInicio) params.set('data_inicio', dataInicio);
      if (dataFim) params.set('data_fim', dataFim);
      if (dataInicio || dataFim) params.set('campo_data', campoData);

      const [ats, clis] = await Promise.all([
        apiFetch(`/api/atendimentos?${params.toString()}`),
        apiFetch('/api/clientes'),
      ]);
      atendimentos = ats || [];
      clientes = clis || [];
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  async function abrirDetalhe(id) {
    erro = null;
    try {
      atendimentoAtivo = await apiFetch(`/api/atendimentos/${id}`);
      modoPrint = null;
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  function renderPrintView() {
    const at = atendimentoAtivo;
    const modoRecibo = Boolean(modoPrint?.modoRecibo);
    const nomeAtelie = appState.emitenteResumo?.nome_fantasia || 'Jucy Lima Ateliê';
    const foneAtelie = appState.emitenteResumo?.telefone_emitente || '(86) 99909-2294';
    const instaAtelie = appState.emitenteResumo?.instagram_emitente || '@jucylima_atelie';
    const itens = (at.itens || []).filter((i) => i.status_item !== 'CANCELADO');
    const pags = (at.pagamentos || []).filter((p) => !p.estornado);

    container.innerHTML = `
      <div>
        <div class="no-print card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.85rem;margin-block-end:1.25rem;background:var(--verde-salvia-claro);">
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" id="pv-voltar" class="btn btn-secundario">Voltar</button>
            <button type="button" id="pv-orc" class="btn ${!modoRecibo ? 'btn-primario' : 'btn-secundario'}">Orçamento</button>
            <button type="button" id="pv-rec" class="btn ${modoRecibo ? 'btn-primario' : 'btn-secundario'}">Recibo</button>
          </div>
          <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
            <button type="button" id="pv-pdf" class="btn btn-primario">${modoRecibo ? 'Exportar Recibo (PDF)' : 'Exportar Orçamento (PDF)'}</button>
            <button type="button" id="pv-wpp" class="btn btn-sucesso">WhatsApp</button>
          </div>
        </div>

        <article class="card print-sheet" style="max-width:820px;margin:0 auto;padding:2.25rem;background:#fff;border:1.5px solid var(--verde-profundo);">
          <div style="display:flex;justify-content:space-between;align-items:center;padding-block-end:1rem;border-block-end:1.5px solid var(--verde-profundo);margin-block-end:1.25rem;">
            <div style="display:flex;align-items:center;gap:0.9rem;">
              <img src="/assets/img/logo-escura.png" alt="${escHtml(nomeAtelie)}" style="max-height:62px;" />
              <h2 style="margin:0;font-size:1.35rem;">${escHtml(nomeAtelie)}</h2>
            </div>
            <div style="text-align:right;">
              <div style="font-size:1.25rem;font-weight:700;font-family:var(--fonte-titulo);">
                ${modoRecibo ? `Recibo — Orçamento nº ${at.numero_sequencial}` : `Orçamento nº ${at.numero_sequencial}`}
              </div>
              <div style="font-size:0.88rem;color:var(--texto-secundario);">Emissão: ${formatarDataBR(at.data_pedido || at.criado_em)}</div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:1rem;background:var(--creme);padding:0.9rem 1.1rem;border-radius:10px;margin-block-end:1.25rem;">
            <div><div style="font-size:0.74rem;color:var(--texto-secundario);">CLIENTE</div><strong>${escHtml(at.cliente_nome)}</strong></div>
            <div><div style="font-size:0.74rem;color:var(--texto-secundario);">TELEFONE</div><strong>${escHtml(at.cliente_telefone || '—')}</strong></div>
            <div><div style="font-size:0.74rem;color:var(--texto-secundario);">ENTREGA PROMETIDA</div><strong>${formatarDataBR(at.data_entrega_prometida)}</strong></div>
          </div>

          <h3 style="margin:0 0 0.6rem;font-size:1.05rem;">Peças e Serviços</h3>
          <table style="margin-block-end:1.25rem;">
            <thead>
              <tr><th>#</th><th>Peça</th><th>Descrição</th><th>Qtd</th><th style="text-align:right;">Valor</th></tr>
            </thead>
            <tbody>
              ${itens
                .map(
                  (it, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${escHtml(it.tipo_peca)}</strong></td>
                  <td>${escHtml(it.descricao)}</td>
                  <td>${it.quantidade}</td>
                  <td class="valor-moeda" style="text-align:right;">${formatarBRL(it.valor_total_centavos)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>

          <div style="display:flex;justify-content:space-between;gap:1.5rem;flex-wrap:wrap;">
            <div style="flex:1 1 280px;font-size:0.88rem;">
              <div style="font-size:0.76rem;font-weight:700;color:var(--texto-secundario);margin-block-end:0.3rem;">OBSERVAÇÕES</div>
              ${!modoRecibo && Number(at.valor_sinal_sugerido_centavos || 0) > 0 ? `<div><strong>Entrada combinada:</strong> ${formatarBRL(at.valor_sinal_sugerido_centavos)}</div>` : ''}
              ${!modoRecibo && at.condicoes_pagamento_texto ? `<div>${escHtml(at.condicoes_pagamento_texto)}</div>` : ''}
              ${at.observacoes_cliente ? `<div style="margin-block-start:0.25rem;">${escHtml(at.observacoes_cliente)}</div>` : ''}
              ${
                modoRecibo && pags.length > 0
                  ? `<div style="margin-block-start:0.5rem;"><strong>Pagamentos realizados:</strong>${pags
                      .map((p) => `<div>#${p.numero_recibo || p.id} • ${formatarDataBR(p.data_baixa_iso || p.data_baixa)} • ${escHtml(p.forma_pagamento_nome)}: ${formatarBRL(p.valor_bruto_centavos)}</div>`)
                      .join('')}</div>`
                  : ''
              }
            </div>
            <div style="min-width:220px;">
              ${
                Number(at.desconto_centavos || 0) > 0
                  ? `<div style="display:flex;justify-content:space-between;"><span>Subtotal:</span><span>${formatarBRL(at.subtotal_centavos)}</span></div>
                     <div style="display:flex;justify-content:space-between;color:var(--cor-sucesso);"><span>Desconto:</span><span>- ${formatarBRL(at.desconto_centavos)}</span></div>`
                  : ''
              }
              <div style="display:flex;justify-content:space-between;border-block-start:1px solid var(--verde-profundo);padding-block-start:0.45rem;margin-block-start:0.45rem;font-size:1.15rem;font-weight:700;">
                <span>Total:</span><span>${formatarBRL(at.total_centavos)}</span>
              </div>
              ${
                modoRecibo || Number(at.valor_pago_centavos || 0) > 0
                  ? `<div style="display:flex;justify-content:space-between;color:var(--cor-sucesso);margin-block-start:0.25rem;"><span>Já pago:</span><strong>${formatarBRL(at.valor_pago_centavos)}</strong></div>
                     <div style="display:flex;justify-content:space-between;color:var(--cor-perigo);"><span>Saldo restante:</span><strong>${formatarBRL(at.saldo_restante_centavos)}</strong></div>`
                  : ''
              }
            </div>
          </div>

          <div style="text-align:center;margin-block-start:2rem;font-size:0.82rem;color:var(--texto-secundario);">
            ${escHtml(nomeAtelie)} • ${escHtml(foneAtelie)} • ${escHtml(instaAtelie)}
          </div>
        </article>
      </div>
    `;

    document.getElementById('pv-voltar').onclick = () => { modoPrint = null; render(); };
    document.getElementById('pv-orc').onclick = () => { modoPrint = { modoRecibo: false }; render(); };
    document.getElementById('pv-rec').onclick = () => { modoPrint = { modoRecibo: true }; render(); };
    document.getElementById('pv-pdf').onclick = () =>
      compartilharOuAbrirPdf({
        atendimentoId: at.id,
        numeroSequencial: at.numero_sequencial,
        tipo: modoRecibo ? 'recibo' : 'orcamento',
      });
    document.getElementById('pv-wpp').onclick = () =>
      compartilharWhatsAppDocumento(at, appState.emitenteResumo, modoRecibo, false);
  }

  function render() {
    if (atendimentoAtivo && modoPrint) {
      renderPrintView();
      return;
    }

    const statusTabs = [
      ['TODOS', 'Todos'],
      ['ORCAMENTO', 'Orçamentos'],
      ['APROVADO', 'Aprovados'],
      ['EM_PRODUCAO', 'Em Produção'],
      ['PRONTO', 'Prontos'],
      ['ENTREGUE', 'Entregues'],
      ['CANCELADO', 'Cancelados'],
    ];

    container.innerHTML = `
      <div>
        <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
          <h1 style="margin:0;font-size:1.75rem;">Orçamentos</h1>
          <button type="button" id="btn-novo-orc" class="btn btn-primario">Novo Orçamento</button>
        </header>

        ${erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(erro)}</div>` : ''}
        ${sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(sucesso)}</div>` : ''}

        <div class="card" style="margin-block-end:1.25rem;">
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-block-end:0.85rem;">
            ${statusTabs
              .map(
                ([id, label]) =>
                  `<button type="button" class="btn btn-sm ${filtroStatus === id ? 'btn-primario' : 'btn-secundario'}" data-st="${id}">${label}</button>`
              )
              .join('')}
          </div>

          <form id="form-busca-orc" style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:center;">
            <input id="orc-busca-inp" type="search" placeholder="Buscar cliente, peça, valor ou nº" value="${escHtml(busca)}" style="flex:1 1 260px;" />
            <button type="submit" class="btn btn-primario btn-sm">Filtrar</button>
            <button type="button" id="btn-mais-filtros" class="btn btn-secundario btn-sm">${mostrarMaisFiltros ? 'Ocultar filtros' : 'Mais filtros'}</button>
          </form>

          ${
            mostrarMaisFiltros
              ? `<div style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;margin-block-start:0.85rem;padding-block-start:0.85rem;border-block-start:1px solid var(--borda);">
                  <div>
                    <label style="font-size:0.82rem;">Tipo</label>
                    <select id="orc-f-tipo">
                      <option value="TODOS" ${filtroTipo === 'TODOS' ? 'selected' : ''}>Todos</option>
                      <option value="CONSERTO_AJUSTE" ${filtroTipo === 'CONSERTO_AJUSTE' ? 'selected' : ''}>Conserto / Ajuste</option>
                      <option value="ENCOMENDA_SOB_MEDIDA" ${filtroTipo === 'ENCOMENDA_SOB_MEDIDA' ? 'selected' : ''}>Encomenda Sob Medida</option>
                      <option value="VENDA_PRONTA" ${filtroTipo === 'VENDA_PRONTA' ? 'selected' : ''}>Peça pronta</option>
                    </select>
                  </div>
                  <div>
                    <label style="font-size:0.82rem;">Data por</label>
                    <select id="orc-f-cdata">
                      <option value="ENTREGA" ${campoData === 'ENTREGA' ? 'selected' : ''}>Entrega</option>
                      <option value="PEDIDO" ${campoData === 'PEDIDO' ? 'selected' : ''}>Emissão</option>
                      <option value="PROVA" ${campoData === 'PROVA' ? 'selected' : ''}>Prova</option>
                    </select>
                  </div>
                  <div><label style="font-size:0.82rem;">De</label><input id="orc-f-dini" type="date" value="${escHtml(dataInicio)}" /></div>
                  <div><label style="font-size:0.82rem;">Até</label><input id="orc-f-dfim" type="date" value="${escHtml(dataFim)}" /></div>
                  <button type="button" id="orc-f-hoje" class="btn btn-secundario btn-sm">Hoje</button>
                  <button type="button" id="orc-f-limpar" class="btn btn-secundario btn-sm">Limpar</button>
                </div>`
              : ''
          }
        </div>

        <div class="card" style="margin-block-end:1.25rem;">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nº</th>
                  <th>Entrega</th>
                  <th>Cliente</th>
                  <th>Itens</th>
                  <th>Total</th>
                  <th>Pago</th>
                  <th>Saldo</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${
                  atendimentos.length === 0
                    ? '<tr><td colspan="8" style="text-align:center;color:var(--texto-secundario);padding:1.5rem;">Nenhum orçamento encontrado.</td></tr>'
                    : atendimentos
                        .map((at) => {
                          const descResumo = (at.itens || [])
                            .map((i) => `${i.tipo_peca}: ${i.descricao}`)
                            .join(' • ');
                          return `
                          <tr data-abrir-at="${at.id}" style="cursor:pointer;${atendimentoAtivo?.id === at.id ? 'background:var(--verde-salvia-claro);' : ''}">
                            <td style="font-weight:700;">#${at.numero_sequencial}</td>
                            <td>${formatarDataBR(at.data_entrega_prometida)}</td>
                            <td><strong>${escHtml(at.cliente_nome)}</strong><div style="font-size:0.78rem;color:var(--texto-secundario);">${escHtml(formatarTiposAtendimento(at.tipo))}</div></td>
                            <td>
                              <div style="font-weight:600;">${at.qtd_pecas || 0} pç(s)</div>
                              <div class="line-clamp-2" style="font-size:0.8rem;color:var(--texto-secundario);max-width:260px;">${escHtml(descResumo)}</div>
                            </td>
                            <td class="valor-moeda">${formatarBRL(at.total_centavos)}</td>
                            <td class="valor-moeda" style="color:var(--cor-sucesso);">${formatarBRL(at.valor_pago_centavos)}</td>
                            <td class="valor-moeda" style="color:${at.saldo_restante_centavos > 0 ? 'var(--cor-alerta)' : 'var(--verde-profundo)'};">${formatarBRL(at.saldo_restante_centavos)}</td>
                            <td><span class="badge ${classeBadgeStatus(at.status)}">${escHtml(LABELS_STATUS_ATENDIMENTO[at.status] || at.status)}</span></td>
                          </tr>`;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        ${atendimentoAtivo ? renderDetalheAtendimento() : ''}
      </div>
    `;

    // Bind events
    document.getElementById('btn-novo-orc').onclick = () => abrirModalOrcamento(null);
    container.querySelectorAll('[data-st]').forEach((b) => {
      b.onclick = () => { filtroStatus = b.dataset.st; carregarDados(); };
    });
    document.getElementById('form-busca-orc').onsubmit = (e) => {
      e.preventDefault();
      busca = document.getElementById('orc-busca-inp').value;
      carregarDados();
    };
    document.getElementById('btn-mais-filtros').onclick = () => { mostrarMaisFiltros = !mostrarMaisFiltros; render(); };
    if (mostrarMaisFiltros) {
      document.getElementById('orc-f-tipo').onchange = (e) => { filtroTipo = e.target.value; carregarDados(); };
      document.getElementById('orc-f-cdata').onchange = (e) => { campoData = e.target.value; carregarDados(); };
      document.getElementById('orc-f-dini').onchange = (e) => { dataInicio = e.target.value; carregarDados(); };
      document.getElementById('orc-f-dfim').onchange = (e) => { dataFim = e.target.value; carregarDados(); };
      document.getElementById('orc-f-hoje').onclick = () => { const h = hojeISO(); dataInicio = h; dataFim = h; carregarDados(); };
      document.getElementById('orc-f-limpar').onclick = () => { filtroTipo = 'TODOS'; dataInicio = ''; dataFim = ''; busca = ''; carregarDados(); };
    }
    container.querySelectorAll('[data-abrir-at]').forEach((tr) => {
      tr.onclick = () => abrirDetalhe(Number(tr.dataset.abrirAt));
    });

    if (atendimentoAtivo) bindDetalheEvents();
  }

  function renderDetalheAtendimento() {
    const at = atendimentoAtivo;
    const pags = at.pagamentos || [];
    return `
      <section class="card" id="detalhe-atendimento">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:0.85rem;margin-block-end:1rem;">
          <div>
            <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
              <h2 style="margin:0;font-size:1.35rem;">Orçamento #${at.numero_sequencial}</h2>
              <span class="badge ${classeBadgeStatus(at.status)}">${escHtml(LABELS_STATUS_ATENDIMENTO[at.status] || at.status)}</span>
            </div>
            <div style="font-size:0.9rem;color:var(--texto-secundario);margin-block-start:0.25rem;">
              Cliente: <strong>${escHtml(at.cliente_nome)}</strong> (${escHtml(at.cliente_telefone || '—')}) • ${escHtml(formatarTiposAtendimento(at.tipo))}
            </div>
          </div>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" id="det-pdf-orc" class="btn btn-primario btn-sm">Orçamento (PDF)</button>
            <button type="button" id="det-pdf-rec" class="btn btn-salvia btn-sm">Recibo (PDF)</button>
            <button type="button" id="det-editar" class="btn btn-secundario btn-sm">Editar Itens</button>
            ${Number(at.valor_pago_centavos || 0) === 0 ? '<button type="button" id="det-excluir" class="btn btn-perigo btn-sm">Excluir</button>' : ''}
            <button type="button" id="det-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
        </div>

        <div class="grid-3" style="margin-block-end:1.15rem;">
          <div style="background:var(--creme);padding:0.9rem 1rem;border-radius:10px;border:1px solid var(--borda);">
            <div style="font-size:0.82rem;color:var(--texto-secundario);">Valor Total</div>
            <div class="valor-moeda" style="font-size:1.35rem;color:var(--verde-profundo);">${formatarBRL(at.total_centavos)}</div>
            ${Number(at.desconto_centavos || 0) > 0 ? `<div style="font-size:0.78rem;color:var(--cor-sucesso);">Desconto: -${formatarBRL(at.desconto_centavos)}</div>` : ''}
            ${Number(at.valor_sinal_sugerido_centavos || 0) > 0 ? `<div style="font-size:0.78rem;color:var(--texto-secundario);font-weight:600;">Entrada prevista: ${formatarBRL(at.valor_sinal_sugerido_centavos)}</div>` : ''}
          </div>
          <div style="background:var(--cor-sucesso-bg);padding:0.9rem 1rem;border-radius:10px;">
            <div style="font-size:0.82rem;color:var(--texto-secundario);">Já Pago (Entrada / Parcial)</div>
            <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-sucesso);">${formatarBRL(at.valor_pago_centavos)}</div>
          </div>
          <div style="background:${at.saldo_restante_centavos > 0 ? 'var(--cor-alerta-bg)' : 'var(--verde-salvia-claro)'};padding:0.9rem 1rem;border-radius:10px;">
            <div style="font-size:0.82rem;color:var(--texto-secundario);">Saldo Restante a Receber</div>
            <div class="valor-moeda" style="font-size:1.35rem;color:${at.saldo_restante_centavos > 0 ? 'var(--cor-alerta)' : 'var(--verde-profundo)'};">${formatarBRL(at.saldo_restante_centavos)}</div>
          </div>
        </div>

        <div style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:center;padding:0.9rem 1rem;background:var(--verde-salvia-claro);border-radius:12px;margin-block-end:1.25rem;">
          ${at.status === 'ORCAMENTO' ? '<button type="button" id="det-aprovar" class="btn btn-primario">Aprovar orçamento</button>' : ''}
          ${
            at.status !== 'CANCELADO' && at.saldo_restante_centavos > 0
              ? `${at.valor_pago_centavos === 0 ? '<button type="button" id="det-baixa-entrada" class="btn btn-primario">Dar Baixa (Entrada)</button>' : ''}
                 <button type="button" id="det-baixa-saldo" class="btn btn-primario">Dar Baixa / Receber Pagamento</button>`
              : ''
          }
          <div style="margin-inline-start:auto;display:flex;align-items:center;gap:0.5rem;">
            <label for="det-sel-status" style="margin:0;font-size:0.84rem;">Status:</label>
            <select id="det-sel-status" style="width:auto;min-height:38px;">
              ${Object.entries(LABELS_STATUS_ATENDIMENTO)
                .map(([k, lbl]) => `<option value="${k}" ${at.status === k ? 'selected' : ''}>${lbl}</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <h3 style="font-size:1.05rem;margin:0 0 0.65rem;">Peças e Serviços deste Atendimento (${(at.itens || []).length})</h3>
        <div class="table-wrap" style="margin-block-end:1.25rem;">
          <table>
            <thead><tr><th>Peça</th><th>Descrição do Serviço</th><th>Valor</th><th>Status da Peça</th></tr></thead>
            <tbody>
              ${(at.itens || [])
                .map(
                  (it) => `
                <tr>
                  <td style="font-weight:700;">${escHtml(it.tipo_peca)}</td>
                  <td>${escHtml(it.descricao)}</td>
                  <td class="valor-moeda">
                    ${formatarBRL(it.valor_total_centavos)}
                    ${Number(it.quantidade || 1) > 1 ? `<div style="font-size:0.76rem;font-weight:400;color:var(--texto-secundario);">${it.quantidade}x ${formatarBRL(it.valor_unitario_centavos)}</div>` : ''}
                  </td>
                  <td>
                    ${
                      at.status === 'ORCAMENTO'
                        ? '<span class="badge badge-orcamento">Aguardando Aprovação</span>'
                        : `<select data-item-st="${it.id}" style="min-height:36px;padding:0.25rem 0.5rem;">
                            ${Object.entries(LABELS_STATUS_ITEM)
                              .map(([k, l]) => `<option value="${k}" ${it.status_item === k ? 'selected' : ''}>${l}</option>`)
                              .join('')}
                           </select>`
                    }
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <h3 style="font-size:1.05rem;margin:0 0 0.65rem;">Pagamentos Recebidos (${pags.length})</h3>
        ${
          pags.length === 0
            ? '<p style="color:var(--texto-secundario);margin:0;">Nenhum pagamento registrado ainda.</p>'
            : `<div class="table-wrap">
                <table>
                  <thead><tr><th>Recibo</th><th>Data</th><th>Forma / Conta</th><th>Valor</th><th>Situação</th><th style="text-align:right;">Ações</th></tr></thead>
                  <tbody>
                    ${pags
                      .map(
                        (p) => `
                      <tr style="opacity:${p.estornado ? 0.6 : 1};">
                        <td style="font-weight:700;">#${p.numero_recibo || p.id}</td>
                        <td>${formatarDataBR(p.data_baixa_iso || p.data_baixa)}</td>
                        <td><strong>${escHtml(p.forma_pagamento_nome)}</strong> • ${escHtml(p.conta_financeira_nome || '')}</td>
                        <td class="valor-moeda">${formatarBRL(p.valor_bruto_centavos)}</td>
                        <td><span class="badge ${p.estornado ? 'badge-cancelado' : 'badge-pronto'}">${p.estornado ? 'ESTORNADO' : 'CONFIRMADO'}</span></td>
                        <td style="text-align:right;">
                          ${p.comprovante_url ? `<button type="button" class="btn btn-secundario btn-sm" data-ver-comp="${p.id}">Comprovante</button>` : ''}
                          ${!p.estornado ? `<button type="button" class="btn btn-perigo btn-sm" data-estornar-pg="${p.id}">Estornar</button>` : ''}
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </section>
    `;
  }

  function bindDetalheEvents() {
    const at = atendimentoAtivo;
    document.getElementById('det-fechar').onclick = () => { atendimentoAtivo = null; render(); };
    document.getElementById('det-pdf-orc').onclick = () => { modoPrint = { modoRecibo: false }; render(); };
    document.getElementById('det-pdf-rec').onclick = () => { modoPrint = { modoRecibo: true }; render(); };
    document.getElementById('det-editar').onclick = () => abrirModalOrcamento(at);
    document.getElementById('det-excluir')?.addEventListener('click', async () => {
      if (!window.confirm(`Deseja realmente excluir o Orçamento #${at.numero_sequencial}?`)) return;
      try {
        await apiFetch(`/api/atendimentos/${at.id}`, { method: 'DELETE' });
        atendimentoAtivo = null;
        sucesso = `Orçamento #${at.numero_sequencial} excluído.`;
        await carregarDados();
      } catch (e) {
        erro = e.message;
        render();
      }
    });
    document.getElementById('det-aprovar')?.addEventListener('click', async () => {
      try {
        atendimentoAtivo = await apiFetch(`/api/atendimentos/${at.id}/aprovar`, { method: 'POST', body: '{}' });
        sucesso = `Orçamento #${at.numero_sequencial} aprovado!`;
        await carregarDados();
      } catch (e) {
        erro = e.message;
        render();
      }
    });
    document.getElementById('det-baixa-entrada')?.addEventListener('click', () => abrirModalBaixa('SINAL'));
    document.getElementById('det-baixa-saldo')?.addEventListener('click', () => abrirModalBaixa('SALDO'));
    document.getElementById('det-sel-status').onchange = async (e) => {
      const novo = e.target.value;
      let motivo = null;
      if (novo === 'CANCELADO') {
        motivo = window.prompt('Motivo do cancelamento:');
        if (motivo === null) { render(); return; }
      }
      try {
        atendimentoAtivo = await apiFetch(`/api/atendimentos/${at.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: novo, motivo }),
        });
        await carregarDados();
      } catch (err) {
        erro = err.message;
        render();
      }
    };
    container.querySelectorAll('[data-item-st]').forEach((sel) => {
      sel.onchange = async () => {
        try {
          atendimentoAtivo = await apiFetch(`/api/atendimentos/${at.id}/itens/${sel.dataset.itemSt}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status_item: sel.value }),
          });
          await carregarDados();
        } catch (err) {
          erro = err.message;
          render();
        }
      };
    });
    container.querySelectorAll('[data-ver-comp]').forEach((btn) => {
      btn.onclick = () => {
        const pg = (at.pagamentos || []).find((x) => String(x.id) === btn.dataset.verComp);
        if (pg?.comprovante_url) abrirComprovanteModal(pg.comprovante_url, pg.comprovante_nome || 'Comprovante de recebimento');
      };
    });
    container.querySelectorAll('[data-estornar-pg]').forEach((btn) => {
      btn.onclick = async () => {
        const motivo = window.prompt('Motivo do estorno:');
        if (!motivo) return;
        try {
          await apiFetch(`/api/recebimentos/${btn.dataset.estornarPg}/estornar`, {
            method: 'POST',
            body: JSON.stringify({ motivo }),
          });
          atendimentoAtivo = await apiFetch(`/api/atendimentos/${at.id}`);
          await carregarDados();
        } catch (err) {
          erro = err.message;
          render();
        }
      };
    });
  }

  function abrirModalOrcamento(existente) {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '780px';
    dlg.style.width = '96%';
    const tiposInit = existente
      ? String(existente.tipo || 'CONSERTO_AJUSTE').split(',').map((s) => s.trim()).filter(Boolean)
      : ['CONSERTO_AJUSTE'];

    const form = {
      id: existente?.id || null,
      cliente_id: existente?.cliente_id ? String(existente.cliente_id) : (clientes[0]?.id ? String(clientes[0].id) : ''),
      tipos: tiposInit,
      data_prova: existente?.data_prova ? String(existente.data_prova).slice(0, 10) : '',
      data_entrega_prometida: existente?.data_entrega_prometida ? String(existente.data_entrega_prometida).slice(0, 10) : hojeISO(),
      desconto_tipo: existente?.desconto_tipo || 'NENHUM',
      desconto_input:
        existente?.desconto_tipo === 'VALOR'
          ? centavosParaReaisInput(existente.desconto_valor_informado)
          : existente?.desconto_tipo === 'PERCENTUAL'
          ? String(Number(existente.desconto_valor_informado || 0) / 100).replace('.', ',')
          : '',
      sinal_reais: centavosParaReaisInput(existente?.valor_sinal_sugerido_centavos),
      observacoes_cliente: existente?.observacoes_cliente || '',
      observacoes_internas: existente?.observacoes_internas || '',
    };

    let itens = existente?.itens?.length
      ? existente.itens.map((i) => ({
          tipo_peca: i.tipo_peca || 'Calça',
          descricao: i.descricao || '',
          quantidade: Number(i.quantidade || 1),
          valor_reais: centavosParaReaisInput(i.valor_unitario_centavos),
          status_item: i.status_item || 'PENDENTE',
          responsavel_id: i.responsavel_id || null,
        }))
      : [{ tipo_peca: 'Calça', descricao: '', quantidade: 1, valor_reais: '', status_item: 'PENDENTE', responsavel_id: null }];

    let pecasProntas = [];
    let buscaPp = '';
    let estoqueRes = [];
    let erroModal = null;

    function calcularTotais() {
      let sub = itens.reduce((acc, it) => acc + (it.status_item === 'CANCELADO' ? 0 : reaisInputParaCentavos(it.valor_reais) * Math.max(1, Number(it.quantidade || 1))), 0);
      if (!form.id && form.tipos.includes('VENDA_PRONTA')) {
        sub += pecasProntas.reduce((acc, pp) => acc + reaisInputParaCentavos(pp.valor_reais) * Math.max(1, Number(pp.quantidade || 1)), 0);
      }
      let desc = 0;
      let descInf = 0;
      if (form.desconto_tipo === 'VALOR') {
        descInf = reaisInputParaCentavos(form.desconto_input);
        desc = Math.min(sub, descInf);
      } else if (form.desconto_tipo === 'PERCENTUAL') {
        const pct = Math.min(100, Number(String(form.desconto_input || '0').replace(',', '.')) || 0);
        descInf = Math.round(pct * 100);
        desc = Math.round((sub * descInf) / 10000);
      }
      return { sub, desc, descInf, total: Math.max(0, sub - desc) };
    }

    function renderModal() {
      const { sub, desc, total } = calcularTotais();
      const temPp = !form.id && form.tipos.includes('VENDA_PRONTA');

      dlg.innerHTML = `
        <form id="m-orc-form" style="padding:1.5rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
            <h2 style="margin:0;">${form.id ? `Editar Orçamento #${existente.numero_sequencial}` : 'Novo orçamento'}</h2>
            <button type="button" id="m-orc-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
          ${erroModal ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.7rem;border-radius:8px;margin-block-end:0.85rem;">${escHtml(erroModal)}</div>` : ''}

          <div style="margin-block-end:1rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.35rem;">
              <label style="margin:0;">Cliente</label>
              <button type="button" id="m-orc-new-cli" class="btn btn-secundario btn-sm">Cadastrar cliente</button>
            </div>
            <select id="m-orc-cli" required>
              ${clientes.map((c) => `<option value="${c.id}" ${String(c.id) === form.cliente_id ? 'selected' : ''}>${escHtml(c.nome)} — ${escHtml(c.telefone_whatsapp)}</option>`).join('')}
            </select>
          </div>

          <div style="margin-block-end:1rem;">
            <label style="font-weight:700;display:block;margin-block-end:0.4rem;">Tipo</label>
            <div style="display:flex;gap:0.55rem;flex-wrap:wrap;margin-block-end:0.85rem;">
              ${[
                ['CONSERTO_AJUSTE', 'Conserto / Ajuste'],
                ['ENCOMENDA_SOB_MEDIDA', 'Encomenda Sob Medida'],
                ['VENDA_PRONTA', 'Peça pronta'],
              ]
                .map(([cod, lbl]) => {
                  const chk = form.tipos.includes(cod);
                  return `<label style="display:inline-flex;align-items:center;gap:0.4rem;padding:0.5rem 0.85rem;border-radius:10px;border:${chk ? '2px solid var(--verde-profundo)' : '1px solid var(--borda-forte)'};background:${chk ? 'var(--verde-salvia-claro)' : '#fff'};cursor:pointer;margin:0;">
                    <input type="checkbox" data-tipo-cb="${cod}" ${chk ? 'checked' : ''} style="width:17px;height:17px;min-height:17px;margin:0;" />
                    <span>${lbl}</span>
                  </label>`;
                })
                .join('')}
            </div>
            <div class="grid-2">
              <div><label>Data da Prova (Opcional)</label><input id="m-orc-prova" type="date" value="${escHtml(form.data_prova)}" /></div>
              <div><label>Entrega Prometida</label><input id="m-orc-ent" type="date" value="${escHtml(form.data_entrega_prometida)}" /></div>
            </div>
          </div>

          ${
            temPp
              ? `<div style="margin-block-end:1rem;padding:0.85rem;border-radius:10px;background:var(--verde-salvia-claro);border:1px solid var(--borda);">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.5rem;">
                    <strong style="color:var(--verde-profundo);">Peças prontas</strong>
                    <button type="button" id="m-pp-avulsa" class="btn btn-secundario btn-sm">Peça avulsa</button>
                  </div>
                  <input id="m-pp-busca" type="text" placeholder="Buscar peça do estoque por código ou descrição..." value="${escHtml(buscaPp)}" style="margin-block-end:0.5rem;" />
                  ${
                    buscaPp.trim()
                      ? `<div style="background:#fff;border:1px solid var(--borda);border-radius:8px;max-height:140px;overflow-y:auto;margin-block-end:0.5rem;">
                          ${
                            estoqueRes.length === 0
                              ? '<div style="padding:0.5rem;font-size:0.84rem;color:var(--texto-secundario);">Nenhuma peça disponível encontrada.</div>'
                              : estoqueRes
                                  .map(
                                    (p) => `<button type="button" data-add-est="${p.id}" style="width:100%;text-align:left;padding:0.45rem 0.7rem;border:none;border-bottom:1px solid var(--borda);background:transparent;cursor:pointer;display:flex;justify-content:space-between;">
                                      <span><strong>${escHtml(p.codigo)}</strong> — ${escHtml(p.tipo_peca_nome)} ${escHtml(p.descricao)} (${escHtml(p.tamanho)})</span>
                                      <strong>${formatarBRL(p.preco_venda_centavos)}</strong>
                                    </button>`
                                  )
                                  .join('')
                          }
                        </div>`
                      : ''
                  }
                  ${pecasProntas
                    .map((pp, i) =>
                      pp.produto_id
                        ? `<div style="display:grid;grid-template-columns:1fr 75px 100px auto;gap:0.45rem;align-items:center;background:#fff;padding:0.5rem;border-radius:8px;margin-block-start:0.4rem;">
                            <span style="font-size:0.85rem;"><strong>${escHtml(pp.codigo)}</strong> — ${escHtml(pp.tipo_peca_nome)} ${escHtml(pp.descricao)}</span>
                            <input type="number" min="1" max="${pp.qtd_disponivel || 1}" data-pp-qtd="${i}" value="${pp.quantidade}" />
                            <input type="text" data-pp-val="${i}" value="${escHtml(pp.valor_reais)}" />
                            <button type="button" class="btn btn-perigo btn-sm" data-pp-del="${i}">X</button>
                          </div>`
                        : `<div style="display:grid;grid-template-columns:90px 105px 1fr 70px 65px 95px auto;gap:0.4rem;align-items:center;background:#fff;padding:0.5rem;border-radius:8px;margin-block-start:0.4rem;">
                            <input type="text" placeholder="Código" data-pp-cod="${i}" value="${escHtml(pp.codigo)}" />
                            <input type="text" placeholder="Tipo" data-pp-tipo="${i}" value="${escHtml(pp.tipo_peca_nome)}" />
                            <input type="text" placeholder="Descrição" data-pp-desc="${i}" value="${escHtml(pp.descricao)}" />
                            <input type="text" placeholder="Tam" data-pp-tam="${i}" value="${escHtml(pp.tamanho)}" />
                            <input type="number" min="1" data-pp-qtd="${i}" value="${pp.quantidade}" />
                            <input type="text" placeholder="0,00" data-pp-val="${i}" value="${escHtml(pp.valor_reais)}" />
                            <button type="button" class="btn btn-perigo btn-sm" data-pp-del="${i}">X</button>
                          </div>`
                    )
                    .join('')}
                </div>`
              : ''
          }

          <div style="margin-block-end:1rem;">
            <strong style="display:block;margin-block-end:0.5rem;color:var(--verde-profundo);">Itens</strong>
            ${itens
              .map(
                (it, idx) => `
              <div style="background:var(--creme);padding:0.7rem;border-radius:10px;border:1px solid var(--borda);margin-block-end:0.6rem;">
                <div class="grid-3" style="margin-block-end:0.45rem;">
                  <div><label style="font-size:0.8rem;">Peça</label><input type="text" data-it-peca="${idx}" value="${escHtml(it.tipo_peca)}" /></div>
                  <div><label style="font-size:0.8rem;">Descrição</label><input type="text" data-it-desc="${idx}" value="${escHtml(it.descricao)}" /></div>
                  <div><label style="font-size:0.8rem;">Valor (R$)</label><input type="text" data-it-val="${idx}" value="${escHtml(it.valor_reais)}" /></div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div style="display:flex;align-items:center;gap:0.4rem;">
                    <label style="margin:0;font-size:0.8rem;">Qtd:</label>
                    <input type="number" min="1" data-it-qtd="${idx}" value="${it.quantidade}" style="width:70px;min-height:34px;" />
                  </div>
                  ${itens.length > 1 ? `<button type="button" class="btn btn-perigo btn-sm" data-it-del="${idx}">Remover</button>` : ''}
                </div>
              </div>`
              )
              .join('')}
            <button type="button" id="m-orc-add-it" class="btn btn-salvia btn-sm">Adicionar item</button>
          </div>

          <div class="grid-3" style="margin-block-end:1rem;">
            <div>
              <label>Desconto</label>
              <select id="m-orc-desc-tipo">
                <option value="NENHUM" ${form.desconto_tipo === 'NENHUM' ? 'selected' : ''}>Sem desconto</option>
                <option value="VALOR" ${form.desconto_tipo === 'VALOR' ? 'selected' : ''}>Valor (R$)</option>
                <option value="PERCENTUAL" ${form.desconto_tipo === 'PERCENTUAL' ? 'selected' : ''}>Percentual (%)</option>
              </select>
            </div>
            ${form.desconto_tipo !== 'NENHUM' ? `<div><label>${form.desconto_tipo === 'VALOR' ? 'Desconto (R$)' : 'Desconto (%)'}</label><input id="m-orc-desc-inp" type="text" value="${escHtml(form.desconto_input)}" /></div>` : ''}
            <div><label>Entrada (Opcional)</label><input id="m-orc-sinal" type="text" placeholder="0,00" value="${escHtml(form.sinal_reais)}" /></div>
          </div>

          <details ${form.observacoes_cliente || form.observacoes_internas ? 'open' : ''} style="margin-block-end:1rem;padding:0.7rem 0.9rem;border-radius:10px;background:var(--creme);border:1px solid var(--borda);">
            <summary style="cursor:pointer;font-weight:700;color:var(--verde-profundo);">Observações</summary>
            <div class="grid-2" style="margin-block-start:0.75rem;">
              <div><label>Observação (PDF)</label><textarea id="m-orc-obs-cli" rows="2">${escHtml(form.observacoes_cliente)}</textarea></div>
              <div><label>Observação interna</label><textarea id="m-orc-obs-int" rows="2">${escHtml(form.observacoes_internas)}</textarea></div>
            </div>
          </details>

          <div style="display:flex;justify-content:space-between;align-items:center;padding:0.9rem 1rem;border-radius:10px;background:var(--verde-profundo);color:#fff;">
            <div>
              <div id="m-orc-sub" style="font-size:0.8rem;opacity:0.85;">Subtotal: ${formatarBRL(sub)} ${desc > 0 ? `• Desconto: -${formatarBRL(desc)}` : ''}</div>
              <div id="m-orc-tot" style="font-size:1.25rem;font-weight:700;">Total: ${formatarBRL(total)}</div>
            </div>
            <div style="display:flex;gap:0.5rem;">
              <button type="button" id="m-orc-cancelar" class="btn btn-secundario">Cancelar</button>
              <button type="submit" class="btn btn-primario" style="background:var(--verde-salvia);color:var(--verde-profundo);">Salvar</button>
            </div>
          </div>
        </form>
      `;

      dlg.querySelector('#m-orc-fechar').onclick = () => dlg.close();
      dlg.querySelector('#m-orc-cancelar').onclick = () => dlg.close();
      dlg.querySelector('#m-orc-cli').onchange = (e) => { form.cliente_id = e.target.value; };
      dlg.querySelector('#m-orc-prova').onchange = (e) => { form.data_prova = e.target.value; };
      dlg.querySelector('#m-orc-ent').onchange = (e) => { form.data_entrega_prometida = e.target.value; };
      dlg.querySelectorAll('[data-tipo-cb]').forEach((cb) => {
        cb.onchange = () => {
          const cod = cb.dataset.tipoCb;
          if (form.tipos.includes(cod)) {
            if (form.tipos.length > 1) form.tipos = form.tipos.filter((x) => x !== cod);
          } else {
            form.tipos.push(cod);
          }
          renderModal();
        };
      });
      dlg.querySelector('#m-orc-new-cli').onclick = async () => {
        const nome = window.prompt('Nome da cliente:');
        if (!nome) return;
        const fone = window.prompt('WhatsApp da cliente:');
        if (!fone) return;
        try {
          const c = await apiFetch('/api/clientes', { method: 'POST', body: JSON.stringify({ nome, telefone_whatsapp: fone }) });
          clientes = await apiFetch('/api/clientes');
          form.cliente_id = String(c.id);
          renderModal();
        } catch (err) {
          erroModal = err.message;
          renderModal();
        }
      };

      function atualizarTotaisDOM() {
        const { sub: s, desc: d, total: t } = calcularTotais();
        const elSub = dlg.querySelector('#m-orc-sub');
        const elTot = dlg.querySelector('#m-orc-tot');
        if (elSub) elSub.textContent = `Subtotal: ${formatarBRL(s)}${d > 0 ? ` • Desconto: -${formatarBRL(d)}` : ''}`;
        if (elTot) elTot.textContent = `Total: ${formatarBRL(t)}`;
      }

      if (temPp) {
        dlg.querySelector('#m-pp-avulsa').onclick = () => {
          pecasProntas.push({ produto_id: null, codigo: `AV-${String(pecasProntas.length + 1).padStart(2, '0')}`, tipo_peca_nome: 'Vestido', descricao: '', tamanho: 'Único', quantidade: 1, valor_reais: '' });
          renderModal();
        };
        const inpBusca = dlg.querySelector('#m-pp-busca');
        inpBusca.oninput = async (e) => {
          buscaPp = e.target.value;
          if (buscaPp.trim()) {
            const res = await apiFetch(`/api/produtos?busca=${encodeURIComponent(buscaPp.trim())}`).catch(() => []);
            estoqueRes = (res || []).filter((p) => p.status !== 'INATIVA' && Number(p.quantidade_atual || 0) > 0 && (p.status === 'DISPONIVEL' || (p.status === 'RESERVADA' && String(p.reserva_cliente_id || '') === form.cliente_id))).slice(0, 8);
          } else {
            estoqueRes = [];
          }
          renderModal();
          const b2 = dlg.querySelector('#m-pp-busca');
          if (b2) { b2.focus(); b2.setSelectionRange(b2.value.length, b2.value.length); }
        };
        dlg.querySelectorAll('[data-add-est]').forEach((btn) => {
          btn.onclick = () => {
            const p = estoqueRes.find((x) => String(x.id) === btn.dataset.addEst);
            if (p && !pecasProntas.some((x) => x.produto_id === p.id)) {
              pecasProntas.push({ produto_id: Number(p.id), codigo: p.codigo, tipo_peca_nome: p.tipo_peca_nome, descricao: p.descricao, tamanho: p.tamanho, quantidade: 1, qtd_disponivel: Number(p.quantidade_atual || 1), valor_reais: centavosParaReaisInput(p.preco_venda_centavos) });
            }
            buscaPp = '';
            renderModal();
          };
        });
        dlg.querySelectorAll('[data-pp-qtd]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppQtd)].quantidade = Math.max(1, Number(e.target.value || 1)); atualizarTotaisDOM(); }; });
        dlg.querySelectorAll('[data-pp-val]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppVal)].valor_reais = e.target.value; atualizarTotaisDOM(); }; });
        dlg.querySelectorAll('[data-pp-cod]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppCod)].codigo = e.target.value; }; });
        dlg.querySelectorAll('[data-pp-tipo]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppTipo)].tipo_peca_nome = e.target.value; }; });
        dlg.querySelectorAll('[data-pp-desc]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppDesc)].descricao = e.target.value; }; });
        dlg.querySelectorAll('[data-pp-tam]').forEach((i) => { i.oninput = (e) => { pecasProntas[Number(i.dataset.ppTam)].tamanho = e.target.value; }; });
        dlg.querySelectorAll('[data-pp-del]').forEach((b) => { b.onclick = () => { pecasProntas.splice(Number(b.dataset.ppDel), 1); renderModal(); }; });
      }

      dlg.querySelectorAll('[data-it-peca]').forEach((i) => { i.oninput = (e) => { itens[Number(i.dataset.itPeca)].tipo_peca = e.target.value; }; });
      dlg.querySelectorAll('[data-it-desc]').forEach((i) => { i.oninput = (e) => { itens[Number(i.dataset.itDesc)].descricao = e.target.value; }; });
      dlg.querySelectorAll('[data-it-val]').forEach((i) => { i.oninput = (e) => { itens[Number(i.dataset.itVal)].valor_reais = e.target.value; atualizarTotaisDOM(); }; });
      dlg.querySelectorAll('[data-it-qtd]').forEach((i) => { i.oninput = (e) => { itens[Number(i.dataset.itQtd)].quantidade = Math.max(1, Number(e.target.value || 1)); atualizarTotaisDOM(); }; });
      dlg.querySelectorAll('[data-it-del]').forEach((b) => { b.onclick = () => { itens.splice(Number(b.dataset.itDel), 1); renderModal(); }; });
      dlg.querySelector('#m-orc-add-it').onclick = () => { itens.push({ tipo_peca: 'Calça', descricao: '', quantidade: 1, valor_reais: '', status_item: 'PENDENTE', responsavel_id: null }); renderModal(); };

      dlg.querySelector('#m-orc-desc-tipo').onchange = (e) => { form.desconto_tipo = e.target.value; renderModal(); };
      dlg.querySelector('#m-orc-desc-inp')?.addEventListener('input', (e) => { form.desconto_input = e.target.value; atualizarTotaisDOM(); });
      dlg.querySelector('#m-orc-sinal').oninput = (e) => { form.sinal_reais = e.target.value; };
      dlg.querySelector('#m-orc-obs-cli').oninput = (e) => { form.observacoes_cliente = e.target.value; };
      dlg.querySelector('#m-orc-obs-int').oninput = (e) => { form.observacoes_internas = e.target.value; };

      dlg.querySelector('#m-orc-form').onsubmit = async (e) => {
        e.preventDefault();
        const itensVal = itens.filter((it) => it.descricao.trim() !== '');
        const ppVal = temPp ? pecasProntas : [];
        if (itensVal.length === 0 && ppVal.length === 0) {
          erroModal = 'Adicione pelo menos 1 item ou peça pronta.';
          renderModal();
          return;
        }
        const { descInf } = calcularTotais();
        const payload = {
          cliente_id: Number(form.cliente_id),
          tipo: form.tipos.join(','),
          data_prova: form.data_prova || null,
          data_entrega_prometida: form.data_entrega_prometida || null,
          desconto_tipo: form.desconto_tipo,
          desconto_valor_informado: descInf,
          valor_sinal_sugerido_centavos: reaisInputParaCentavos(form.sinal_reais),
          observacoes_cliente: form.observacoes_cliente,
          observacoes_internas: form.observacoes_internas,
          itens: itensVal.map((i) => ({
            tipo_peca: i.tipo_peca,
            descricao: i.descricao,
            quantidade: Number(i.quantidade || 1),
            valor_unitario_centavos: reaisInputParaCentavos(i.valor_reais),
            status_item: i.status_item,
            responsavel_id: i.responsavel_id,
          })),
          pecas_prontas: ppVal.map((pp) => ({
            produto_id: pp.produto_id,
            codigo: pp.codigo,
            tipo_peca_nome: pp.tipo_peca_nome,
            descricao: pp.descricao,
            tamanho: pp.tamanho,
            quantidade: Number(pp.quantidade || 1),
            preco_unitario_centavos: reaisInputParaCentavos(pp.valor_reais),
          })),
        };
        try {
          const salvo = form.id
            ? await apiFetch(`/api/atendimentos/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) })
            : await apiFetch('/api/atendimentos', { method: 'POST', body: JSON.stringify(payload) });
          dlg.close();
          dlg.remove();
          atendimentoAtivo = salvo;
          sucesso = form.id ? `Orçamento #${salvo.numero_sequencial} atualizado!` : `Orçamento #${salvo.numero_sequencial} criado!`;
          await carregarDados();
        } catch (err) {
          erroModal = err.message;
          renderModal();
        }
      };
    }

    document.body.appendChild(dlg);
    renderModal();
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  function abrirModalBaixa(modoInicial) {
    const at = atendimentoAtivo;
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '720px';
    dlg.style.width = '96%';
    const formas = appState.catalogos.formas_pagamento || [];
    const contas = appState.catalogos.contas_financeiras || [];
    const formaPadrao = formas[0]?.id || 1;
    const contaPadrao = formas[0]?.conta_destino_padrao_id || contas[0]?.id || 1;
    const sug =
      modoInicial === 'SINAL' && at.valor_pago_centavos === 0 && Number(at.valor_sinal_sugerido_centavos || 0) > 0
        ? Math.min(at.saldo_restante_centavos, at.valor_sinal_sugerido_centavos)
        : at.saldo_restante_centavos;

    let dataBaixa = hojeISO();
    let comprovante = null;
    let erroModal = null;
    const linhas = [
      {
        forma_pagamento_id: String(formaPadrao),
        conta_financeira_id: String(contaPadrao),
        valor_reais: centavosParaReaisInput(sug),
        parcelas_cartao: 1,
        tipo_parcela: modoInicial === 'SINAL' && sug < at.saldo_restante_centavos ? 'SINAL' : 'SALDO_FINAL',
      },
    ];

    function renderModal() {
      dlg.innerHTML = `
        <form id="m-baixa-form" style="padding:1.5rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
            <h2 style="margin:0;">Receber Pagamento — Orçamento #${at.numero_sequencial}</h2>
            <button type="button" id="m-b-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
          ${erroModal ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.7rem;border-radius:8px;margin-block-end:0.85rem;">${escHtml(erroModal)}</div>` : ''}

          <div style="margin-block-end:0.85rem;">
            <label>Data da Baixa</label>
            <input id="m-b-data" type="date" required value="${escHtml(dataBaixa)}" style="max-width:220px;" />
          </div>

          ${linhas
            .map(
              (l, idx) => {
                const fSel = formas.find((f) => String(f.id) === String(l.forma_pagamento_id));
                const mostraTaxa = ehFormaCartao(fSel);
                return `
            <div style="background:var(--creme);padding:0.85rem;border-radius:10px;border:1px solid var(--borda-forte);margin-block-end:0.75rem;">
              <div class="grid-4">
                <div>
                  <label>Forma de Pagamento</label>
                  <select data-b-forma="${idx}">
                    ${formas.map((f) => `<option value="${f.id}" ${String(f.id) === String(l.forma_pagamento_id) ? 'selected' : ''}>${escHtml(f.nome)}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label>Conta de Destino</label>
                  <select data-b-conta="${idx}">
                    ${contas.map((c) => `<option value="${c.id}" ${String(c.id) === String(l.conta_financeira_id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label>Referente a</label>
                  <select data-b-tipo="${idx}">
                    <option value="SINAL" ${l.tipo_parcela === 'SINAL' ? 'selected' : ''}>Sinal / Entrada</option>
                    <option value="PARCIAL" ${l.tipo_parcela === 'PARCIAL' ? 'selected' : ''}>Parcial</option>
                    <option value="SALDO_FINAL" ${l.tipo_parcela === 'SALDO_FINAL' ? 'selected' : ''}>Quitação</option>
                    <option value="INTEGRAL" ${l.tipo_parcela === 'INTEGRAL' ? 'selected' : ''}>Integral</option>
                  </select>
                </div>
                <div>
                  <label>Valor (R$)</label>
                  <input type="text" data-b-val="${idx}" required value="${escHtml(l.valor_reais)}" />
                </div>
              </div>
              ${
                mostraTaxa
                  ? `<div style="margin-block-start:0.65rem;max-width:240px;">
                      <label style="font-size:0.84rem;">Taxa da máquina (R$ — opcional)</label>
                      <input type="text" data-b-taxa="${idx}" placeholder="0,00 (em branco = sem taxa)" value="${escHtml(l.taxa_reais || '')}" />
                    </div>`
                  : ''
              }
            </div>`;
              }
            )
            .join('')}

          <div style="margin-block-end:1rem;">
            <label>Comprovante (opcional)</label>
            <input id="m-b-comp" type="file" accept="image/*,.pdf" />
            ${comprovante ? `<div style="font-size:0.82rem;color:var(--cor-sucesso);margin-block-start:0.25rem;">Anexado: ${escHtml(comprovante.nome)}</div>` : ''}
          </div>

          <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
            <button type="button" id="m-b-cancelar" class="btn btn-secundario">Cancelar</button>
            <button type="submit" class="btn btn-primario">Confirmar Recebimento</button>
          </div>
        </form>
      `;

      dlg.querySelector('#m-b-fechar').onclick = () => dlg.close();
      dlg.querySelector('#m-b-cancelar').onclick = () => dlg.close();
      dlg.querySelector('#m-b-data').onchange = (e) => { dataBaixa = e.target.value; };
      dlg.querySelectorAll('[data-b-forma]').forEach((s) => {
        s.onchange = (e) => {
          const idx = Number(s.dataset.bForma);
          linhas[idx].forma_pagamento_id = e.target.value;
          const fObj = formas.find((f) => String(f.id) === String(e.target.value));
          if (fObj?.conta_destino_padrao_id) {
            linhas[idx].conta_financeira_id = String(fObj.conta_destino_padrao_id);
          }
          renderModal();
        };
      });
      dlg.querySelectorAll('[data-b-conta]').forEach((s) => {
        s.onchange = (e) => { linhas[Number(s.dataset.bConta)].conta_financeira_id = e.target.value; };
      });
      dlg.querySelectorAll('[data-b-tipo]').forEach((s) => {
        s.onchange = (e) => { linhas[Number(s.dataset.bTipo)].tipo_parcela = e.target.value; };
      });
      dlg.querySelectorAll('[data-b-val]').forEach((i) => {
        i.oninput = (e) => { linhas[Number(i.dataset.bVal)].valor_reais = e.target.value; };
      });
      dlg.querySelectorAll('[data-b-taxa]').forEach((i) => {
        i.oninput = (e) => { linhas[Number(i.dataset.bTaxa)].taxa_reais = e.target.value; };
      });
      dlg.querySelector('#m-b-comp').onchange = async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          comprovante = await lerArquivoComoDataUrl(f);
          renderModal();
        } catch (err) {
          erroModal = err.message;
          renderModal();
        }
      };

      dlg.querySelector('#m-baixa-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const payload = {
            chave_idempotencia: gerarChaveIdempotencia(`rec-${at.id}`),
            pagamentos: linhas.map((l) => ({
              forma_pagamento_id: Number(l.forma_pagamento_id),
              conta_financeira_id: Number(l.conta_financeira_id),
              valor_bruto_centavos: reaisInputParaCentavos(l.valor_reais),
              taxa_centavos: l.taxa_reais && l.taxa_reais.trim() ? reaisInputParaCentavos(l.taxa_reais) : 0,
              parcelas_cartao: Number(l.parcelas_cartao || 1),
              tipo_parcela: l.tipo_parcela,
              data_baixa: dataBaixa,
              comprovante_url: comprovante?.url || null,
              comprovante_nome: comprovante?.nome || null,
            })),
          };
          atendimentoAtivo = await apiFetch(`/api/atendimentos/${at.id}/recebimentos`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          dlg.close();
          dlg.remove();
          sucesso = 'Recebimento registrado com sucesso!';
          await carregarDados();
        } catch (err) {
          erroModal = err.message;
          renderModal();
        }
      };
    }

    document.body.appendChild(dlg);
    renderModal();
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  if (appState.atendimentoPreId) {
    const preId = appState.atendimentoPreId;
    appState.atendimentoPreId = null;
    abrirDetalhe(preId).then(carregarDados);
  } else if (appState.clientePreSelecionado) {
    const cli = appState.clientePreSelecionado;
    appState.clientePreSelecionado = null;
    carregarDados().then(() => abrirModalOrcamento({ cliente_id: cli.id, itens: [] }));
  } else {
    carregarDados();
  }
}
