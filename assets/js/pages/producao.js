import {
  apiFetch,
  escHtml,
  formatarBRL,
  formatarDataBR,
  formatarTiposAtendimento,
  LABELS_STATUS_ATENDIMENTO,
  LABELS_STATUS_ITEM,
  classeBadgeStatus,
  hojeISO,
} from '../api.js';

export function renderProducaoPage(container, appState, helpers) {
  let aba = 'FILA'; // FILA | HISTORICO
  let lista = [];
  let costureiras = [];
  let busca = '';
  let filaRespId = '';
  let campoData = 'ENTREGA';
  let dataInicio = '';
  let dataFim = '';

  const agora = new Date();
  const primeiroDiaMes = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-01`;
  const ultimoDiaMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0).toISOString().slice(0, 10);
  let histBusca = '';
  let histRespId = '';
  let histDataInicio = primeiroDiaMes;
  let histDataFim = ultimoDiaMes;
  let histDados = { resumo_por_costureira: [], itens: [] };
  let erro = null;
  let sucesso = null;

  async function carregarFila() {
    try {
      const params = new URLSearchParams();
      if (busca.trim()) params.set('busca', busca.trim());
      if (dataInicio) params.set('data_inicio', dataInicio);
      if (dataFim) params.set('data_fim', dataFim);
      if (dataInicio || dataFim) params.set('campo_data', campoData);

      const [ats, costs] = await Promise.all([
        apiFetch(`/api/atendimentos?${params.toString()}`),
        apiFetch('/api/costureiras'),
      ]);
      lista = (ats || []).filter((a) => ['APROVADO', 'EM_PRODUCAO', 'PRONTO'].includes(a.status));
      costureiras = (costs || []).filter((c) => c.ativo !== false);
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  async function carregarHistorico() {
    try {
      const params = new URLSearchParams();
      if (histBusca.trim()) params.set('busca', histBusca.trim());
      if (histRespId) params.set('responsavel_id', histRespId);
      if (histDataInicio) params.set('data_inicio', histDataInicio);
      if (histDataFim) params.set('data_fim', histDataFim);
      histDados = await apiFetch(`/api/producao/historico?${params.toString()}`);
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  function calcularResumoFila() {
    const mapa = {};
    for (const at of lista) {
      for (const it of at.itens || []) {
        if (it.status_item === 'CANCELADO') continue;
        const respId = it.responsavel_id ? Number(it.responsavel_id) : null;
        const chave = respId !== null ? String(respId) : 'SEM';
        if (!mapa[chave]) {
          mapa[chave] = {
            chave,
            responsavel_id: respId,
            responsavel_nome: it.responsavel_nome || 'Sem costureira atribuída',
            total_servicos: 0,
            concluidos: 0,
            em_andamento: 0,
            valor_total_centavos: 0,
          };
        }
        mapa[chave].total_servicos += 1;
        if (it.status_item === 'PRONTO' || it.status_item === 'ENTREGUE') mapa[chave].concluidos += 1;
        else mapa[chave].em_andamento += 1;
        mapa[chave].valor_total_centavos += Number(it.valor_total_centavos || 0);
      }
    }
    return Object.values(mapa).sort((a, b) => b.total_servicos - a.total_servicos);
  }

  function renderCardsCostureiras(resumo, selecionado, onSelect) {
    if (!resumo.length) return '';
    return `
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:0.85rem;margin-block-end:1.25rem;">
        ${resumo
          .map((rc) => {
            const chave = rc.chave ?? (rc.responsavel_id !== null ? String(rc.responsavel_id) : 'SEM');
            const sel = chave === selecionado;
            const sem = rc.responsavel_id === null;
            return `
              <div class="card" data-card-resp="${chave}" style="cursor:pointer;border-block-start:4px solid ${sem ? 'var(--borda-forte)' : 'var(--verde-profundo)'};outline:${sel ? '2px solid var(--verde-profundo)' : 'none'};background:${sel ? 'var(--verde-salvia-claro)' : '#fff'};display:flex;flex-direction:column;justify-content:space-between;gap:0.45rem;">
                <div>
                  <div style="font-size:0.84rem;color:var(--texto-secundario);font-weight:600;">${escHtml(rc.responsavel_nome)}</div>
                  <div style="font-size:1.45rem;font-weight:700;color:${sem ? 'var(--texto-secundario)' : 'var(--verde-profundo)'};margin-block-start:0.2rem;">
                    ${rc.total_servicos} ${rc.total_servicos === 1 ? 'serviço' : 'serviços'}
                  </div>
                  <div style="font-size:0.8rem;color:var(--texto-secundario);margin-block-start:0.15rem;">
                    ${rc.concluidos} concluído(s) • ${rc.em_andamento} em andamento
                  </div>
                </div>
                <div class="valor-moeda" style="font-size:0.92rem;font-weight:700;padding-block-start:0.45rem;border-block-start:1px solid var(--borda);color:var(--cor-sucesso);">
                  ${formatarBRL(rc.valor_total_centavos)}
                </div>
              </div>`;
          })
          .join('')}
      </div>
    `;
  }

  function render() {
    const resumoFila = calcularResumoFila();
    const listaExibida = filaRespId
      ? lista.filter((at) =>
          (at.itens || []).some((it) =>
            filaRespId === 'SEM' ? !it.responsavel_id : String(it.responsavel_id || '') === filaRespId
          )
        )
      : lista;

    container.innerHTML = `
      <div>
        <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
          <h1 style="margin:0;font-size:1.75rem;">Em produção</h1>
          <div style="display:inline-flex;gap:0.4rem;padding:0.25rem;border-radius:10px;border:1px solid var(--borda-forte);background:#fff;">
            <button type="button" id="tab-prod-fila" class="btn btn-sm ${aba === 'FILA' ? 'btn-primario' : 'btn-secundario'}" style="border:none;">Fila atual</button>
            <button type="button" id="tab-prod-hist" class="btn btn-sm ${aba === 'HISTORICO' ? 'btn-primario' : 'btn-secundario'}" style="border:none;">Histórico</button>
          </div>
        </header>

        ${erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(erro)}</div>` : ''}
        ${sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(sucesso)}</div>` : ''}

        ${
          aba === 'FILA'
            ? `
          <div class="card" style="margin-block-end:1.25rem;">
            <form id="form-fila-busca" style="display:flex;flex-direction:column;gap:0.8rem;">
              <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
                <input id="fila-busca-inp" type="search" placeholder="Buscar cliente, peça, costureira ou nº" value="${escHtml(busca)}" style="flex:1 1 260px;" />
                <button type="submit" class="btn btn-primario">Filtrar</button>
              </div>
              <div style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;padding-block-start:0.75rem;border-block-start:1px solid var(--borda);">
                <div>
                  <label style="font-size:0.82rem;">Filtrar data por</label>
                  <select id="fila-cdata"><option value="ENTREGA" ${campoData === 'ENTREGA' ? 'selected' : ''}>Data de Entrega</option><option value="PEDIDO" ${campoData === 'PEDIDO' ? 'selected' : ''}>Data de Emissão</option><option value="PROVA" ${campoData === 'PROVA' ? 'selected' : ''}>Data da Prova</option></select>
                </div>
                <div><label style="font-size:0.82rem;">De</label><input id="fila-dini" type="date" value="${escHtml(dataInicio)}" /></div>
                <div><label style="font-size:0.82rem;">Até</label><input id="fila-dfim" type="date" value="${escHtml(dataFim)}" /></div>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                  <button type="button" id="fila-hoje" class="btn btn-secundario btn-sm">Hoje</button>
                  <button type="button" id="fila-mes" class="btn btn-secundario btn-sm">Este mês</button>
                  <button type="button" id="fila-limpar" class="btn btn-secundario btn-sm">Limpar</button>
                </div>
              </div>
            </form>
          </div>

          ${renderCardsCostureiras(resumoFila, filaRespId)}

          ${
            listaExibida.length === 0
              ? '<section class="card" style="text-align:center;padding:2rem;">Nenhum atendimento em produção.</section>'
              : `<div style="display:grid;gap:1.25rem;">
                  ${listaExibida
                    .map(
                      (at) => `
                    <article class="card">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:0.75rem;margin-block-end:0.85rem;">
                        <div>
                          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                            <strong style="font-size:1.15rem;">OS #${at.numero_sequencial} — ${escHtml(at.cliente_nome)}</strong>
                            <span class="badge ${classeBadgeStatus(at.status)}">${escHtml(LABELS_STATUS_ATENDIMENTO[at.status] || at.status)}</span>
                          </div>
                          <div style="font-size:0.85rem;color:var(--texto-secundario);">Entrega: ${formatarDataBR(at.data_entrega_prometida)} • ${escHtml(formatarTiposAtendimento(at.tipo))}</div>
                        </div>
                        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                          ${at.status === 'APROVADO' ? `<button type="button" class="btn btn-secundario btn-sm" data-os-st="${at.id}:EM_PRODUCAO">Iniciar Produção</button>` : ''}
                          ${at.status !== 'PRONTO' ? `<button type="button" class="btn btn-salvia btn-sm" data-os-st="${at.id}:PRONTO">Marcar Pronto</button>` : ''}
                          <button type="button" class="btn btn-primario btn-sm" data-os-st="${at.id}:ENTREGUE">Marcar Entregue</button>
                          <button type="button" class="btn btn-secundario btn-sm" data-abrir-os="${at.id}">Abrir OS</button>
                        </div>
                      </div>
                      <div class="table-wrap">
                        <table>
                          <thead><tr><th>Peça</th><th>Descrição</th><th>Costureira Responsável</th><th>Andamento</th><th style="text-align:right;">Valor</th></tr></thead>
                          <tbody>
                            ${(at.itens || [])
                              .map(
                                (it) => `
                              <tr>
                                <td style="font-weight:700;">${escHtml(it.tipo_peca)}</td>
                                <td>${escHtml(it.descricao)}</td>
                                <td>
                                  <select data-resp="${at.id}:${it.id}" style="min-height:36px;">
                                    <option value="">— Selecionar costureira —</option>
                                    ${costureiras.map((c) => `<option value="${c.id}" ${Number(it.responsavel_id) === Number(c.id) ? 'selected' : ''}>${escHtml(c.nome)}</option>`).join('')}
                                  </select>
                                </td>
                                <td>
                                  <select data-itst="${at.id}:${it.id}" style="min-height:36px;">
                                    ${Object.entries(LABELS_STATUS_ITEM).map(([k, l]) => `<option value="${k}" ${it.status_item === k ? 'selected' : ''}>${l}</option>`).join('')}
                                  </select>
                                </td>
                                <td class="valor-moeda" style="text-align:right;">${formatarBRL(it.valor_total_centavos)}</td>
                              </tr>`
                              )
                              .join('')}
                          </tbody>
                        </table>
                      </div>
                    </article>`
                    )
                    .join('')}
                </div>`
          }`
            : `
          <div class="card" style="margin-block-end:1.25rem;">
            <form id="form-hist-busca" style="display:flex;flex-direction:column;gap:0.8rem;">
              <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
                <input id="hist-busca-inp" type="search" placeholder="Buscar costureira, cliente, peça ou nº" value="${escHtml(histBusca)}" style="flex:1 1 260px;" />
                <select id="hist-resp-sel" style="width:auto;flex:0 1 230px;">
                  <option value="">Todas as costureiras</option>
                  ${costureiras.map((c) => `<option value="${c.id}" ${String(c.id) === histRespId ? 'selected' : ''}>${escHtml(c.nome)}</option>`).join('')}
                </select>
                <button type="submit" class="btn btn-primario">Filtrar</button>
              </div>
              <div style="display:flex;gap:0.75rem;flex-wrap:wrap;align-items:flex-end;padding-block-start:0.75rem;border-block-start:1px solid var(--borda);">
                <div><label style="font-size:0.82rem;">De</label><input id="hist-dini" type="date" value="${escHtml(histDataInicio)}" /></div>
                <div><label style="font-size:0.82rem;">Até</label><input id="hist-dfim" type="date" value="${escHtml(histDataFim)}" /></div>
                <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
                  <button type="button" id="hist-mes" class="btn btn-secundario btn-sm">Este mês</button>
                  <button type="button" id="hist-hoje" class="btn btn-secundario btn-sm">Hoje</button>
                  <button type="button" id="hist-limpar" class="btn btn-secundario btn-sm">Limpar</button>
                </div>
              </div>
            </form>
          </div>

          ${renderCardsCostureiras(histDados.resumo_por_costureira || [], histRespId)}

          <div class="card">
            <h2 style="margin:0 0 0.85rem;font-size:1.1rem;">Serviços registrados (${(histDados.itens || []).length})</h2>
            <div class="table-wrap">
              <table>
                <thead><tr><th>OS</th><th>Data</th><th>Costureira</th><th>Cliente</th><th>Peça / Serviço</th><th>Qtd</th><th>Status</th><th style="text-align:right;">Valor</th></tr></thead>
                <tbody>
                  ${
                    (histDados.itens || []).length === 0
                      ? '<tr><td colspan="8" style="text-align:center;color:var(--texto-secundario);padding:1.5rem;">Nenhum serviço encontrado.</td></tr>'
                      : (histDados.itens || [])
                          .map(
                            (it) => `
                          <tr data-abrir-os="${it.atendimento_id}" style="cursor:pointer;">
                            <td style="font-weight:700;">#${it.numero_sequencial}</td>
                            <td>${formatarDataBR(it.data_referencia)}</td>
                            <td style="font-weight:600;">${escHtml(it.responsavel_nome)}</td>
                            <td>${escHtml(it.cliente_nome)}</td>
                            <td><strong>${escHtml(it.tipo_peca)}</strong> — ${escHtml(it.descricao)}</td>
                            <td>${it.quantidade}</td>
                            <td><span class="badge badge-orcamento">${escHtml(LABELS_STATUS_ITEM[it.status_item] || it.status_item)}</span></td>
                            <td class="valor-moeda" style="text-align:right;">${formatarBRL(it.valor_total_centavos)}</td>
                          </tr>`
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>`
        }
      </div>
    `;

    document.getElementById('tab-prod-fila').onclick = () => { aba = 'FILA'; carregarFila(); };
    document.getElementById('tab-prod-hist').onclick = () => { aba = 'HISTORICO'; carregarHistorico(); };

    if (aba === 'FILA') {
      document.getElementById('form-fila-busca').onsubmit = (e) => { e.preventDefault(); busca = document.getElementById('fila-busca-inp').value; carregarFila(); };
      document.getElementById('fila-cdata').onchange = (e) => { campoData = e.target.value; carregarFila(); };
      document.getElementById('fila-dini').onchange = (e) => { dataInicio = e.target.value; carregarFila(); };
      document.getElementById('fila-dfim').onchange = (e) => { dataFim = e.target.value; carregarFila(); };
      document.getElementById('fila-hoje').onclick = () => { const h = hojeISO(); dataInicio = h; dataFim = h; carregarFila(); };
      document.getElementById('fila-mes').onclick = () => { dataInicio = primeiroDiaMes; dataFim = ultimoDiaMes; carregarFila(); };
      document.getElementById('fila-limpar').onclick = () => { busca = ''; dataInicio = ''; dataFim = ''; filaRespId = ''; carregarFila(); };
      container.querySelectorAll('[data-card-resp]').forEach((c) => {
        c.onclick = () => { filaRespId = filaRespId === c.dataset.cardResp ? '' : c.dataset.cardResp; render(); };
      });
      container.querySelectorAll('[data-os-st]').forEach((b) => {
        b.onclick = async () => {
          const [id, st] = b.dataset.osSt.split(':');
          await apiFetch(`/api/atendimentos/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: st }) });
          sucesso = `Status atualizado para ${LABELS_STATUS_ATENDIMENTO[st] || st}.`;
          carregarFila();
        };
      });
      container.querySelectorAll('[data-resp]').forEach((s) => {
        s.onchange = async () => {
          const [aid, iid] = s.dataset.resp.split(':');
          await apiFetch(`/api/atendimentos/${aid}/itens/${iid}/responsavel`, { method: 'PATCH', body: JSON.stringify({ responsavel_id: s.value ? Number(s.value) : null }) });
          sucesso = 'Costureira atualizada!';
          carregarFila();
        };
      });
      container.querySelectorAll('[data-itst]').forEach((s) => {
        s.onchange = async () => {
          const [aid, iid] = s.dataset.itst.split(':');
          await apiFetch(`/api/atendimentos/${aid}/itens/${iid}/status`, { method: 'PATCH', body: JSON.stringify({ status_item: s.value }) });
          carregarFila();
        };
      });
    } else {
      document.getElementById('form-hist-busca').onsubmit = (e) => { e.preventDefault(); histBusca = document.getElementById('hist-busca-inp').value; carregarHistorico(); };
      document.getElementById('hist-resp-sel').onchange = (e) => { histRespId = e.target.value; carregarHistorico(); };
      document.getElementById('hist-dini').onchange = (e) => { histDataInicio = e.target.value; carregarHistorico(); };
      document.getElementById('hist-dfim').onchange = (e) => { histDataFim = e.target.value; carregarHistorico(); };
      document.getElementById('hist-mes').onclick = () => { histDataInicio = primeiroDiaMes; histDataFim = ultimoDiaMes; carregarHistorico(); };
      document.getElementById('hist-hoje').onclick = () => { const h = hojeISO(); histDataInicio = h; histDataFim = h; carregarHistorico(); };
      document.getElementById('hist-limpar').onclick = () => { histBusca = ''; histRespId = ''; histDataInicio = ''; histDataFim = ''; carregarHistorico(); };
      container.querySelectorAll('[data-card-resp]').forEach((c) => {
        c.onclick = () => {
          if (c.dataset.cardResp === 'SEM') return;
          histRespId = histRespId === c.dataset.cardResp ? '' : c.dataset.cardResp;
          carregarHistorico();
        };
      });
    }

    container.querySelectorAll('[data-abrir-os]').forEach((el) => {
      el.onclick = () => helpers.navegarPara('ATENDIMENTOS', { atendimentoPreId: Number(el.dataset.abrirOs) });
    });
  }

  carregarFila();
}
