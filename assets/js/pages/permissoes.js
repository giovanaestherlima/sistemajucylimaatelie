import { apiFetch, escHtml } from '../api.js';

const MODULOS_CONFIG = [
  { chave: 'atendimentos', nome: 'Orçamentos e Ordens de Serviço' },
  { chave: 'producao', nome: 'Em Produção (Costura)' },
  { chave: 'produtos', nome: 'Produtos (Vendas e Estoque)' },
  { chave: 'clientes', nome: 'Cadastros (Clientes, Costureiras, Credores)' },
  { chave: 'despesas', nome: 'Financeiro (Contas a pagar / receber)' },
  { chave: 'financeiro', nome: 'Caixa e Bancos' },
  { chave: 'fiscal', nome: 'Módulo Fiscal' },
];

const PAPEIS = ['ADMIN', 'GERENTE', 'ATENDENTE'];

export function renderPermissoesPage(container, appState, modoInicial = 'PERMISSOES', helpers = {}) {
  const isFiscal = modoInicial === 'FISCAL';

  const state = {
    tab: isFiscal ? 'FISCAL' : 'PERMISSOES',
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
    erro: null,
    sucesso: null,
  };

  async function carregar() {
    state.carregando = true;
    state.erro = null;
    render();
    try {
      if (isFiscal) {
        const res = await apiFetch('/api/fiscal/config');
        state.fiscal = { ...state.fiscal, ...(res.config || res || {}) };
      } else {
        const [permRes, usrRes] = await Promise.all([
          apiFetch('/api/permissoes'),
          apiFetch('/api/usuarios'),
        ]);
        state.permissoesPorPapel = permRes?.permissoes || permRes || {};
        state.usuarios = Array.isArray(usrRes) ? usrRes : usrRes?.usuarios || [];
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
      <header style="margin-block-end:1.25rem;">
        <h1 style="margin:0;font-size:1.75rem;">Fiscal</h1>
        <p style="margin:0.2rem 0 0;color:var(--texto-secundario);font-size:0.92rem;">
          Dados do ateliê usados nos orçamentos, recibos e configuração fiscal
        </p>
      </header>

      <div class="card card-salvia" style="margin-block-end:1.25rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;">
        <div>
          <strong style="color:var(--verde-profundo);">Status da emissão fiscal:</strong>
          <span>${f.fiscal_habilitado ? 'Ativa' : 'Desativada (apenas recibo e orçamento)'}</span>
        </div>
        <span class="badge ${f.fiscal_habilitado ? 'badge-pronto' : 'badge-orcamento'}">${f.fiscal_habilitado ? 'Ativo' : 'Off'}</span>
      </div>

      <div class="card">
        <form id="form-fiscal" style="display:grid;gap:0.9rem;">
          <div style="display:flex;align-items:center;gap:0.6rem;">
            <input type="checkbox" id="fisc-hab" style="width:auto;min-height:auto;" ${f.fiscal_habilitado ? 'checked' : ''} />
            <label for="fisc-hab" style="margin:0;">Habilitar emissão fiscal integrada</label>
          </div>
          <div class="grid-2">
            <div>
              <label>Nome Fantasia</label>
              <input type="text" id="fisc-fantasia" value="${escHtml(f.nome_fantasia || '')}" />
            </div>
            <div>
              <label>Razão Social</label>
              <input type="text" id="fisc-razao" value="${escHtml(f.razao_social || '')}" />
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>CNPJ</label>
              <input type="text" id="fisc-cnpj" value="${escHtml(f.cnpj || '')}" />
            </div>
            <div>
              <label>Telefone / WhatsApp</label>
              <input type="text" id="fisc-tel" value="${escHtml(f.telefone_emitente || '')}" />
            </div>
            <div>
              <label>Instagram</label>
              <input type="text" id="fisc-ig" value="${escHtml(f.instagram_emitente || '')}" />
            </div>
          </div>
          <div class="grid-3">
            <div>
              <label>Endereço</label>
              <input type="text" id="fisc-end" value="${escHtml(f.endereco_emitente || '')}" />
            </div>
            <div>
              <label>Cidade</label>
              <input type="text" id="fisc-cid" value="${escHtml(f.cidade_emitente || '')}" />
            </div>
            <div>
              <label>UF</label>
              <input type="text" id="fisc-uf" maxlength="2" value="${escHtml(f.uf_emitente || '')}" />
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primario">Salvar configurações</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderPermissoes() {
    return `
      <header style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:1rem;margin-block-end:1.25rem;">
        <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;">
          <h1 style="margin:0;font-size:1.75rem;">Permissões</h1>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm ${state.tab === 'PERMISSOES' ? 'btn-primario' : 'btn-secundario'}" data-tab="PERMISSOES">Permissões por perfil</button>
            <button type="button" class="btn btn-sm ${state.tab === 'USUARIOS' ? 'btn-primario' : 'btn-secundario'}" data-tab="USUARIOS">Usuários</button>
          </div>
        </div>
        <div>
          ${state.tab === 'USUARIOS' ? '<button type="button" id="btn-novo-usuario" class="btn btn-primario">Novo usuário</button>' : ''}
        </div>
      </header>

      ${
        state.tab === 'PERMISSOES'
          ? `
        <div class="card">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Módulo</th>
                  ${PAPEIS.map((p) => `<th style="text-align:center;">${p}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${MODULOS_CONFIG.map(
                  (m) => `
                  <tr>
                    <td><strong>${escHtml(m.nome)}</strong></td>
                    ${PAPEIS.map((papel) => {
                      const mapa = state.permissoesPorPapel[papel] || {};
                      const checked = papel === 'ADMIN' || Boolean(mapa[m.chave]);
                      return `
                        <td style="text-align:center;">
                          <input type="checkbox" class="chk-perm" data-papel="${papel}" data-modulo="${m.chave}" style="width:auto;min-height:auto;" ${checked ? 'checked' : ''} ${papel === 'ADMIN' ? 'disabled' : ''} />
                        </td>
                      `;
                    }).join('')}
                  </tr>
                `,
                ).join('')}
              </tbody>
            </table>
          </div>
          <div style="margin-block-start:1rem;display:flex;justify-content:flex-end;">
            <button type="button" id="btn-salvar-permissoes" class="btn btn-primario">Salvar permissões</button>
          </div>
        </div>
      `
          : `
        <div class="card">
          <div class="table-wrap">
            <table>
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
                ${
                  state.usuarios.length === 0
                    ? '<tr><td colspan="6" style="text-align:center;color:var(--texto-secundario);">Nenhum usuário encontrado.</td></tr>'
                    : state.usuarios
                        .map(
                          (u) => `
                        <tr>
                          <td><strong>${escHtml(u.nome)}</strong></td>
                          <td><code>${escHtml(u.username || u.email || '—')}</code></td>
                          <td><span class="badge badge-aprovado">${escHtml(u.papel)}</span></td>
                          <td>${escHtml(u.cargo || '—')}</td>
                          <td><span class="badge ${Number(u.ativo) ? 'badge-pronto' : 'badge-cancelado'}">${Number(u.ativo) ? 'Ativo' : 'Inativo'}</span></td>
                          <td>
                            <div style="display:flex;gap:0.4rem;">
                              <button type="button" class="btn btn-sm btn-secundario btn-editar-usuario" data-id="${u.id}">Editar</button>
                              ${
                                String(u.id) !== String(appState.usuario?.id)
                                  ? `<button type="button" class="btn btn-sm btn-perigo btn-excluir-usuario" data-id="${u.id}">Excluir</button>`
                                  : ''
                              }
                            </div>
                          </td>
                        </tr>
                      `,
                        )
                        .join('')
                }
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
    const dlg = document.createElement('dialog');
    dlg.style.maxWidth = '500px';
    dlg.innerHTML = `
      <form id="form-usuario" style="padding:1.5rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-block-end:1rem;">
          <h2 style="margin:0;font-size:1.3rem;">${isEdit ? 'Editar usuário' : 'Novo usuário'}</h2>
          <button type="button" id="dlg-fechar" class="btn btn-secundario btn-sm">Fechar</button>
        </div>
        <div style="display:grid;gap:0.85rem;">
          <div>
            <label>Nome completo</label>
            <input type="text" id="usr-nome" required value="${escHtml(usuario?.nome || '')}" />
          </div>
          <div>
            <label>Nome de usuário (para login)</label>
            <input type="text" id="usr-username" required value="${escHtml(usuario?.username || '')}" />
          </div>
          <div class="grid-2">
            <div>
              <label>Papel</label>
              <select id="usr-papel">
                ${PAPEIS.map((p) => `<option value="${p}" ${usuario?.papel === p ? 'selected' : ''}>${p}</option>`).join('')}
              </select>
            </div>
            <div>
              <label>Cargo (opcional)</label>
              <input type="text" id="usr-cargo" value="${escHtml(usuario?.cargo || '')}" />
            </div>
          </div>
          <div>
            <label>${isEdit ? 'Nova senha (deixe em branco para manter)' : 'Senha'}</label>
            <input type="password" id="usr-senha" ${isEdit ? '' : 'required'} />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:0.65rem;margin-block-start:1.25rem;">
          <button type="button" id="dlg-cancel" class="btn btn-secundario">Cancelar</button>
          <button type="submit" class="btn btn-primario">Salvar</button>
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

    dlg.querySelector('#form-usuario').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const payload = {
          nome: dlg.querySelector('#usr-nome').value.trim(),
          username: dlg.querySelector('#usr-username').value.trim(),
          papel: dlg.querySelector('#usr-papel').value,
          cargo: dlg.querySelector('#usr-cargo').value.trim(),
        };
        const senha = dlg.querySelector('#usr-senha').value;
        if (senha) payload.senha = senha;

        if (isEdit) {
          await apiFetch(`/api/usuarios/${usuario.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          });
          state.sucesso = 'Usuário atualizado.';
        } else {
          await apiFetch('/api/usuarios', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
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
      <div>
        ${state.erro ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(state.erro)}</div>` : ''}
        ${state.sucesso ? `<div role="status" style="background:var(--cor-sucesso-bg);color:var(--cor-sucesso);padding:0.85rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(state.sucesso)}</div>` : ''}
        ${
          state.carregando
            ? '<div class="card"><p style="color:var(--texto-secundario);">Carregando...</p></div>'
            : isFiscal
              ? renderFiscal()
              : renderPermissoes()
        }
      </div>
    `;

    const formFiscal = container.querySelector('#form-fiscal');
    if (formFiscal) {
      formFiscal.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/api/fiscal/config', {
            method: 'PUT',
            body: JSON.stringify({
              fiscal_habilitado: container.querySelector('#fisc-hab').checked,
              nome_fantasia: container.querySelector('#fisc-fantasia').value.trim(),
              razao_social: container.querySelector('#fisc-razao').value.trim(),
              cnpj: container.querySelector('#fisc-cnpj').value.trim(),
              telefone_emitente: container.querySelector('#fisc-tel').value.trim(),
              instagram_emitente: container.querySelector('#fisc-ig').value.trim(),
              endereco_emitente: container.querySelector('#fisc-end').value.trim(),
              cidade_emitente: container.querySelector('#fisc-cid').value.trim(),
              uf_emitente: container.querySelector('#fisc-uf').value.trim().toUpperCase(),
            }),
          });
          state.sucesso = 'Configurações salvas com sucesso.';
          await carregar();
          if (helpers.recarregarSessao) helpers.recarregarSessao();
        } catch (err) {
          state.erro = err.message || 'Erro ao salvar configurações.';
          render();
        }
      };
    }

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        state.sucesso = null;
        render();
      };
    });

    const btnSalvarPerm = container.querySelector('#btn-salvar-permissoes');
    if (btnSalvarPerm) {
      btnSalvarPerm.onclick = async () => {
        try {
          for (const papel of PAPEIS) {
            if (papel === 'ADMIN') continue;
            const modulos = {};
            container.querySelectorAll(`.chk-perm[data-papel="${papel}"]`).forEach((el) => {
              modulos[el.dataset.modulo] = el.checked;
            });
            await apiFetch('/api/permissoes', {
              method: 'PUT',
              body: JSON.stringify({ papel, modulos }),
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

    container.querySelector('#btn-novo-usuario')?.addEventListener('click', () => abrirModalUsuario());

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
          const res = await apiFetch(`/api/usuarios/${btn.dataset.id}`, { method: 'DELETE' });
          state.sucesso = res?.mensagem || 'Usuário excluído.';
          await carregar();
        } catch (err) {
          alert(err.message || 'Erro ao excluir usuário.');
        }
      };
    });
  }

  carregar();
}
