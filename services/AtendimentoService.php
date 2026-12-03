<?php
declare(strict_types=1);

require_once __DIR__ . '/../db/connection.php';
require_once __DIR__ . '/../utils/money.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/AuthCadastrosService.php';

function categoriaReceitaPorTipoAtendimento(string $tipoStr): string
{
    $t = strtoupper($tipoStr);
    if (str_contains($t, 'ENCOMENDA_SOB_MEDIDA')) {
        return 'REC_ENCOMENDA';
    }
    if (str_contains($t, 'VENDA_PRONTA')) {
        return 'REC_VENDA_PRONTA';
    }
    return 'REC_CONSERTO';
}

function listarAtendimentos(PDO $pdo, array $filtros = []): array
{
    $rows = $pdo->query(
        "SELECT a.*,
                c.nome AS cliente_nome,
                c.telefone_whatsapp AS cliente_telefone,
                c.cpf_cnpj AS cliente_cpf_cnpj,
                COALESCE((
                  SELECT SUM(p.valor_bruto_centavos)
                  FROM pagamentos_recebidos p
                  WHERE p.atendimento_id = a.id AND p.estornado = 0
                ), 0) AS valor_pago_centavos
         FROM atendimentos a
         JOIN clientes c ON c.id = a.cliente_id
         ORDER BY a.id DESC"
    )->fetchAll();

    $itensRows = $pdo->query(
        "SELECT ai.*, u.nome AS responsavel_nome
         FROM atendimento_itens ai
         LEFT JOIN usuarios u ON u.id = ai.responsavel_id
         ORDER BY ai.atendimento_id ASC, ai.ordem ASC, ai.id ASC"
    )->fetchAll();

    $itensPorAt = [];
    foreach ($itensRows as $ir) {
        $aid = (int)$ir['atendimento_id'];
        $ir['id'] = (int)$ir['id'];
        $ir['valor_unitario_centavos'] = (int)$ir['valor_unitario_centavos'];
        $ir['valor_total_centavos'] = (int)$ir['valor_total_centavos'];
        $ir['quantidade'] = (int)$ir['quantidade'];
        $itensPorAt[$aid][] = $ir;
    }

    $statusFiltro = isset($filtros['status']) && $filtros['status'] !== '' && $filtros['status'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['status']))
        : null;
    $tipoFiltro = isset($filtros['tipo']) && $filtros['tipo'] !== '' && $filtros['tipo'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['tipo']))
        : null;
    $clienteFiltro = !empty($filtros['cliente_id']) ? (int)$filtros['cliente_id'] : null;
    $campoData = strtoupper(trim((string)($filtros['campo_data'] ?? 'ENTREGA')));
    $dataInicio = !empty($filtros['data_inicio']) ? substr(trim((string)$filtros['data_inicio']), 0, 10) : null;
    $dataFim = !empty($filtros['data_fim']) ? substr(trim((string)$filtros['data_fim']), 0, 10) : null;
    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);
    $tokens = $buscaNorm !== '' ? array_values(array_filter(explode(' ', $buscaNorm))) : [];

    $res = [];
    foreach ($rows as $r) {
        $id = (int)$r['id'];
        $total = (int)$r['total_centavos'];
        $pago = (int)$r['valor_pago_centavos'];
        $saldo = $r['status'] === 'CANCELADO' ? 0 : max(0, $total - $pago);

        $r['id'] = $id;
        $r['numero_sequencial'] = (int)$r['numero_sequencial'];
        $r['cliente_id'] = (int)$r['cliente_id'];
        $r['subtotal_centavos'] = (int)$r['subtotal_centavos'];
        $r['desconto_centavos'] = (int)$r['desconto_centavos'];
        $r['total_centavos'] = $total;
        $r['valor_pago_centavos'] = $pago;
        $r['saldo_restante_centavos'] = $saldo;
        $r['itens'] = $itensPorAt[$id] ?? [];
        $r['qtd_pecas'] = array_sum(array_map(static fn($it) => (int)$it['quantidade'], $r['itens']));

        if ($statusFiltro !== null && $r['status'] !== $statusFiltro) {
            continue;
        }
        if ($tipoFiltro !== null && !str_contains(strtoupper((string)$r['tipo']), $tipoFiltro)) {
            continue;
        }
        if ($clienteFiltro !== null && $r['cliente_id'] !== $clienteFiltro) {
            continue;
        }
        if ($dataInicio !== null || $dataFim !== null) {
            $rawData = match ($campoData) {
                'PEDIDO' => $r['data_pedido'] ?? $r['criado_em'] ?? '',
                'PROVA' => $r['data_prova'] ?? '',
                default => $r['data_entrega_prometida'] ?? '',
            };
            $dataAlvo = $rawData ? substr((string)$rawData, 0, 10) : '';
            if ($dataAlvo === '') {
                continue;
            }
            if ($dataInicio !== null && $dataAlvo < $dataInicio) {
                continue;
            }
            if ($dataFim !== null && $dataAlvo > $dataFim) {
                continue;
            }
        }
        if ($buscaNorm !== '') {
            $valores = [$total, $pago, $saldo];
            foreach ($r['itens'] as $it) {
                $valores[] = (int)$it['valor_total_centavos'];
                $valores[] = (int)$it['valor_unitario_centavos'];
            }
            if (!correspondeFiltroValor($busca, $valores)) {
                $partes = [
                    '#' . $r['numero_sequencial'],
                    (string)$r['numero_sequencial'],
                    $r['cliente_nome'],
                    $r['cliente_telefone'],
                    $r['cliente_cpf_cnpj'] ?? '',
                    formatarDataBR((string)($r['data_pedido'] ?? '')),
                    formatarDataBR((string)($r['data_entrega_prometida'] ?? '')),
                ];
                foreach ($r['itens'] as $it) {
                    $partes[] = ($it['tipo_peca'] ?? '') . ' ' . ($it['descricao'] ?? '') . ' ' . ($it['responsavel_nome'] ?? '');
                }
                foreach ($valores as $v) {
                    $partes[] = formatarCentavosParaBusca($v);
                }
                $texto = normalizarTextoBusca(implode(' ', $partes));
                $ok = str_contains($texto, $buscaNorm);
                if (!$ok) {
                    $ok = true;
                    foreach ($tokens as $tk) {
                        if (!str_contains($texto, $tk)) {
                            $ok = false;
                            break;
                        }
                    }
                }
                if (!$ok) {
                    continue;
                }
            }
        }
        $res[] = $r;
    }
    return $res;
}

function obterAtendimentoDetalhado(PDO $pdo, int $atendimentoId): array
{
    $stmt = $pdo->prepare(
        "SELECT a.*,
                c.nome AS cliente_nome,
                c.telefone_whatsapp AS cliente_telefone,
                c.cpf_cnpj AS cliente_cpf_cnpj,
                c.email AS cliente_email
         FROM atendimentos a
         JOIN clientes c ON c.id = a.cliente_id
         WHERE a.id = ?
         LIMIT 1"
    );
    $stmt->execute([$atendimentoId]);
    $at = $stmt->fetch();
    if (!$at) {
        throw new RuntimeException('Atendimento / Orçamento não encontrado.');
    }

    $itensStmt = $pdo->prepare(
        "SELECT ai.*, u.nome AS responsavel_nome
         FROM atendimento_itens ai
         LEFT JOIN usuarios u ON u.id = ai.responsavel_id
         WHERE ai.atendimento_id = ?
         ORDER BY ai.ordem ASC, ai.id ASC"
    );
    $itensStmt->execute([$atendimentoId]);
    $itens = $itensStmt->fetchAll();

    $pgStmt = $pdo->prepare(
        "SELECT p.*,
                fp.nome AS forma_pagamento_nome,
                cf.nome AS conta_financeira_nome,
                DATE_FORMAT(p.data_baixa, '%Y-%m-%d') AS data_baixa_iso
         FROM pagamentos_recebidos p
         JOIN formas_pagamento fp ON fp.id = p.forma_pagamento_id
         JOIN contas_financeiras cf ON cf.id = p.conta_financeira_id
         WHERE p.atendimento_id = ?
         ORDER BY p.id DESC"
    );
    $pgStmt->execute([$atendimentoId]);
    $pagamentos = $pgStmt->fetchAll();

    $histStmt = $pdo->prepare(
        "SELECT h.*, u.nome AS usuario_nome
         FROM atendimento_historico h
         LEFT JOIN usuarios u ON u.id = h.usuario_id
         WHERE h.atendimento_id = ?
         ORDER BY h.id DESC"
    );
    $histStmt->execute([$atendimentoId]);
    $historico = $histStmt->fetchAll();

    $pago = 0;
    foreach ($pagamentos as &$p) {
        $p['id'] = (int)$p['id'];
        $p['numero_recibo'] = (int)$p['numero_recibo'];
        $p['valor_bruto_centavos'] = (int)$p['valor_bruto_centavos'];
        $p['taxa_centavos'] = (int)$p['taxa_centavos'];
        $p['valor_liquido_centavos'] = (int)$p['valor_liquido_centavos'];
        $p['estornado'] = (bool)$p['estornado'];
        if (!$p['estornado']) {
            $pago += $p['valor_bruto_centavos'];
        }
    }

    $total = (int)$at['total_centavos'];
    $at['id'] = (int)$at['id'];
    $at['numero_sequencial'] = (int)$at['numero_sequencial'];
    $at['cliente_id'] = (int)$at['cliente_id'];
    $at['subtotal_centavos'] = (int)$at['subtotal_centavos'];
    $at['desconto_centavos'] = (int)$at['desconto_centavos'];
    $at['total_centavos'] = $total;
    $at['valor_pago_centavos'] = $pago;
    $at['saldo_restante_centavos'] = $at['status'] === 'CANCELADO' ? 0 : max(0, $total - $pago);
    $at['itens'] = $itens;
    $at['pagamentos'] = $pagamentos;
    $at['historico'] = $historico;

    $vVinc = $pdo->prepare('SELECT id, numero_venda, status, total_centavos FROM vendas_produtos WHERE atendimento_id = ? LIMIT 1');
    $vVinc->execute([$atendimentoId]);
    $vRow = $vVinc->fetch();
    $at['venda_vinculada'] = $vRow ? [
        'id' => (int)$vRow['id'],
        'numero_venda' => (int)$vRow['numero_venda'],
        'status' => (string)$vRow['status'],
        'total_centavos' => (int)$vRow['total_centavos'],
    ] : null;

    return $at;
}

function criarOuAtualizarOrcamento(PDO $pdo, array $input, int $usuarioId): array
{
    $itens = is_array($input['itens'] ?? null) ? $input['itens'] : [];
    $pecasProntas = is_array($input['pecas_prontas'] ?? null) ? $input['pecas_prontas'] : [];
    if (count($itens) === 0 && count($pecasProntas) === 0) {
        throw new InvalidArgumentException('Adicione pelo menos 1 peça/serviço ou peça pronta no orçamento.');
    }
    $clienteId = (int)($input['cliente_id'] ?? 0);
    if ($clienteId <= 0) {
        throw new InvalidArgumentException('Selecione uma cliente.');
    }

    $subtotal = 0;
    $itensNorm = [];
    foreach ($itens as $idx => $it) {
        $qtd = max(1, (int)($it['quantidade'] ?? 1));
        $unit = max(0, (int)($it['valor_unitario_centavos'] ?? 0));
        $totalItem = $qtd * $unit;
        $subtotal += $totalItem;
        $itensNorm[] = [
            'ordem' => $idx + 1,
            'tipo_peca' => trim((string)($it['tipo_peca'] ?? 'Peça')) ?: 'Peça',
            'tipo_servico' => trim((string)($it['tipo_servico'] ?? '')) ?: null,
            'descricao' => trim((string)($it['descricao'] ?? '')),
            'quantidade' => $qtd,
            'valor_unitario_centavos' => $unit,
            'valor_total_centavos' => $totalItem,
            'status_item' => trim((string)($it['status_item'] ?? 'PENDENTE')) ?: 'PENDENTE',
            'responsavel_id' => !empty($it['responsavel_id']) ? (int)$it['responsavel_id'] : null,
            'foto_referencia_url' => $it['foto_referencia_url'] ?? null,
        ];
    }

    // Processar peças prontas (se houver) somando ao subtotal do orçamento
    $pecasProntasProc = [];
    $subtotalPecasProntas = 0;
    foreach ($pecasProntas as $pp) {
        $qtd = max(1, (int)($pp['quantidade'] ?? 1));
        $prodId = !empty($pp['produto_id']) ? (int)$pp['produto_id'] : null;
        if ($prodId !== null) {
            $pStmt = $pdo->prepare('SELECT * FROM produtos WHERE id = ? LIMIT 1');
            $pStmt->execute([$prodId]);
            $prod = $pStmt->fetch();
            if (!$prod || $prod['status'] === 'INATIVA') {
                throw new InvalidArgumentException('Peça pronta selecionada não está disponível.');
            }
            if ((int)$prod['quantidade_atual'] < $qtd) {
                throw new InvalidArgumentException("Estoque insuficiente para {$prod['codigo']} — {$prod['descricao']}.");
            }
            $unit = isset($pp['preco_unitario_centavos']) ? max(0, (int)$pp['preco_unitario_centavos']) : (int)$prod['preco_venda_centavos'];
            $codigoSnap = (string)$prod['codigo'];
            $tipoNome = (string)$prod['tipo_peca_nome'];
            $desc = (string)$prod['descricao'];
            $tam = (string)$prod['tamanho'];
            $origem = 'ESTOQUE';
        } else {
            $codigoSnap = trim((string)($pp['codigo'] ?? ''));
            $tipoNome = trim((string)($pp['tipo_peca_nome'] ?? 'Peça'));
            $desc = trim((string)($pp['descricao'] ?? ''));
            $tam = trim((string)($pp['tamanho'] ?? 'Único')) ?: 'Único';
            $unit = max(0, (int)($pp['preco_unitario_centavos'] ?? 0));
            $origem = 'AVULSO';
            if ($codigoSnap === '' || $desc === '') {
                throw new InvalidArgumentException('Peça pronta avulsa exige código e descrição.');
            }
        }
        $subPp = $qtd * $unit;
        $subtotal += $subPp;
        $subtotalPecasProntas += $subPp;
        $pecasProntasProc[] = [
            'produto_id' => $prodId,
            'origem_item' => $origem,
            'codigo_snapshot' => $codigoSnap,
            'tipo_peca_nome' => $tipoNome,
            'descricao' => $desc,
            'tamanho' => $tam,
            'quantidade' => $qtd,
            'preco_unitario_centavos' => $unit,
            'subtotal_centavos' => $subPp,
        ];
        $itensNorm[] = [
            'ordem' => count($itensNorm) + 1,
            'tipo_peca' => $tipoNome,
            'tipo_servico' => 'Peça pronta',
            'descricao' => "[{$codigoSnap}] {$desc}" . ($tam !== '' ? " (Tam: {$tam})" : ''),
            'quantidade' => $qtd,
            'valor_unitario_centavos' => $unit,
            'valor_total_centavos' => $subPp,
            'responsavel_id' => null,
            'foto_referencia_url' => null,
        ];
    }

    $descTipo = strtoupper((string)($input['desconto_tipo'] ?? 'NENHUM'));
    $descInformado = max(0, (int)($input['desconto_valor_informado'] ?? 0));
    $descCentavos = 0;
    if ($descTipo === 'VALOR') {
        $descCentavos = min($subtotal, $descInformado);
    } elseif ($descTipo === 'PERCENTUAL') {
        $pctBps = min(10000, $descInformado);
        $descCentavos = (int)round(($subtotal * $pctBps) / 10000.0);
    } else {
        $descTipo = 'NENHUM';
    }
    $total = max(0, $subtotal - $descCentavos);
    $tipo = trim((string)($input['tipo'] ?? 'CONSERTO_AJUSTE')) ?: 'CONSERTO_AJUSTE';

    $atendimentoId = withTransaction($pdo, function (PDO $tx) use ($input, $clienteId, $tipo, $subtotal, $descTipo, $descInformado, $descCentavos, $total, $itensNorm, $pecasProntasProc, $subtotalPecasProntas, $usuarioId): int {
        if (!empty($input['id'])) {
            $id = (int)$input['id'];
            $tx->prepare(
                'UPDATE atendimentos SET cliente_id = ?, tipo = ?, data_validade_orcamento = ?,
                 data_prova = ?, data_entrega_prometida = ?, subtotal_centavos = ?,
                 desconto_tipo = ?, desconto_valor_informado = ?, desconto_centavos = ?,
                 total_centavos = ?, valor_sinal_sugerido_centavos = ?,
                 condicoes_pagamento_texto = ?, observacoes_cliente = ?, observacoes_internas = ?
                 WHERE id = ?'
            )->execute([
                $clienteId, $tipo,
                ($input['data_validade_orcamento'] ?? null) ?: null,
                ($input['data_prova'] ?? null) ?: null,
                ($input['data_entrega_prometida'] ?? null) ?: null,
                $subtotal, $descTipo, $descInformado, $descCentavos, $total,
                max(0, (int)($input['valor_sinal_sugerido_centavos'] ?? 0)),
                $input['condicoes_pagamento_texto'] ?? null,
                $input['observacoes_cliente'] ?? null,
                $input['observacoes_internas'] ?? null,
                $id,
            ]);

            $tx->prepare('DELETE FROM atendimento_itens WHERE atendimento_id = ?')->execute([$id]);
            $insItem = $tx->prepare(
                'INSERT INTO atendimento_itens
                 (atendimento_id, ordem, tipo_peca, tipo_servico, descricao, quantidade, valor_unitario_centavos, valor_total_centavos, status_item, responsavel_id, foto_referencia_url)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($itensNorm as $it) {
                $insItem->execute([
                    $id, $it['ordem'], $it['tipo_peca'], $it['tipo_servico'], $it['descricao'],
                    $it['quantidade'], $it['valor_unitario_centavos'], $it['valor_total_centavos'],
                    $it['status_item'] ?? 'PENDENTE', $it['responsavel_id'], $it['foto_referencia_url'],
                ]);
            }

            // Sincronizar lançamento (valor total e status) se já existir
            $lStmt = $tx->prepare("SELECT id, valor_ja_pago_centavos, data_vencimento FROM lancamentos WHERE atendimento_id = ? AND tipo = 'RECEITA' AND status != 'CANCELADO'");
            $lStmt->execute([$id]);
            foreach ($lStmt->fetchAll() as $lRow) {
                $stLanc = calcularStatusLancamento($total, (int)$lRow['valor_ja_pago_centavos'], $lRow['data_vencimento']);
                $tx->prepare('UPDATE lancamentos SET valor_total_centavos = ?, status = ? WHERE id = ?')
                    ->execute([$total, $stLanc, (int)$lRow['id']]);
            }

            $tx->prepare(
                "INSERT INTO atendimento_historico (atendimento_id, usuario_id, tipo_evento, valor_novo_centavos, descricao_evento)
                 VALUES (?, ?, 'ALTERACAO_VALOR', ?, 'Orçamento atualizado')"
            )->execute([$id, $usuarioId, $total]);

            return $id;
        }

        $maxSeq = (int)$tx->query('SELECT COALESCE(MAX(numero_sequencial), 0) FROM atendimentos')->fetchColumn();
        $numSeq = $maxSeq + 1;
        $token = gerarTokenAleatorio(16);

        $tx->prepare(
            "INSERT INTO atendimentos (
                numero_sequencial, cliente_id, tipo, status, data_validade_orcamento,
                data_prova, data_entrega_prometida, subtotal_centavos, desconto_tipo,
                desconto_valor_informado, desconto_centavos, total_centavos,
                valor_sinal_sugerido_centavos, condicoes_pagamento_texto,
                observacoes_cliente, observacoes_internas, token_compartilhamento, criado_por_id
             ) VALUES (?, ?, ?, 'ORCAMENTO', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )->execute([
            $numSeq, $clienteId, $tipo,
            ($input['data_validade_orcamento'] ?? null) ?: null,
            ($input['data_prova'] ?? null) ?: null,
            ($input['data_entrega_prometida'] ?? null) ?: null,
            $subtotal, $descTipo, $descInformado, $descCentavos, $total,
            max(0, (int)($input['valor_sinal_sugerido_centavos'] ?? 0)),
            $input['condicoes_pagamento_texto'] ?? null,
            $input['observacoes_cliente'] ?? null,
            $input['observacoes_internas'] ?? null,
            $token, $usuarioId,
        ]);
        $id = (int)$tx->lastInsertId();

        $insItem = $tx->prepare(
            'INSERT INTO atendimento_itens
             (atendimento_id, ordem, tipo_peca, tipo_servico, descricao, quantidade, valor_unitario_centavos, valor_total_centavos, responsavel_id, foto_referencia_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        foreach ($itensNorm as $it) {
            $insItem->execute([
                $id, $it['ordem'], $it['tipo_peca'], $it['tipo_servico'], $it['descricao'],
                $it['quantidade'], $it['valor_unitario_centavos'], $it['valor_total_centavos'],
                $it['responsavel_id'], $it['foto_referencia_url'],
            ]);
        }

        $tx->prepare(
            "INSERT INTO atendimento_historico (atendimento_id, usuario_id, tipo_evento, status_novo, valor_novo_centavos, descricao_evento)
             VALUES (?, ?, 'CRIACAO', 'ORCAMENTO', ?, 'Orçamento criado')"
        )->execute([$id, $usuarioId, $total]);

        // Registrar venda separada em vendas_produtos apenas para fins de registro/estoque (sem duplicar conta a receber)
        if (count($pecasProntasProc) > 0) {
            $numVenda = (int)$tx->query('SELECT COALESCE(MAX(numero_venda), 0) FROM vendas_produtos')->fetchColumn() + 1;
            $dataVenc = ($input['data_entrega_prometida'] ?? null) ?: date('Y-m-d');
            $obsVenda = "Registrada via Orçamento #{$numSeq} (cobrança integrada ao orçamento)";

            $tx->prepare(
                "INSERT INTO vendas_produtos (
                    numero_venda, atendimento_id, cliente_id, subtotal_centavos, desconto_centavos,
                    total_centavos, valor_pago_centavos, data_vencimento, status, observacoes, vendedor_id
                 ) VALUES (?, ?, ?, ?, 0, ?, 0, ?, 'NO_ORCAMENTO', ?, ?)"
            )->execute([$numVenda, $id, $clienteId, $subtotalPecasProntas, $subtotalPecasProntas, $dataVenc, $obsVenda, $usuarioId]);
            $vid = (int)$tx->lastInsertId();

            foreach ($pecasProntasProc as $idxPp => $pp) {
                $tx->prepare(
                    'INSERT INTO venda_itens (venda_id, produto_id, origem_item, codigo_snapshot, tipo_peca_nome, descricao, tamanho, quantidade, preco_unitario_centavos, subtotal_centavos, ordem)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                )->execute([
                    $vid, $pp['produto_id'], $pp['origem_item'], $pp['codigo_snapshot'],
                    $pp['tipo_peca_nome'], $pp['descricao'], $pp['tamanho'],
                    $pp['quantidade'], $pp['preco_unitario_centavos'], $pp['subtotal_centavos'], $idxPp + 1,
                ]);

                if (!empty($pp['produto_id'])) {
                    $pid = (int)$pp['produto_id'];
                    $saldoAnt = (int)$tx->query("SELECT quantidade_atual FROM produtos WHERE id = {$pid}")->fetchColumn();
                    $saldoPost = $saldoAnt - $pp['quantidade'];
                    if ($saldoPost < 0) {
                        throw new InvalidArgumentException("Saldo de estoque insuficiente para {$pp['codigo_snapshot']}.");
                    }
                    $tx->prepare("UPDATE reservas_produto SET status = 'CONCLUIDA', encerrado_em = NOW() WHERE produto_id = ? AND status = 'ATIVA'")->execute([$pid]);
                    $stProd = $saldoPost === 0 ? 'VENDIDA' : 'DISPONIVEL';
                    $tx->prepare('UPDATE produtos SET quantidade_atual = ?, status = ? WHERE id = ?')->execute([$saldoPost, $stProd, $pid]);
                    $tx->prepare(
                        "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, venda_id, criado_por_id)
                         VALUES (?, 'VENDA', ?, ?, ?, ?, ?, ?)"
                    )->execute([$pid, -$pp['quantidade'], $saldoAnt, $saldoPost, "Venda #{$numVenda} (Orçamento #{$numSeq})", $vid, $usuarioId]);
                }
            }
            registrarAuditoria($tx, $usuarioId, 'vendas_produtos', $vid, 'VENDA_INTEGRADA_ORCAMENTO', null, ['numero_venda' => $numVenda, 'atendimento_id' => $id]);
        }

        return $id;
    });

    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function aprovarOrcamento(PDO $pdo, int $atendimentoId, array $input, int $usuarioId): array
{
    withTransaction($pdo, function (PDO $tx) use ($atendimentoId, $input, $usuarioId): void {
        $stmt = $tx->prepare(
            'SELECT a.*, c.nome AS cliente_nome FROM atendimentos a JOIN clientes c ON c.id = a.cliente_id WHERE a.id = ?'
        );
        $stmt->execute([$atendimentoId]);
        $at = $stmt->fetch();
        if (!$at) {
            throw new RuntimeException('Orçamento não encontrado.');
        }

        $tx->prepare(
            "UPDATE atendimentos SET status = 'APROVADO', aprovado_em = COALESCE(aprovado_em, NOW()) WHERE id = ?"
        )->execute([$atendimentoId]);

        $lancExist = $tx->prepare("SELECT id FROM lancamentos WHERE atendimento_id = ? AND tipo = 'RECEITA' LIMIT 1");
        $lancExist->execute([$atendimentoId]);
        if (!$lancExist->fetch()) {
            $codCat = categoriaReceitaPorTipoAtendimento((string)$at['tipo']);
            $catStmt = $tx->prepare('SELECT id FROM categorias_financeiras WHERE codigo_interno = ? LIMIT 1');
            $catStmt->execute([$codCat]);
            $catId = (int)($catStmt->fetchColumn() ?: 1);
            $venc = $at['data_entrega_prometida'] ?: date('Y-m-d');
            $statusLanc = calcularStatusLancamento((int)$at['total_centavos'], 0, $venc);
            $tx->prepare(
                "INSERT INTO lancamentos
                 (tipo, natureza, origem, atendimento_id, categoria_id, descricao, valor_total_centavos, valor_ja_pago_centavos, data_competencia, data_vencimento, status, criado_por_id)
                 VALUES ('RECEITA', 'VARIAVEL', 'ATENDIMENTO', ?, ?, ?, ?, 0, CURRENT_DATE, ?, ?, ?)"
            )->execute([
                $atendimentoId,
                $catId,
                'OS #' . $at['numero_sequencial'] . ' — ' . $at['cliente_nome'],
                (int)$at['total_centavos'],
                $venc,
                $statusLanc,
                $usuarioId,
            ]);
        }

        $tx->prepare(
            "INSERT INTO atendimento_historico (atendimento_id, usuario_id, tipo_evento, status_anterior, status_novo, descricao_evento)
             VALUES (?, ?, 'MUDANCA_STATUS', ?, 'APROVADO', 'Orçamento aprovado em OS')"
        )->execute([$atendimentoId, $usuarioId, $at['status']]);
    });

    if (!empty($input['pagamentos']) && is_array($input['pagamentos'])) {
        registrarRecebimento($pdo, $atendimentoId, ['pagamentos' => $input['pagamentos'], 'chave_idempotencia' => $input['chave_idempotencia'] ?? null], $usuarioId);
    }

    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function alterarStatusAtendimento(PDO $pdo, int $atendimentoId, string $novoStatus, ?string $motivo, int $usuarioId): array
{
    $novoStatus = strtoupper(trim($novoStatus));
    withTransaction($pdo, function (PDO $tx) use ($atendimentoId, $novoStatus, $motivo, $usuarioId): void {
        $stmt = $tx->prepare('SELECT status FROM atendimentos WHERE id = ?');
        $stmt->execute([$atendimentoId]);
        $atual = $stmt->fetchColumn();
        if (!$atual) {
            throw new RuntimeException('Atendimento não encontrado.');
        }

        if ($novoStatus === 'CANCELADO') {
            $tx->prepare(
                "UPDATE atendimentos SET status = 'CANCELADO', cancelado_em = NOW(), motivo_cancelamento = ? WHERE id = ?"
            )->execute([$motivo ?: 'Cancelado', $atendimentoId]);
            $tx->prepare(
                "UPDATE lancamentos SET status = 'CANCELADO', cancelado_em = NOW(), motivo_cancelamento = ? WHERE atendimento_id = ? AND status != 'CANCELADO'"
            )->execute([$motivo ?: 'OS cancelada', $atendimentoId]);

            // Se houver venda de peça pronta vinculada a este orçamento, cancelar e devolver ao estoque
            $vVincStmt = $tx->prepare("SELECT id, numero_venda FROM vendas_produtos WHERE atendimento_id = ? AND status != 'CANCELADA'");
            $vVincStmt->execute([$atendimentoId]);
            foreach ($vVincStmt->fetchAll() as $vv) {
                $vid = (int)$vv['id'];
                $tx->prepare(
                    "UPDATE vendas_produtos SET status = 'CANCELADA', cancelado_em = NOW(), motivo_cancelamento = ?, cancelado_por_id = ? WHERE id = ?"
                )->execute([$motivo ?: 'Orçamento cancelado', $usuarioId, $vid]);
                $itStmt = $tx->prepare('SELECT produto_id, quantidade FROM venda_itens WHERE venda_id = ? AND produto_id IS NOT NULL');
                $itStmt->execute([$vid]);
                foreach ($itStmt->fetchAll() as $vi) {
                    $pid = (int)$vi['produto_id'];
                    $q = (int)$vi['quantidade'];
                    $saldoAnt = (int)$tx->query("SELECT quantidade_atual FROM produtos WHERE id = {$pid}")->fetchColumn();
                    $saldoPost = $saldoAnt + $q;
                    $tx->prepare("UPDATE produtos SET quantidade_atual = ?, status = 'DISPONIVEL' WHERE id = ?")->execute([$saldoPost, $pid]);
                    $tx->prepare(
                        "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, venda_id, criado_por_id)
                         VALUES (?, 'CANCELAMENTO_VENDA', ?, ?, ?, ?, ?, ?)"
                    )->execute([$pid, $q, $saldoAnt, $saldoPost, "Cancelamento do Orçamento #{$atendimentoId}", $vid, $usuarioId]);
                }
            }
        } else {
            $tx->prepare(
                'UPDATE atendimentos SET status = ?, data_entrega_real = CASE WHEN ? = \'ENTREGUE\' THEN NOW() ELSE data_entrega_real END WHERE id = ?'
            )->execute([$novoStatus, $novoStatus, $atendimentoId]);

            if ($novoStatus === 'ENTREGUE') {
                $tx->prepare(
                    "UPDATE lancamentos SET status = 'ATRASADO'
                     WHERE atendimento_id = ? AND tipo = 'RECEITA' AND status != 'CANCELADO' AND valor_ja_pago_centavos < valor_total_centavos"
                )->execute([$atendimentoId]);
            }
        }

        $tx->prepare(
            "INSERT INTO atendimento_historico (atendimento_id, usuario_id, tipo_evento, status_anterior, status_novo, descricao_evento)
             VALUES (?, ?, 'MUDANCA_STATUS', ?, ?, ?)"
        )->execute([$atendimentoId, $usuarioId, $atual, $novoStatus, "Status alterado para {$novoStatus}"]);
    });
    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function alterarStatusItemAtendimento(PDO $pdo, int $atendimentoId, int $itemId, string $novoStatus, int $usuarioId): array
{
    $pdo->prepare('UPDATE atendimento_itens SET status_item = ? WHERE id = ? AND atendimento_id = ?')
        ->execute([strtoupper(trim($novoStatus)), $itemId, $atendimentoId]);
    registrarAuditoria($pdo, $usuarioId, 'atendimento_itens', $itemId, 'STATUS_ITEM', null, ['status_item' => $novoStatus]);
    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function atribuirResponsavelItem(PDO $pdo, int $atendimentoId, int $itemId, ?int $responsavelId, int $usuarioId): array
{
    $pdo->prepare('UPDATE atendimento_itens SET responsavel_id = ? WHERE id = ? AND atendimento_id = ?')
        ->execute([$responsavelId, $itemId, $atendimentoId]);
    registrarAuditoria($pdo, $usuarioId, 'atendimento_itens', $itemId, 'ATRIBUIR_RESPONSAVEL', null, ['responsavel_id' => $responsavelId]);
    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function registrarRecebimento(PDO $pdo, int $atendimentoId, array $input, int $usuarioId): array
{
    $linhas = $input['pagamentos'] ?? ($input['linhas'] ?? []);
    if ((!is_array($linhas) || count($linhas) === 0) && !empty($input['valor_centavos'])) {
        $linhas = [[
            'valor_centavos' => (int)$input['valor_centavos'],
            'forma_pagamento_id' => (int)($input['forma_pagamento_id'] ?? 1),
            'conta_financeira_id' => (int)($input['conta_financeira_id'] ?? 1),
            'data_baixa' => $input['data_baixa'] ?? ($input['data_recebimento'] ?? date('Y-m-d')),
            'observacoes' => $input['observacoes'] ?? null,
            'comprovante_url' => $input['comprovante_url'] ?? null,
            'comprovante_nome' => $input['comprovante_nome'] ?? null,
            'tipo_pagamento' => $input['tipo_pagamento'] ?? 'PARCIAL',
        ]];
    }
    if (!is_array($linhas) || count($linhas) === 0) {
        throw new InvalidArgumentException('Informe pelo menos uma linha de pagamento.');
    }

    $chaveBase = !empty($input['chave_idempotencia']) ? trim((string)$input['chave_idempotencia']) : null;
    if ($chaveBase !== null) {
        $dup = $pdo->prepare('SELECT id FROM pagamentos_recebidos WHERE chave_idempotencia = ? LIMIT 1');
        $dup->execute([$chaveBase . '_0']);
        if ($dup->fetch()) {
            return obterAtendimentoDetalhado($pdo, $atendimentoId);
        }
    }

    withTransaction($pdo, function (PDO $tx) use ($atendimentoId, $linhas, $chaveBase, $input, $usuarioId): void {
        $atStmt = $tx->prepare(
            'SELECT a.*, c.nome AS cliente_nome FROM atendimentos a JOIN clientes c ON c.id = a.cliente_id WHERE a.id = ?'
        );
        $atStmt->execute([$atendimentoId]);
        $at = $atStmt->fetch();
        if (!$at) {
            throw new RuntimeException('Atendimento não encontrado.');
        }

        if ($at['status'] === 'ORCAMENTO') {
            $tx->prepare("UPDATE atendimentos SET status = 'APROVADO', aprovado_em = NOW() WHERE id = ?")->execute([$atendimentoId]);
        }

        $lancStmt = $tx->prepare("SELECT * FROM lancamentos WHERE atendimento_id = ? AND tipo = 'RECEITA' AND status != 'CANCELADO' LIMIT 1");
        $lancStmt->execute([$atendimentoId]);
        $lanc = $lancStmt->fetch();
        if (!$lanc) {
            $codCat = categoriaReceitaPorTipoAtendimento((string)$at['tipo']);
            $catId = (int)($tx->query("SELECT id FROM categorias_financeiras WHERE codigo_interno = '{$codCat}' LIMIT 1")->fetchColumn() ?: 1);
            $venc = $at['data_entrega_prometida'] ?: date('Y-m-d');
            $tx->prepare(
                "INSERT INTO lancamentos (tipo, natureza, origem, atendimento_id, categoria_id, descricao, valor_total_centavos, valor_ja_pago_centavos, data_competencia, data_vencimento, status, criado_por_id)
                 VALUES ('RECEITA', 'VARIAVEL', 'ATENDIMENTO', ?, ?, ?, ?, 0, CURRENT_DATE, ?, 'PENDENTE', ?)"
            )->execute([$atendimentoId, $catId, 'OS #' . $at['numero_sequencial'] . ' — ' . $at['cliente_nome'], (int)$at['total_centavos'], $venc, $usuarioId]);
            $lancStmt->execute([$atendimentoId]);
            $lanc = $lancStmt->fetch();
        }

        $catTaxaId = (int)($tx->query("SELECT id FROM categorias_financeiras WHERE codigo_interno = 'DESP_TAXA_CARTAO' LIMIT 1")->fetchColumn() ?: 1);
        $grupoMisto = count($linhas) > 1 ? gerarTokenAleatorio(8) : null;

        foreach ($linhas as $idx => $pg) {
            $valor = (int)($pg['valor_bruto_centavos'] ?? $pg['valor_centavos'] ?? 0);
            if ($valor <= 0) {
                continue;
            }
            $formaId = (int)$pg['forma_pagamento_id'];
            $formaStmt = $tx->prepare('SELECT * FROM formas_pagamento WHERE id = ?');
            $formaStmt->execute([$formaId]);
            $forma = $formaStmt->fetch();
            if (!$forma) {
                throw new InvalidArgumentException('Forma de pagamento inválida.');
            }

            $contaId = (int)($pg['conta_financeira_id'] ?? $forma['conta_destino_padrao_id'] ?? 1);
            if (isset($pg['taxa_centavos']) && $pg['taxa_centavos'] !== '' && $pg['taxa_centavos'] !== null) {
                $taxaManual = max(0, min($valor, (int)$pg['taxa_centavos']));
                $calc = [
                    'valor_bruto_centavos' => $valor,
                    'taxa_centavos' => $taxaManual,
                    'valor_liquido_centavos' => $valor - $taxaManual,
                ];
            } elseif (isset($pg['taxa_percentual_override']) && (float)$pg['taxa_percentual_override'] > 0) {
                $calc = calcularTaxaPagamento($valor, (float)$pg['taxa_percentual_override']);
            } else {
                $calc = [
                    'valor_bruto_centavos' => $valor,
                    'taxa_centavos' => 0,
                    'valor_liquido_centavos' => $valor,
                ];
            }
            $dataBaixa = substr((string)($pg['data_baixa'] ?? $input['data_baixa'] ?? date('Y-m-d')), 0, 10);
            $maxRec = (int)$tx->query('SELECT COALESCE(MAX(numero_recibo), 0) FROM pagamentos_recebidos')->fetchColumn();
            $numRecibo = $maxRec + 1;
            $chaveItem = $chaveBase !== null ? "{$chaveBase}_{$idx}" : null;

            $tx->prepare(
                'INSERT INTO pagamentos_recebidos (
                    numero_recibo, atendimento_id, tipo_parcela, grupo_pagamento_misto_id,
                    forma_pagamento_id, conta_financeira_id, parcelas_cartao,
                    valor_bruto_centavos, taxa_centavos, valor_liquido_centavos,
                    data_baixa, data_prevista_credito, observacoes, comprovante_url, comprovante_nome,
                    chave_idempotencia, recebido_por_id
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $numRecibo,
                $atendimentoId,
                $pg['tipo_parcela'] ?? 'PARCIAL',
                $grupoMisto,
                $formaId,
                $contaId,
                max(1, (int)($pg['parcelas_cartao'] ?? 1)),
                $calc['valor_bruto_centavos'],
                $calc['taxa_centavos'],
                $calc['valor_liquido_centavos'],
                $dataBaixa,
                $dataBaixa,
                $pg['observacoes'] ?? null,
                $pg['comprovante_url'] ?? $input['comprovante_url'] ?? null,
                $pg['comprovante_nome'] ?? $input['comprovante_nome'] ?? null,
                $chaveItem,
                $usuarioId,
            ]);
            $pgId = (int)$tx->lastInsertId();

            $tx->prepare(
                'INSERT INTO lancamento_baixas (
                    lancamento_id, pagamento_recebido_id, conta_financeira_id, forma_pagamento_id,
                    valor_bruto_centavos, taxa_centavos, valor_liquido_centavos, data_baixa,
                    comprovante_url, comprovante_nome, criado_por_id
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                (int)$lanc['id'], $pgId, $contaId, $formaId,
                $calc['valor_bruto_centavos'], $calc['taxa_centavos'], $calc['valor_liquido_centavos'],
                $dataBaixa . ' 12:00:00',
                $pg['comprovante_url'] ?? $input['comprovante_url'] ?? null,
                $pg['comprovante_nome'] ?? $input['comprovante_nome'] ?? null,
                $usuarioId,
            ]);
            $baixaId = (int)$tx->lastInsertId();

            $tx->prepare(
                "INSERT INTO caixa_movimentos (
                    conta_financeira_id, tipo, origem, valor_centavos, descricao,
                    pagamento_recebido_id, lancamento_baixa_id, data_baixa, criado_por_id
                 ) VALUES (?, 'ENTRADA', 'RECEBIMENTO_OS', ?, ?, ?, ?, ?, ?)"
            )->execute([
                $contaId,
                $calc['valor_liquido_centavos'],
                "Recibo #{$numRecibo} — OS #{$at['numero_sequencial']} [{$forma['nome']}]",
                $pgId,
                $baixaId,
                $dataBaixa,
                $usuarioId,
            ]);

            if ($calc['taxa_centavos'] > 0) {
                $tx->prepare(
                    "INSERT INTO lancamentos (
                        tipo, natureza, origem, atendimento_id, categoria_id, descricao,
                        valor_total_centavos, valor_ja_pago_centavos, data_competencia, data_vencimento, data_baixa, status, criado_por_id
                     ) VALUES ('DESPESA', 'VARIAVEL', 'TAXA_CARTAO', ?, ?, ?, ?, ?, ?, ?, ?, 'PAGO', ?)"
                )->execute([
                    $atendimentoId, $catTaxaId,
                    "Taxa {$forma['nome']} — Recibo #{$numRecibo}",
                    $calc['taxa_centavos'], $calc['taxa_centavos'],
                    $dataBaixa, $dataBaixa, $dataBaixa, $usuarioId,
                ]);
            }
        }

        // Recalcular pago do lançamento
        $somaPago = (int)$tx->query(
            "SELECT COALESCE(SUM(valor_bruto_centavos), 0) FROM pagamentos_recebidos WHERE atendimento_id = {$atendimentoId} AND estornado = 0"
        )->fetchColumn();
        $novoStatus = calcularStatusLancamento((int)$lanc['valor_total_centavos'], $somaPago, $lanc['data_vencimento']);
        $tx->prepare('UPDATE lancamentos SET valor_ja_pago_centavos = ?, status = ?, data_baixa = CURRENT_DATE WHERE id = ?')
            ->execute([$somaPago, $novoStatus, (int)$lanc['id']]);

        // Sincronizar venda de peça pronta vinculada ao orçamento (se houver)
        sincronizarVendaVinculadaAoAtendimento($tx, $atendimentoId, (int)$at['total_centavos'], $somaPago);
    });

    return obterAtendimentoDetalhado($pdo, $atendimentoId);
}

function sincronizarVendaVinculadaAoAtendimento(PDO $tx, int $atendimentoId, int $atendimentoTotalCentavos, int $atendimentoPagoCentavos): void
{
    $vStmt = $tx->prepare("SELECT id, total_centavos FROM vendas_produtos WHERE atendimento_id = ? AND status != 'CANCELADA'");
    $vStmt->execute([$atendimentoId]);
    foreach ($vStmt->fetchAll() as $v) {
        $vid = (int)$v['id'];
        $vTotal = (int)$v['total_centavos'];
        if ($atendimentoTotalCentavos > 0 && $atendimentoPagoCentavos >= $atendimentoTotalCentavos) {
            $tx->prepare("UPDATE vendas_produtos SET valor_pago_centavos = ?, status = 'QUITADA' WHERE id = ?")
                ->execute([$vTotal, $vid]);
        } else {
            $pagoProp = min($vTotal, max(0, $atendimentoPagoCentavos));
            $tx->prepare("UPDATE vendas_produtos SET valor_pago_centavos = ?, status = 'NO_ORCAMENTO' WHERE id = ?")
                ->execute([$pagoProp, $vid]);
        }
    }
}

function alterarDataBaixaRecebimento(PDO $pdo, int $pagamentoId, string $novaData, int $usuarioId): array
{
    $data = substr(trim($novaData), 0, 10);
    $pdo->prepare('UPDATE pagamentos_recebidos SET data_baixa = ? WHERE id = ?')->execute([$data, $pagamentoId]);
    $pdo->prepare('UPDATE lancamento_baixas SET data_baixa = ? WHERE pagamento_recebido_id = ?')->execute([$data . ' 12:00:00', $pagamentoId]);
    $pdo->prepare('UPDATE caixa_movimentos SET data_baixa = ? WHERE pagamento_recebido_id = ?')->execute([$data, $pagamentoId]);
    registrarAuditoria($pdo, $usuarioId, 'pagamentos_recebidos', $pagamentoId, 'ALTERAR_DATA_BAIXA', null, ['data_baixa' => $data]);
    return ['ok' => true, 'data_baixa' => $data];
}

function anexarComprovanteRecebimento(PDO $pdo, int $pagamentoId, ?string $url, ?string $nome, int $usuarioId): array
{
    $pdo->prepare('UPDATE pagamentos_recebidos SET comprovante_url = ?, comprovante_nome = ? WHERE id = ?')
        ->execute([$url, $nome, $pagamentoId]);
    $pdo->prepare('UPDATE lancamento_baixas SET comprovante_url = ?, comprovante_nome = ? WHERE pagamento_recebido_id = ?')
        ->execute([$url, $nome, $pagamentoId]);
    registrarAuditoria($pdo, $usuarioId, 'pagamentos_recebidos', $pagamentoId, 'ANEXAR_COMPROVANTE');
    return ['ok' => true];
}

function estornarRecebimento(PDO $pdo, int $pagamentoId, string $motivo, int $usuarioId): array
{
    return withTransaction($pdo, function (PDO $tx) use ($pagamentoId, $motivo, $usuarioId): array {
        $stmt = $tx->prepare('SELECT * FROM pagamentos_recebidos WHERE id = ?');
        $stmt->execute([$pagamentoId]);
        $pg = $stmt->fetch();
        if (!$pg) {
            throw new RuntimeException('Recebimento não encontrado.');
        }
        if ((bool)$pg['estornado']) {
            throw new InvalidArgumentException('Este recebimento já foi estornado.');
        }

        $tx->prepare('UPDATE pagamentos_recebidos SET estornado = 1, estornado_em = NOW(), motivo_estorno = ? WHERE id = ?')
            ->execute([$motivo ?: 'Estorno', $pagamentoId]);
        $tx->prepare('UPDATE lancamento_baixas SET estornado = 1 WHERE pagamento_recebido_id = ?')
            ->execute([$pagamentoId]);
        $tx->prepare(
            "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, pagamento_recebido_id, data_baixa, criado_por_id)
             VALUES (?, 'ESTORNO', 'RECEBIMENTO_OS', ?, ?, ?, CURRENT_DATE, ?)"
        )->execute([
            (int)$pg['conta_financeira_id'],
            (int)$pg['valor_liquido_centavos'],
            'Estorno Recibo #' . $pg['numero_recibo'] . ($motivo ? " ({$motivo})" : ''),
            $pagamentoId,
            $usuarioId,
        ]);

        if (!empty($pg['atendimento_id'])) {
            $aid = (int)$pg['atendimento_id'];
            $soma = (int)$tx->query("SELECT COALESCE(SUM(valor_bruto_centavos), 0) FROM pagamentos_recebidos WHERE atendimento_id = {$aid} AND estornado = 0")->fetchColumn();
            $lStmt = $tx->prepare("SELECT id, valor_total_centavos, data_vencimento FROM lancamentos WHERE atendimento_id = ? AND tipo = 'RECEITA' LIMIT 1");
            $lStmt->execute([$aid]);
            if ($l = $lStmt->fetch()) {
                $st = calcularStatusLancamento((int)$l['valor_total_centavos'], $soma, $l['data_vencimento']);
                $tx->prepare('UPDATE lancamentos SET valor_ja_pago_centavos = ?, status = ? WHERE id = ?')
                    ->execute([$soma, $st, (int)$l['id']]);
            }
            $atTotal = (int)$tx->query("SELECT total_centavos FROM atendimentos WHERE id = {$aid}")->fetchColumn();
            sincronizarVendaVinculadaAoAtendimento($tx, $aid, $atTotal, $soma);
        } elseif (!empty($pg['venda_produto_id'])) {
            $vid = (int)$pg['venda_produto_id'];
            $soma = (int)$tx->query("SELECT COALESCE(SUM(valor_bruto_centavos), 0) FROM pagamentos_recebidos WHERE venda_produto_id = {$vid} AND estornado = 0")->fetchColumn();
            $vStmt = $tx->prepare('SELECT total_centavos, data_vencimento, status FROM vendas_produtos WHERE id = ?');
            $vStmt->execute([$vid]);
            if ($v = $vStmt->fetch()) {
                if ($v['status'] !== 'CANCELADA') {
                    $stVenda = $soma >= (int)$v['total_centavos'] ? 'QUITADA' : ($soma > 0 ? 'PARCIAL' : 'ABERTA');
                    $tx->prepare('UPDATE vendas_produtos SET valor_pago_centavos = ?, status = ? WHERE id = ?')
                        ->execute([$soma, $stVenda, $vid]);
                }
                $lStmt = $tx->prepare('SELECT id, valor_total_centavos, data_vencimento FROM lancamentos WHERE venda_produto_id = ? LIMIT 1');
                $lStmt->execute([$vid]);
                if ($l = $lStmt->fetch()) {
                    $stL = calcularStatusLancamento((int)$l['valor_total_centavos'], $soma, $l['data_vencimento']);
                    $tx->prepare('UPDATE lancamentos SET valor_ja_pago_centavos = ?, status = ? WHERE id = ?')
                        ->execute([$soma, $stL, (int)$l['id']]);
                }
            }
        }

        registrarAuditoria($tx, $usuarioId, 'pagamentos_recebidos', $pagamentoId, 'ESTORNO_RECEBIMENTO', null, ['motivo' => $motivo]);
        return ['ok' => true];
    });
}

function obterConfigFiscal(PDO $pdo): array
{
    $row = $pdo->query('SELECT * FROM config_fiscal WHERE id = 1')->fetch();
    if (!$row) {
        return ['id' => 1, 'fiscal_habilitado' => false, 'nome_fantasia' => 'Jucy Lima Ateliê'];
    }
    $row['fiscal_habilitado'] = (bool)$row['fiscal_habilitado'];
    return $row;
}

function atualizarConfigFiscal(PDO $pdo, array $input, int $usuarioId): array
{
    $pdo->prepare(
        'UPDATE config_fiscal SET
           fiscal_habilitado = ?, razao_social = ?, nome_fantasia = ?, cnpj = ?,
           inscricao_municipal = ?, inscricao_estadual = ?, regime_tributario = ?,
           endereco_logradouro = ?, endereco_numero = ?, endereco_complemento = ?,
           endereco_bairro = ?, endereco_municipio = ?, endereco_uf = ?, endereco_cep = ?,
           telefone_emitente = ?, instagram_emitente = ?, email_emitente = ?,
           codigo_servico_padrao = ?, descricao_servico_padrao = ?, aliquota_iss_padrao = ?,
           ambiente = ?, provedor_ativo = ?, atualizado_por_id = ?
         WHERE id = 1'
    )->execute([
        !empty($input['fiscal_habilitado']) ? 1 : 0,
        $input['razao_social'] ?? 'Jucy Lima Ateliê',
        $input['nome_fantasia'] ?? 'Jucy Lima Ateliê',
        $input['cnpj'] ?? '',
        $input['inscricao_municipal'] ?? '',
        $input['inscricao_estadual'] ?? '',
        $input['regime_tributario'] ?? 'MEI',
        $input['endereco_logradouro'] ?? '',
        $input['endereco_numero'] ?? '',
        $input['endereco_complemento'] ?? '',
        $input['endereco_bairro'] ?? '',
        $input['endereco_municipio'] ?? '',
        $input['endereco_uf'] ?? '',
        $input['endereco_cep'] ?? '',
        $input['telefone_emitente'] ?? '(86) 99909-2294',
        $input['instagram_emitente'] ?? '@jucylima_atelie',
        $input['email_emitente'] ?? '',
        $input['codigo_servico_padrao'] ?? '14.09',
        $input['descricao_servico_padrao'] ?? '',
        (float)($input['aliquota_iss_padrao'] ?? 0),
        $input['ambiente'] ?? 'HOMOLOGACAO',
        $input['provedor_ativo'] ?? 'FAKE_TESTE',
        $usuarioId,
    ]);
    registrarAuditoria($pdo, $usuarioId, 'config_fiscal', 1, 'ATUALIZAR_FISCAL');
    return obterConfigFiscal($pdo);
}

function excluirOrcamento(PDO $pdo, int $atendimentoId, int $usuarioId): array
{
    $stmt = $pdo->prepare('SELECT * FROM atendimentos WHERE id = ? LIMIT 1');
    $stmt->execute([$atendimentoId]);
    $at = $stmt->fetch();
    if (!$at) {
        throw new RuntimeException('Orçamento/atendimento não encontrado.');
    }

    $pgAtivo = $pdo->prepare('SELECT COUNT(*) FROM pagamentos_recebidos WHERE atendimento_id = ? AND estornado = 0');
    $pgAtivo->execute([$atendimentoId]);
    if ((int)$pgAtivo->fetchColumn() > 0) {
        throw new InvalidArgumentException('Este orçamento possui pagamentos recebidos. Estorne os recebimentos antes de excluir.');
    }

    withTransaction($pdo, function (PDO $tx) use ($atendimentoId, $at, $usuarioId): void {
        $vStmt = $tx->prepare('SELECT id, status FROM vendas_produtos WHERE atendimento_id = ?');
        $vStmt->execute([$atendimentoId]);
        foreach ($vStmt->fetchAll() as $vv) {
            $vid = (int)$vv['id'];
            if ($vv['status'] !== 'CANCELADA') {
                $itStmt = $tx->prepare('SELECT produto_id, quantidade FROM venda_itens WHERE venda_id = ? AND produto_id IS NOT NULL');
                $itStmt->execute([$vid]);
                foreach ($itStmt->fetchAll() as $vi) {
                    $pid = (int)$vi['produto_id'];
                    $q = (int)$vi['quantidade'];
                    $saldoAnt = (int)$tx->query("SELECT quantidade_atual FROM produtos WHERE id = {$pid}")->fetchColumn();
                    $saldoPost = $saldoAnt + $q;
                    $tx->prepare("UPDATE produtos SET quantidade_atual = ?, status = 'DISPONIVEL' WHERE id = ?")->execute([$saldoPost, $pid]);
                }
            }
            $tx->prepare('DELETE FROM estoque_movimentos WHERE venda_id = ?')->execute([$vid]);
            $tx->prepare('DELETE FROM venda_itens WHERE venda_id = ?')->execute([$vid]);
            $tx->prepare('DELETE FROM vendas_produtos WHERE id = ?')->execute([$vid]);
        }

        $tx->prepare('UPDATE caixa_movimentos SET pagamento_recebido_id = NULL WHERE pagamento_recebido_id IN (SELECT id FROM pagamentos_recebidos WHERE atendimento_id = ?)')->execute([$atendimentoId]);
        $tx->prepare('DELETE FROM pagamentos_recebidos WHERE atendimento_id = ?')->execute([$atendimentoId]);

        $tx->prepare('UPDATE caixa_movimentos SET lancamento_baixa_id = NULL WHERE lancamento_baixa_id IN (SELECT id FROM lancamento_baixas WHERE lancamento_id IN (SELECT id FROM lancamentos WHERE atendimento_id = ?))')->execute([$atendimentoId]);
        $tx->prepare('DELETE FROM lancamento_baixas WHERE lancamento_id IN (SELECT id FROM lancamentos WHERE atendimento_id = ?)')->execute([$atendimentoId]);
        $tx->prepare('DELETE FROM lancamentos WHERE atendimento_id = ?')->execute([$atendimentoId]);

        $tx->prepare('DELETE FROM atendimento_historico WHERE atendimento_id = ?')->execute([$atendimentoId]);
        $tx->prepare('DELETE FROM atendimento_itens WHERE atendimento_id = ?')->execute([$atendimentoId]);
        $tx->prepare('DELETE FROM atendimentos WHERE id = ?')->execute([$atendimentoId]);

        registrarAuditoria($tx, $usuarioId, 'atendimentos', $atendimentoId, 'EXCLUIR_ORCAMENTO', $at, null);
    });

    return ['ok' => true, 'id' => $atendimentoId];
}

function obterHistoricoProducao(PDO $pdo, array $filtros = []): array
{
    $rows = $pdo->query(
        "SELECT ai.id AS item_id,
                ai.atendimento_id,
                ai.tipo_peca,
                ai.descricao,
                ai.quantidade,
                ai.valor_total_centavos,
                ai.status_item,
                ai.responsavel_id,
                u.nome AS responsavel_nome,
                a.numero_sequencial,
                a.status AS status_atendimento,
                DATE_FORMAT(COALESCE(DATE(a.data_entrega_real), a.data_entrega_prometida, a.data_pedido, DATE(a.criado_em)), '%Y-%m-%d') AS data_referencia,
                DATE_FORMAT(a.data_entrega_prometida, '%Y-%m-%d') AS data_entrega_prometida_iso,
                DATE_FORMAT(a.data_entrega_real, '%Y-%m-%d') AS data_entrega_real_iso,
                DATE_FORMAT(a.data_pedido, '%Y-%m-%d') AS data_pedido_iso,
                c.nome AS cliente_nome
         FROM atendimento_itens ai
         JOIN atendimentos a ON a.id = ai.atendimento_id
         JOIN clientes c ON c.id = a.cliente_id
         LEFT JOIN usuarios u ON u.id = ai.responsavel_id
         WHERE a.status != 'CANCELADO'
           AND ai.status_item != 'CANCELADO'
           AND a.status != 'ORCAMENTO'
         ORDER BY a.id DESC, ai.id DESC"
    )->fetchAll();

    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);
    $tokens = $buscaNorm !== '' ? array_values(array_filter(explode(' ', $buscaNorm))) : [];
    $respFiltro = !empty($filtros['responsavel_id']) ? (int)$filtros['responsavel_id'] : null;
    $dataInicio = !empty($filtros['data_inicio']) ? substr(trim((string)$filtros['data_inicio']), 0, 10) : null;
    $dataFim = !empty($filtros['data_fim']) ? substr(trim((string)$filtros['data_fim']), 0, 10) : null;

    $itensFiltrados = [];
    $porCostureira = [];

    foreach ($rows as $r) {
        $r['item_id'] = (int)$r['item_id'];
        $r['atendimento_id'] = (int)$r['atendimento_id'];
        $r['numero_sequencial'] = (int)$r['numero_sequencial'];
        $r['quantidade'] = (int)$r['quantidade'];
        $r['valor_total_centavos'] = (int)$r['valor_total_centavos'];
        $r['responsavel_id'] = $r['responsavel_id'] !== null ? (int)$r['responsavel_id'] : null;
        $r['responsavel_nome'] = $r['responsavel_nome'] ?: 'Sem costureira atribuída';

        $dataRef = (string)($r['data_referencia'] ?? '');
        if ($dataInicio !== null && ($dataRef === '' || $dataRef < $dataInicio)) {
            continue;
        }
        if ($dataFim !== null && ($dataRef === '' || $dataRef > $dataFim)) {
            continue;
        }
        if ($respFiltro !== null && $r['responsavel_id'] !== $respFiltro) {
            continue;
        }
        if ($buscaNorm !== '') {
            $txt = normalizarTextoBusca(implode(' ', [
                '#' . $r['numero_sequencial'],
                (string)$r['numero_sequencial'],
                $r['responsavel_nome'],
                $r['cliente_nome'],
                $r['tipo_peca'],
                $r['descricao'],
                formatarDataBR($dataRef),
                formatarCentavosParaBusca($r['valor_total_centavos']),
            ]));
            $ok = str_contains($txt, $buscaNorm);
            if (!$ok) {
                $ok = true;
                foreach ($tokens as $tk) {
                    if (!str_contains($txt, $tk)) {
                        $ok = false;
                        break;
                    }
                }
            }
            if (!$ok) {
                continue;
            }
        }

        $itensFiltrados[] = $r;

        $chaveResp = $r['responsavel_id'] !== null ? (string)$r['responsavel_id'] : 'SEM';
        if (!isset($porCostureira[$chaveResp])) {
            $porCostureira[$chaveResp] = [
                'responsavel_id' => $r['responsavel_id'],
                'responsavel_nome' => $r['responsavel_nome'],
                'total_servicos' => 0,
                'total_pecas' => 0,
                'concluidos' => 0,
                'em_andamento' => 0,
                'valor_total_centavos' => 0,
            ];
        }
        $porCostureira[$chaveResp]['total_servicos']++;
        $porCostureira[$chaveResp]['total_pecas'] += $r['quantidade'];
        $concluido = in_array($r['status_item'], ['PRONTO', 'ENTREGUE'], true)
            || in_array($r['status_atendimento'], ['PRONTO', 'ENTREGUE'], true);
        if ($concluido) {
            $porCostureira[$chaveResp]['concluidos']++;
        } else {
            $porCostureira[$chaveResp]['em_andamento']++;
        }
        $porCostureira[$chaveResp]['valor_total_centavos'] += $r['valor_total_centavos'];
    }

    $resumo = array_values($porCostureira);
    usort($resumo, static fn($a, $b) => $b['total_servicos'] <=> $a['total_servicos']);

    return [
        'resumo_por_costureira' => $resumo,
        'itens' => $itensFiltrados,
    ];
}
