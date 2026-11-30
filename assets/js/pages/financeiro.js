import {
  apiFetch,
  escHtml,
  formatarBRL,
  reaisInputParaCentavos,
  centavosParaReaisInput,
  formatarDataBR,
  hojeISO,
  lerArquivoComoDataUrl,
  gerarChaveIdempotencia,
} from '../api.js';

const LABELS_STATUS_FINANCEIRO = {
  PENDENTE: 'Pendente',
  PAGO_PARCIAL: 'Parcial',
  PAGO: 'Pago',
  ATRASADO: 'Atrasado',
  CANCELADO: 'Cancelado',
  ESTORNADO: 'Estornado',
  ABERTO: 'Aberto',
  QUITADO: 'Quitado',
  VENCIDO: 'Vencido',
  RECEBIDO: 'Recebido',
};

function badgeStatusFinanceiro(status) {
  const s = String(status || '').toUpperCase();
  if (['PAGO', 'QUITADO', 'RECEBIDO'].includes(s)) return 'badge badge-success';
  if (['ATRASADO', 'VENCIDO', 'CANCELADO', 'ESTORNADO'].includes(s)) return 'badge badge-danger';
  if (['PAGO_PARCIAL'].includes(s)) return 'badge badge-warning';
  return 'badge badge-info';
}

export function renderFinanceiroPage(container, appState, modoInicial = 'DESPESAS', helpers = {}) {
  const state = {
    modo: modoInicial === 'CAIXA' ? 'CAIXA' : 'DESPESAS', // 'DESPESAS' | 'RECEBER' | 'CAIXA'
    subTab: modoInicial === 'CAIXA' ? 'CAIXA' : 'PAGAR', // 'PAGAR' | 'RECEBER' | 'CAIXA'
    // Filtros Contas a Pagar
    pagarBusca: '',
    pagarStatus: '',
    pagarCategoriaId: '',
    pagarDataInicio: '',
    pagarDataFim: '',
    // Filtros Contas a Receber
    receberBusca: '',
    receberStatus: '',
    receberDataInicio: '',
    receberDataFim: '',
    // Filtros Caixa
    caixaDataInicio: '',
    caixaDataFim: '',
    caixaContaId: '',
    // Dados carregados
    despesas: [],
    resumoPagar: {},
    contasAReceber: [],
    resumoReceber: {},
    resumoCaixa: {},
    contas: [],
    formasPagamento: [],
    categorias: [],
    credores: [],
    funcionarios: [],
    carregando: false,
    erro: '',
    sucesso: '',
  };

  async function carregarAuxiliares() {
    try {
      const [auxRes, credRes] = await Promise.all([
        apiFetch('/financeiro/auxiliares').catch(() => ({})),
        apiFetch('/credores').catch(() => ({ credores: [] })),
      ]);
      state.contas = auxRes.contas || state.contas || [];
      state.formasPagamento = auxRes.formas_pagamento || state.formasPagamento || [];
      state.categorias = auxRes.categorias || state.categorias || [];
      state.funcionarios = auxRes.funcionarios || state.funcionarios || [];
      state.credores = credRes.credores || auxRes.credores || [];
    } catch {
      // Ignora erro auxiliar
    }
  }

  async function carregarDados() {
    state.carregando = true;
    state.erro = '';
    render();
    try {
      await carregarAuxiliares();

      if (state.subTab === 'PAGAR') {
        const qs = new URLSearchParams();
        if (state.pagarBusca.trim()) qs.set('busca', state.pagarBusca.trim());
        if (state.pagarStatus) qs.set('status', state.pagarStatus);
        if (state.pagarCategoriaId) qs.set('categoria_id', state.pagarCategoriaId);
        if (state.pagarDataInicio) qs.set('data_inicio', state.pagarDataInicio);
        if (state.pagarDataFim) qs.set('data_fim', state.pagarDataFim);
        const data = await apiFetch(`/financeiro/despesas?${qs.toString()}`);
        state.despesas = data.despesas || [];
        state.resumoPagar = data.resumo || {};
      } else if (state.subTab === 'RECEBER') {
        const qs = new URLSearchParams();
        if (state.receberBusca.trim()) qs.set('busca', state.receberBusca.trim());
        if (state.receberStatus) qs.set('status', state.receberStatus);
        if (state.receberDataInicio) qs.set('data_inicio', state.receberDataInicio);
        if (state.receberDataFim) qs.set('data_fim', state.receberDataFim);
        const data = await apiFetch(`/financeiro/contas-a-receber?${qs.toString()}`);
        state.contasAReceber = data.contas_a_receber || [];
        state.resumoReceber = data.resumo || {};
      } else {
        const qs = new URLSearchParams();
        if (state.caixaDataInicio) qs.set('data_inicio', state.caixaDataInicio);
        if (state.caixaDataFim) qs.set('data_fim', state.caixaDataFim);
        if (state.caixaContaId) qs.set('conta_id', state.caixaContaId);
        const data = await apiFetch(`/financeiro/resumo?${qs.toString()}`);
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

  function renderTabsHeader() {
    if (state.modo === 'CAIXA') {
      return `
        <div class="page-header">
          <div>
            <h2>Caixa e Contas</h2>
            <p class="subtitle">Saldos em tempo real, movimentações, sangria, suprimento e transferências</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-secondary" id="btn-nova-conta">Nova conta</button>
            <button type="button" class="btn btn-primary" id="btn-novo-movimento">Registrar movimento</button>
          </div>
        </div>
      `;
    }

    return `
      <div class="page-header">
        <div>
          <h2>Financeiro</h2>
          <p class="subtitle">Controle de contas a pagar e contas a receber do ateliê</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <div class="tabs-pill">
            <button type="button" class="tab-btn ${state.subTab === 'PAGAR' ? 'active' : ''}" data-tab="PAGAR">Contas a pagar</button>
            <button type="button" class="tab-btn ${state.subTab === 'RECEBER' ? 'active' : ''}" data-tab="RECEBER">Contas a receber</button>
          </div>
          ${state.subTab === 'PAGAR' ? '<button type="button" class="btn btn-primary" id="btn-nova-despesa">Nova conta a pagar</button>' : ''}
        </div>
      </div>
    `;
  }

  function renderPagar() {
    const r = state.resumoPagar || {};
    return `
      <div class="kpi-grid" style="margin-bottom:16px">
        <div class="kpi-card">
          <span class="kpi-label">Total previsto</span>
          <strong class="kpi-value">${formatarBRL(r.total_previsto_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Total pago</span>
          <strong class="kpi-value text-success">${formatarBRL(r.total_pago_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Pendente</span>
          <strong class="kpi-value text-warning">${formatarBRL(r.total_pendente_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Atrasado</span>
          <strong class="kpi-value text-danger">${formatarBRL(r.total_atrasado_centavos || 0)}</strong>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="filters-row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
          <div class="form-group" style="flex:2;min-width:180px">
            <label>Buscar</label>
            <input type="text" id="pagar-busca" class="form-control" placeholder="Descrição ou credor..." value="${escHtml(state.pagarBusca)}" />
          </div>
          <div class="form-group" style="min-width:140px">
            <label>Status</label>
            <select id="pagar-status" class="form-control">
              <option value="">Todos</option>
              <option value="PENDENTE" ${state.pagarStatus === 'PENDENTE' ? 'selected' : ''}>Pendente</option>
              <option value="PAGO_PARCIAL" ${state.pagarStatus === 'PAGO_PARCIAL' ? 'selected' : ''}>Parcial</option>
              <option value="PAGO" ${state.pagarStatus === 'PAGO' ? 'selected' : ''}>Pago</option>
              <option value="ATRASADO" ${state.pagarStatus === 'ATRASADO' ? 'selected' : ''}>Atrasado</option>
              <option value="CANCELADO" ${state.pagarStatus === 'CANCELADO' ? 'selected' : ''}>Cancelado</option>
            </select>
          </div>
          <div class="form-group" style="min-width:150px">
            <label>Categoria</label>
            <select id="pagar-categoria" class="form-control">
              <option value="">Todas</option>
              ${state.categorias
                .filter((c) => !c.tipo || c.tipo === 'DESPESA')
                .map((c) => `<option value="${c.id}" ${String(state.pagarCategoriaId) === String(c.id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group" style="min-width:130px">
            <label>De</label>
            <input type="date" id="pagar-inicio" class="form-control" value="${escHtml(state.pagarDataInicio)}" />
          </div>
          <div class="form-group" style="min-width:130px">
            <label>Até</label>
            <input type="date" id="pagar-fim" class="form-control" value="${escHtml(state.pagarDataFim)}" />
          </div>
          <button type="button" class="btn btn-secondary" id="btn-filtrar-pagar">Filtrar</button>
        </div>
      </div>

      <div class="card">
        <div class="table-responsive">
          <table class="table">
            <thead>
              <tr>
                <th>Vencimento</th>
                <th>Descrição</th>
                <th>Credor / Categoria</th>
                <th>Valor</th>
                <th>Pago</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              ${
                state.despesas.length === 0
                  ? '<tr><td colspan="7" class="text-center text-muted">Nenhuma conta a pagar encontrada.</td></tr>'
                  : state.despesas
                      .map((d) => {
                        const podeBaixa = !['PAGO', 'CANCELADO', 'ESTORNADO'].includes(String(d.status || '').toUpperCase());
                        const podeEstornar = ['PAGO', 'PAGO_PARCIAL'].includes(String(d.status || '').toUpperCase());
                        return `
                          <tr>
                            <td>${formatarDataBR(d.data_vencimento)}</td>
                            <td>
                              <strong>${escHtml(d.descricao)}</strong>
                              ${d.parcela_numero ? `<div class="text-muted" style="font-size:12px">Parcela ${d.parcela_numero}/${d.total_parcelas || d.parcela_numero}</div>` : ''}
                            </td>
                            <td>
                              <div>${escHtml(d.credor_nome || d.beneficiario_nome || '—')}</div>
                              <div class="text-muted" style="font-size:12px">${escHtml(d.categoria_nome || 'Sem categoria')}</div>
                            </td>
                            <td><strong>${formatarBRL(d.valor_total_centavos || 0)}</strong></td>
                            <td>${formatarBRL(d.valor_pago_centavos || 0)}</td>
                            <td><span class="${badgeStatusFinanceiro(d.status)}">${escHtml(LABELS_STATUS_FINANCEIRO[d.status] || d.status)}</span></td>
                            <td>
                              <div style="display:flex;gap:6px;flex-wrap:wrap">
                                ${podeBaixa ? `<button type="button" class="btn btn-sm btn-primary btn-baixa-despesa" data-id="${d.id}">Dar baixa</button>` : ''}
                                <button type="button" class="btn btn-sm btn-secondary btn-editar-despesa" data-id="${d.id}">Editar</button>
                                ${d.comprovante_url ? `<a href="${escHtml(d.comprovante_url)}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary">Comprovante</a>` : ''}
                                ${podeEstornar ? `<button type="button" class="btn btn-sm btn-danger btn-estornar-despesa" data-id="${d.id}">Estornar</button>` : ''}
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
      <div class="kpi-grid" style="margin-bottom:16px">
        <div class="kpi-card">
          <span class="kpi-label">Total previsto</span>
          <strong class="kpi-value">${formatarBRL(r.total_previsto_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Recebido</span>
          <strong class="kpi-value text-success">${formatarBRL(r.total_recebido_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">A receber</span>
          <strong class="kpi-value text-warning">${formatarBRL(r.total_a_receber_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Vencido</span>
          <strong class="kpi-value text-danger">${formatarBRL(r.total_vencido_centavos || 0)}</strong>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="filters-row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
          <div class="form-group" style="flex:2;min-width:180px">
            <label>Buscar cliente ou código</label>
            <input type="text" id="receber-busca" class="form-control" placeholder="Nome do cliente, OS ou produto..." value="${escHtml(state.receberBusca)}" />
          </div>
          <div class="form-group" style="min-width:140px">
            <label>Status</label>
            <select id="receber-status" class="form-control">
              <option value="">Todos</option>
              <option value="ABERTO" ${state.receberStatus === 'ABERTO' ? 'selected' : ''}>Em aberto</option>
              <option value="VENCIDO" ${state.receberStatus === 'VENCIDO' ? 'selected' : ''}>Vencido</option>
              <option value="QUITADO" ${state.receberStatus === 'QUITADO' ? 'selected' : ''}>Quitado</option>
            </select>
          </div>
          <div class="form-group" style="min-width:130px">
            <label>De</label>
            <input type="date" id="receber-inicio" class="form-control" value="${escHtml(state.receberDataInicio)}" />
          </div>
          <div class="form-group" style="min-width:130px">
            <label>Até</label>
            <input type="date" id="receber-fim" class="form-control" value="${escHtml(state.receberDataFim)}" />
          </div>
          <button type="button" class="btn btn-secondary" id="btn-filtrar-receber">Filtrar</button>
        </div>
      </div>

      <div class="card">
        <div class="table-responsive">
          <table class="table">
            <thead>
              <tr>
                <th>Vencimento / Data</th>
                <th>Origem / Cliente</th>
                <th>Total</th>
                <th>Recebido</th>
                <th>Saldo</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              ${
                state.contasAReceber.length === 0
                  ? '<tr><td colspan="7" class="text-center text-muted">Nenhuma conta a receber encontrada.</td></tr>'
                  : state.contasAReceber
                      .map((c, idx) => {
                        const saldo = Math.max(0, Number(c.valor_saldo_centavos ?? ((c.valor_total_centavos || 0) - (c.valor_recebido_centavos || 0))));
                        const quitado = saldo <= 0 || String(c.status || '').toUpperCase() === 'QUITADO';
                        return `
                          <tr>
                            <td>${formatarDataBR(c.data_vencimento || c.data_referencia)}</td>
                            <td>
                              <strong>${escHtml(c.cliente_nome || 'Cliente')}</strong>
                              <div class="text-muted" style="font-size:12px">${escHtml(c.descricao || c.codigo || c.origem || '')}</div>
                            </td>
                            <td>${formatarBRL(c.valor_total_centavos || 0)}</td>
                            <td class="text-success">${formatarBRL(c.valor_recebido_centavos || 0)}</td>
                            <td><strong>${formatarBRL(saldo)}</strong></td>
                            <td><span class="${badgeStatusFinanceiro(c.status)}">${escHtml(LABELS_STATUS_FINANCEIRO[c.status] || c.status)}</span></td>
                            <td>
                              ${
                                !quitado
                                  ? `<button type="button" class="btn btn-sm btn-primary btn-baixa-receber" data-idx="${idx}">Dar baixa</button>`
                                  : '<span class="text-muted" style="font-size:12px">Quitado</span>'
                              }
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
      <div class="kpi-grid" style="margin-bottom:16px">
        <div class="kpi-card">
          <span class="kpi-label">Saldo total nas contas</span>
          <strong class="kpi-value">${formatarBRL(r.saldo_total_contas_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Entradas no período</span>
          <strong class="kpi-value text-success">${formatarBRL(r.total_recebido_centavos || 0)}</strong>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">Saídas no período</span>
          <strong class="kpi-value text-danger">${formatarBRL(r.total_pago_centavos || 0)}</strong>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-bottom:12px">Contas financeiras</h3>
        <div class="kpi-grid">
          ${state.contas
            .map(
              (ct) => `
              <div class="kpi-card" style="position:relative">
                <span class="kpi-label">${escHtml(ct.nome)} (${escHtml(ct.tipo || 'CONTA')})</span>
                <strong class="kpi-value">${formatarBRL(ct.saldo_atual_centavos || 0)}</strong>
                ${Number(ct.padrao) ? '<span class="badge badge-info" style="margin-top:6px;align-self:flex-start">Padrão</span>' : ''}
              </div>
            `,
            )
            .join('')}
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="filters-row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
          <div class="form-group" style="min-width:180px">
            <label>Conta</label>
            <select id="caixa-conta" class="form-control">
              <option value="">Todas as contas</option>
              ${state.contas.map((ct) => `<option value="${ct.id}" ${String(state.caixaContaId) === String(ct.id) ? 'selected' : ''}>${escHtml(ct.nome)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group" style="min-width:130px">
            <label>De</label>
            <input type="date" id="caixa-inicio" class="form-control" value="${escHtml(state.caixaDataInicio)}" />
          </div>
          <div class="form-group" style="min-width:130px">
            <label>Até</label>
            <input type="date" id="caixa-fim" class="form-control" value="${escHtml(state.caixaDataFim)}" />
          </div>
          <button type="button" class="btn btn-secondary" id="btn-filtrar-caixa">Filtrar</button>
        </div>
      </div>

      <div class="card">
        <h3 style="margin-bottom:12px">Extrato de movimentações</h3>
        <div class="table-responsive">
          <table class="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo</th>
                <th>Conta</th>
                <th>Descrição</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              ${
                movimentos.length === 0
                  ? '<tr><td colspan="5" class="text-center text-muted">Nenhuma movimentação registrada no período.</td></tr>'
                  : movimentos
                      .map((m) => {
                        const isEntrada = ['ENTRADA', 'SUPRIMENTO', 'RECEBIMENTO'].includes(String(m.tipo || '').toUpperCase());
                        return `
                          <tr>
                            <td>${formatarDataBR(m.data_movimento || m.created_at)}</td>
                            <td><span class="badge ${isEntrada ? 'badge-success' : 'badge-warning'}">${escHtml(m.tipo)}</span></td>
                            <td>${escHtml(m.conta_nome || '—')}</td>
                            <td>${escHtml(m.descricao || '—')}</td>
                            <td class="${isEntrada ? 'text-success' : 'text-danger'}"><strong>${isEntrada ? '+' : '-'} ${formatarBRL(Math.abs(m.valor_centavos || 0))}</strong></td>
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
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:620px">
        <div class="modal-header">
          <h3>Conta a pagar</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-despesa">
          <div class="modal-body" style="display:grid;gap:12px">
            <div class="form-group">
              <label>Descrição</label>
              <input type="text" id="desp-desc" class="form-control" required value="${escHtml(despesa?.descricao || '')}" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Categoria</label>
                <select id="desp-cat" class="form-control">
                  <option value="">Sem categoria</option>
                  ${state.categorias
                    .filter((c) => !c.tipo || c.tipo === 'DESPESA')
                    .map((c) => `<option value="${c.id}" ${String(despesa?.categoria_id || '') === String(c.id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Credor</label>
                <select id="desp-credor" class="form-control">
                  <option value="">Selecione...</option>
                  ${state.credores.map((cr) => `<option value="${cr.id}" ${String(despesa?.credor_id || '') === String(cr.id) ? 'selected' : ''}>${escHtml(cr.nome)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Valor (R$)</label>
                <input type="text" id="desp-valor" class="form-control" required value="${despesa ? centavosParaReaisInput(despesa.valor_total_centavos) : ''}" placeholder="0,00" />
              </div>
              <div class="form-group">
                <label>Vencimento</label>
                <input type="date" id="desp-venc" class="form-control" required value="${escHtml((despesa?.data_vencimento || hojeISO()).slice(0, 10))}" />
              </div>
              <div class="form-group">
                <label>Natureza</label>
                <select id="desp-nat" class="form-control">
                  <option value="VARIAVEL" ${despesa?.natureza === 'VARIAVEL' ? 'selected' : ''}>Variável</option>
                  <option value="FIXA" ${despesa?.natureza === 'FIXA' ? 'selected' : ''}>Fixa</option>
                </select>
              </div>
            </div>
            ${
              !isEdit
                ? `
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="form-group">
                  <label>Parcelas</label>
                  <input type="number" id="desp-parcelas" class="form-control" min="1" max="48" value="1" />
                </div>
                <div class="form-group" style="display:flex;align-items:center;gap:8px;padding-top:22px">
                  <input type="checkbox" id="desp-japago" />
                  <label for="desp-japago" style="margin:0">Já está pago</label>
                </div>
              </div>
              <div id="desp-pago-extra" style="display:none;grid-template-columns:1fr 1fr;gap:12px">
                <div class="form-group">
                  <label>Conta de saída</label>
                  <select id="desp-conta" class="form-control">
                    ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label>Forma de pagamento</label>
                  <select id="desp-forma" class="form-control">
                    ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
                  </select>
                </div>
              </div>
            `
                : ''
            }
            <div class="form-group">
              <label>Comprovante (opcional)</label>
              <input type="file" id="desp-comp" class="form-control" accept="image/*,application/pdf" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Salvar alterações' : 'Salvar conta'}</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    const chkPago = modal.querySelector('#desp-japago');
    if (chkPago) {
      chkPago.onchange = () => {
        modal.querySelector('#desp-pago-extra').style.display = chkPago.checked ? 'grid' : 'none';
      };
    }

    modal.querySelector('#form-despesa').onsubmit = async (e) => {
      e.preventDefault();
      try {
        let comprovante_url = despesa?.comprovante_url || null;
        let comprovante_nome = despesa?.comprovante_nome || null;
        const fileInput = modal.querySelector('#desp-comp');
        if (fileInput?.files?.[0]) {
          comprovante_nome = fileInput.files[0].name;
          comprovante_url = await lerArquivoComoDataUrl(fileInput.files[0]);
        }
        const payload = {
          descricao: modal.querySelector('#desp-desc').value.trim(),
          categoria_id: modal.querySelector('#desp-cat').value || null,
          credor_id: modal.querySelector('#desp-credor').value || null,
          natureza: modal.querySelector('#desp-nat').value,
          valor_total_centavos: reaisInputParaCentavos(modal.querySelector('#desp-valor').value),
          data_vencimento: modal.querySelector('#desp-venc').value,
          comprovante_url,
          comprovante_nome,
        };
        if (isEdit) {
          await apiFetch(`/financeiro/despesas/${despesa.id}`, { method: 'PUT', body: payload });
          state.sucesso = 'Conta a pagar atualizada.';
        } else {
          payload.parcelas = Number(modal.querySelector('#desp-parcelas').value || 1);
          payload.ja_pago = Boolean(chkPago?.checked);
          if (payload.ja_pago) {
            payload.conta_financeira_id = modal.querySelector('#desp-conta').value || null;
            payload.forma_pagamento_id = modal.querySelector('#desp-forma').value || null;
          }
          await apiFetch('/financeiro/despesas', { method: 'POST', body: payload });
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
    const restante = Math.max(0, (despesa.valor_total_centavos || 0) - (despesa.valor_pago_centavos || 0));
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:480px">
        <div class="modal-header">
          <h3>Dar baixa em conta a pagar</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-baixa-desp">
          <div class="modal-body" style="display:grid;gap:12px">
            <p><strong>${escHtml(despesa.descricao)}</strong></p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Valor pago (R$)</label>
                <input type="text" id="baixa-valor" class="form-control" required value="${centavosParaReaisInput(restante)}" />
              </div>
              <div class="form-group">
                <label>Data do pagamento</label>
                <input type="date" id="baixa-data" class="form-control" required value="${hojeISO()}" />
              </div>
            </div>
            <div class="form-group">
              <label>Conta financeira</label>
              <select id="baixa-conta" class="form-control" required>
                ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Forma de pagamento</label>
              <select id="baixa-forma" class="form-control">
                ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Comprovante (opcional)</label>
              <input type="file" id="baixa-comp" class="form-control" accept="image/*,application/pdf" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">Confirmar pagamento</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    modal.querySelector('#form-baixa-desp').onsubmit = async (e) => {
      e.preventDefault();
      try {
        let comprovante_url = null;
        let comprovante_nome = null;
        const f = modal.querySelector('#baixa-comp')?.files?.[0];
        if (f) {
          comprovante_nome = f.name;
          comprovante_url = await lerArquivoComoDataUrl(f);
        }
        await apiFetch(`/financeiro/despesas/${despesa.id}/baixa`, {
          method: 'POST',
          headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
          body: {
            valor_real_pago_centavos: reaisInputParaCentavos(modal.querySelector('#baixa-valor').value),
            data_baixa: modal.querySelector('#baixa-data').value,
            conta_financeira_id: modal.querySelector('#baixa-conta').value,
            forma_pagamento_id: modal.querySelector('#baixa-forma').value || null,
            comprovante_url,
            comprovante_nome,
          },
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
    const saldo = Math.max(0, Number(conta.valor_saldo_centavos ?? ((conta.valor_total_centavos || 0) - (conta.valor_recebido_centavos || 0))));
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:480px">
        <div class="modal-header">
          <h3>Receber conta</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-baixa-rec">
          <div class="modal-body" style="display:grid;gap:12px">
            <p><strong>${escHtml(conta.cliente_nome || 'Cliente')}</strong> — ${escHtml(conta.descricao || conta.codigo || '')}</p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Valor recebido (R$)</label>
                <input type="text" id="rec-valor" class="form-control" required value="${centavosParaReaisInput(saldo)}" />
              </div>
              <div class="form-group">
                <label>Data do recebimento</label>
                <input type="date" id="rec-data" class="form-control" required value="${hojeISO()}" />
              </div>
            </div>
            <div class="form-group">
              <label>Conta de Destino</label>
              <select id="rec-conta" class="form-control" required>
                ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Forma de pagamento</label>
              <select id="rec-forma" class="form-control" required>
                ${state.formasPagamento.map((fp) => `<option value="${fp.id}">${escHtml(fp.nome)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">Confirmar recebimento</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    modal.querySelector('#form-baixa-rec').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const payload = {
          valor_centavos: reaisInputParaCentavos(modal.querySelector('#rec-valor').value),
          data_baixa: modal.querySelector('#rec-data').value,
          conta_financeira_id: modal.querySelector('#rec-conta').value,
          forma_pagamento_id: modal.querySelector('#rec-forma').value,
        };
        if (conta.origem === 'PRODUTO_VENDA' && conta.venda_produto_id) {
          await apiFetch(`/vendas-produtos/${conta.venda_produto_id}/baixa`, {
            method: 'POST',
            headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
            body: payload,
          });
        } else {
          await apiFetch(`/atendimentos/${conta.atendimento_id}/recebimentos`, {
            method: 'POST',
            headers: { 'Idempotency-Key': gerarChaveIdempotencia() },
            body: payload,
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

  function abrirModalNovaConta() {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:440px">
        <div class="modal-header">
          <h3>Nova conta financeira</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-nova-conta">
          <div class="modal-body" style="display:grid;gap:12px">
            <div class="form-group">
              <label>Nome da conta</label>
              <input type="text" id="ct-nome" class="form-control" required placeholder="Ex: Nubank Ateliê" />
            </div>
            <div class="form-group">
              <label>Tipo</label>
              <select id="ct-tipo" class="form-control">
                <option value="BANCO">Banco / Pix</option>
                <option value="DINHEIRO">Dinheiro em espécie</option>
                <option value="CARTEIRA">Carteira</option>
              </select>
            </div>
            <div class="form-group">
              <label>Saldo inicial (R$)</label>
              <input type="text" id="ct-saldo" class="form-control" value="0,00" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">Criar conta</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    modal.querySelector('#form-nova-conta').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/financeiro/contas', {
          method: 'POST',
          body: {
            nome: modal.querySelector('#ct-nome').value.trim(),
            tipo: modal.querySelector('#ct-tipo').value,
            saldo_inicial_centavos: reaisInputParaCentavos(modal.querySelector('#ct-saldo').value),
          },
        });
        fechar();
        state.sucesso = 'Conta financeira criada.';
        await carregarDados();
      } catch (err) {
        alert(err.message || 'Erro ao criar conta.');
      }
    };
  }

  function abrirModalMovimentoCaixa() {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:480px">
        <div class="modal-header">
          <h3>Movimentação de caixa</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-mov-caixa">
          <div class="modal-body" style="display:grid;gap:12px">
            <div class="form-group">
              <label>Tipo de movimento</label>
              <select id="mov-tipo" class="form-control">
                <option value="SUPRIMENTO">Suprimento (Entrada)</option>
                <option value="SANGRIA">Sangria (Retirada)</option>
                <option value="TRANSFERENCIA">Transferência entre contas</option>
              </select>
            </div>
            <div class="form-group">
              <label>Conta origem</label>
              <select id="mov-origem" class="form-control" required>
                ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group" id="mov-dest-wrap" style="display:none">
              <label>Conta destino</label>
              <select id="mov-destino" class="form-control">
                ${state.contas.map((ct) => `<option value="${ct.id}">${escHtml(ct.nome)}</option>`).join('')}
              </select>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Valor (R$)</label>
                <input type="text" id="mov-valor" class="form-control" required placeholder="0,00" />
              </div>
              <div class="form-group">
                <label>Data</label>
                <input type="date" id="mov-data" class="form-control" required value="${hojeISO()}" />
              </div>
            </div>
            <div class="form-group">
              <label>Descrição</label>
              <input type="text" id="mov-desc" class="form-control" required placeholder="Motivo da movimentação" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">Registrar</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    const selTipo = modal.querySelector('#mov-tipo');
    selTipo.onchange = () => {
      modal.querySelector('#mov-dest-wrap').style.display = selTipo.value === 'TRANSFERENCIA' ? 'block' : 'none';
    };

    modal.querySelector('#form-mov-caixa').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/financeiro/caixa/movimento', {
          method: 'POST',
          body: {
            tipo: selTipo.value,
            conta_financeira_id: modal.querySelector('#mov-origem').value,
            conta_destino_id: selTipo.value === 'TRANSFERENCIA' ? modal.querySelector('#mov-destino').value : null,
            valor_centavos: reaisInputParaCentavos(modal.querySelector('#mov-valor').value),
            data_baixa: modal.querySelector('#mov-data').value,
            descricao: modal.querySelector('#mov-desc').value.trim(),
          },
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
      ${renderTabsHeader()}
      ${state.erro ? `<div class="alert alert-danger" style="margin-bottom:14px">${escHtml(state.erro)}</div>` : ''}
      ${state.sucesso ? `<div class="alert alert-success" style="margin-bottom:14px">${escHtml(state.sucesso)}</div>` : ''}
      ${
        state.carregando
          ? '<div class="card"><p class="text-muted">Carregando informações financeiras...</p></div>'
          : state.subTab === 'PAGAR'
            ? renderPagar()
            : state.subTab === 'RECEBER'
              ? renderReceber()
              : renderCaixa()
      }
    `;

    container.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.subTab = btn.dataset.tab;
        state.sucesso = '';
        carregarDados();
      };
    });

    const btnNovaDesp = container.querySelector('#btn-nova-despesa');
    if (btnNovaDesp) btnNovaDesp.onclick = () => abrirModalDespesa();

    const btnNovaConta = container.querySelector('#btn-nova-conta');
    if (btnNovaConta) btnNovaConta.onclick = () => abrirModalNovaConta();

    const btnNovoMov = container.querySelector('#btn-novo-movimento');
    if (btnNovoMov) btnNovoMov.onclick = () => abrirModalMovimentoCaixa();

    const btnFiltrarPagar = container.querySelector('#btn-filtrar-pagar');
    if (btnFiltrarPagar) {
      btnFiltrarPagar.onclick = () => {
        state.pagarBusca = container.querySelector('#pagar-busca').value;
        state.pagarStatus = container.querySelector('#pagar-status').value;
        state.pagarCategoriaId = container.querySelector('#pagar-categoria').value;
        state.pagarDataInicio = container.querySelector('#pagar-inicio').value;
        state.pagarDataFim = container.querySelector('#pagar-fim').value;
        carregarDados();
      };
    }

    const btnFiltrarReceber = container.querySelector('#btn-filtrar-receber');
    if (btnFiltrarReceber) {
      btnFiltrarReceber.onclick = () => {
        state.receberBusca = container.querySelector('#receber-busca').value;
        state.receberStatus = container.querySelector('#receber-status').value;
        state.receberDataInicio = container.querySelector('#receber-inicio').value;
        state.receberDataFim = container.querySelector('#receber-fim').value;
        carregarDados();
      };
    }

    const btnFiltrarCaixa = container.querySelector('#btn-filtrar-caixa');
    if (btnFiltrarCaixa) {
      btnFiltrarCaixa.onclick = () => {
        state.caixaContaId = container.querySelector('#caixa-conta').value;
        state.caixaDataInicio = container.querySelector('#caixa-inicio').value;
        state.caixaDataFim = container.querySelector('#caixa-fim').value;
        carregarDados();
      };
    }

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
          await apiFetch(`/financeiro/despesas/${btn.dataset.id}/estornar`, {
            method: 'POST',
            body: { motivo },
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
  }

  carregarDados();
}
