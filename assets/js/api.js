const TOKEN_KEY = 'jucy_atelie_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { erro: text || 'Erro ao processar resposta do servidor.' };
  }

  if (!res.ok) {
    if (res.status === 401) {
      setToken(null);
      window.dispatchEvent(new CustomEvent('atelie:nao-autenticado'));
    }
    throw new Error(data?.erro || `Erro HTTP ${res.status}`);
  }
  return data;
}

export function formatarBRL(centavos) {
  const v = Number(centavos || 0) / 100;
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function reaisInputParaCentavos(valorStr) {
  const str = String(valorStr ?? '').trim();
  if (!str) return 0;
  const limpo = str.replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(?:[,.]|$))/g, '').replace(',', '.');
  const num = Number(limpo);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function centavosParaReaisInput(centavos) {
  const n = Number(centavos || 0);
  if (!n) return '';
  return (n / 100).toFixed(2).replace('.', ',');
}

export function formatarDataBR(dataStr) {
  if (!dataStr) return '—';
  const iso = String(dataStr).slice(0, 10);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dataStr;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function formatarDataHoraBR(dataStr) {
  if (!dataStr) return '—';
  const d = new Date(String(dataStr).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return formatarDataBR(dataStr);
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ehFormaCartao(forma) {
  return /cr[eé]dito|d[eé]bito|cart[aã]o/i.test(`${forma?.nome || ''} ${forma?.tipo || ''}`);
}

export const LABELS_STATUS_ATENDIMENTO = {
  ORCAMENTO: 'Orçamento',
  APROVADO: 'Aprovado',
  EM_PRODUCAO: 'Em Produção',
  PRONTO: 'Pronto',
  ENTREGUE: 'Entregue',
  CANCELADO: 'Cancelado',
};

export const LABELS_STATUS_ITEM = {
  PENDENTE: 'Pendente',
  EM_PRODUCAO: 'Em Costura',
  EM_PROVA: 'Aguardando Prova',
  PRONTO: 'Pronto',
  ENTREGUE: 'Entregue',
  CANCELADO: 'Cancelado',
};

export function classeBadgeStatus(status) {
  switch (status) {
    case 'APROVADO': return 'badge-aprovado';
    case 'EM_PRODUCAO': return 'badge-em-producao';
    case 'PRONTO':
    case 'ENTREGUE':
    case 'PAGO':
    case 'QUITADA':
    case 'DISPONIVEL':
      return 'badge-pronto';
    case 'CANCELADO':
    case 'CANCELADA':
    case 'ATRASADO':
      return 'badge-cancelado';
    default:
      return 'badge-orcamento';
  }
}

export function formatarTiposAtendimento(tipoStr) {
  const mapa = {
    CONSERTO_AJUSTE: 'Conserto / Ajuste',
    ENCOMENDA_SOB_MEDIDA: 'Encomenda Sob Medida',
    VENDA_PRONTA: 'Peça pronta',
  };
  return String(tipoStr || 'CONSERTO_AJUSTE')
    .split(',')
    .map((s) => mapa[s.trim()] || s.trim())
    .filter(Boolean)
    .join(' + ');
}

export function gerarChaveIdempotencia(prefixo = 'idem') {
  return `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function obterUrlPdfAtendimento(atendimentoId, reciboId = null, tipo = null) {
  const token = getToken() || '';
  const params = new URLSearchParams({ token });
  if (reciboId) params.set('recibo_id', String(reciboId));
  if (tipo) params.set('tipo', tipo);
  return `/api/atendimentos/${atendimentoId}/pdf?${params.toString()}`;
}

export async function compartilharOuAbrirPdf({
  atendimentoId,
  numeroSequencial,
  reciboId = null,
  tipo = 'orcamento',
  preferirCompartilhamentoNativo = true,
}) {
  const ehRecibo = tipo === 'recibo' || Boolean(reciboId);
  const url = obterUrlPdfAtendimento(atendimentoId, reciboId, ehRecibo ? 'recibo' : null);
  const nomeArquivo = ehRecibo
    ? `Recibo-Orcamento-${numeroSequencial}.pdf`
    : `Orcamento-${numeroSequencial}.pdf`;

  const ehMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (ehMobile && preferirCompartilhamentoNativo && navigator.share) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const blob = await res.blob();
        const file = new File([blob], nomeArquivo, { type: 'application/pdf' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Jucy Lima Ateliê — ${nomeArquivo.replace('.pdf', '')}`,
            text: `Segue o documento ${nomeArquivo.replace('.pdf', '')} do Jucy Lima Ateliê.`,
            files: [file],
          });
          return;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function lerArquivoComoDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 4 * 1024 * 1024) {
      reject(new Error('O arquivo excede o limite de 4 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve({ url: String(reader.result || ''), nome: file.name });
    reader.onerror = () => reject(new Error('Erro ao ler arquivo.'));
    reader.readAsDataURL(file);
  });
}

export function abrirComprovanteModal(url, nome = 'Comprovante') {
  if (!url) return;
  let objectUrl = null;
  let viewUrl = String(url);
  const isPdf = /^data:application\/pdf/i.test(viewUrl) || /\.pdf(\?|$)/i.test(String(nome)) || /\.pdf(\?|$)/i.test(viewUrl);

  if (viewUrl.startsWith('data:')) {
    try {
      const [meta, b64] = viewUrl.split(',');
      const mimeMatch = meta.match(/^data:([^;]+)/i);
      const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
      const bin = atob(b64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      objectUrl = URL.createObjectURL(blob);
      viewUrl = objectUrl;
    } catch {
      // mantém data URL como fallback para <img>
    }
  }

  const dlg = document.createElement('dialog');
  dlg.style.maxWidth = '820px';
  dlg.innerHTML = `
    <div style="padding:1.25rem;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:0.75rem;margin-block-end:1rem;">
        <h2 style="margin:0;font-size:1.2rem;">${escHtml(nome || 'Comprovante')}</h2>
        <div style="display:flex;gap:0.5rem;">
          <a href="${escHtml(viewUrl)}" download="${escHtml(nome || 'comprovante')}" class="btn btn-secundario btn-sm">Baixar</a>
          <a href="${escHtml(viewUrl)}" target="_blank" rel="noopener" class="btn btn-secundario btn-sm">Abrir em nova aba</a>
          <button type="button" id="cmp-fechar" class="btn btn-primario btn-sm">Fechar</button>
        </div>
      </div>
      <div style="background:var(--creme);border:1px solid var(--borda);border-radius:10px;padding:0.75rem;text-align:center;max-height:72vh;overflow:auto;">
        ${
          isPdf
            ? `<iframe src="${escHtml(viewUrl)}" title="${escHtml(nome || 'Comprovante')}" style="width:100%;height:65vh;border:none;border-radius:6px;"></iframe>`
            : `<img src="${escHtml(viewUrl)}" alt="${escHtml(nome || 'Comprovante')}" style="max-width:100%;max-height:68vh;object-fit:contain;border-radius:6px;" />`
        }
      </div>
    </div>
  `;
  document.body.appendChild(dlg);
  dlg.showModal();
  const fechar = () => {
    dlg.close();
    dlg.remove();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
  dlg.querySelector('#cmp-fechar').onclick = fechar;
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    fechar();
  });
}

export async function comprimirImagemProduto(file) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione uma imagem válida (JPG, PNG ou WebP).');
  }
  const bitmap = await createImageBitmap(file);
  const renderCanvas = (maxLado, qualidade, mime) => {
    const escala = Math.min(1, maxLado / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * escala));
    const h = Math.max(1, Math.round(bitmap.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, w, h);
    return canvas.toDataURL(mime, qualidade);
  };

  const mime = 'image/webp';
  let dataUrl = renderCanvas(1000, 0.75, mime);
  if (dataUrl.length > 205000) {
    dataUrl = renderCanvas(800, 0.65, mime);
  }
  const thumbDataUrl = renderCanvas(180, 0.7, mime);
  bitmap.close();
  return { dataUrl, thumbDataUrl };
}

export function compartilharWhatsAppDocumento(atendimento, emitenteResumo, modoRecibo = false, modoVenda = false) {
  const foneLimpo = String(atendimento.cliente_telefone || '').replace(/\D/g, '');
  const ddiFone = foneLimpo.startsWith('55') ? foneLimpo : `55${foneLimpo}`;
  const nomeAtelie = emitenteResumo?.nome_fantasia || 'Jucy Lima Ateliê';
  const foneAtelie = emitenteResumo?.telefone_emitente || '(86) 99909-2294';
  const instaAtelie = emitenteResumo?.instagram_emitente || '@jucylima_atelie';

  const itensAtivos = (atendimento.itens || []).filter((i) => i.status_item !== 'CANCELADO');
  const linhasItens = itensAtivos
    .map((i, idx) => `${idx + 1}. *${i.tipo_peca}*: ${i.descricao} — ${formatarBRL(i.valor_total_centavos)}`)
    .join('\n');

  const pagsAtivos = (atendimento.pagamentos || []).filter((p) => !p.estornado);
  const linhasPags = pagsAtivos
    .map((p) => `• ${formatarDataBR(p.data_baixa_iso || p.data_baixa || p.data_pagamento)} (${p.forma_pagamento_nome}): ${formatarBRL(p.valor_bruto_centavos)}`)
    .join('\n');

  const ehMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const icoSaudacao = ehMobile ? ' 🪡✨' : '';
  const icoData = ehMobile ? '📅 ' : '• ';
  const icoTotal = ehMobile ? '💰 ' : '• ';
  const icoPago = ehMobile ? '✅ ' : '✓ ';
  const icoSaldo = ehMobile ? '⏳ ' : '• ';
  const icoObs = ehMobile ? '📝 ' : '• ';
  const icoCoracao = ehMobile ? ' 💚' : '';

  let texto = '';
  if (modoRecibo) {
    const labelDoc = modoVenda ? `Venda nº ${atendimento.numero_sequencial}` : `Orçamento nº ${atendimento.numero_sequencial}`;
    texto =
      `Olá, *${atendimento.cliente_nome}*!${icoSaudacao}\n` +
      `Segue o recibo do *${nomeAtelie}* — *${labelDoc}*:\n\n` +
      `*Itens / Serviços:*\n${linhasItens}\n\n` +
      `${icoTotal}*Total:* ${formatarBRL(atendimento.total_centavos)}\n` +
      (pagsAtivos.length > 0 ? `*Pagamentos realizados:*\n${linhasPags}\n` : '') +
      `${icoPago}*Total já pago:* ${formatarBRL(atendimento.valor_pago_centavos)}\n` +
      `${icoSaldo}*Saldo restante:* ${formatarBRL(atendimento.saldo_restante_centavos)}\n\n` +
      `Agradecemos a preferência!${icoCoracao}\n${foneAtelie} • ${instaAtelie}`;
  } else {
    texto =
      `Olá, *${atendimento.cliente_nome}*!${icoSaudacao}\n` +
      `Segue o seu *Orçamento nº ${atendimento.numero_sequencial}* do *${nomeAtelie}*:\n\n` +
      `${icoData}*Entrega prometida:* ${formatarDataBR(atendimento.data_entrega_prometida)}\n\n` +
      `*Itens / Serviços:*\n${linhasItens}\n\n` +
      (Number(atendimento.desconto_centavos || 0) > 0
        ? `Subtotal: ${formatarBRL(atendimento.subtotal_centavos)}\nDesconto: -${formatarBRL(atendimento.desconto_centavos)}\n`
        : '') +
      `${icoTotal}*Total: ${formatarBRL(atendimento.total_centavos)}*\n` +
      (Number(atendimento.valor_pago_centavos || 0) > 0
        ? `${icoPago}*Já pago:* ${formatarBRL(atendimento.valor_pago_centavos)}\n${icoSaldo}*Saldo restante:* ${formatarBRL(atendimento.saldo_restante_centavos)}\n`
        : '') +
      (atendimento.observacoes_cliente ? `\n${icoObs}*Obs:* ${atendimento.observacoes_cliente}\n` : '') +
      `\n${foneAtelie} • ${instaAtelie}`;
  }

  window.open(`https://wa.me/${ddiFone}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener,noreferrer');
}
