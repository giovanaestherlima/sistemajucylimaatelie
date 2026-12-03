import {
  apiFetch,
  escHtml,
  formatarBRL,
  reaisInputParaCentavos,
  centavosParaReaisInput,
  formatarDataBR,
  classeBadgeStatus,
  hojeISO,
  gerarChaveIdempotencia,
  comprimirImagemProduto,
  lerArquivoComoDataUrl,
  ehFormaCartao,
  getToken,
} from '../api.js';

export function renderProdutosPage(container, appState) {
  const podeGerenciar = ['ADMIN', 'GERENTE'].includes(appState.usuario?.papel || '');
  let aba = 'VENDAS'; // VENDAS | ESTOQUE
  let produtos = [];
  let vendas = [];
  let tiposPeca = [];
  let clientes = [];
  let buscaEst = '';
  let filtroTipoEst = 'TODOS';
  let filtroStatusEst = 'TODOS';
  let filtroStatusVenda = 'TODOS';
  let buscaVenda = '';
  let vendaDetalhe = null;
  let produtoDetalhe = null;
  let erro = null;
  let sucesso = null;

  async function carregarTudo() {
    try {
      const pEst = new URLSearchParams();
      if (buscaEst.trim()) pEst.set('busca', buscaEst.trim());
      if (filtroTipoEst !== 'TODOS') pEst.set('tipo_peca_nome', filtroTipoEst);
      if (filtroStatusEst !== 'TODOS') pEst.set('status', filtroStatusEst);

      const pVen = new URLSearchParams();
      if (filtroStatusVenda !== 'TODOS') pVen.set('status', filtroStatusVenda);
      if (buscaVenda.trim()) pVen.set('busca', buscaVenda.trim());

      const [prods, vends, tipos, clis] = await Promise.all([
        apiFetch(`/api/produtos?${pEst.toString()}`),
        apiFetch(`/api/vendas-produtos?${pVen.toString()}`),
        apiFetch('/api/tipos-peca'),
        apiFetch('/api/clientes'),
      ]);
      produtos = prods || [];
      vendas = vends || [];
      tiposPeca = tipos || [];
      clientes = clis || [];
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  function render() {
    container.innerHTML = `
      <div>
        <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
          <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;">
            <h1 style="margin:0;font-size:1.75rem;">Produtos</h1>
            <div style="display:inline-flex;gap:0.4rem;padding:0.25rem;border-radius:10px;border:1px solid var(--borda-forte);background:#fff;">
              <button type="button" id="tab-prod-vendas" class="btn btn-sm ${aba === 'VENDAS' ? 'btn-primario' : 'btn-secundario'}" style="border:none;">Vendas (${vendas.length})</button>
              <button type="button" id="tab-prod-estoque" class="btn btn-sm ${aba === 'ESTOQUE' ? 'btn-primario' : 'btn-secundario'}" style="border:none;">Estoque (${produtos.length})</button>
            </div>
          </div>
          <div>
            ${aba === 'VENDAS' ? '<button type="button" id="btn-nova-venda" class="btn btn-primario">Nova venda</button>' : '<button type="button" id="btn-nova-peca" class="btn btn-primario">Nova peça</button>'}
          </div>
        </header>

        ${erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(erro)}</div>` : ''}
        ${sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(sucesso)}</div>` : ''}

        ${aba === 'VENDAS' ? renderAbaVendas() : renderAbaEstoque()}
      </div>
    `;

    document.getElementById('tab-prod-vendas').onclick = () => { aba = 'VENDAS'; render(); };
    document.getElementById('tab-prod-estoque').onclick = () => { aba = 'ESTOQUE'; render(); };

    if (aba === 'VENDAS') bindVendas();
    else bindEstoque();
  }

  function renderAbaVendas() {
    return `
      <div class="card" style="margin-block-end:1.25rem;">
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;margin-block-end:0.75rem;">
          ${[
            ['TODOS', 'Todas'],
            ['ABERTA', 'Abertas'],
            ['PARCIAL', 'Parciais'],
            ['QUITADA', 'Quitadas'],
            ['CANCELADA', 'Canceladas'],
          ]
            .map(([id, l]) => `<button type="button" class="btn btn-sm ${filtroStatusVenda === id ? 'btn-primario' : 'btn-secundario'}" data-vst="${id}">${l}</button>`)
            .join('')}
        </div>
        <form id="form-busca-venda" style="display:flex;gap:0.65rem;flex-wrap:wrap;">
          <input id="v-busca-inp" type="search" placeholder="Buscar cliente, peça ou nº" value="${escHtml(buscaVenda)}" style="flex:1 1 260px;" />
          <button type="submit" class="btn btn-primario btn-sm">Filtrar</button>
        </form>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Itens</th><th>Total</th><th>Pago</th><th>Saldo</th><th>Status</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${
                vendas.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;color:var(--texto-secundario);padding:1.5rem;">Nenhuma venda registrada.</td></tr>'
                  : vendas
                      .map((v) => {
                        const resumoItens = (v.itens || []).map((i) => `${i.codigo_snapshot ? `[${i.codigo_snapshot}] ` : ''}${i.tipo_peca_nome}: ${i.descricao}`).join(' • ');
                        const stLabel = v.status === 'NO_ORCAMENTO' ? 'No Orçamento' : v.status;
                        return `
                        <tr data-abrir-v="${v.id}" style="cursor:pointer;">
                          <td style="font-weight:700;">#${v.numero_venda}</td>
                          <td>${formatarDataBR(v.data_venda_iso || v.data_venda)}</td>
                          <td><strong>${escHtml(v.cliente_nome || v.cliente_avulso_nome || 'Cliente avulso')}</strong></td>
                          <td><div class="line-clamp-2" style="max-width:250px;font-size:0.84rem;">${escHtml(resumoItens)}</div></td>
                          <td class="valor-moeda">${formatarBRL(v.total_centavos)}</td>
                          <td class="valor-moeda" style="color:var(--cor-sucesso);">${formatarBRL(v.valor_pago_centavos)}</td>
                          <td class="valor-moeda">${formatarBRL(v.saldo_centavos)}</td>
                          <td><span class="badge ${classeBadgeStatus(v.status === 'NO_ORCAMENTO' ? 'QUITADA' : v.status)}">${escHtml(stLabel)}</span></td>
                          <td style="text-align:right;" data-stop="1">
                            ${v.status !== 'CANCELADA' && v.status !== 'QUITADA' && v.status !== 'NO_ORCAMENTO' && Number(v.saldo_centavos) > 0 ? `<button type="button" class="btn btn-primario btn-sm" data-baixa-v="${v.id}">Dar baixa</button>` : ''}
                          </td>
                        </tr>`;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      ${vendaDetalhe ? renderDetalheVenda() : ''}
    `;
  }

  function renderDetalheVenda() {
    const v = vendaDetalhe;
    return `
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;margin-block-end:1rem;">
          <div>
            <h2 style="margin:0;">Venda #${v.numero_venda}</h2>
            <div style="font-size:0.88rem;color:var(--texto-secundario);">${escHtml(v.cliente_nome || v.cliente_avulso_nome || 'Cliente avulso')} • ${formatarDataBR(v.data_venda_iso || v.data_venda)}</div>
          </div>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" id="vd-pdf" class="btn btn-secundario btn-sm">Imprimir recibo</button>
            ${v.status !== 'CANCELADA' && v.status !== 'QUITADA' && v.status !== 'NO_ORCAMENTO' && Number(v.saldo_centavos) > 0 ? `<button type="button" id="vd-baixa" class="btn btn-primario btn-sm">Dar baixa</button>` : ''}
            ${podeGerenciar && v.status !== 'CANCELADA' ? `<button type="button" id="vd-cancelar" class="btn btn-perigo btn-sm">Cancelar venda</button>` : ''}
            <button type="button" id="vd-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Peça</th><th>Tam</th><th>Qtd</th><th style="text-align:right;">Subtotal</th></tr></thead>
            <tbody>
              ${(v.itens || []).map((i) => `<tr><td>${escHtml(i.tipo_peca_nome)} — ${escHtml(i.descricao)}</td><td>${escHtml(i.tamanho)}</td><td>${i.quantidade}</td><td class="valor-moeda" style="text-align:right;">${formatarBRL(i.subtotal_centavos)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderAbaEstoque() {
    return `
      <div class="card" style="margin-block-end:1.25rem;">
        <form id="form-busca-est" style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1 1 240px;">
            <label style="font-size:0.82rem;">Buscar código, peça, descrição, cor ou valor</label>
            <input id="est-busca-inp" type="search" value="${escHtml(buscaEst)}" placeholder="Buscar..." />
          </div>
          <div>
            <label style="font-size:0.82rem;">Tipo</label>
            <select id="est-f-tipo">
              <option value="TODOS">Todos</option>
              ${tiposPeca.map((t) => `<option value="${escHtml(t.nome)}" ${filtroTipoEst === t.nome ? 'selected' : ''}>${escHtml(t.nome)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label style="font-size:0.82rem;">Status</label>
            <select id="est-f-st">
              <option value="TODOS" ${filtroStatusEst === 'TODOS' ? 'selected' : ''}>Todos</option>
              <option value="DISPONIVEL" ${filtroStatusEst === 'DISPONIVEL' ? 'selected' : ''}>Disponível</option>
              <option value="RESERVADA" ${filtroStatusEst === 'RESERVADA' ? 'selected' : ''}>Reservada</option>
              <option value="VENDIDA" ${filtroStatusEst === 'VENDIDA' ? 'selected' : ''}>Vendida</option>
              <option value="INATIVA" ${filtroStatusEst === 'INATIVA' ? 'selected' : ''}>Inativa</option>
            </select>
          </div>
          <button type="submit" class="btn btn-primario">Filtrar</button>
        </form>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Foto</th><th>Código</th><th>Peça</th><th>Tamanho</th><th>Cor</th><th>Preço</th><th>Qtd</th><th>Status</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${
                produtos.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;color:var(--texto-secundario);padding:1.5rem;">Nenhuma peça cadastrada.</td></tr>'
                  : produtos
                      .map(
                        (p) => `
                      <tr data-abrir-p="${p.id}" style="cursor:pointer;">
                        <td>${p.foto_principal_thumb ? `<img src="${escHtml(p.foto_principal_thumb)}" alt="${escHtml(p.descricao)}" width="44" height="44" style="border-radius:8px;object-fit:cover;" />` : '<div style="width:44px;height:44px;border-radius:8px;background:var(--creme);border:1px solid var(--borda);display:flex;align-items:center;justify-content:center;font-size:0.7rem;color:var(--texto-secundario);">Sem foto</div>'}</td>
                        <td style="font-weight:700;">${escHtml(p.codigo)}</td>
                        <td><strong>${escHtml(p.tipo_peca_nome)}</strong><div style="font-size:0.82rem;color:var(--texto-secundario);">${escHtml(p.descricao)}</div></td>
                        <td>${escHtml(p.tamanho)}</td>
                        <td>${escHtml(p.cor || '—')}</td>
                        <td class="valor-moeda">${formatarBRL(p.preco_venda_centavos)}</td>
                        <td style="font-weight:700;">${p.quantidade_atual}</td>
                        <td><span class="badge ${classeBadgeStatus(p.status)}">${escHtml(p.status)}</span></td>
                        <td style="text-align:right;" data-stop="1">
                          <div style="display:flex;gap:0.4rem;align-items:center;justify-content:flex-end;flex-wrap:nowrap;">
                            <button type="button" class="btn btn-secundario btn-sm" data-ed-p="${p.id}" style="min-height:32px;padding:0.25rem 0.65rem;font-size:0.82rem;">Editar</button>
                            <details class="kebab-menu">
                              <summary aria-label="Mais ações" style="min-height:32px;min-width:32px;padding:0.2rem 0.45rem;">⋮</summary>
                              <div class="kebab-dropdown">
                                <button type="button" class="kebab-item" data-aj-p="${p.id}">Ajustar estoque</button>
                                <button type="button" class="kebab-item kebab-item-perigo" data-del-p="${p.id}">Excluir</button>
                              </div>
                            </details>
                          </div>
                        </td>
                      </tr>`
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>

      ${produtoDetalhe ? renderDetalheProduto() : ''}
    `;
  }

  function renderDetalheProduto() {
    const p = produtoDetalhe;
    return `
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.85rem;">
          <h2 style="margin:0;">${escHtml(p.codigo)} — ${escHtml(p.tipo_peca_nome)}</h2>
          <button type="button" id="pd-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <p style="margin:0 0 0.75rem;">${escHtml(p.descricao)} • Tam: <strong>${escHtml(p.tamanho)}</strong> • Qtd: <strong>${p.quantidade_atual}</strong> • Preço: <strong>${formatarBRL(p.preco_venda_centavos)}</strong></p>
        ${(p.fotos || []).length > 0 ? `<div style="display:flex;gap:0.75rem;flex-wrap:wrap;">${p.fotos.map((f) => `<a href="${escHtml(f.url)}" target="_blank"><img src="${escHtml(f.thumb_url || f.url)}" style="width:90px;height:90px;object-fit:cover;border-radius:10px;border:1px solid var(--borda);" /></a>`).join('')}</div>` : ''}
      </section>
    `;
  }

  function bindVendas() {
    document.getElementById('btn-nova-venda').onclick = () => abrirModalNovaVenda();
    container.querySelectorAll('[data-vst]').forEach((b) => { b.onclick = () => { filtroStatusVenda = b.dataset.vst; carregarTudo(); }; });
    document.getElementById('form-busca-venda').onsubmit = (e) => { e.preventDefault(); buscaVenda = document.getElementById('v-busca-inp').value; carregarTudo(); };
    container.querySelectorAll('[data-stop]').forEach((el) => { el.onclick = (e) => e.stopPropagation(); });
    container.querySelectorAll('.kebab-menu').forEach((det) => {
      det.addEventListener('toggle', () => {
        if (det.open) {
          container.querySelectorAll('.kebab-menu[open]').forEach((other) => {
            if (other !== det) other.open = false;
          });
        }
      });
    });
    container.querySelectorAll('[data-abrir-v]').forEach((tr) => {
      tr.onclick = async () => { vendaDetalhe = await apiFetch(`/api/vendas-produtos/${tr.dataset.abrirV}`); render(); };
    });
    container.querySelectorAll('[data-baixa-v]').forEach((b) => {
      b.onclick = async () => {
        const v = await apiFetch(`/api/vendas-produtos/${b.dataset.baixaV}`);
        abrirModalBaixaVenda(v);
      };
    });
    if (vendaDetalhe) {
      document.getElementById('vd-fechar').onclick = () => { vendaDetalhe = null; render(); };
      document.getElementById('vd-pdf').onclick = () => window.open(`/api/vendas-produtos/${vendaDetalhe.id}/pdf?token=${encodeURIComponent(getToken() || '')}`, '_blank');
      document.getElementById('vd-baixa')?.addEventListener('click', () => abrirModalBaixaVenda(vendaDetalhe));
      document.getElementById('vd-cancelar')?.addEventListener('click', async () => {
        const motivo = window.prompt('Motivo do cancelamento:');
        if (!motivo) return;
        vendaDetalhe = await apiFetch(`/api/vendas-produtos/${vendaDetalhe.id}/cancelar`, { method: 'POST', body: JSON.stringify({ motivo }) });
        sucesso = `Venda #${vendaDetalhe.numero_venda} cancelada.`;
        await carregarTudo();
      });
    }
  }

  function bindEstoque() {
    document.getElementById('btn-nova-peca').onclick = () => abrirModalProduto(null);
    document.getElementById('form-busca-est').onsubmit = (e) => { e.preventDefault(); buscaEst = document.getElementById('est-busca-inp').value; carregarTudo(); };
    document.getElementById('est-f-tipo').onchange = (e) => { filtroTipoEst = e.target.value; carregarTudo(); };
    document.getElementById('est-f-st').onchange = (e) => { filtroStatusEst = e.target.value; carregarTudo(); };
    container.querySelectorAll('[data-stop]').forEach((el) => { el.onclick = (e) => e.stopPropagation(); });
    container.querySelectorAll('.kebab-menu').forEach((det) => {
      det.addEventListener('toggle', () => {
        if (det.open) {
          container.querySelectorAll('.kebab-menu[open]').forEach((other) => {
            if (other !== det) other.open = false;
          });
        }
      });
    });
    container.querySelectorAll('[data-abrir-p]').forEach((tr) => {
      tr.onclick = async () => { produtoDetalhe = await apiFetch(`/api/produtos/${tr.dataset.abrirP}`); render(); };
    });
    container.querySelectorAll('[data-ed-p]').forEach((b) => {
      b.onclick = async () => {
        const p = await apiFetch(`/api/produtos/${b.dataset.edP}`);
        abrirModalProduto(p);
      };
    });
    container.querySelectorAll('[data-aj-p]').forEach((b) => {
      b.onclick = () => {
        const prod = produtos.find((x) => String(x.id) === String(b.dataset.ajP));
        const dlg = document.createElement('dialog');
        dlg.style.maxWidth = '440px';
        dlg.innerHTML = `
          <form id="form-aj-est" style="padding:1.5rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
              <h2 style="margin:0;font-size:1.25rem;">Ajustar estoque</h2>
              <button type="button" id="aj-fechar" class="btn btn-secundario btn-sm">Fechar</button>
            </div>
            ${prod ? `<p style="margin:0 0 0.85rem;"><strong>${escHtml(prod.codigo)}</strong> — ${escHtml(prod.descricao)} (Atual: <strong>${prod.quantidade_atual}</strong>)</p>` : ''}
            <div style="display:grid;gap:0.85rem;">
              <div>
                <label>Tipo de ajuste</label>
                <select id="aj-tipo">
                  <option value="ENTRADA">Entrada (+ adicionar peças)</option>
                  <option value="SAIDA">Saída (- remover peças)</option>
                </select>
              </div>
              <div>
                <label>Quantidade</label>
                <input type="number" id="aj-qtd" min="1" required value="1" />
              </div>
              <div>
                <label>Motivo</label>
                <input type="text" id="aj-motivo" required placeholder="Ex: Reposição, Produção própria, Perda" />
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
              <button type="button" id="aj-cancel" class="btn btn-secundario">Cancelar</button>
              <button type="submit" class="btn btn-primario">Salvar ajuste</button>
            </div>
          </form>
        `;
        document.body.appendChild(dlg);
        dlg.showModal();
        const fechar = () => { dlg.close(); dlg.remove(); };
        dlg.querySelector('#aj-fechar').onclick = fechar;
        dlg.querySelector('#aj-cancel').onclick = fechar;
        dlg.querySelector('#form-aj-est').onsubmit = async (e) => {
          e.preventDefault();
          const tipo = dlg.querySelector('#aj-tipo').value;
          const qtd = Math.max(1, parseInt(dlg.querySelector('#aj-qtd').value || '0', 10));
          const delta = tipo === 'SAIDA' ? -qtd : qtd;
          const motivo = dlg.querySelector('#aj-motivo').value.trim();
          try {
            await apiFetch(`/api/produtos/${b.dataset.ajP}/estoque`, {
              method: 'POST',
              body: JSON.stringify({ tipo, quantidade_delta: delta, motivo }),
            });
            fechar();
            sucesso = 'Estoque ajustado!';
            await carregarTudo();
          } catch (err) {
            alert(err.message || 'Erro ao ajustar estoque.');
          }
        };
      };
    });
    container.querySelectorAll('[data-del-p]').forEach((b) => {
      b.onclick = async () => {
        if (!window.confirm('Excluir esta peça?')) return;
        try {
          await apiFetch(`/api/produtos/${b.dataset.delP}`, { method: 'DELETE' });
          sucesso = 'Peça excluída.';
          await carregarTudo();
        } catch (err) {
          erro = err.message;
          render();
        }
      };
    });
    document.getElementById('pd-fechar')?.addEventListener('click', () => { produtoDetalhe = null; render(); });
  }

  function abrirModalProduto(existente) {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '660px';
    dlg.style.width = '96%';
    const f = {
      id: existente?.id || null,
      codigo: existente?.codigo || '',
      tipo_peca_nome: existente?.tipo_peca_nome || tiposPeca[0]?.nome || 'Vestido',
      descricao: existente?.descricao || '',
      tamanho: existente?.tamanho || 'M',
      cor: existente?.cor || '',
      tecido: existente?.tecido || '',
      marca: existente?.marca || '',
      preco_venda_reais: centavosParaReaisInput(existente?.preco_venda_centavos),
      preco_custo_reais: centavosParaReaisInput(existente?.preco_custo_centavos),
      quantidade_inicial: existente?.quantidade_atual ?? 1,
      localizacao: existente?.localizacao || '',
      observacoes: existente?.observacoes || '',
      fotos_existentes: [...(existente?.fotos || [])],
      fotos_novas: [],
    };
    let erroM = null;

    function renderM() {
      dlg.innerHTML = `
        <form id="m-prod-form" style="padding:1.5rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
            <h2 style="margin:0;">${f.id ? 'Editar peça' : 'Nova peça'}</h2>
            <button type="button" id="mp-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
          ${erroM ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.7rem;border-radius:8px;margin-block-end:0.85rem;">${escHtml(erroM)}</div>` : ''}
          <div class="grid-2" style="margin-block-end:0.75rem;">
            <div><label>Código</label><input id="mp-cod" type="text" placeholder="Vazio gera automático" value="${escHtml(f.codigo)}" /></div>
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <label style="margin:0;">Tipo de peça</label>
                <button type="button" id="mp-novo-tipo" class="btn btn-secundario btn-sm" style="min-height:28px;padding:0.15rem 0.5rem;">Novo tipo</button>
              </div>
              <select id="mp-tipo">${tiposPeca.map((t) => `<option value="${escHtml(t.nome)}" ${t.nome === f.tipo_peca_nome ? 'selected' : ''}>${escHtml(t.nome)}</option>`).join('')}</select>
            </div>
          </div>
          <div style="margin-block-end:0.75rem;"><label>Descrição curta</label><input id="mp-desc" type="text" required value="${escHtml(f.descricao)}" /></div>
          <div class="grid-3" style="margin-block-end:0.75rem;">
            <div><label>Tamanho</label><input id="mp-tam" type="text" value="${escHtml(f.tamanho)}" /></div>
            <div><label>Cor</label><input id="mp-cor" type="text" value="${escHtml(f.cor)}" /></div>
            <div><label>Localização</label><input id="mp-loc" type="text" value="${escHtml(f.localizacao)}" /></div>
          </div>
          <div class="grid-3" style="margin-block-end:0.75rem;">
            <div><label>Preço de venda (R$)</label><input id="mp-pv" type="text" required value="${escHtml(f.preco_venda_reais)}" /></div>
            ${podeGerenciar ? `<div><label>Preço de custo (R$)</label><input id="mp-pc" type="text" value="${escHtml(f.preco_custo_reais)}" /></div>` : ''}
            ${!f.id ? `<div><label>Quantidade</label><input id="mp-qtd" type="number" min="0" value="${f.quantidade_inicial}" /></div>` : ''}
          </div>
          <div style="margin-block-end:0.75rem;"><label>Observações</label><textarea id="mp-obs" rows="2">${escHtml(f.observacoes)}</textarea></div>
          <div style="margin-block-end:1rem;padding:0.75rem;border:1px dashed var(--borda-forte);border-radius:10px;">
            <label>Fotos (${f.fotos_existentes.length + f.fotos_novas.length}/3)</label>
            <input id="mp-fotos" type="file" accept="image/*" multiple />
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-block-start:0.5rem;">
              ${f.fotos_existentes.map((fe, idx) => `<div style="position:relative;"><img src="${escHtml(fe.thumb_url || fe.url)}" style="width:68px;height:68px;object-fit:cover;border-radius:8px;" /><button type="button" data-rm-fe="${idx}" class="btn btn-perigo btn-sm" style="position:absolute;top:-6px;right:-6px;padding:0 5px;min-height:22px;">x</button></div>`).join('')}
              ${f.fotos_novas.map((fn, idx) => `<div style="position:relative;"><img src="${fn.thumbDataUrl}" style="width:68px;height:68px;object-fit:cover;border-radius:8px;" /><button type="button" data-rm-fn="${idx}" class="btn btn-perigo btn-sm" style="position:absolute;top:-6px;right:-6px;padding:0 5px;min-height:22px;">x</button></div>`).join('')}
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
            <button type="button" id="mp-cancelar" class="btn btn-secundario">Cancelar</button>
            <button type="submit" class="btn btn-primario">Salvar peça</button>
          </div>
        </form>
      `;

      dlg.querySelector('#mp-fechar').onclick = () => dlg.close();
      dlg.querySelector('#mp-cancelar').onclick = () => dlg.close();
      dlg.querySelector('#mp-cod').oninput = (e) => { f.codigo = e.target.value; };
      dlg.querySelector('#mp-tipo').onchange = (e) => { f.tipo_peca_nome = e.target.value; };
      dlg.querySelector('#mp-desc').oninput = (e) => { f.descricao = e.target.value; };
      dlg.querySelector('#mp-tam').oninput = (e) => { f.tamanho = e.target.value; };
      dlg.querySelector('#mp-cor').oninput = (e) => { f.cor = e.target.value; };
      dlg.querySelector('#mp-loc').oninput = (e) => { f.localizacao = e.target.value; };
      dlg.querySelector('#mp-pv').oninput = (e) => { f.preco_venda_reais = e.target.value; };
      dlg.querySelector('#mp-pc')?.addEventListener('input', (e) => { f.preco_custo_reais = e.target.value; });
      dlg.querySelector('#mp-qtd')?.addEventListener('input', (e) => { f.quantidade_inicial = Number(e.target.value || 1); });
      dlg.querySelector('#mp-obs').oninput = (e) => { f.observacoes = e.target.value; };
      dlg.querySelector('#mp-novo-tipo').onclick = async () => {
        const nome = window.prompt('Nome do novo tipo de peça:');
        if (!nome) return;
        const criado = await apiFetch('/api/tipos-peca', { method: 'POST', body: JSON.stringify({ nome }) });
        tiposPeca = await apiFetch('/api/tipos-peca');
        f.tipo_peca_nome = criado.nome;
        renderM();
      };
      dlg.querySelector('#mp-fotos').onchange = async (e) => {
        const files = Array.from(e.target.files || []);
        if (f.fotos_existentes.length + f.fotos_novas.length + files.length > 3) {
          erroM = 'Máximo de 3 fotos por peça.';
          renderM();
          return;
        }
        for (const fl of files) {
          f.fotos_novas.push(await comprimirImagemProduto(fl));
        }
        renderM();
      };
      dlg.querySelectorAll('[data-rm-fe]').forEach((b) => { b.onclick = () => { f.fotos_existentes.splice(Number(b.dataset.rmFe), 1); renderM(); }; });
      dlg.querySelectorAll('[data-rm-fn]').forEach((b) => { b.onclick = () => { f.fotos_novas.splice(Number(b.dataset.rmFn), 1); renderM(); }; });

      dlg.querySelector('#m-prod-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const payload = {
            codigo: f.codigo.trim(),
            tipo_peca_nome: f.tipo_peca_nome,
            descricao: f.descricao.trim(),
            tamanho: f.tamanho.trim() || 'Único',
            cor: f.cor.trim(),
            localizacao: f.localizacao.trim() || null,
            observacoes: f.observacoes.trim() || null,
            preco_venda_centavos: reaisInputParaCentavos(f.preco_venda_reais),
            preco_custo_centavos: podeGerenciar && f.preco_custo_reais.trim() ? reaisInputParaCentavos(f.preco_custo_reais) : null,
            quantidade_inicial: f.quantidade_inicial,
            fotos_novas: f.fotos_novas,
            fotos_mantidas_ids: f.fotos_existentes.map((x) => x.id),
          };
          if (f.id) await apiFetch(`/api/produtos/${f.id}`, { method: 'PUT', body: JSON.stringify(payload) });
          else await apiFetch('/api/produtos', { method: 'POST', body: JSON.stringify(payload) });
          dlg.close();
          dlg.remove();
          sucesso = 'Peça salva com sucesso!';
          await carregarTudo();
        } catch (err) {
          erroM = err.message;
          renderM();
        }
      };
    }

    document.body.appendChild(dlg);
    renderM();
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  function abrirModalNovaVenda() {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '720px';
    dlg.style.width = '96%';
    let clienteId = clientes[0]?.id ? String(clientes[0].id) : '';
    let semCliente = false;
    let itensVenda = [];
    let buscaP = '';
    let descTipo = 'NENHUM';
    let descVal = '';
    let pagoAgora = false;
    const formas = appState.catalogos.formas_pagamento || [];
    const contas = appState.catalogos.contas_financeiras || [];
    let formaId = String(formas[0]?.id || 1);
    let contaId = String(formas[0]?.conta_destino_padrao_id || contas[0]?.id || 1);
    let valorPagoReais = '';
    let taxaVendaReais = '';
    let erroM = null;

    function calc() {
      const sub = itensVenda.reduce((a, it) => a + reaisInputParaCentavos(it.valor_reais) * Math.max(1, Number(it.quantidade || 1)), 0);
      let desc = 0;
      let descInf = 0;
      if (descTipo === 'VALOR') { descInf = reaisInputParaCentavos(descVal); desc = Math.min(sub, descInf); }
      else if (descTipo === 'PERCENTUAL') { descInf = Math.min(100, Number(String(descVal).replace(',', '.')) || 0); desc = Math.round((sub * descInf) / 100); }
      return { sub, desc, descInf, total: Math.max(0, sub - desc) };
    }

    function renderM() {
      const { total } = calc();
      const filtrados = buscaP.trim()
        ? produtos.filter((p) => p.status === 'DISPONIVEL' && Number(p.quantidade_atual) > 0 && (`${p.codigo} ${p.tipo_peca_nome} ${p.descricao}`).toLowerCase().includes(buscaP.toLowerCase())).slice(0, 6)
        : [];
      dlg.innerHTML = `
        <form id="m-v-form" style="padding:1.5rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
            <h2 style="margin:0;">Nova venda</h2>
            <button type="button" id="mv-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
          ${erroM ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.7rem;border-radius:8px;margin-block-end:0.85rem;">${escHtml(erroM)}</div>` : ''}

          <div style="margin-block-end:0.85rem;">
            <label style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;">
              <input id="mv-balcao" type="checkbox" ${semCliente ? 'checked' : ''} style="width:17px;height:17px;min-height:17px;" />
              <span>Venda sem cliente (balcão)</span>
            </label>
            ${!semCliente ? `<select id="mv-cli" style="margin-block-start:0.35rem;">${clientes.map((c) => `<option value="${c.id}" ${String(c.id) === clienteId ? 'selected' : ''}>${escHtml(c.nome)}</option>`).join('')}</select>` : ''}
          </div>

          <div style="margin-block-end:0.85rem;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.35rem;">
              <label style="margin:0;">Adicionar peça do estoque</label>
              <button type="button" id="mv-avulso" class="btn btn-secundario btn-sm">Item avulso</button>
            </div>
            <input id="mv-busca" type="text" placeholder="Buscar por código ou nome..." value="${escHtml(buscaP)}" />
            ${filtrados.length > 0 ? `<div style="border:1px solid var(--borda);border-radius:8px;margin-block-start:0.35rem;">${filtrados.map((p) => `<button type="button" data-mv-add="${p.id}" style="width:100%;text-align:left;padding:0.45rem 0.7rem;border:none;border-bottom:1px solid var(--borda);background:#fff;cursor:pointer;display:flex;justify-content:space-between;"><span><strong>${escHtml(p.codigo)}</strong> — ${escHtml(p.tipo_peca_nome)} ${escHtml(p.descricao)}</span><strong>${formatarBRL(p.preco_venda_centavos)}</strong></button>`).join('')}</div>` : ''}
          </div>

          ${itensVenda
            .map(
              (it, i) => `
            <div style="display:grid;grid-template-columns:90px 1fr 70px 100px auto;gap:0.4rem;align-items:center;background:var(--creme);padding:0.5rem;border-radius:8px;margin-block-end:0.45rem;">
              <input type="text" data-mvi-cod="${i}" value="${escHtml(it.codigo)}" placeholder="Código" ${it.produto_id ? 'readonly' : ''} />
              <input type="text" data-mvi-desc="${i}" value="${escHtml(it.descricao)}" placeholder="Descrição" />
              <input type="number" min="1" data-mvi-qtd="${i}" value="${it.quantidade}" />
              <input type="text" data-mvi-val="${i}" value="${escHtml(it.valor_reais)}" />
              <button type="button" class="btn btn-perigo btn-sm" data-mvi-del="${i}">X</button>
            </div>`
            )
            .join('')}

          <div class="grid-2" style="margin-block:0.85rem;">
            <div>
              <label>Desconto</label>
              <select id="mv-dt"><option value="NENHUM" ${descTipo === 'NENHUM' ? 'selected' : ''}>Sem desconto</option><option value="VALOR" ${descTipo === 'VALOR' ? 'selected' : ''}>Valor (R$)</option><option value="PERCENTUAL" ${descTipo === 'PERCENTUAL' ? 'selected' : ''}>Percentual (%)</option></select>
            </div>
            ${descTipo !== 'NENHUM' ? `<div><label>Valor do desconto</label><input id="mv-dv" type="text" value="${escHtml(descVal)}" /></div>` : ''}
          </div>

          <label style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;margin-block-end:0.5rem;">
            <input id="mv-pg-chk" type="checkbox" ${pagoAgora || semCliente ? 'checked' : ''} ${semCliente ? 'disabled' : ''} style="width:17px;height:17px;min-height:17px;" />
            <span>Registrar pagamento agora</span>
          </label>
          ${
            pagoAgora || semCliente
              ? `<div class="grid-3" style="margin-block-end:0.85rem;">
                  <div><label>Forma</label><select id="mv-forma">${formas.map((f) => `<option value="${f.id}" ${String(f.id) === formaId ? 'selected' : ''}>${escHtml(f.nome)}</option>`).join('')}</select></div>
                  <div><label>Conta</label><select id="mv-conta">${contas.map((c) => `<option value="${c.id}" ${String(c.id) === contaId ? 'selected' : ''}>${escHtml(c.nome)}</option>`).join('')}</select></div>
                  <div><label>Valor (R$)</label><input id="mv-vp" type="text" value="${escHtml(semCliente ? centavosParaReaisInput(total) : valorPagoReais)}" /></div>
                </div>
                ${
                  ehFormaCartao(formas.find((f) => String(f.id) === formaId))
                    ? `<div style="margin-block-end:0.85rem;max-width:260px;"><label>Taxa da máquina (R$ — opcional)</label><input id="mv-taxa" type="text" placeholder="0,00 (em branco = sem taxa)" value="${escHtml(taxaVendaReais)}" /></div>`
                    : ''
                }`
              : ''
          }

          <div style="display:flex;justify-content:space-between;align-items:center;padding-block-start:0.85rem;border-block-start:1px solid var(--borda);">
            <strong id="mv-tot" style="font-size:1.2rem;">Total: ${formatarBRL(total)}</strong>
            <div style="display:flex;gap:0.5rem;">
              <button type="button" id="mv-cancelar" class="btn btn-secundario">Cancelar</button>
              <button type="submit" class="btn btn-primario">Salvar venda</button>
            </div>
          </div>
        </form>
      `;

      dlg.querySelector('#mv-fechar').onclick = () => dlg.close();
      dlg.querySelector('#mv-cancelar').onclick = () => dlg.close();
      dlg.querySelector('#mv-balcao').onchange = (e) => { semCliente = e.target.checked; renderM(); };
      dlg.querySelector('#mv-cli')?.addEventListener('change', (e) => { clienteId = e.target.value; });
      dlg.querySelector('#mv-avulso').onclick = () => {
        itensVenda.push({ produto_id: null, origem_item: 'AVULSO', codigo: `AV-${itensVenda.length + 1}`, tipo_peca_nome: 'Peça', descricao: '', tamanho: 'Único', quantidade: 1, valor_reais: '' });
        renderM();
      };
      const bInp = dlg.querySelector('#mv-busca');
      bInp.oninput = (e) => {
        buscaP = e.target.value;
        renderM();
        const b2 = dlg.querySelector('#mv-busca');
        if (b2) { b2.focus(); b2.setSelectionRange(b2.value.length, b2.value.length); }
      };
      dlg.querySelectorAll('[data-mv-add]').forEach((b) => {
        b.onclick = () => {
          const p = produtos.find((x) => String(x.id) === b.dataset.mvAdd);
          if (p) itensVenda.push({ produto_id: p.id, origem_item: 'ESTOQUE', codigo: p.codigo, tipo_peca_nome: p.tipo_peca_nome, descricao: p.descricao, tamanho: p.tamanho, quantidade: 1, valor_reais: centavosParaReaisInput(p.preco_venda_centavos) });
          buscaP = '';
          renderM();
        };
      });
      function atualizarTotalVendaDOM() {
        const { total: t } = calc();
        const el = dlg.querySelector('#mv-tot');
        if (el) el.textContent = `Total: ${formatarBRL(t)}`;
      }
      dlg.querySelectorAll('[data-mvi-cod]').forEach((i) => { i.oninput = (e) => { itensVenda[Number(i.dataset.mviCod)].codigo = e.target.value; }; });
      dlg.querySelectorAll('[data-mvi-desc]').forEach((i) => { i.oninput = (e) => { itensVenda[Number(i.dataset.mviDesc)].descricao = e.target.value; }; });
      dlg.querySelectorAll('[data-mvi-qtd]').forEach((i) => { i.oninput = (e) => { itensVenda[Number(i.dataset.mviQtd)].quantidade = Math.max(1, Number(e.target.value || 1)); atualizarTotalVendaDOM(); }; });
      dlg.querySelectorAll('[data-mvi-val]').forEach((i) => { i.oninput = (e) => { itensVenda[Number(i.dataset.mviVal)].valor_reais = e.target.value; atualizarTotalVendaDOM(); }; });
      dlg.querySelectorAll('[data-mvi-del]').forEach((b) => { b.onclick = () => { itensVenda.splice(Number(b.dataset.mviDel), 1); renderM(); }; });
      dlg.querySelector('#mv-dt').onchange = (e) => { descTipo = e.target.value; renderM(); };
      dlg.querySelector('#mv-dv')?.addEventListener('input', (e) => { descVal = e.target.value; atualizarTotalVendaDOM(); });
      dlg.querySelector('#mv-pg-chk').onchange = (e) => { pagoAgora = e.target.checked; if (pagoAgora && !valorPagoReais) valorPagoReais = centavosParaReaisInput(total); renderM(); };
      dlg.querySelector('#mv-forma')?.addEventListener('change', (e) => {
        formaId = e.target.value;
        const fObj = formas.find((f) => String(f.id) === String(formaId));
        if (fObj?.conta_destino_padrao_id) contaId = String(fObj.conta_destino_padrao_id);
        renderM();
      });
      dlg.querySelector('#mv-conta')?.addEventListener('change', (e) => { contaId = e.target.value; });
      dlg.querySelector('#mv-vp')?.addEventListener('input', (e) => { valorPagoReais = e.target.value; });
      dlg.querySelector('#mv-taxa')?.addEventListener('input', (e) => { taxaVendaReais = e.target.value; });

      dlg.querySelector('#m-v-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const { descInf, total: tot } = calc();
          const pag = pagoAgora || semCliente
            ? [{
                forma_pagamento_id: Number(formaId),
                conta_financeira_id: Number(contaId),
                valor_centavos: semCliente ? tot : reaisInputParaCentavos(valorPagoReais),
                taxa_centavos: taxaVendaReais.trim() ? reaisInputParaCentavos(taxaVendaReais) : 0,
                data_baixa: hojeISO(),
              }]
            : [];
          const payload = {
            chave_idempotencia: gerarChaveIdempotencia('venda'),
            cliente_id: semCliente ? null : Number(clienteId),
            desconto_tipo: descTipo,
            desconto_valor: descInf,
            itens: itensVenda.map((it) => ({
              produto_id: it.produto_id,
              origem_item: it.origem_item,
              codigo: it.codigo,
              tipo_peca_nome: it.tipo_peca_nome,
              descricao: it.descricao,
              tamanho: it.tamanho,
              quantidade: it.quantidade,
              preco_unitario_centavos: reaisInputParaCentavos(it.valor_reais),
            })),
            pagamentos: pag,
          };
          vendaDetalhe = await apiFetch('/api/vendas-produtos', { method: 'POST', body: JSON.stringify(payload) });
          dlg.close();
          dlg.remove();
          sucesso = `Venda #${vendaDetalhe.numero_venda} registrada!`;
          await carregarTudo();
        } catch (err) {
          erroM = err.message;
          renderM();
        }
      };
    }

    document.body.appendChild(dlg);
    renderM();
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  function abrirModalBaixaVenda(v) {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '520px';
    dlg.style.width = '95%';
    const formas = appState.catalogos.formas_pagamento || [];
    const contas = appState.catalogos.contas_financeiras || [];
    let formaId = String(formas[0]?.id || 1);
    let contaId = String(formas[0]?.conta_destino_padrao_id || contas[0]?.id || 1);
    let valReais = centavosParaReaisInput(v.saldo_centavos);
    let taxaReais = '';
    let dataBaixa = hojeISO();
    let comp = null;

    const fInicial = formas.find((f) => String(f.id) === formaId);
    dlg.innerHTML = `
      <form id="m-bv-form" style="padding:1.5rem;">
        <h2 style="margin:0 0 1rem;">Dar baixa — Venda #${v.numero_venda}</h2>
        <div class="grid-2" style="margin-block-end:0.75rem;">
          <div><label>Data</label><input id="bv-dt" type="date" value="${dataBaixa}" /></div>
          <div><label>Valor (R$)</label><input id="bv-val" type="text" required value="${escHtml(valReais)}" /></div>
        </div>
        <div class="grid-2" style="margin-block-end:0.75rem;">
          <div><label>Forma</label><select id="bv-forma">${formas.map((f) => `<option value="${f.id}">${escHtml(f.nome)}</option>`).join('')}</select></div>
          <div><label>Conta</label><select id="bv-conta">${contas.map((c) => `<option value="${c.id}">${escHtml(c.nome)}</option>`).join('')}</select></div>
        </div>
        <div id="bv-taxa-wrap" style="margin-block-end:0.75rem;display:${ehFormaCartao(fInicial) ? 'block' : 'none'};">
          <label>Taxa da máquina (R$ — opcional)</label>
          <input id="bv-taxa" type="text" placeholder="0,00 (em branco = sem taxa)" value="" />
        </div>
        <div style="margin-block-end:1rem;"><label>Comprovante</label><input id="bv-comp" type="file" accept="image/*,.pdf" /></div>
        <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
          <button type="button" id="bv-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Confirmar baixa</button>
        </div>
      </form>
    `;
    dlg.querySelector('#bv-cancel').onclick = () => dlg.close();
    dlg.querySelector('#bv-dt').onchange = (e) => { dataBaixa = e.target.value; };
    dlg.querySelector('#bv-val').oninput = (e) => { valReais = e.target.value; };
    dlg.querySelector('#bv-taxa').oninput = (e) => { taxaReais = e.target.value; };
    dlg.querySelector('#bv-forma').onchange = (e) => {
      formaId = e.target.value;
      const fObj = formas.find((f) => String(f.id) === String(formaId));
      if (fObj?.conta_destino_padrao_id) {
        contaId = String(fObj.conta_destino_padrao_id);
        dlg.querySelector('#bv-conta').value = contaId;
      }
      dlg.querySelector('#bv-taxa-wrap').style.display = ehFormaCartao(fObj) ? 'block' : 'none';
    };
    dlg.querySelector('#bv-conta').onchange = (e) => { contaId = e.target.value; };
    dlg.querySelector('#bv-comp').onchange = async (e) => {
      if (e.target.files?.[0]) comp = await lerArquivoComoDataUrl(e.target.files[0]);
    };
    dlg.querySelector('#m-bv-form').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch(`/api/vendas-produtos/${v.id}/baixa`, {
        method: 'POST',
        body: JSON.stringify({
          chave_idempotencia: gerarChaveIdempotencia(`bv-${v.id}`),
          linhas: [{
            forma_pagamento_id: Number(formaId),
            conta_financeira_id: Number(contaId),
            valor_centavos: reaisInputParaCentavos(valReais),
            taxa_centavos: taxaReais.trim() ? reaisInputParaCentavos(taxaReais) : 0,
            data_baixa: dataBaixa,
            comprovante_url: comp?.url || null,
            comprovante_nome: comp?.nome || null,
          }],
        }),
      });
      dlg.close();
      dlg.remove();
      sucesso = `Baixa registrada na Venda #${v.numero_venda}!`;
      await carregarTudo();
    };

    document.body.appendChild(dlg);
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  carregarTudo();
}
