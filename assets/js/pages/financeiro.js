import {
  apiFetch,
  escHtml,
  formatarBRL,
  reaisInputParaCentavos,
  centavosParaReaisInput,
  formatarDataBR,
  hojeISO,
  lerArquivoComoDataUrl,
  abrirComprovanteModal,
  ehFormaCartao,
  gerarChaveIdempotencia,
} from '../api.js';

const LABELS_STATUS = {
  PENDENTE: 'Pendente',
  PAGO_PARCIAL: 'Parcial',
  PAGO: 'Pago',
  ATRASADO: 'Atrasado',
  CANCELADO: 'Cancelado',
  ESTORNADO: 'Estornado',
  ABERTO: 'Em aberto',
  QUITADO: 'Quitado',
  VENCIDO: 'Vencido',
  RECEBIDO: 'Recebido',
};

const LABELS_TIPO_CONTA = {
  CAIXA_FISICO: 'Caixa físico',
  CARTEIRA_PIX: 'PIX / Digital',
  CONTA_CORRENTE: 'Conta bancária',
  CONTA_BANCARIA: 'Conta bancária',
  MAQUININHA: 'Maquininha',
  MAQUININHA_CARTAO: 'Maquininha',
};

function badgeStatus(status) {
  const s = String(status || '').toUpperCase();
  if (['PAGO', 'QUITADO', 'RECEBIDO'].includes(s)) return 'badge badge-pronto';
  if (['ATRASADO', 'VENCIDO', 'CANCELADO', 'ESTORNADO'].includes(s)) return 'badge badge-cancelado';
  if (['PAGO_PARCIAL'].includes(s)) return 'badge badge-orcamento';
  return 'badge badge-aprovado';
}

export function renderFinanceiroPage(container, appState, modoInicial = 'DESPESAS', helpers = {}) {
  const isCaixa = modoInicial === 'CAIXA';

  const state = {
    subTab: isCaixa ? 'CAIXA' : 'PAGAR',
    // Filtros Contas a Pagar
    pagarBusca: '',
    pagarStatus: 'TODOS',
    pagarCategoriaId: '',
    pagarDataInicio: '',
    pagarDataFim: '',
    // Filtros Contas a Receber
    receberBusca: '',
    receberStatus: 'TODOS',
    receberDataInicio: '',
    receberDataFim: '',
    // Filtros Caixa
    caixaDataInicio: '',
    caixaDataFim: '',
    caixaContaId: '',
    // Dados
    despesas: [],
    resumoPagar: {},
    contasAReceber: [],
    resumoReceber: {},
    resumoCaixa: {},
    contas: [],
    movimentosCaixa: [],
    formasPagamento: [],
    categorias: [],
    credores: [],
    funcionarios: [],
    carregando: false,
    erro: null,
    sucesso: null,
  };

  async function carregarAuxiliares() {
    state.contas = appState.catalogos?.contas_financeiras || state.contas || [];
    state.formasPagamento = appState.catalogos?.formas_pagamento || state.formasPagamento || [];
    state.categorias = appState.catalogos?.categorias_financeiras || appState.catalogos?.categorias || state.categorias || [];
    state.funcionarios = appState.catalogos?.funcionarios || state.funcionarios || [];
    state.credores = appState.catalogos?.credores || state.credores || [];
    try {
      const credores = await apiFetch('/api/credores');
      if (Array.isArray(credores)) state.credores = credores;
    } catch {
      // mantém catálogos da sessão
    }
  }

  async function carregarDados() {
    state.carregando = true;
    state.erro = null;
    render();
    try {
      await carregarAuxiliares();

      if (state.subTab === 'PAGAR') {
        const qs = new URLSearchParams();
        if (state.pagarBusca.trim()) qs.set('busca', state.pagarBusca.trim());
        if (state.pagarStatus && state.pagarStatus !== 'TODOS') qs.set('status', state.pagarStatus);
        if (state.pagarCategoriaId) qs.set('categoria_id', state.pagarCategoriaId);
        if (state.pagarDataInicio) qs.set('data_inicio', state.pagarDataInicio);
        if (state.pagarDataFim) qs.set('data_fim', state.pagarDataFim);
        const query = qs.toString();
        const data = await apiFetch(`/api/financeiro/despesas${query ? `?${query}` : ''}`);
        state.despesas = data.despesas || [];
        state.resumoPagar = data.resumo || {};
      } else if (state.subTab === 'RECEBER') {
        const qs = new URLSearchParams();
        if (state.receberBusca.trim()) qs.set('busca', state.receberBusca.trim());
        if (state.receberStatus && state.receberStatus !== 'TODOS') qs.set('status', state.receberStatus);
        if (state.receberDataInicio) qs.set('data_inicio', state.receberDataInicio);
        if (state.receberDataFim) qs.set('data_fim', state.receberDataFim);
        const query = qs.toString();
        const data = await apiFetch(`/api/financeiro/contas-a-receber${query ? `?${query}` : ''}`);
        state.contasAReceber = data.contas_a_receber || [];
        state.resumoReceber = data.resumo || {};
      } else {
        const qs = new URLSearchParams();
        if (state.caixaDataInicio) qs.set('data_inicio', state.caixaDataInicio);
        if (state.caixaDataFim) qs.set('data_fim', state.caixaDataFim);
        if (state.caixaContaId) qs.set('conta_id', state.caixaContaId);
        const query = qs.toString();
        const data = await apiFetch(`/api/financeiro/resumo${query ? `?${query}` : ''}`);
        state.resumoCaixa = data.resumo || {};
        state.contas = data.contas || state.contas || [];
        state.movimentosCaixa = data.movimentos_caixa || [];
      }
    } catch (err) {
      state.erro = err.message || 'Erro ao carregar dados financeiros.';
    } finally {
      state.carregando = false;
      render();
    }
  }

  function renderHeader() {
    if (isCaixa) {
      return `
        <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
          <div>
            <h1 style="margin:0;font-size:1.75rem;">Caixa</h1>
            <p style="margin:0.2rem 0 0;color:var(--texto-secundario);font-size:0.92rem;">
              Saldos em tempo real, movimentações, sangria, suprimento e transferências
            </p>
          </div>
          <div style="display:flex;gap:0.65rem;flex-wrap:wrap;">
            <button type="button" id="btn-nova-conta" class="btn btn-secundario">Nova conta</button>
            <button type="button" id="btn-novo-movimento" class="btn btn-primario">Registrar movimento</button>
          </div>
        </header>
      `;
    }

    return `
      <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
        <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;">
          <h1 style="margin:0;font-size:1.75rem;">Financeiro</h1>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${state.subTab === 'PAGAR' ? 'btn-primario' : 'btn-secundario'}" data-tab="PAGAR">Contas a pagar</button>
            <button type="button" class="btn btn-sm ${state.subTab === 'RECEBER' ? 'btn-primario' : 'btn-secundario'}" data-tab="RECEBER">Contas a receber</button>
          </div>
        </div>
        <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          ${state.subTab === 'PAGAR' ? '<button type="button" id="btn-nova-categoria" class="btn btn-secundario">Nova categoria</button><button type="button" id="btn-nova-despesa" class="btn btn-primario">Nova conta a pagar</button>' : ''}
        </div>
      </header>
    `;
  }

  function renderPagar() {
    const r = state.resumoPagar || {};
    return `
      <div class="grid-4" style="margin-block-end:1.25rem;">
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Total previsto</div>
          <div class="valor-moeda" style="font-size:1.35rem;margin-block-start:0.25rem;">${formatarBRL(r.total_previsto_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Total pago</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-sucesso);margin-block-start:0.25rem;">${formatarBRL(r.total_pago_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Pendente</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-alerta);margin-block-start:0.25rem;">${formatarBRL(r.total_pendente_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Atrasado</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-perigo);margin-block-start:0.25rem;">${formatarBRL(r.total_atrasado_centavos || 0)}</div>
        </div>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <form id="form-filtro-pagar" style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:2 1 200px;">
            <label style="font-size:0.84rem;">Buscar</label>
            <input type="search" id="pagar-busca" placeholder="Descrição ou credor..." value="${escHtml(state.pagarBusca)}" />
          </div>
          <div style="flex:1 1 150px;">
            <label style="font-size:0.84rem;">Status</label>
            <select id="pagar-status">
              <option value="TODOS" ${state.pagarStatus === 'TODOS' ? 'selected' : ''}>Todos</option>
              <option value="PENDENTE" ${state.pagarStatus === 'PENDENTE' ? 'selected' : ''}>Pendente / Em aberto</option>
              <option value="PARCIAL" ${state.pagarStatus === 'PARCIAL' ? 'selected' : ''}>Parcial</option>
              <option value="PAGO" ${state.pagarStatus === 'PAGO' ? 'selected' : ''}>Pago</option>
              <option value="ATRASADO" ${state.pagarStatus === 'ATRASADO' ? 'selected' : ''}>Atrasado</option>
            </select>
          </div>
          <div style="flex:1 1 160px;">
            <label style="font-size:0.84rem;">Categoria</label>
            <select id="pagar-categoria">
              <option value="">Todas</option>
              ${state.categorias
                .filter((c) => !c.tipo || c.tipo === 'DESPESA')
                .map((c) => `<option value="${c.id}" ${String(state.pagarCategoriaId) === String(c.id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`)
                .join('')}
            </select>
          </div>
          <div style="flex:0 1 150px;">
            <label style="font-size:0.84rem;">De</label>
            <input type="date" id="pagar-inicio" value="${escHtml(state.pagarDataInicio)}" />
          </div>
          <div style="flex:0 1 150px;">
            <label style="font-size:0.84rem;">Até</label>
            <input type="date" id="pagar-fim" value="${escHtml(state.pagarDataFim)}" />
          </div>
          <button type="submit" class="btn btn-primario btn-sm">Filtrar</button>
        </form>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Lançamento</th>
                <th>Vencimento</th>
                <th>Pagamento</th>
                <th>Descrição</th>
                <th>Credor / Categoria</th>
                <th>Valor</th>
                <th>Pago</th>
                <th>Status</th>
                <th style="text-align:right;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${
                state.despesas.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;color:var(--texto-secundario);">Nenhuma conta a pagar encontrada.</td></tr>'
                  : state.despesas
                      .map((d) => {
                        const stExib = String(d.status_exibicao || d.status || '').toUpperCase();
                        const podeBaixa = !['PAGO', 'CANCELADO', 'ESTORNADO'].includes(stExib);
                        const podeEstornar = ['PAGO', 'PARCIAL', 'PAGO_PARCIAL'].includes(stExib);
                        const dtLanc = d.data_lancamento_iso || d.data_competencia || d.criado_em;
                        const dtBaixa = d.data_baixa_iso || d.data_baixa;
                        return `
                          <tr>
                            <td>${dtLanc ? formatarDataBR(dtLanc) : '—'}</td>
                            <td>${formatarDataBR(d.data_vencimento_iso || d.data_vencimento)}</td>
                            <td>${dtBaixa ? formatarDataBR(dtBaixa) : '—'}</td>
                            <td>
                              <strong>${escHtml(d.descricao)}</strong>
                              ${d.parcela_numero ? `<div style="font-size:0.8rem;color:var(--texto-secundario);">Parcela ${d.parcela_numero}/${d.total_parcelas || d.parcela_numero}</div>` : ''}
                            </td>
                            <td>
                              <div>${escHtml(d.credor_nome || d.beneficiario_nome || '—')}</div>
                              <div style="font-size:0.8rem;color:var(--texto-secundario);">${escHtml(d.categoria_nome || 'Sem categoria')}</div>
                            </td>
                            <td class="valor-moeda">${formatarBRL(d.valor_total_centavos || 0)}</td>
                            <td class="valor-moeda">${formatarBRL(d.valor_ja_pago_centavos ?? d.valor_pago_centavos ?? 0)}</td>
                            <td><span class="${badgeStatus(stExib)}">${escHtml(LABELS_STATUS[stExib] || stExib)}</span></td>
                            <td>
                              <div style="display:flex;gap:0.4rem;align-items:center;justify-content:flex-end;flex-wrap:nowrap;">
                                ${podeBaixa ? `<button type="button" class="btn btn-sm btn-primario btn-baixa-despesa" data-id="${d.id}" style="min-height:32px;padding:0.25rem 0.65rem;font-size:0.82rem;">Dar baixa</button>` : ''}
                                <details class="kebab-menu">
                                  <summary aria-label="Mais ações" style="min-height:32px;min-width:32px;padding:0.2rem 0.45rem;">⋮</summary>
                                  <div class="kebab-dropdown">
                                    <button type="button" class="kebab-item btn-editar-despesa" data-id="${d.id}">Editar</button>
                                    ${d.comprovante_url ? `<button type="button" class="kebab-item btn-ver-comp-despesa" data-id="${d.id}">Ver comprovante</button>` : ''}
                                    <button type="button" class="kebab-item btn-comp-despesa" data-id="${d.id}">${d.comprovante_url ? 'Trocar comprovante' : 'Anexar comprovante'}</button>
                                    ${podeEstornar ? `<button type="button" class="kebab-item kebab-item-perigo btn-estornar-despesa" data-id="${d.id}">Estornar</button>` : ''}
                                  </div>
                                </details>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderReceber() {
    const r = state.resumoReceber || {};
    return `
      <div class="grid-4" style="margin-block-end:1.25rem;">
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Total previsto</div>
          <div class="valor-moeda" style="font-size:1.35rem;margin-block-start:0.25rem;">${formatarBRL(r.total_previsto_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Recebido</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-sucesso);margin-block-start:0.25rem;">${formatarBRL(r.total_recebido_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">A receber</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-alerta);margin-block-start:0.25rem;">${formatarBRL(r.total_a_receber_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Vencido</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-perigo);margin-block-start:0.25rem;">${formatarBRL(r.total_vencido_centavos || 0)}</div>
        </div>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <form id="form-filtro-receber" style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:2 1 220px;">
            <label style="font-size:0.84rem;">Buscar cliente ou código</label>
            <input type="search" id="receber-busca" placeholder="Nome do cliente, OS ou produto..." value="${escHtml(state.receberBusca)}" />
          </div>
          <div style="flex:1 1 150px;">
            <label style="font-size:0.84rem;">Status</label>
            <select id="receber-status">
              <option value="TODOS" ${state.receberStatus === 'TODOS' ? 'selected' : ''}>Todos</option>
              <option value="PENDENTE" ${state.receberStatus === 'PENDENTE' ? 'selected' : ''}>Em aberto (Pendente/Parcial/Atrasado)</option>
              <option value="PARCIAL" ${state.receberStatus === 'PARCIAL' ? 'selected' : ''}>Parcial</option>
              <option value="ATRASADO" ${state.receberStatus === 'ATRASADO' ? 'selected' : ''}>Vencido / Atrasado</option>
              <option value="PAGO" ${state.receberStatus === 'PAGO' ? 'selected' : ''}>Quitado / Pago</option>
            </select>
          </div>
          <div style="flex:0 1 150px;">
            <label style="font-size:0.84rem;">De</label>
            <input type="date" id="receber-inicio" value="${escHtml(state.receberDataInicio)}" />
          </div>
          <div style="flex:0 1 150px;">
            <label style="font-size:0.84rem;">Até</label>
            <input type="date" id="receber-fim" value="${escHtml(state.receberDataFim)}" />
          </div>
          <button type="submit" class="btn btn-primario btn-sm">Filtrar</button>
        </form>
      </div>

      <div class="card">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Lançamento</th>
                <th>Vencimento</th>
                <th>Recebimento</th>
                <th>Origem / Cliente</th>
                <th>Total</th>
                <th>Recebido</th>
                <th>Saldo</th>
                <th>Status</th>
                <th style="text-align:right;">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${
                state.contasAReceber.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;color:var(--texto-secundario);">Nenhuma conta a receber encontrada.</td></tr>'
                  : state.contasAReceber
                      .map((c, idx) => {
                        const recebido = Number(c.valor_ja_pago_centavos ?? c.valor_recebido_centavos ?? 0);
                        const saldo = Math.max(0, Number(c.valor_saldo_centavos ?? ((c.valor_total_centavos || 0) - recebido)));
                        const stUpper = String(c.status_exibicao || c.status || '').toUpperCase();
                        const quitado = saldo <= 0 || ['PAGO', 'QUITADO', 'RECEBIDO'].includes(stUpper);
                        const clienteNome = c.atendimento_cliente_nome || c.venda_cliente_nome || c.cliente_nome || 'Cliente';
                        const origemTexto = c.atendimento_numero
                          ? `OS #${c.atendimento_numero}${c.descricao ? ` — ${c.descricao}` : ''}`
                          : c.venda_numero
                            ? `Venda #${c.venda_numero}${c.descricao ? ` — ${c.descricao}` : ''}`
                            : (c.descricao || c.codigo || c.origem || '');
                        const dtLanc = c.data_lancamento_iso || c.data_competencia || c.criado_em;
                        const dtBaixa = c.data_baixa_iso || c.data_baixa || c.pagamentos_ativos?.[0]?.data_baixa_iso;
                        return `
                          <tr>
                            <td>${dtLanc ? formatarDataBR(dtLanc) : '—'}</td>
                            <td>${formatarDataBR(c.data_vencimento_iso || c.data_vencimento || c.data_referencia)}</td>
                            <td>${dtBaixa ? formatarDataBR(dtBaixa) : '—'}</td>
                            <td>
                              <strong>${escHtml(clienteNome)}</strong>
                              <div style="font-size:0.8rem;color:var(--texto-secundario);">${escHtml(origemTexto)}</div>
                            </td>
                            <td class="valor-moeda">${formatarBRL(c.valor_total_centavos || 0)}</td>
                            <td class="valor-moeda" style="color:var(--cor-sucesso);">${formatarBRL(recebido)}</td>
                            <td class="valor-moeda">${formatarBRL(saldo)}</td>
                            <td><span class="${badgeStatus(stUpper)}">${escHtml(LABELS_STATUS[stUpper] || stUpper)}</span></td>
                            <td>
                              <div style="display:flex;gap:0.4rem;align-items:center;justify-content:flex-end;flex-wrap:nowrap;">
                                ${!quitado ? `<button type="button" class="btn btn-sm btn-primario btn-baixa-receber" data-idx="${idx}" style="min-height:32px;padding:0.25rem 0.65rem;font-size:0.82rem;">Dar baixa</button>` : ''}
                                <details class="kebab-menu">
                                  <summary aria-label="Mais ações" style="min-height:32px;min-width:32px;padding:0.2rem 0.45rem;">⋮</summary>
                                  <div class="kebab-dropdown">
                                    <button type="button" class="kebab-item btn-editar-receber" data-idx="${idx}">Editar</button>
                                    ${c.comprovante_url ? `<button type="button" class="kebab-item btn-ver-comp-receber" data-idx="${idx}">Ver comprovante</button>` : ''}
                                    ${c.ultimo_pagamento_id ? `<button type="button" class="kebab-item btn-comp-receber" data-idx="${idx}">${c.comprovante_url ? 'Trocar comprovante' : 'Anexar comprovante'}</button>` : ''}
                                    ${c.ultimo_pagamento_id ? `<button type="button" class="kebab-item kebab-item-perigo btn-estornar-receber" data-idx="${idx}">Estornar</button>` : ''}
                                  </div>
                                </details>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderCaixa() {
    const r = state.resumoCaixa || {};
    const movimentos = state.movimentosCaixa || [];
    return `
      <div class="grid-4" style="margin-block-end:1.25rem;">
        <div class="card card-salvia">
          <div style="font-size:0.84rem;color:var(--verde-profundo);font-weight:700;">Saldo total nas contas</div>
          <div class="valor-moeda" style="font-size:1.45rem;color:var(--verde-profundo);margin-block-start:0.25rem;">${formatarBRL(r.saldo_total_contas_centavos || 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Entradas no período</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-sucesso);margin-block-start:0.25rem;">${formatarBRL(r.total_recebido_bruto_centavos ?? r.total_recebido_centavos ?? 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Despesas pagas no período</div>
          <div class="valor-moeda" style="font-size:1.35rem;color:var(--cor-perigo);margin-block-start:0.25rem;">${formatarBRL(r.total_despesas_pagas_centavos ?? r.total_pago_centavos ?? 0)}</div>
        </div>
        <div class="card">
          <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">Resultado líquido</div>
          <div class="valor-moeda" style="font-size:1.35rem;margin-block-start:0.25rem;">${formatarBRL(r.resultado_liquido_centavos || 0)}</div>
        </div>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <h2 style="font-size:1.15rem;margin-block-end:0.85rem;">Contas financeiras</h2>
        <div class="grid-3">
          ${state.contas
            .map((ct) => {
              const saldo = Number(ct.saldo_atual_centavos || 0);
              return `
                <div class="card" style="background:var(--creme);display:flex;flex-direction:column;gap:0.35rem;">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                    <div>
                      <div style="font-weight:700;color:var(--verde-profundo);">${escHtml(ct.nome)}</div>
                      <div style="font-size:0.8rem;color:var(--texto-secundario);">${escHtml(LABELS_TIPO_CONTA[ct.tipo] || ct.tipo || 'Conta')}</div>
                    </div>
                    ${saldo === 0 ? `<button type="button" class="btn btn-sm btn-perigo btn-excluir-conta" data-id="${ct.id}" style="min-height:30px;padding:0.2rem 0.55rem;font-size:0.78rem;">Excluir</button>` : ''}
                  </div>
                  <div class="valor-moeda" style="font-size:1.3rem;margin-block-start:0.25rem;">${formatarBRL(saldo)}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <form id="form-filtro-caixa" style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1 1 200px;">
            <label style="font-size:0.84rem;">Conta</label>
            <select id="caixa-conta">
              <option value="">Todas as contas</option>
              ${state.contas.map((ct) => `<option value="${ct.id}" ${String(state.caixaContaId) === String(ct.id) ? 'selected' : ''}>${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div style="flex:0 1 160px;">
            <label style="font-size:0.84rem;">De</label>
            <input type="date" id="caixa-inicio" value="${escHtml(state.caixaDataInicio)}" />
          </div>
          <div style="flex:0 1 160px;">
            <label style="font-size:0.84rem;">Até</label>
            <input type="date" id="caixa-fim" value="${escHtml(state.caixaDataFim)}" />
          </div>
          <button type="submit" class="btn btn-primario btn-sm">Filtrar</button>
        </form>
      </div>

      <div class="card">
        <h2 style="font-size:1.15rem;margin-block-end:0.85rem;">Extrato de movimentações</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Lançamento</th>
                <th>Vencimento</th>
                <th>Receb. / Baixa</th>
                <th>Tipo</th>
                <th>Conta</th>
                <th>Descrição</th>
                <th>Valor</th>
                <th>Saldo após</th>
              </tr>
            </thead>
            <tbody>
              ${
                movimentos.length === 0
                  ? '<tr><td colspan="8" style="text-align:center;color:var(--texto-secundario);">Nenhuma movimentação registrada no período.</td></tr>'
                  : movimentos
                      .map((m) => {
                        const t = String(m.tipo || '').toUpperCase();
                        const isEntrada = ['ENTRADA', 'SUPRIMENTO', 'RECEBIMENTO', 'TRANSFERENCIA_ENTRADA'].includes(t);
                        const dtLanc = m.data_lancamento_iso || m.criado_em;
                        const dtVenc = m.data_vencimento_iso;
                        const dtBaixa = m.data_baixa_iso || m.data_baixa || m.data_movimento || m.created_at;
                        return `
                          <tr>
                            <td>${dtLanc ? formatarDataBR(dtLanc) : '—'}</td>
                            <td>${dtVenc ? formatarDataBR(dtVenc) : '—'}</td>
                            <td>${dtBaixa ? formatarDataBR(dtBaixa) : '—'}</td>
                            <td><span class="badge ${isEntrada ? 'badge-pronto' : 'badge-orcamento'}">${escHtml(t)}</span></td>
                            <td>${escHtml(m.conta_nome || '—')}</td>
                            <td>${escHtml(m.descricao || '—')}</td>
                            <td class="valor-moeda" style="color:${isEntrada ? 'var(--cor-sucesso)' : 'var(--cor-perigo)'};">
                              ${isEntrada ? '+' : '-'} ${formatarBRL(Math.abs(m.valor_centavos || 0))}
                            </td>
                            <td class="valor-moeda">${formatarBRL(m.saldo_apos_centavos ?? 0)}</td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function abrirModalDespesa(despesa = null) {
    const isEdit = Boolean(despesa);
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '640px';
    dlg.innerHTML = `
      <form id="form-despesa" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.35rem;">Conta a pagar</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>

        <div style="display:grid;gap:0.85rem;">
          <div>
            <label>Descrição</label>
            <input type="text" id="desp-desc" required value="${escHtml(despesa?.descricao || '')}" />
          </div>
          <div class="grid-2">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.35rem;">
                <label style="margin:0;">Categoria</label>
                <button type="button" id="desp-nova-cat" class="btn btn-secundario btn-sm" style="min-height:28px;padding:0.15rem 0.55rem;font-size:0.78rem;">Nova categoria</button>
              </div>
              <select id="desp-cat">
                <option value="">Sem categoria</option>
                ${state.categorias
                  .filter((c) => !c.tipo || c.tipo === 'DESPESA')
                  .map((c) => `<option value="${c.id}" ${String(despesa?.categoria_id || '') === String(c.id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label>Credor</label>
              <select id="desp-credor">
                <option value="">Selecione...</option>
                ${state.credores.map((cr) => `<option value="${cr.id}" ${String(despesa?.credor_id || '') === String(cr.id) ? 'selected' : ''}>${escHtml(cr.nome)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Valor (R$)</label>
              <input type="text" id="desp-valor" required value="${despesa ? centavosParaReaisInput(despesa.valor_total_centavos) : ''}" placeholder="0,00" />
            </div>
            <div>
              <label>Vencimento</label>
              <input type="date" id="desp-venc" required value="${escHtml((despesa?.data_vencimento || hojeISO()).slice(0, 10))}" />
            </div>
            <div>
              <label>Natureza</label>
              <select id="desp-nat">
                <option value="VARIAVEL" ${despesa?.natureza === 'VARIAVEL' ? 'selected' : ''}>Variável</option>
                <option value="FIXA" ${despesa?.natureza === 'FIXA' ? 'selected' : ''}>Fixa</option>
              </select>
            </div>
          </div>
          ${
            !isEdit
              ? `
            <div class="grid-2">
              <div>
                <label>Parcelas</label>
                <input type="number" id="desp-parcelas" min="1" max="48" value="1" />
              </div>
              <div style="display:flex;align-items:center;gap:0.5rem;padding-top:1.5rem;">
                <input type="checkbox" id="desp-japago" style="width:auto;min-height:auto;" />
                <label for="desp-japago" style="margin:0;">Já está pago</label>
              </div>
            </div>
            <div id="desp-pago-extra" class="grid-2" style="display:none;">
              <div>
                <label>Conta de saída</label>
                <select id="desp-conta">
                  ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label>Forma de pagamento</label>
                <select id="desp-forma">
                  ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
                </select>
              </div>
            </div>`
              : ''
          }
          <div>
            <label>Comprovante (opcional)</label>
            <input type="file" id="desp-comp" accept="image/*,application/pdf" />
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">${isEdit ? 'Salvar alterações' : 'Salvar conta'}</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#desp-nova-cat')?.addEventListener('click', () => {
      abrirModalNovaCategoria((novaCat) => {
        const sel = dlg.querySelector('#desp-cat');
        if (sel && novaCat?.id) {
          const opt = document.createElement('option');
          opt.value = String(novaCat.id);
          opt.textContent = novaCat.nome;
          sel.appendChild(opt);
          sel.value = String(novaCat.id);
        }
      });
    });

    const chkPago = dlg.querySelector('#desp-japago');
    if (chkPago) {
      chkPago.onchange = () => {
        dlg.querySelector('#desp-pago-extra').style.display = chkPago.checked ? 'grid' : 'none';
      };
    }

    dlg.querySelector('#form-despesa').onsubmit = async (e) => {
      e.preventDefault();
      try {
        let comprovante_url = despesa?.comprovante_url || null;
        let comprovante_nome = despesa?.comprovante_nome || null;
        const fileInput = dlg.querySelector('#desp-comp');
        if (fileInput?.files?.[0]) {
          const arq = await lerArquivoComoDataUrl(fileInput.files[0]);
          comprovante_url = arq.url;
          comprovante_nome = arq.nome;
        }
        const payload = {
          descricao: dlg.querySelector('#desp-desc').value.trim(),
          categoria_id: dlg.querySelector('#desp-cat').value || null,
          credor_id: dlg.querySelector('#desp-credor').value || null,
          natureza: dlg.querySelector('#desp-nat').value,
          valor_total_centavos: reaisInputParaCentavos(dlg.querySelector('#desp-valor').value),
          data_vencimento: dlg.querySelector('#desp-venc').value,
          comprovante_url,
          comprovante_nome,
        };
        if (isEdit) {
          await apiFetch(`/api/financeiro/despesas/${despesa.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          state.sucesso = 'Conta a pagar atualizada.';
        } else {
          payload.parcelas = Number(dlg.querySelector('#desp-parcelas').value || 1);
          payload.ja_pago = Boolean(chkPago?.checked);
          if (payload.ja_pago) {
            payload.conta_financeira_id = dlg.querySelector('#desp-conta').value || null;
            payload.forma_pagamento_id = dlg.querySelector('#desp-forma').value || null;
          }
          await apiFetch('/api/financeiro/despesas', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          state.sucesso = 'Conta a pagar cadastrada.';
        }
        fechar();
        await carregarDados();
      } catch (err) {
        alert(err.message || 'Erro ao salvar conta a pagar.');
      }
    };
  }

  function abrirModalBaixaDespesa(despesa) {
    const pagoAtual = Number(despesa.valor_ja_pago_centavos ?? despesa.valor_pago_centavos ?? 0);
    const restante = Math.max(0, Number(despesa.valor_total_centavos || 0) - pagoAtual);
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '500px';
    dlg.innerHTML = `
      <form id="form-baixa-desp" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.3rem;">Dar baixa em conta a pagar</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <p style="margin-block-end:1rem;"><strong>${escHtml(despesa.descricao)}</strong></p>
        <div style="display:grid;gap:0.85rem;">
          <div class="grid-2">
            <div>
              <label>Valor pago (R$)</label>
              <input type="text" id="baixa-valor" required value="${centavosParaReaisInput(restante)}" />
            </div>
            <div>
              <label>Data do pagamento</label>
              <input type="date" id="baixa-data" required value="${hojeISO()}" />
            </div>
          </div>
          <div>
            <label>Conta financeira</label>
            <select id="baixa-conta" required>
              ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label>Forma de pagamento</label>
            <select id="baixa-forma">
              ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label>Comprovante (opcional)</label>
            <input type="file" id="baixa-comp" accept="image/*,application/pdf" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Confirmar pagamento</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#desp-nova-cat')?.addEventListener('click', () => {
      abrirModalNovaCategoria((novaCat) => {
        const sel = dlg.querySelector('#desp-cat');
        if (sel && novaCat?.id) {
          const opt = document.createElement('option');
          opt.value = String(novaCat.id);
          opt.textContent = novaCat.nome;
          sel.appendChild(opt);
          sel.value = String(novaCat.id);
        }
      });
    });

    dlg.querySelector('#form-baixa-desp').onsubmit = async (e) => {
      e.preventDefault();
      try {
        let comprovante_url = null;
        let comprovante_nome = null;
        const f = dlg.querySelector('#baixa-comp')?.files?.[0];
        if (f) {
          const arq = await lerArquivoComoDataUrl(f);
          comprovante_url = arq.url;
          comprovante_nome = arq.nome;
        }
        await apiFetch(`/api/financeiro/despesas/${despesa.id}/baixa`, {
          method: 'POST',
          headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
          body: JSON.stringify({
            valor_real_pago_centavos: reaisInputParaCentavos(dlg.querySelector('#baixa-valor').value),
            data_baixa: dlg.querySelector('#baixa-data').value,
            conta_financeira_id: dlg.querySelector('#baixa-conta').value,
            forma_pagamento_id: dlg.querySelector('#baixa-forma').value || null,
            comprovante_url,
            comprovante_nome,
          }),
        });
        fechar();
        state.sucesso = 'Baixa registrada com sucesso.';
        await carregarDados();
      } catch (err) {
        alert(err.message || 'Erro ao dar baixa.');
      }
    };
  }

  function abrirModalBaixaReceber(conta) {
    const recebido = Number(conta.valor_ja_pago_centavos ?? conta.valor_recebido_centavos ?? 0);
    const saldo = Math.max(0, Number(conta.valor_saldo_centavos ?? ((conta.valor_total_centavos || 0) - recebido)));
    const clienteNome = conta.atendimento_cliente_nome || conta.venda_cliente_nome || conta.cliente_nome || 'Cliente';
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '500px';
    dlg.innerHTML = `
      <form id="form-baixa-rec" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.3rem;">Receber conta</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <p style="margin-block-end:1rem;"><strong>${escHtml(clienteNome)}</strong> — ${escHtml(conta.descricao || conta.codigo || '')}</p>
        <div style="display:grid;gap:0.85rem;">
          <div class="grid-2">
            <div>
              <label>Valor recebido (R$)</label>
              <input type="text" id="rec-valor" required value="${centavosParaReaisInput(saldo)}" />
            </div>
            <div>
              <label>Data do recebimento</label>
              <input type="date" id="rec-data" required value="${hojeISO()}" />
            </div>
          </div>
          <div>
            <label>Conta de Destino</label>
            <select id="rec-conta" required>
              ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label>Forma de pagamento</label>
            <select id="rec-forma" required>
              ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
            </select>
          </div>
          <div id="rec-taxa-wrap" style="display:${ehFormaCartao(state.formasPagamento[0]) ? 'block' : 'none'};">
            <label>Taxa da máquina (R$ — opcional)</label>
            <input type="text" id="rec-taxa" placeholder="0,00 (em branco = sem taxa)" value="" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Confirmar recebimento</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#rec-forma')?.addEventListener('change', (e) => {
      const fObj = state.formasPagamento.find((fp) => String(fp.id) === String(e.target.value));
      if (fObj?.conta_destino_padrao_id) {
        dlg.querySelector('#rec-conta').value = String(fObj.conta_destino_padrao_id);
      }
      dlg.querySelector('#rec-taxa-wrap').style.display = ehFormaCartao(fObj) ? 'block' : 'none';
    });

    dlg.querySelector('#form-baixa-rec').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const taxaStr = dlg.querySelector('#rec-taxa')?.value?.trim() || '';
        const taxaCentavos = taxaStr ? reaisInputParaCentavos(taxaStr) : 0;
        const payload = {
          valor_centavos: reaisInputParaCentavos(dlg.querySelector('#rec-valor').value),
          taxa_centavos: taxaCentavos,
          data_baixa: dlg.querySelector('#rec-data').value,
          conta_financeira_id: dlg.querySelector('#rec-conta').value,
          forma_pagamento_id: dlg.querySelector('#rec-forma').value,
        };
        if (conta.origem === 'PRODUTO_VENDA' && conta.venda_produto_id) {
          await apiFetch(`/api/vendas-produtos/${conta.venda_produto_id}/baixa`, {
            method: 'POST',
            headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
            body: JSON.stringify({ linhas: [payload] }),
          });
        } else {
          await apiFetch(`/api/atendimentos/${conta.atendimento_id}/recebimentos`, {
            method: 'POST',
            headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
            body: JSON.stringify(payload),
          });
        }
        fechar();
        state.sucesso = 'Recebimento registrado com sucesso.';
        await carregarDados();
      } catch (err) {
        alert(err.message || 'Erro ao registrar recebimento.');
      }
    };
  }

  function abrirModalNovaCategoria(onCreated = null) {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '440px';
    dlg.innerHTML = `
      <form id="form-nova-cat" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.25rem;">Nova categoria de despesa</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <div style="display:grid;gap:0.85rem;">
          <div>
            <label>Nome da categoria</label>
            <input type="text" id="cat-nome" required placeholder="Ex: Embalagens, Internet, Manutenção" />
          </div>
          <div>
            <label>Natureza padrão</label>
            <select id="cat-nat">
              <option value="VARIAVEL">Variável</option>
              <option value="FIXA">Fixa</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Salvar categoria</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#form-nova-cat').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const novaCat = await apiFetch('/api/financeiro/categorias', {
          method: 'POST',
          body: JSON.stringify({
            nome: dlg.querySelector('#cat-nome').value.trim(),
            tipo: 'DESPESA',
            natureza: dlg.querySelector('#cat-nat').value,
          }),
        });
        state.categorias.push(novaCat);
        if (Array.isArray(appState.catalogos?.categorias_financeiras)) {
          appState.catalogos.categorias_financeiras.push(novaCat);
        }
        fechar();
        if (onCreated) {
          onCreated(novaCat);
        } else {
          state.sucesso = `Categoria "${novaCat.nome}" criada com sucesso.`;
          await carregarDados();
        }
      } catch (err) {
        alert(err.message || 'Erro ao criar categoria.');
      }
    };
  }

  function abrirModalNovaConta() {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '460px';
    dlg.innerHTML = `
      <form id="form-nova-conta" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.3rem;">Nova conta financeira</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <div style="display:grid;gap:0.85rem;">
          <div>
            <label>Nome da conta</label>
            <input type="text" id="ct-nome" required placeholder="Ex: Nubank Ateliê" />
          </div>
          <div>
            <label>Tipo</label>
            <select id="ct-tipo">
              <option value="CONTA_CORRENTE">Conta bancária</option>
              <option value="CARTEIRA_PIX">PIX / Digital</option>
              <option value="CAIXA_FISICO">Dinheiro em espécie</option>
              <option value="MAQUININHA">Maquininha</option>
            </select>
          </div>
          <div>
            <label>Saldo inicial (R$)</label>
            <input type="text" id="ct-saldo" value="0,00" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Criar conta</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#desp-nova-cat')?.addEventListener('click', () => {
      abrirModalNovaCategoria((novaCat) => {
        const sel = dlg.querySelector('#desp-cat');
        if (sel && novaCat?.id) {
          const opt = document.createElement('option');
          opt.value = String(novaCat.id);
          opt.textContent = novaCat.nome;
          sel.appendChild(opt);
          sel.value = String(novaCat.id);
        }
      });
    });

    dlg.querySelector('#form-nova-conta').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/financeiro/contas', {
          method: 'POST',
          body: JSON.stringify({
            nome: dlg.querySelector('#ct-nome').value.trim(),
            tipo: dlg.querySelector('#ct-tipo').value,
            saldo_inicial_centavos: reaisInputParaCentavos(dlg.querySelector('#ct-saldo').value),
          }),
        });
        fechar();
        state.sucesso = 'Conta financeira criada.';
        await carregarDados();
        if (helpers.recarregarSessao) helpers.recarregarSessao();
      } catch (err) {
        alert(err.message || 'Erro ao criar conta.');
      }
    };
  }

  function abrirModalMovimentoCaixa() {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '500px';
    dlg.innerHTML = `
      <form id="form-mov-caixa" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.3rem;">Movimentação de caixa</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <div style="display:grid;gap:0.85rem;">
          <div>
            <label>Tipo de movimento</label>
            <select id="mov-tipo">
              <option value="SUPRIMENTO">Suprimento (Entrada)</option>
              <option value="SANGRIA">Sangria (Retirada)</option>
              <option value="TRANSFERENCIA">Transferência entre contas</option>
            </select>
          </div>
          <div>
            <label>Conta origem</label>
            <select id="mov-origem" required>
              ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div id="mov-dest-wrap" style="display:none;">
            <label>Conta destino</label>
            <select id="mov-destino">
              ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div class="grid-2">
            <div>
              <label>Valor (R$)</label>
              <input type="text" id="mov-valor" required placeholder="0,00" />
            </div>
            <div>
              <label>Data</label>
              <input type="date" id="mov-data" required value="${hojeISO()}" />
            </div>
          </div>
          <div>
            <label>Descrição</label>
            <input type="text" id="mov-desc" required placeholder="Motivo da movimentação" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Registrar</button>
        </div>
      </form>
    `;
    document.body.appendChild(dlg);
    dlg.showModal();
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('#dlg-fechar').onclick = fechar;
    dlg.querySelector('#dlg-cancel').onclick = fechar;

    dlg.querySelector('#desp-nova-cat')?.addEventListener('click', () => {
      abrirModalNovaCategoria((novaCat) => {
        const sel = dlg.querySelector('#desp-cat');
        if (sel && novaCat?.id) {
          const opt = document.createElement('option');
          opt.value = String(novaCat.id);
          opt.textContent = novaCat.nome;
          sel.appendChild(opt);
          sel.value = String(novaCat.id);
        }
      });
    });

    const selTipo = dlg.querySelector('#mov-tipo');
    selTipo.onchange = () => {
      dlg.querySelector('#mov-dest-wrap').style.display = selTipo.value === 'TRANSFERENCIA' ? 'block' : 'none';
    };

    dlg.querySelector('#form-mov-caixa').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/financeiro/caixa/movimento', {
          method: 'POST',
          body: JSON.stringify({
            tipo: selTipo.value,
            conta_financeira_id: Number(dlg.querySelector('#mov-origem').value),
            conta_destino_id: selTipo.value === 'TRANSFERENCIA' ? Number(dlg.querySelector('#mov-destino').value) : null,
            valor_centavos: reaisInputParaCentavos(dlg.querySelector('#mov-valor').value),
            data_baixa: dlg.querySelector('#mov-data').value,
            descricao: dlg.querySelector('#mov-desc').value.trim(),
          }),
        });
        fechar();
        state.sucesso = 'Movimentação registrada.';
        await carregarDados();
      } catch (err) {
        alert(err.message || 'Erro ao registrar movimento.');
      }
    };
  }

  function render() {
    container.innerHTML = `
      <div>
        ${renderHeader()}
        ${state.erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(state.erro)}</div>` : ''}
        ${state.sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(state.sucesso)}</div>` : ''}
        ${
          state.carregando
            ? '<div class="card"><p style="color:var(--texto-secundario);">Carregando informações financeiras...</p></div>'
            : state.subTab === 'PAGAR'
              ? renderPagar()
              : state.subTab === 'RECEBER'
                ? renderReceber()
                : renderCaixa()
        }
      </div>
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.subTab = btn.dataset.tab;
        state.sucesso = null;
        carregarDados();
      };
    });

    container.querySelector('#btn-nova-categoria')?.addEventListener('click', () => abrirModalNovaCategoria());
    container.querySelector('#btn-nova-despesa')?.addEventListener('click', () => abrirModalDespesa());
    container.querySelector('#btn-nova-conta')?.addEventListener('click', () => abrirModalNovaConta());
    container.querySelector('#btn-novo-movimento')?.addEventListener('click', () => abrirModalMovimentoCaixa());

    container.querySelector('#form-filtro-pagar')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.pagarBusca = container.querySelector('#pagar-busca').value;
      state.pagarStatus = container.querySelector('#pagar-status').value;
      state.pagarCategoriaId = container.querySelector('#pagar-categoria').value;
      state.pagarDataInicio = container.querySelector('#pagar-inicio').value;
      state.pagarDataFim = container.querySelector('#pagar-fim').value;
      carregarDados();
    });

    container.querySelector('#pagar-status')?.addEventListener('change', (e) => {
      state.pagarStatus = e.target.value;
      carregarDados();
    });

    container.querySelector('#form-filtro-receber')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.receberBusca = container.querySelector('#receber-busca').value;
      state.receberStatus = container.querySelector('#receber-status').value;
      state.receberDataInicio = container.querySelector('#receber-inicio').value;
      state.receberDataFim = container.querySelector('#receber-fim').value;
      carregarDados();
    });

    container.querySelector('#receber-status')?.addEventListener('change', (e) => {
      state.receberStatus = e.target.value;
      carregarDados();
    });

    container.querySelector('#form-filtro-caixa')?.addEventListener('submit', (e) => {
      e.preventDefault();
      state.caixaContaId = container.querySelector('#caixa-conta').value;
      state.caixaDataInicio = container.querySelector('#caixa-inicio').value;
      state.caixaDataFim = container.querySelector('#caixa-fim').value;
      carregarDados();
    });

    container.querySelectorAll('.btn-baixa-despesa').forEach((btn) => {
      btn.onclick = () => {
        const d = state.despesas.find((x) => String(x.id) === String(btn.dataset.id));
        if (d) abrirModalBaixaDespesa(d);
      };
    });

    container.querySelectorAll('.btn-editar-despesa').forEach((btn) => {
      btn.onclick = () => {
        const d = state.despesas.find((x) => String(x.id) === String(btn.dataset.id));
        if (d) abrirModalDespesa(d);
      };
    });

    container.querySelectorAll('.btn-estornar-despesa').forEach((btn) => {
      btn.onclick = async () => {
        const motivo = prompt('Motivo do estorno:');
        if (!motivo) return;
        try {
          await apiFetch(`/api/financeiro/despesas/${btn.dataset.id}/estornar`, {
            method: 'POST',
            body: JSON.stringify({ motivo }),
          });
          state.sucesso = 'Despesa estornada.';
          await carregarDados();
        } catch (err) {
          alert(err.message || 'Erro ao estornar.');
        }
      };
    });

    container.querySelectorAll('.btn-baixa-receber').forEach((btn) => {
      btn.onclick = () => {
        const conta = state.contasAReceber[Number(btn.dataset.idx)];
        if (conta) abrirModalBaixaReceber(conta);
      };
    });

    function selecionarArquivoComprovante(onLoaded) {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*,application/pdf';
      inp.onchange = async () => {
        const f = inp.files?.[0];
        if (!f) return;
        const arq = await lerArquivoComoDataUrl(f);
        await onLoaded(arq.url, arq.nome);
      };
      inp.click();
    }

    container.querySelectorAll('.btn-ver-comp-despesa').forEach((btn) => {
      btn.onclick = () => {
        const d = state.despesas.find((x) => String(x.id) === String(btn.dataset.id));
        if (d?.comprovante_url) abrirComprovanteModal(d.comprovante_url, d.comprovante_nome || `Comprovante - ${d.descricao}`);
      };
    });

    container.querySelectorAll('.btn-ver-comp-receber').forEach((btn) => {
      btn.onclick = () => {
        const c = state.contasAReceber[Number(btn.dataset.idx)];
        if (c?.comprovante_url) abrirComprovanteModal(c.comprovante_url, c.comprovante_nome || 'Comprovante de recebimento');
      };
    });

    container.querySelectorAll('.btn-comp-despesa').forEach((btn) => {
      btn.onclick = () => {
        selecionarArquivoComprovante(async (url, nome) => {
          try {
            await apiFetch(`/api/financeiro/despesas/${btn.dataset.id}/comprovante`, {
              method: 'PATCH',
              body: JSON.stringify({ comprovante_url: url, comprovante_nome: nome }),
            });
            state.sucesso = 'Comprovante anexado.';
            await carregarDados();
          } catch (err) {
            alert(err.message || 'Erro ao anexar comprovante.');
          }
        });
      };
    });

    container.querySelectorAll('.btn-comp-receber').forEach((btn) => {
      btn.onclick = () => {
        const conta = state.contasAReceber[Number(btn.dataset.idx)];
        if (!conta?.ultimo_pagamento_id) return;
        selecionarArquivoComprovante(async (url, nome) => {
          try {
            await apiFetch(`/api/recebimentos/${conta.ultimo_pagamento_id}/comprovante`, {
              method: 'PATCH',
              body: JSON.stringify({ comprovante_url: url, comprovante_nome: nome }),
            });
            state.sucesso = 'Comprovante anexado.';
            await carregarDados();
          } catch (err) {
            alert(err.message || 'Erro ao anexar comprovante.');
          }
        });
      };
    });

    container.querySelectorAll('.btn-editar-receber').forEach((btn) => {
      btn.onclick = async () => {
        const conta = state.contasAReceber[Number(btn.dataset.idx)];
        if (!conta) return;
        if (conta.ultimo_pagamento_id) {
          const pagAtual = conta.pagamentos_ativos?.[0];
          const atual = (pagAtual?.data_baixa_iso || pagAtual?.data_baixa || hojeISO()).slice(0, 10);
          const novaData = prompt('Nova data da baixa (AAAA-MM-DD):', atual);
          if (!novaData) return;
          try {
            await apiFetch(`/api/recebimentos/${conta.ultimo_pagamento_id}/data-baixa`, {
              method: 'PATCH',
              body: JSON.stringify({ data_baixa: novaData }),
            });
            state.sucesso = 'Data do recebimento atualizada.';
            await carregarDados();
          } catch (err) {
            alert(err.message || 'Erro ao atualizar data.');
          }
        } else if (conta.atendimento_id && helpers.navegarPara) {
          helpers.navegarPara('ATENDIMENTOS', { atendimentoPreId: conta.atendimento_id });
        } else {
          alert('Dê baixa no recebimento primeiro para editar data ou comprovante.');
        }
      };
    });

    container.querySelectorAll('.btn-estornar-receber').forEach((btn) => {
      btn.onclick = async () => {
        const conta = state.contasAReceber[Number(btn.dataset.idx)];
        if (!conta?.ultimo_pagamento_id) return;
        const motivo = prompt('Motivo do estorno:');
        if (!motivo) return;
        try {
          await apiFetch(`/api/recebimentos/${conta.ultimo_pagamento_id}/estornar`, {
            method: 'POST',
            body: JSON.stringify({ motivo }),
          });
          state.sucesso = 'Recebimento estornado.';
          await carregarDados();
        } catch (err) {
          alert(err.message || 'Erro ao estornar recebimento.');
        }
      };
    });

    container.querySelectorAll('.kebab-menu').forEach((det) => {
      det.addEventListener('toggle', () => {
        if (det.open) {
          container.querySelectorAll('.kebab-menu[open]').forEach((other) => {
            if (other !== det) other.open = false;
          });
        }
      });
    });

    container.querySelectorAll('.btn-excluir-conta').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('Deseja remover esta conta financeira?')) return;
        try {
          await apiFetch(`/api/financeiro/contas/${btn.dataset.id}`, { method: 'DELETE' });
          state.sucesso = 'Conta removida.';
          await carregarDados();
        } catch (err) {
          alert(err.message || 'Erro ao remover conta.');
        }
      };
    });
  }

  carregarDados();
}
