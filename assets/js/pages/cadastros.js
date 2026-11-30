import { apiFetch, escHtml, formatarBRL, formatarDataBR } from '../api.js';

export function renderCadastrosPage(container, _appState, helpers) {
  let aba = 'CLIENTES'; // CLIENTES | COSTUREIRAS | FUNCIONARIOS | CREDORES
  let clientes = [];
  let costureiras = [];
  let funcionarios = [];
  let credores = [];
  let buscaCli = '';
  let clienteDetalhe = null;
  let erro = null;
  let sucesso = null;

  async function carregar() {
    try {
      const [clis, costs, funcs, creds] = await Promise.all([
        apiFetch(`/api/clientes${buscaCli.trim() ? `?busca=${encodeURIComponent(buscaCli.trim())}` : ''}`),
        apiFetch('/api/costureiras'),
        apiFetch('/api/funcionarios'),
        apiFetch('/api/credores'),
      ]);
      clientes = clis || [];
      costureiras = (costs || []).filter((c) => c.ativo !== false);
      funcionarios = (funcs || []).filter((f) => f.ativo !== false);
      credores = (creds || []).filter((c) => c.ativo !== false);
    } catch (e) {
      erro = e.message;
    }
    render();
  }

  function render() {
    container.innerHTML = `
      <div>
        <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
          <h1 style="margin:0;font-size:1.75rem;">Cadastros</h1>
          <div style="display:inline-flex;gap:0.35rem;flex-wrap:wrap;padding:0.25rem;border-radius:10px;border:1px solid var(--borda-forte);background:#fff;">
            <button type="button" class="btn btn-sm ${aba === 'CLIENTES' ? 'btn-primario' : 'btn-secundario'}" style="border:none;" data-caba="CLIENTES">Clientes (${clientes.length})</button>
            <button type="button" class="btn btn-sm ${aba === 'COSTUREIRAS' ? 'btn-primario' : 'btn-secundario'}" style="border:none;" data-caba="COSTUREIRAS">Costureiras (${costureiras.length})</button>
            <button type="button" class="btn btn-sm ${aba === 'FUNCIONARIOS' ? 'btn-primario' : 'btn-secundario'}" style="border:none;" data-caba="FUNCIONARIOS">Funcionários (${funcionarios.length})</button>
            <button type="button" class="btn btn-sm ${aba === 'CREDORES' ? 'btn-primario' : 'btn-secundario'}" style="border:none;" data-caba="CREDORES">Credores (${credores.length})</button>
          </div>
        </header>

        ${erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(erro)}</div>` : ''}
        ${sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem;border-radius:10px;margin-block-end:1rem;">${escHtml(sucesso)}</div>` : ''}

        ${aba === 'CLIENTES' ? renderClientes() : aba === 'COSTUREIRAS' ? renderCostureiras() : aba === 'FUNCIONARIOS' ? renderFuncionarios() : renderCredores()}
      </div>
    `;

    container.querySelectorAll('[data-caba]').forEach((b) => { b.onclick = () => { aba = b.dataset.caba; render(); }; });
    if (aba === 'CLIENTES') bindClientes();
    else if (aba === 'COSTUREIRAS') bindCostureiras();
    else if (aba === 'FUNCIONARIOS') bindFuncionarios();
    else bindCredores();
  }

  function renderClientes() {
    return `
      <div class="card" style="margin-block-end:1.25rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
        <form id="form-b-cli" style="display:flex;gap:0.65rem;flex:1 1 280px;">
          <input id="b-cli-inp" type="search" placeholder="Buscar cliente por nome, telefone ou CPF/CNPJ" value="${escHtml(buscaCli)}" />
          <button type="submit" class="btn btn-primario btn-sm">Buscar</button>
        </form>
        <button type="button" id="btn-novo-cli" class="btn btn-primario">Novo Cliente</button>
      </div>

      <div class="card" style="margin-block-end:1.25rem;">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nome</th><th>WhatsApp</th><th>Atendimentos</th><th>Saldo em aberto</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${clientes
                .map(
                  (c) => `
                <tr data-cli-row="${c.id}" style="cursor:pointer;${clienteDetalhe?.id === c.id ? 'background:var(--verde-salvia-claro);' : ''}">
                  <td><strong>${escHtml(c.nome)}</strong>${c.observacoes ? `<div style="font-size:0.8rem;color:var(--texto-secundario);">${escHtml(c.observacoes)}</div>` : ''}</td>
                  <td>${escHtml(c.telefone_whatsapp)}</td>
                  <td>${c.total_atendimentos || 0}</td>
                  <td>
                    <div style="display:inline-flex;flex-direction:column;gap:0.2rem;align-items:center;">
                      ${
                        c.inadimplente
                          ? `<span class="badge badge-cancelado">Inadimplente</span>${Number(c.saldo_devedor_centavos) > 0 ? `<span class="valor-moeda" style="color:var(--cor-perigo);font-size:0.84rem;">${formatarBRL(c.saldo_devedor_centavos)}</span>` : ''}`
                          : Number(c.saldo_devedor_centavos) > 0
                          ? `<span class="badge badge-orcamento">Em aberto</span><span class="valor-moeda" style="color:var(--cor-alerta);font-size:0.84rem;">${formatarBRL(c.saldo_devedor_centavos)}</span>`
                          : '<span class="badge badge-pronto">Em dia</span>'
                      }
                    </div>
                  </td>
                  <td style="text-align:right;" data-stop="1">
                    <button type="button" class="btn btn-secundario btn-sm" data-ed-cli="${c.id}">Editar</button>
                    <button type="button" class="btn btn-primario btn-sm" data-orc-cli="${c.id}">Orçamento</button>
                  </td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${clienteDetalhe ? renderFichaCliente() : ''}
    `;
  }

  function renderFichaCliente() {
    const c = clienteDetalhe;
    return `
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:0.85rem;">
          <h2 style="margin:0;">Ficha de ${escHtml(c.nome)}</h2>
          <div style="display:flex;gap:0.45rem;">
            <button type="button" id="fc-nova-medida" class="btn btn-primario btn-sm">Nova Medida</button>
            <button type="button" id="fc-fechar" class="btn btn-secundario btn-sm">Fechar</button>
          </div>
        </div>
        <p style="margin:0 0 1rem;color:var(--texto-secundario);">WhatsApp: <strong>${escHtml(c.telefone_whatsapp)}</strong> ${c.cpf_cnpj ? `• CPF/CNPJ: ${escHtml(c.cpf_cnpj)}` : ''}</p>
        <h3 style="font-size:1rem;margin:0 0 0.5rem;">Medidas (${(c.medidas || []).length})</h3>
        ${
          (c.medidas || []).length === 0
            ? '<p style="color:var(--texto-secundario);">Nenhuma medida registrada.</p>'
            : `<div style="display:grid;gap:0.5rem;">${c.medidas.map((m) => `<div style="background:var(--creme);padding:0.65rem 0.85rem;border-radius:8px;border:1px solid var(--borda);"><strong>${formatarDataBR(m.data_medicao)}</strong> • Busto: ${m.busto || '—'} | Cintura: ${m.cintura || '—'} | Quadril: ${m.quadril || '—'} | Comp.: ${m.comprimento_peca || '—'} ${m.observacoes ? `<div style="font-size:0.82rem;color:var(--texto-secundario);">Obs: ${escHtml(m.observacoes)}</div>` : ''}</div>`).join('')}</div>`
        }
      </section>
    `;
  }

  function renderCostureiras() {
    return `
      <div class="card" style="margin-block-end:1.25rem;">
        <h2 style="margin:0 0 0.75rem;font-size:1.15rem;">Cadastrar costureira</h2>
        <form id="form-new-cost" style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1 1 220px;"><label>Nome</label><input id="nc-nome" type="text" required /></div>
          <div style="flex:1 1 180px;"><label>Telefone (opcional)</label><input id="nc-fone" type="tel" /></div>
          <button type="submit" class="btn btn-primario">Cadastrar</button>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nome</th><th>Telefone</th><th>Peças vinculadas</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${costureiras.map((c) => `<tr><td><strong>${escHtml(c.nome)}</strong></td><td>${escHtml(c.telefone || '—')}</td><td>${c.total_pecas_vinculadas || 0} peça(s)</td><td style="text-align:right;"><button type="button" class="btn btn-perigo btn-sm" data-del-cost="${c.id}">Excluir</button></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderFuncionarios() {
    return `
      <div class="card" style="margin-block-end:1.25rem;">
        <h2 style="margin:0 0 0.75rem;font-size:1.15rem;">Cadastrar funcionário(a)</h2>
        <form id="form-new-func" style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1 1 200px;"><label>Nome</label><input id="nf-nome" type="text" required /></div>
          <div style="flex:1 1 180px;"><label>Cargo (opcional)</label><input id="nf-cargo" type="text" /></div>
          <div style="flex:1 1 160px;"><label>Telefone (opcional)</label><input id="nf-fone" type="tel" /></div>
          <button type="submit" class="btn btn-primario">Cadastrar</button>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nome</th><th>Cargo</th><th>Telefone</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${funcionarios.map((f) => `<tr><td><strong>${escHtml(f.nome)}</strong></td><td>${escHtml(f.cargo || '—')}</td><td>${escHtml(f.telefone || '—')}</td><td style="text-align:right;"><button type="button" class="btn btn-perigo btn-sm" data-del-func="${f.id}">Excluir</button></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderCredores() {
    return `
      <div class="card" style="margin-block-end:1.25rem;">
        <h2 style="margin:0 0 0.75rem;font-size:1.15rem;">Cadastrar credor</h2>
        <form id="form-new-cred" style="display:flex;gap:0.65rem;flex-wrap:wrap;align-items:flex-end;">
          <div style="flex:1 1 200px;"><label>Nome</label><input id="ncr-nome" type="text" required placeholder="Águas de Teresina, Equatorial..." /></div>
          <div style="flex:1 1 160px;"><label>Tipo</label><select id="ncr-tipo"><option value="CONCESSIONARIA">Concessionária</option><option value="FORNECEDOR">Fornecedor</option><option value="SERVICO">Serviço</option><option value="OUTROS">Outros</option></select></div>
          <div style="flex:1 1 160px;"><label>Documento (opcional)</label><input id="ncr-doc" type="text" /></div>
          <button type="submit" class="btn btn-primario">Cadastrar</button>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nome</th><th>Tipo</th><th>Documento</th><th style="text-align:right;">Ações</th></tr></thead>
            <tbody>
              ${credores.map((cr) => `<tr><td><strong>${escHtml(cr.nome)}</strong></td><td>${escHtml(cr.tipo)}</td><td>${escHtml(cr.documento || '—')}</td><td style="text-align:right;"><button type="button" class="btn btn-perigo btn-sm" data-del-cred="${cr.id}">Excluir</button></td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindClientes() {
    document.getElementById('form-b-cli').onsubmit = (e) => { e.preventDefault(); buscaCli = document.getElementById('b-cli-inp').value; carregar(); };
    document.getElementById('btn-novo-cli').onclick = () => abrirModalCliente(null);
    container.querySelectorAll('[data-stop]').forEach((el) => { el.onclick = (e) => e.stopPropagation(); });
    container.querySelectorAll('[data-cli-row]').forEach((tr) => {
      tr.onclick = async () => { clienteDetalhe = await apiFetch(`/api/clientes/${tr.dataset.cliRow}`); render(); };
    });
    container.querySelectorAll('[data-ed-cli]').forEach((b) => {
      b.onclick = () => { const c = clientes.find((x) => String(x.id) === b.dataset.edCli); if (c) abrirModalCliente(c); };
    });
    container.querySelectorAll('[data-orc-cli]').forEach((b) => {
      b.onclick = () => { const c = clientes.find((x) => String(x.id) === b.dataset.orcCli); if (c) helpers.navegarPara('ATENDIMENTOS', { clientePreSelecionado: c }); };
    });
    if (clienteDetalhe) {
      document.getElementById('fc-fechar').onclick = () => { clienteDetalhe = null; render(); };
      document.getElementById('fc-nova-medida').onclick = async () => {
        const busto = window.prompt('Busto (cm):') || '';
        const cintura = window.prompt('Cintura (cm):') || '';
        const quadril = window.prompt('Quadril (cm):') || '';
        const obs = window.prompt('Observações:') || '';
        await apiFetch(`/api/clientes/${clienteDetalhe.id}/medidas`, { method: 'POST', body: JSON.stringify({ busto, cintura, quadril, observacoes: obs }) });
        clienteDetalhe = await apiFetch(`/api/clientes/${clienteDetalhe.id}`);
        sucesso = 'Medida registrada!';
        render();
      };
    }
  }

  function abrirModalCliente(existente) {
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '500px';
    dlg.style.width = '95%';
    dlg.innerHTML = `
      <form id="m-cli-form" style="padding:1.5rem;">
        <h2 style="margin:0 0 1rem;">${existente ? 'Editar cliente' : 'Novo cliente'}</h2>
        <div style="margin-block-end:0.75rem;"><label>Nome</label><input id="mc-nome" type="text" required value="${escHtml(existente?.nome || '')}" /></div>
        <div style="margin-block-end:0.75rem;"><label>WhatsApp</label><input id="mc-fone" type="text" required value="${escHtml(existente?.telefone_whatsapp || '')}" /></div>
        <div style="margin-block-end:0.75rem;"><label>CPF / CNPJ (opcional)</label><input id="mc-doc" type="text" value="${escHtml(existente?.cpf_cnpj || '')}" /></div>
        <div style="margin-block-end:1rem;"><label>Observações</label><textarea id="mc-obs" rows="2">${escHtml(existente?.observacoes || '')}</textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
          <button type="button" id="mc-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Salvar</button>
        </div>
      </form>
    `;
    dlg.querySelector('#mc-cancel').onclick = () => dlg.close();
    dlg.querySelector('#m-cli-form').onsubmit = async (e) => {
      e.preventDefault();
      const payload = {
        nome: dlg.querySelector('#mc-nome').value.trim(),
        telefone_whatsapp: dlg.querySelector('#mc-fone').value.trim(),
        cpf_cnpj: dlg.querySelector('#mc-doc').value.trim() || null,
        observacoes: dlg.querySelector('#mc-obs').value.trim() || null,
      };
      if (existente) await apiFetch(`/api/clientes/${existente.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      else await apiFetch('/api/clientes', { method: 'POST', body: JSON.stringify(payload) });
      dlg.close();
      dlg.remove();
      sucesso = 'Cliente salvo com sucesso!';
      await carregar();
    };
    document.body.appendChild(dlg);
    dlg.showModal();
    dlg.onclose = () => dlg.remove();
  }

  function bindCostureiras() {
    document.getElementById('form-new-cost').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch('/api/costureiras', { method: 'POST', body: JSON.stringify({ nome: document.getElementById('nc-nome').value, telefone: document.getElementById('nc-fone').value }) });
      sucesso = 'Costureira cadastrada!';
      await carregar();
    };
    container.querySelectorAll('[data-del-cost]').forEach((b) => {
      b.onclick = async () => { if (!window.confirm('Excluir costureira?')) return; await apiFetch(`/api/costureiras/${b.dataset.delCost}`, { method: 'DELETE' }); await carregar(); };
    });
  }

  function bindFuncionarios() {
    document.getElementById('form-new-func').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch('/api/funcionarios', { method: 'POST', body: JSON.stringify({ nome: document.getElementById('nf-nome').value, cargo: document.getElementById('nf-cargo').value, telefone: document.getElementById('nf-fone').value }) });
      sucesso = 'Funcionário(a) cadastrado(a)!';
      await carregar();
    };
    container.querySelectorAll('[data-del-func]').forEach((b) => {
      b.onclick = async () => { if (!window.confirm('Excluir funcionário?')) return; await apiFetch(`/api/funcionarios/${b.dataset.delFunc}`, { method: 'DELETE' }); await carregar(); };
    });
  }

  function bindCredores() {
    document.getElementById('form-new-cred').onsubmit = async (e) => {
      e.preventDefault();
      await apiFetch('/api/credores', { method: 'POST', body: JSON.stringify({ nome: document.getElementById('ncr-nome').value, tipo: document.getElementById('ncr-tipo').value, documento: document.getElementById('ncr-doc').value }) });
      sucesso = 'Credor cadastrado!';
      await carregar();
    };
    container.querySelectorAll('[data-del-cred]').forEach((b) => {
      b.onclick = async () => { if (!window.confirm('Excluir credor?')) return; await apiFetch(`/api/credores/${b.dataset.delCred}`, { method: 'DELETE' }); await carregar(); };
    });
  }

  carregar();
}
