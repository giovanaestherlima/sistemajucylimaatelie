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

const ICONES_NAV = {
  ATENDIMENTOS: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>`,
  PRODUCAO: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>`,
  PRODUTOS: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`,
  CLIENTES: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  DESPESAS: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/></svg>`,
  CAIXA: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/></svg>`,
  FISCAL: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>`,
  PERMISSOES: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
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
    <main style="min-height:100vh;display:grid;place-items:center;padding:1.5rem;background:linear-gradient(135deg, var(--verde-salvia) 0%, var(--verde-profundo) 100%);">
      <div class="card" style="max-width:460px;width:100%;padding:2.25rem;background-color:var(--creme);border:2px solid var(--verde-profundo);">
        <div style="background-color:var(--branco);border-radius:14px;padding:1.25rem;text-align:center;margin-block-end:1.5rem;border:1px solid var(--borda);">
          <img src="/assets/img/logo-escura.png" alt="Logo Jucy Lima Ateliê" width="220" height="120" style="max-width:210px;height:auto;margin:0 auto;display:block;" />
          <p class="frase-apoio" style="margin:0.5rem 0 0;color:var(--texto-secundario);font-size:0.95rem;">
            Gestão Integrada de Orçamentos, Costura &amp; Financeiro
          </p>
        </div>

        ${state.erroLogin ? `<div role="alert" style="background-color:var(--cor-perigo-bg);color:var(--cor-perigo);padding:0.75rem 1rem;border-radius:8px;margin-block-end:1rem;font-weight:600;font-size:0.9rem;">${escHtml(state.erroLogin)}</div>` : ''}

        <form id="form-login">
          <div style="margin-block-end:1rem;">
            <label for="login-usuario">Nome de usuário</label>
            <input id="login-usuario" name="username" type="text" autocomplete="username" placeholder="Digite seu nome de usuário" required value="${escHtml(state.loginInput)}" />
          </div>
          <div style="margin-block-end:1.25rem;">
            <label for="login-senha">Senha</label>
            <input id="login-senha" name="password" type="password" autocomplete="current-password" required value="${escHtml(state.senhaInput)}" />
          </div>
          <button type="submit" class="btn btn-primario" style="width:100%;">Entrar no Sistema</button>
        </form>
      </div>
    </main>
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
  const abasVisiveis = MODULOS_NAV.filter((m) => podeAcessarModulo(m.chave));

  if (!abasVisiveis.some((a) => a.id === state.aba) && abasVisiveis.length > 0) {
    state.aba = abasVisiveis[0].id;
  }

  app.innerHTML = `
    <div class="app-layout">
      <aside class="sidebar no-print">
        <div class="sidebar-logo-box">
          <img src="/assets/img/logo-escura.png" alt="Jucy Lima Ateliê" width="180" height="95" />
        </div>

        <nav aria-label="Menu Principal">
          <ul class="nav-list">
            ${abasVisiveis
              .map((m) => {
                const isAtual = state.aba === m.id;
                const badgeFiscal =
                  m.id === 'FISCAL'
                    ? `<span style="margin-inline-start:auto;font-size:0.68rem;padding:0.1rem 0.45rem;border-radius:99px;background-color:${
                        state.fiscalHabilitado ? 'var(--cor-sucesso)' : 'rgba(246, 242, 232, 0.16)'
                      };color:var(--creme);">${state.fiscalHabilitado ? 'Ativo' : 'Off'}</span>`
                    : '';
                return `
                  <li>
                    <button type="button" class="nav-item-btn" ${isAtual ? 'aria-current="page"' : ''} data-aba="${m.id}">
                      ${ICONES_NAV[m.id] || ''}
                      <span>${escHtml(m.label)}</span>
                      ${badgeFiscal}
                    </button>
                  </li>`;
              })
              .join('')}
          </ul>
        </nav>

        <div style="margin-block-start:auto;padding-block-start:1.25rem;border-block-start:1px solid rgba(246, 242, 232, 0.16);">
          <div style="display:flex;align-items:center;gap:0.5rem;margin-block-end:0.75rem;">
            ${ICONES_NAV.PERMISSOES}
            <div style="font-size:0.88rem;">
              <div style="font-weight:700;">${escHtml(state.usuario?.nome || '')}</div>
              <div style="opacity:0.8;font-size:0.78rem;">Perfil: ${escHtml(state.usuario?.papel || '')}</div>
            </div>
          </div>

          <button type="button" id="btn-sair" class="btn btn-secundario btn-sm" style="width:100%;">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            Trocar Usuário / Sair
          </button>
        </div>
      </aside>

      <main class="main-area" id="conteudo-principal"></main>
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
    state.aba = 'ATENDIMENTOS';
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
    default:
      container.innerHTML = '<div class="card"><p>Módulo não encontrado.</p></div>';
  }
}

export function renderApp() {
  const app = document.getElementById('app');
  if (state.carregando) {
    app.innerHTML = '<main style="display:grid;place-items:center;min-height:100vh;"><p class="fonte-lora" style="font-size:1.25rem;">Iniciando Jucy Lima Ateliê...</p></main>';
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
