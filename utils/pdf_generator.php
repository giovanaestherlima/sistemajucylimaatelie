<?php
declare(strict_types=1);

require_once __DIR__ . '/money.php';

function pdfEscapeWinAnsi(string $texto): string
{
    $win = @iconv('UTF-8', 'Windows-1252//TRANSLIT//IGNORE', $texto);
    if ($win === false) {
        $win = $texto;
    }
    return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $win);
}

function pdfQuebrarLinhas(string $texto, int $maxChars = 54): array
{
    $limpo = trim(preg_replace('/\s+/', ' ', $texto) ?? '');
    if ($limpo === '') {
        return [''];
    }
    return explode("\n", wordwrap($limpo, $maxChars, "\n", true));
}

function pdfLarguraAproximada(string $texto, float $fontSize): float
{
    $len = strlen(pdfEscapeWinAnsi($texto));
    return $len * $fontSize * 0.50;
}

function gerarPdfAtendimentoBuffer(
    array $atendimento,
    ?array $emitente = null,
    ?array $reciboSelecionado = null
): string {
    $largura = 595.28;
    $altura = 841.89;
    $margemEsq = 42.0;
    $margemDir = 553.0;
    $larguraUtil = $margemDir - $margemEsq;

    $cmds = [];

    $fillRect = static function (float $x, float $yTop, float $w, float $h, float $r, float $g, float $b) use (&$cmds, $altura): void {
        $yBottom = $altura - $yTop - $h;
        $cmds[] = sprintf('%.3F %.3F %.3F rg', $r, $g, $b);
        $cmds[] = sprintf('%.2F %.2F %.2F %.2F re f', $x, $yBottom, $w, $h);
    };

    $drawLine = static function (float $x1, float $y1Top, float $x2, float $y2Top, float $r, float $g, float $b, float $w = 0.8) use (&$cmds, $altura): void {
        $cmds[] = sprintf('%.2F w', $w);
        $cmds[] = sprintf('%.3F %.3F %.3F RG', $r, $g, $b);
        $cmds[] = sprintf('%.2F %.2F m %.2F %.2F l S', $x1, $altura - $y1Top, $x2, $altura - $y2Top);
    };

    $drawText = static function (string $texto, float $x, float $yTop, float $size = 10, bool $bold = false, array $cor = [0.14, 0.17, 0.15]) use (&$cmds, $altura): void {
        $font = $bold ? '/F2' : '/F1';
        $y = $altura - $yTop;
        $esc = pdfEscapeWinAnsi($texto);
        $cmds[] = 'BT';
        $cmds[] = sprintf('%s %.1F Tf', $font, $size);
        $cmds[] = sprintf('%.3F %.3F %.3F rg', $cor[0], $cor[1], $cor[2]);
        $cmds[] = sprintf('1 0 0 1 %.2F %.2F Tm', $x, $y);
        $cmds[] = "({$esc}) Tj";
        $cmds[] = 'ET';
    };

    $drawTextRight = static function (string $texto, float $xRight, float $yTop, float $size = 10, bool $bold = false, array $cor = [0.14, 0.17, 0.15]) use ($drawText): void {
        $w = pdfLarguraAproximada($texto, $size);
        $drawText($texto, $xRight - $w, $yTop, $size, $bold, $cor);
    };

    $nomeAtelie = $emitente['nome_fantasia'] ?? 'Jucy Lima Ateliê';
    $foneAtelie = $emitente['telefone_emitente'] ?? '(86) 99909-2294';
    $instaAtelie = $emitente['instagram_emitente'] ?? '@jucylima_atelie';

    $modoRecibo = $reciboSelecionado !== null;
    $tituloDoc = $reciboSelecionado['titulo_documento']
        ?? ($modoRecibo
            ? 'Recibo — Orçamento nº ' . ($atendimento['numero_sequencial'] ?? '')
            : 'Orçamento nº ' . ($atendimento['numero_sequencial'] ?? ''));

    // Logo JPEG (se disponível)
    $logoPath = __DIR__ . '/logo_escura.jpg';
    $logoBytes = is_file($logoPath) ? file_get_contents($logoPath) : false;
    $logoInfo = ($logoBytes !== false && is_file($logoPath)) ? @getimagesize($logoPath) : false;
    $temLogo = $logoBytes !== false && $logoInfo !== false;

    // 1. Cabeçalho idêntico à prévia (fundo branco, logo à esquerda + nome, título à direita, linha divisória)
    if ($temLogo) {
        $imgW = 72.0;
        $imgH = $imgW * ($logoInfo[1] / max(1, $logoInfo[0]));
        $imgYBottom = $altura - 30.0 - $imgH;
        $cmds[] = 'q';
        $cmds[] = sprintf('%.2F 0 0 %.2F %.2F %.2F cm', $imgW, $imgH, $margemEsq, $imgYBottom);
        $cmds[] = '/Im1 Do';
        $cmds[] = 'Q';
        $drawText($nomeAtelie, $margemEsq + $imgW + 12.0, 56.0, 16.0, true, [0.14, 0.17, 0.15]);
    } else {
        $drawText($nomeAtelie, $margemEsq, 56.0, 16.0, true, [0.14, 0.17, 0.15]);
    }

    $dataEmissao = formatarDataBR((string)($atendimento['data_pedido'] ?? $atendimento['criado_em'] ?? date('Y-m-d')));
    $drawTextRight($tituloDoc, $margemDir, 50.0, 14.0, true, [0.14, 0.17, 0.15]);
    $drawTextRight('Emissão: ' . $dataEmissao, $margemDir, 66.0, 9.5, false, [0.32, 0.35, 0.33]);

    $drawLine($margemEsq, 90.0, $margemDir, 90.0, 0.18, 0.22, 0.19, 1.0);

    // 2. Bloco Cliente (fundo creme suave, 3 colunas: CLIENTE | TELEFONE | ENTREGA PROMETIDA)
    $y = 106.0;
    $fillRect($margemEsq, $y, $larguraUtil, 46.0, 0.965, 0.953, 0.929);
    $drawText('CLIENTE', $margemEsq + 14.0, $y + 16.0, 7.5, false, [0.42, 0.44, 0.42]);
    $drawText(mb_strimwidth((string)($atendimento['cliente_nome'] ?? 'Cliente'), 0, 32, '...'), $margemEsq + 14.0, $y + 32.0, 10.0, true);

    $drawText('TELEFONE', $margemEsq + 225.0, $y + 16.0, 7.5, false, [0.42, 0.44, 0.42]);
    $drawText((string)($atendimento['cliente_telefone'] ?? '-'), $margemEsq + 225.0, $y + 32.0, 10.0, true);

    $labelData = str_contains($tituloDoc, 'Venda') ? 'DATA DA VENDA' : 'ENTREGA PROMETIDA';
    $drawText($labelData, $margemEsq + 375.0, $y + 16.0, 7.5, false, [0.42, 0.44, 0.42]);
    $drawText(formatarDataBR((string)($atendimento['data_entrega_prometida'] ?? '')), $margemEsq + 375.0, $y + 32.0, 10.0, true);

    // 3. Tabela Peças e Serviços (# | PEÇA | DESCRIÇÃO | QTD | VALOR)
    $y += 66.0;
    $drawText('Peças e Serviços', $margemEsq, $y, 11.5, true, [0.14, 0.17, 0.15]);
    $y += 10.0;
    $fillRect($margemEsq, $y, $larguraUtil, 22.0, 0.965, 0.953, 0.929);
    $drawText('#', $margemEsq + 8.0, $y + 14.0, 8.0, true, [0.42, 0.44, 0.42]);
    $drawText('PEÇA', $margemEsq + 32.0, $y + 14.0, 8.0, true, [0.42, 0.44, 0.42]);
    $drawText('DESCRIÇÃO', $margemEsq + 142.0, $y + 14.0, 8.0, true, [0.42, 0.44, 0.42]);
    $drawText('QTD', $margemDir - 115.0, $y + 14.0, 8.0, true, [0.42, 0.44, 0.42]);
    $drawTextRight('VALOR', $margemDir - 8.0, $y + 14.0, 8.0, true, [0.42, 0.44, 0.42]);
    $y += 30.0;

    $itens = array_values(array_filter($atendimento['itens'] ?? [], static fn($i) => ($i['status_item'] ?? '') !== 'CANCELADO'));
    foreach ($itens as $idx => $it) {
        $tipoPeca = (string)($it['tipo_peca'] ?? 'Peça');
        $desc = (string)($it['descricao'] ?? '');
        $qtd = (string)($it['quantidade'] ?? 1);
        $val = formatarBRL((int)($it['valor_total_centavos'] ?? 0));
        $linhasDesc = pdfQuebrarLinhas($desc, 42);

        $drawText((string)($idx + 1), $margemEsq + 8.0, $y, 9.5, false, [0.42, 0.44, 0.42]);
        $drawText(mb_strimwidth($tipoPeca, 0, 19, '...'), $margemEsq + 32.0, $y, 9.5, true);
        $drawText($qtd, $margemDir - 108.0, $y, 9.5, false);
        $drawTextRight($val, $margemDir - 8.0, $y, 9.5, true);

        foreach ($linhasDesc as $ld) {
            $drawText($ld, $margemEsq + 142.0, $y, 9.5, false);
            $y += 14.0;
        }
        $drawLine($margemEsq, $y - 2.0, $margemDir, $y - 2.0, 0.89, 0.87, 0.84, 0.6);
        $y += 8.0;
        if ($y > 670.0) {
            break;
        }
    }

    // 4. Rodapé em 2 colunas: Observações à esquerda | Totais à direita
    $y += 10.0;
    $yEsquerda = $y;
    $yDireita = $y;

    $entradaPrevista = (int)($atendimento['valor_sinal_sugerido_centavos'] ?? 0);
    $condicoes = trim((string)($atendimento['condicoes_pagamento_texto'] ?? ''));
    $obsCliente = trim((string)($atendimento['observacoes_cliente'] ?? ''));
    $pagamentos = array_values(array_filter($atendimento['pagamentos'] ?? [], static fn($p) => empty($p['estornado'])));

    $temObs = (!$modoRecibo && ($entradaPrevista > 0 || $condicoes !== '')) || $obsCliente !== '';
    if ($temObs) {
        $drawText('OBSERVAÇÕES', $margemEsq, $yEsquerda, 8.5, true, [0.42, 0.44, 0.42]);
        $yEsquerda += 14.0;
        if (!$modoRecibo && $entradaPrevista > 0) {
            $drawText('Entrada combinada: ' . formatarBRL($entradaPrevista), $margemEsq, $yEsquerda, 9.5, true);
            $yEsquerda += 14.0;
        }
        if (!$modoRecibo && $condicoes !== '') {
            foreach (pdfQuebrarLinhas($condicoes, 48) as $lc) {
                $drawText($lc, $margemEsq, $yEsquerda, 9.0, false, [0.25, 0.27, 0.25]);
                $yEsquerda += 13.0;
            }
        }
        if ($obsCliente !== '') {
            foreach (pdfQuebrarLinhas($obsCliente, 48) as $lo) {
                $drawText($lo, $margemEsq, $yEsquerda, 9.0, false, [0.25, 0.27, 0.25]);
                $yEsquerda += 13.0;
            }
        }
    }

    if ($modoRecibo && count($pagamentos) > 0) {
        $yEsquerda += 4.0;
        $drawText('PAGAMENTOS REALIZADOS', $margemEsq, $yEsquerda, 8.5, true, [0.42, 0.44, 0.42]);
        $yEsquerda += 14.0;
        foreach ($pagamentos as $pg) {
            $rec = '#' . ($pg['numero_recibo'] ?? $pg['id'] ?? '');
            $dt = formatarDataBR((string)($pg['data_baixa_iso'] ?? $pg['data_baixa'] ?? $pg['data_pagamento'] ?? ''));
            $forma = (string)($pg['forma_pagamento_nome'] ?? '');
            $valPg = formatarBRL((int)($pg['valor_bruto_centavos'] ?? 0));
            $drawText("{$rec} • {$dt} • {$forma}: {$valPg}", $margemEsq, $yEsquerda, 8.8);
            $yEsquerda += 13.0;
            if ($yEsquerda > 740.0) break;
        }
    }

    // Coluna direita: Subtotal / Desconto / Total / Pago / Saldo
    $subtotal = (int)($atendimento['subtotal_centavos'] ?? 0);
    $desconto = (int)($atendimento['desconto_centavos'] ?? 0);
    $total = (int)($atendimento['total_centavos'] ?? 0);
    $pago = (int)($atendimento['total_pago_centavos'] ?? $atendimento['valor_pago_centavos'] ?? 0);
    $saldo = (int)($atendimento['saldo_devedor_centavos'] ?? $atendimento['saldo_restante_centavos'] ?? max(0, $total - $pago));

    $colLabelX = $margemDir - 175.0;
    if ($desconto > 0) {
        $drawText('Subtotal:', $colLabelX, $yDireita, 9.5, false, [0.32, 0.35, 0.33]);
        $drawTextRight(formatarBRL($subtotal), $margemDir, $yDireita, 9.5, false);
        $yDireita += 15.0;

        $drawText('Desconto:', $colLabelX, $yDireita, 9.5, false, [0.32, 0.35, 0.33]);
        $drawTextRight('- ' . formatarBRL($desconto), $margemDir, $yDireita, 9.5, false, [0.13, 0.45, 0.27]);
        $yDireita += 10.0;
    }

    $drawLine($colLabelX, $yDireita, $margemDir, $yDireita, 0.18, 0.22, 0.19, 0.9);
    $yDireita += 16.0;

    $drawText('Total:', $colLabelX, $yDireita, 12.0, true);
    $drawTextRight(formatarBRL($total), $margemDir, $yDireita, 12.0, true);
    $yDireita += 18.0;

    if ($modoRecibo || $pago > 0) {
        $drawText('Já pago:', $colLabelX, $yDireita, 9.5, false, [0.13, 0.45, 0.27]);
        $drawTextRight(formatarBRL($pago), $margemDir, $yDireita, 9.5, true, [0.13, 0.45, 0.27]);
        $yDireita += 15.0;

        $drawText('Saldo restante:', $colLabelX, $yDireita, 9.5, false, [0.65, 0.22, 0.18]);
        $drawTextRight(formatarBRL($saldo), $margemDir, $yDireita, 9.5, true, [0.65, 0.22, 0.18]);
    }

    // 5. Rodapé centralizado idêntico à prévia
    $rodapeTexto = "{$nomeAtelie}  •  {$foneAtelie}  •  {$instaAtelie}";
    $rodapeX = ($largura - pdfLarguraAproximada($rodapeTexto, 8.5)) / 2.0;
    $drawText($rodapeTexto, max($margemEsq, $rodapeX), 795.0, 8.5, false, [0.42, 0.44, 0.42]);

    $stream = implode("\n", $cmds);
    $len = strlen($stream);

    $xObjectRes = $temLogo ? ' /XObject << /Im1 7 0 R >>' : '';
    $objs = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 4 0 R /F2 5 0 R >>{$xObjectRes} >> /Contents 6 0 R >>\nendobj\n",
        "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n",
        "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n",
        "6 0 obj\n<< /Length {$len} >>\nstream\n{$stream}\nendstream\nendobj\n",
    ];

    if ($temLogo) {
        $imgLen = strlen($logoBytes);
        $objs[] = "7 0 obj\n<< /Type /XObject /Subtype /Image /Width {$logoInfo[0]} /Height {$logoInfo[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {$imgLen} >>\nstream\n{$logoBytes}\nendstream\nendobj\n";
    }

    $pdf = "%PDF-1.4\n";
    $offsets = [0];
    foreach ($objs as $o) {
        $offsets[] = strlen($pdf);
        $pdf .= $o;
    }
    $xrefPos = strlen($pdf);
    $pdf .= "xref\n0 " . (count($objs) + 1) . "\n0000000000 65535 f \n";
    for ($i = 1; $i <= count($objs); $i++) {
        $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
    }
    $pdf .= "trailer\n<< /Size " . (count($objs) + 1) . " /Root 1 0 R >>\nstartxref\n{$xrefPos}\n%%EOF";
    return $pdf;
}

function gerarPdfVendaProdutoBuffer(array $venda, ?array $emitente = null): string
{
    $itensMapeados = [];
    foreach ($venda['itens'] ?? [] as $it) {
        $cod = !empty($it['codigo_snapshot']) ? '[' . $it['codigo_snapshot'] . '] ' : '';
        $tam = !empty($it['tamanho']) ? 'Tam: ' . $it['tamanho'] : '';
        $itensMapeados[] = [
            'tipo_peca' => $it['tipo_peca_nome'] ?? 'Peça',
            'descricao' => trim($cod . $it['descricao'] . ($tam !== '' ? " ({$tam})" : '')),
            'quantidade' => (int)($it['quantidade'] ?? 1),
            'valor_total_centavos' => (int)($it['subtotal_centavos'] ?? 0),
            'status_item' => ($venda['status'] ?? '') === 'CANCELADA' ? 'CANCELADO' : 'ATIVO',
        ];
    }

    $atendimentoEquivalente = [
        'numero_sequencial' => $venda['numero_venda'] ?? '',
        'cliente_nome' => $venda['cliente_nome'] ?? 'Cliente avulso',
        'cliente_telefone' => $venda['cliente_telefone'] ?? '-',
        'data_entrega_prometida' => $venda['data_venda_iso'] ?? $venda['data_venda'] ?? '',
        'criado_em' => $venda['data_venda'] ?? '',
        'subtotal_centavos' => (int)($venda['subtotal_centavos'] ?? 0),
        'desconto_centavos' => (int)($venda['desconto_centavos'] ?? 0),
        'total_centavos' => (int)($venda['total_centavos'] ?? 0),
        'total_pago_centavos' => (int)($venda['valor_pago_centavos'] ?? 0),
        'saldo_devedor_centavos' => (int)($venda['saldo_centavos'] ?? 0),
        'observacoes_cliente' => $venda['observacoes'] ?? '',
        'itens' => $itensMapeados,
        'pagamentos' => $venda['pagamentos'] ?? [],
    ];

    return gerarPdfAtendimentoBuffer($atendimentoEquivalente, $emitente, [
        'consolidado' => true,
        'titulo_documento' => 'Recibo — Venda nº ' . ($venda['numero_venda'] ?? ''),
    ]);
}
