import { apiFetch, escHtml } from '../api.js';

const MODULOS_DISPONIVEIS = [
  { id: 'ORCAMENTOS', nome: 'Orçamentos e OS' },
  { id: 'PRODUCAO', nome: 'Em Produção' },
  { id: 'PRODUTOS', nome: 'Produtos e Estoque' },
  { id: 'CADASTROS', nome: 'Cadastros' },
  { id: 'FINANCEIRO', nome: 'Financeiro (Contas)' },
  { id: 'CAIXA', nome: 'Caixa e Bancos' },
  { id: 'FISCAL', nome: 'Configurações Fiscais' },
  { id: 'PERMISSOES', nome: 'Permissões e Usuários' },
];

const PAPEIS = ['ADMIN', 'ATENDENTE', 'COSTUREIRA', 'FINANCEIRO'];

export function renderPermissoesPage(container, appState, modoInicial = 'PERMISSOES', helpers = {}) {
  const isFiscal = modoInicial === 'FISCAL';

  const state = {
    tab: isFiscal ? 'FISCAL' : 'PERMISSOES', // 'PERMISSOES' | 'USUARIOS' | 'FISCAL'
    permissoesPorPapel: {},
    usuarios: [],
    fiscal: {
      fiscal_habilitado: false,
      razao_social: '',
      nome_fantasia: '',
      cnpj: '',
      inscricao_estadual: '',
      telefone_emitente: '',
      instagram_emitente: '',
      endereco_emitente: '',
      cidade_emitente: '',
      uf_emitente: '',
      cep_emitente: '',
    },
    carregando: false,
    erro: '',
    sucesso: '',
  };

  async function carregar() {
    state.carregando = true;
    state.erro = '';
    render();
    try {
      if (isFiscal) {
        const res = await apiFetch('/fiscal/config');
        state.fiscal = { ...state.fiscal, ...(res.config || res) };
      } else {
        const [permRes, usrRes] = await Promise.all([
          apiFetch('/permissoes'),
          apiFetch('/usuarios'),
        ]);
        state.permissoesPorPapel = permRes.permissoes || permRes || {};
        state.usuarios = usrRes.usuarios || [];
      }
    } catch (err) {
      state.erro = err.message || 'Erro ao carregar configurações.';
    } finally {
      state.carregando = false;
      render();
    }
  }

  function renderFiscal() {
    const f = state.fiscal;
    return `
      <div class="page-header">
        <div>
          <h2>Dados do Ateliê e Fiscal</h2>
          <p class="subtitle">Informações usadas nos orçamentos, recibos e configuração fiscal</p>
        </div>
      </div>

      <div class="card">
        <form id="form-fiscal" style="display:grid;gap:14px">
          <div style="display:flex;align-items:center;gap:10px">
            <input type="checkbox" id="fisc-hab" ${f.fiscal_habilitado ? 'checked' : ''} />
            <label for="fisc-hab" style="margin:0;font-weight:600">Habilitar emissão fiscal integrada</label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="form-group">
              <label>Nome Fantasia</label>
              <input type="text" id="fisc-fantasia" class="form-control" value="${escHtml(f.nome_fantasia || '')}" />
            </div>
            <div class="form-group">
              <label>Razão Social</label>
              <input type="text" id="fisc-razao" class="form-control" value="${escHtml(f.razao_social || '')}" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
            <div class="form-group">
              <label>CNPJ</label>
              <input type="text" id="fisc-cnpj" class="form-control" value="${escHtml(f.cnpj || '')}" />
            </div>
            <div class="form-group">
              <label>Telefone / WhatsApp</label>
              <input type="text" id="fisc-tel" class="form-control" value="${escHtml(f.telefone_emitente || '')}" />
            </div>
            <div class="form-group">
              <label>Instagram</label>
              <input type="text" id="fisc-ig" class="form-control" value="${escHtml(f.instagram_emitente || '')}" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:2fr 1fr 100px;gap:12px">
            <div class="form-group">
              <label>Endereço</label>
              <input type="text" id="fisc-end" class="form-control" value="${escHtml(f.endereco_emitente || '')}" />
            </div>
            <div class="form-group">
              <label>Cidade</label>
              <input type="text" id="fisc-cid" class="form-control" value="${escHtml(f.cidade_emitente || '')}" />
            </div>
            <div class="form-group">
              <label>UF</label>
              <input type="text" id="fisc-uf" class="form-control" maxlength="2" value="${escHtml(f.uf_emitente || '')}" />
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end">
            <button type="submit" class="btn btn-primary">Salvar configurações</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderPermissoes() {
    return `
      <div class="page-header">
        <div>
          <h2>Permissões e Usuários</h2>
          <p class="subtitle">Controle de acesso por perfil e cadastro de usuários do sistema</p>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <div class="tabs-pill">
            <button type="button" class="tab-btn ${state.tab === 'PERMISSOES' ? 'active' : ''}" data-tab="PERMISSOES">Permissões por perfil</button>
            <button type="button" class="tab-btn ${state.tab === 'USUARIOS' ? 'active' : ''}" data-tab="USUARIOS">Usuários</button>
          </div>
          ${state.tab === 'USUARIOS' ? '<button type="button" class="btn btn-primary" id="btn-novo-usuario">Novo usuário</button>' : ''}
        </div>
      </div>

      ${
        state.tab === 'PERMISSOES'
          ? `
        <div class="card">
          <div class="table-responsive">
            <table class="table">
              <thead>
                <tr>
                  <th>Módulo</th>
                  ${PAPEIS.map((p) => `<th class="text-center">${p}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${MODULOS_DISPONIVEIS.map(
                  (m) => `
                  <tr>
                    <td><strong>${escHtml(m.nome)}</strong></td>
                    ${PAPEIS.map((papel) => {
                      const ativos = state.permissoesPorPapel[papel] || [];
                      const checked = papel === 'ADMIN' || ativos.includes(m.id);
                      return `
                        <td class="text-center">
                          <input type="checkbox" class="chk-perm" data-papel="${papel}" data-modulo="${m.id}" ${checked ? 'checked' : ''} ${papel === 'ADMIN' ? 'disabled' : ''} />
                        </td>
                      `;
                    }).join('')}
                  </tr>
                `,
                ).join('')}
              </tbody>
            </table>
          </div>
          <div style="margin-top:14px;display:flex;justify-content:flex-end">
            <button type="button" class="btn btn-primary" id="btn-salvar-permissoes">Salvar permissões</button>
          </div>
        </div>
      `
          : `
        <div class="card">
          <div class="table-responsive">
            <table class="table">
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Usuário (Login)</th>
                  <th>Papel</th>
                  <th>Cargo</th>
                  <th>Status</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                ${state.usuarios
                  .map(
                    (u) => `
                    <tr>
                      <td><strong>${escHtml(u.nome)}</strong></td>
                      <td><code>${escHtml(u.username || u.email || '—')}</code></td>
                      <td><span class="badge badge-info">${escHtml(u.papel)}</span></td>
                      <td>${escHtml(u.cargo || '—')}</td>
                      <td><span class="badge ${Number(u.ativo) ? 'badge-success' : 'badge-danger'}">${Number(u.ativo) ? 'Ativo' : 'Inativo'}</span></td>
                      <td>
                        <div style="display:flex;gap:6px">
                          <button type="button" class="btn btn-sm btn-secondary btn-editar-usuario" data-id="${u.id}">Editar</button>
                          ${
                            String(u.id) !== String(appState.usuario?.id)
                              ? `<button type="button" class="btn btn-sm btn-danger btn-excluir-usuario" data-id="${u.id}">Excluir</button>`
                              : ''
                          }
                        </div>
                      </td>
                    </tr>
                  `,
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `
      }
    `;
  }

  function abrirModalUsuario(usuario = null) {
    const isEdit = Boolean(usuario);
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal" style="max-width:480px">
        <div class="modal-header">
          <h3>${isEdit ? 'Editar usuário' : 'Novo usuário'}</h3>
          <button type="button" class="modal-close">&times;</button>
        </div>
        <form id="form-usuario">
          <div class="modal-body" style="display:grid;gap:12px">
            <div class="form-group">
              <label>Nome completo</label>
              <input type="text" id="usr-nome" class="form-control" required value="${escHtml(usuario?.nome || '')}" />
            </div>
            <div class="form-group">
              <label>Nome de usuário (para login)</label>
              <input type="text" id="usr-username" class="form-control" required value="${escHtml(usuario?.username || '')}" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="form-group">
                <label>Papel</label>
                <select id="usr-papel" class="form-control">
                  ${PAPEIS.map((p) => `<option value="${p}" ${usuario?.papel === p ? 'selected' : ''}>${p}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label>Cargo (opcional)</label>
                <input type="text" id="usr-cargo" class="form-control" value="${escHtml(usuario?.cargo || '')}" />
              </div>
            </div>
            <div class="form-group">
              <label>${isEdit ? 'Nova senha (deixe em branco para manter)' : 'Senha'}</label>
              <input type="password" id="usr-senha" class="form-control" ${isEdit ? '' : 'required'} />
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary modal-cancel">Cancelar</button>
            <button type="submit" class="btn btn-primary">Salvar</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    const fechar = () => modal.remove();
    modal.querySelector('.modal-close').onclick = fechar;
    modal.querySelector('.modal-cancel').onclick = fechar;

    modal.querySelector('#form-usuario').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const payload = {
          nome: modal.querySelector('#usr-nome').value.trim(),
          username: modal.querySelector('#usr-username').value.trim(),
          papel: modal.querySelector('#usr-papel').value,
          cargo: modal.querySelector('#usr-cargo').value.trim(),
        };
        const senha = modal.querySelector('#usr-senha').value;
        if (senha) payload.senha = senha;

        if (isEdit) {
          await apiFetch(`/usuarios/${usuario.id}`, { method: 'PUT', body: payload });
          state.sucesso = 'Usuário atualizado.';
        } else {
          await apiFetch('/usuarios', { method: 'POST', body: payload });
          state.sucesso = 'Usuário criado.';
        }
        fechar();
        await carregar();
        if (helpers.recarregarSessao) helpers.recarregarSessao();
      } catch (err) {
        alert(err.message || 'Erro ao salvar usuário.');
      }
    };
  }

  function render() {
    container.innerHTML = `
      ${state.erro ? `<div class="alert alert-danger" style="margin-bottom:14px">${escHtml(state.erro)}</div>` : ''}
      ${state.sucesso ? `<div class="alert alert-success" style="margin-bottom:14px">${escHtml(state.sucesso)}</div>` : ''}
      ${
        state.carregando
          ? '<div class="card"><p class="text-muted">Carregando...</p></div>'
          : isFiscal
            ? renderFiscal()
            : renderPermissoes()
      }
    `;

    const formFiscal = container.querySelector('#form-fiscal');
    if (formFiscal) {
      formFiscal.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/fiscal/config', {
            method: 'PUT',
            body: {
              fiscal_habilitado: container.querySelector('#fisc-hab').checked,
              nome_fantasia: container.querySelector('#fisc-fantasia').value.trim(),
              razao_social: container.querySelector('#fisc-razao').value.trim(),
              cnpj: container.querySelector('#fisc-cnpj').value.trim(),
              telefone_emitente: container.querySelector('#fisc-tel').value.trim(),
              instagram_emitente: container.querySelector('#fisc-ig').value.trim(),
              endereco_emitente: container.querySelector('#fisc-end').value.trim(),
              cidade_emitente: container.querySelector('#fisc-cid').value.trim(),
              uf_emitente: container.querySelector('#fisc-uf').value.trim().toUpperCase(),
            },
          });
          state.sucesso = 'Configurações salvas com sucesso.';
          await carregar();
        } catch (err) {
          state.erro = err.message || 'Erro ao salvar configurações.';
          render();
        }
      };
    }

    container.querySelectorAll('.tab-btn[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        state.sucesso = '';
        render();
      };
    });

    const btnSalvarPerm = container.querySelector('#btn-salvar-permissoes');
    if (btnSalvarPerm) {
      btnSalvarPerm.onclick = async () => {
        try {
          for (const papel of PAPEIS) {
            if (papel === 'ADMIN') continue;
            const modulos = Array.from(container.querySelectorAll(`.chk-perm[data-papel="${papel}"]:checked`)).map(
              (el) => el.dataset.modulo,
            );
            await apiFetch('/permissoes', {
              method: 'PUT',
              body: { papel, modulos },
            });
          }
          state.sucesso = 'Permissões salvas com sucesso.';
          await carregar();
          if (helpers.recarregarSessao) helpers.recarregarSessao();
        } catch (err) {
          alert(err.message || 'Erro ao salvar permissões.');
        }
      };
    }

    const btnNovoUsr = container.querySelector('#btn-novo-usuario');
    if (btnNovoUsr) btnNovoUsr.onclick = () => abrirModalUsuario();

    container.querySelectorAll('.btn-editar-usuario').forEach((btn) => {
      btn.onclick = () => {
        const u = state.usuarios.find((x) => String(x.id) === String(btn.dataset.id));
        if (u) abrirModalUsuario(u);
      };
    });

    container.querySelectorAll('.btn-excluir-usuario').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('Deseja realmente excluir este usuário?')) return;
        try {
          await apiFetch(`/usuarios/${btn.dataset.id}`, { method: 'DELETE' });
          state.sucesso = 'Usuário excluído.';
          await carregar();
        } catch (err) {
          alert(err.message || 'Erro ao excluir usuário.');
        }
      };
    });
  }

  carregar();
}
