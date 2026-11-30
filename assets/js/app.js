import { apiFetch, getToken, setToken, escHtml } from './api.js';
import { renderOrcamentosPage } from './pages/orcamentos.js';
import { renderProducaoPage } from './pages/producao.js';
import { renderProdutosPage } from './pages/produtos.js';
import { renderCadastrosPage } from './pages/cadastros.js';
import { renderFinanceiroPage } from './pages/financeiro.js';
import { renderPermissoesPage } from './pages/permissoes.js';

const state = {
  carregando: true,
  usuario: null,
  fiscalHabilitado: false,
  emitenteResumo: null,
  permissoes: null,
  catalogos: {
    contas_financeiras: [],
    formas_pagamento: [],
    categorias: [],
    categorias_financeiras: [],
    costureiras: [],
    funcionarios: [],
    credores: [],
  },
  aba: 'ATENDIMENTOS',
  atendimentoPreId: null,
  clientePreSelecionado: null,
  erroLogin: null,
  loginInput: '',
  senhaInput: '',
};

const MODULOS_NAV = [
  { id: 'ATENDIMENTOS', chave: 'atendimentos', label: 'Orçamentos' },
  { id: 'PRODUCAO', chave: 'producao', label: 'Em produção' },
  { id: 'PRODUTOS', chave: 'produtos', label: 'Produtos' },
  { id: 'CLIENTES', chave: 'clientes', label: 'Cadastros' },
  { id: 'DESPESAS', chave: 'despesas', label: 'Financeiro' },
  { id: 'CAIXA', chave: 'financeiro', label: 'Caixa' },
  { id: 'FISCAL', chave: 'fiscal', label: 'Fiscal' },
  { id: 'PERMISSOES', chave: 'usuarios', label: 'Permissões' },
];

export function podeAcessarModulo(chave) {
  if (!state.usuario) return false;
  if (state.usuario.papel === 'ADMIN') return true;
  if (chave === 'usuarios') return false;
  if (chave === 'fiscal' && !state.fiscalHabilitado) return false;
  return Boolean(state.permissoes?.[state.usuario.papel]?.[chave]);
}

export async function carregarSessao() {
  const token = getToken();
  if (!token) {
    state.carregando = false;
    renderApp();
    return;
  }
  try {
    const me = await apiFetch('/api/auth/me');
    state.usuario = me.usuario;
    state.fiscalHabilitado = Boolean(me.fiscal_habilitado);
    state.emitenteResumo = me.config_fiscal_resumo || null;
    state.permissoes = me.permissoes || null;
    state.catalogos = me.catalogos || state.catalogos;
  } catch {
    setToken(null);
    state.usuario = null;
  } finally {
    state.carregando = false;
    renderApp();
  }
}

export function getAppState() {
  return state;
}

export function navegarPara(aba, extras = {}) {
  state.aba = aba;
  if ('atendimentoPreId' in extras) state.atendimentoPreId = extras.atendimentoPreId;
  if ('clientePreSelecionado' in extras) state.clientePreSelecionado = extras.clientePreSelecionado;
  renderApp();
}

function renderLogin() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.5rem;background:var(--creme);">
      <section class="card" style="max-width:430px;width:100%;padding:2.2rem;">
        <div style="text-align:center;margin-block-end:1.5rem;">
          <img src="/assets/img/logo-escura.png" alt="Jucy Lima Ateliê" style="max-height:76px;margin-block-end:0.75rem;" />
          <h1 style="margin:0;font-size:1.55rem;">Jucy Lima Ateliê</h1>
          <p style="margin:0.3rem 0 0;color:var(--texto-secundario);font-size:0.92rem;">Sistema interno de gestão</p>
        </div>

        ${state.erroLogin ? `<div role="alert" style="background:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.75rem 1rem;border-radius:10px;margin-block-end:1rem;font-weight:600;">${escHtml(state.erroLogin)}</div>` : ''}

        <form id="form-login">
          <div style="margin-block-end:1rem;">
            <label for="login-usuario">Nome de usuário</label>
            <input id="login-usuario" type="text" autocomplete="username" placeholder="Digite seu nome de usuário" required value="${escHtml(state.loginInput)}" />
          </div>
          <div style="margin-block-end:1.25rem;">
            <label for="login-senha">Senha</label>
            <input id="login-senha" type="password" autocomplete="current-password" required value="${escHtml(state.senhaInput)}" />
          </div>
          <button type="submit" class="btn btn-primario" style="width:100%;">Entrar no Sistema</button>
        </form>
      </section>
    </div>
  `;

  document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.loginInput = document.getElementById('login-usuario').value.trim();
    state.senhaInput = document.getElementById('login-senha').value;
    state.erroLogin = null;
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: state.loginInput, senha: state.senhaInput }),
      });
      setToken(res.token);
      state.senhaInput = '';
      await carregarSessao();
    } catch (err) {
      state.erroLogin = err.message || 'Usuário ou senha inválidos.';
      renderLogin();
    }
  });
}

function renderShell() {
  const app = document.getElementById('app');
  const abasVisiveis = MODULOS_NAV.filter((m) => {
    if (m.id === 'FISCAL' && !state.fiscalHabilitado && state.usuario?.papel !== 'ADMIN') return false;
    return podeAcessarModulo(m.chave);
  });

  if (!abasVisiveis.some((a) => a.id === state.aba) && abasVisiveis.length > 0) {
    state.aba = abasVisiveis[0].id;
  }

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar no-print">
        <div class="sidebar-brand">
          <img src="/assets/img/logo-clara.png" alt="Jucy Lima Ateliê" style="max-height:54px;margin-block-end:0.5rem;" />
          <div style="font-size:0.82rem;opacity:0.88;">${escHtml(state.usuario?.nome || '')}</div>
          <div style="font-size:0.74rem;opacity:0.72;">${escHtml(state.usuario?.papel || '')}</div>
        </div>
        <nav class="sidebar-nav" aria-label="Menu principal">
          ${abasVisiveis
            .map(
              (m) => `
              <button type="button" class="nav-btn ${state.aba === m.id ? 'ativo' : ''}" data-aba="${m.id}">
                <span>${escHtml(m.label)}</span>
              </button>`
            )
            .join('')}
        </nav>
        <div class="sidebar-footer">
          <button type="button" id="btn-sair" class="btn btn-secundario btn-sm" style="width:100%;">Sair</button>
        </div>
      </aside>
      <main class="main-content" id="conteudo-principal"></main>
    </div>
  `;

  app.querySelectorAll('[data-aba]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.aba = btn.dataset.aba;
      renderApp();
    });
  });

  document.getElementById('btn-sair')?.addEventListener('click', () => {
    setToken(null);
    state.usuario = null;
    renderApp();
  });

  const container = document.getElementById('conteudo-principal');
  switch (state.aba) {
    case 'ATENDIMENTOS':
      renderOrcamentosPage(container, state, { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'PRODUCAO':
      renderProducaoPage(container, state, { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'PRODUTOS':
      renderProdutosPage(container, state, { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'CLIENTES':
      renderCadastrosPage(container, state, { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'DESPESAS':
      renderFinanceiroPage(container, state, 'DESPESAS', { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'CAIXA':
      renderFinanceiroPage(container, state, 'CAIXA', { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'FISCAL':
      renderPermissoesPage(container, state, 'FISCAL', { navegarPara, recarregarSessao: carregarSessao });
      break;
    case 'PERMISSOES':
      renderPermissoesPage(container, state, 'PERMISSOES', { navegarPara, recarregarSessao: carregarSessao });
      break;
  }
}

export function renderApp() {
  const app = document.getElementById('app');
  if (state.carregando) {
    app.innerHTML = '<div style="padding:3rem;text-align:center;">Carregando sistema...</div>';
    return;
  }
  if (!state.usuario) {
    renderLogin();
    return;
  }
  renderShell();
}

window.addEventListener('atelie:nao-autenticado', () => {
  state.usuario = null;
  renderApp();
});

carregarSessao();
