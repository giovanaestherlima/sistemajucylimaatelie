<?php
declare(strict_types=1);

require_once __DIR__ . '/../db/connection.php';
require_once __DIR__ . '/../utils/money.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/AuthCadastrosService.php';

function calcularSaldoConta(PDO $pdo, int $contaId): int
{
    $stmt = $pdo->prepare('SELECT saldo_inicial_centavos FROM contas_financeiras WHERE id = ?');
    $stmt->execute([$contaId]);
    $inicial = (int)($stmt->fetchColumn() ?: 0);

    $movStmt = $pdo->prepare(
        "SELECT COALESCE(SUM(CASE
           WHEN tipo IN ('ENTRADA', 'SUPRIMENTO', 'TRANSFERENCIA_ENTRADA') THEN valor_centavos
           WHEN tipo IN ('SAIDA', 'SANGRIA', 'TRANSFERENCIA_SAIDA', 'ESTORNO') THEN -valor_centavos
           ELSE 0
         END), 0)
         FROM caixa_movimentos
         WHERE conta_financeira_id = ?"
    );
    $movStmt->execute([$contaId]);
    $mov = (int)$movStmt->fetchColumn();
    return $inicial + $mov;
}

function listarCatalogosFinanceiros(PDO $pdo): array
{
    $contas = $pdo->query('SELECT * FROM contas_financeiras WHERE ativo = 1 ORDER BY id ASC')->fetchAll();
    foreach ($contas as &$c) {
        $c['id'] = (int)$c['id'];
        $c['saldo_inicial_centavos'] = (int)$c['saldo_inicial_centavos'];
        $c['saldo_atual_centavos'] = calcularSaldoConta($pdo, $c['id']);
    }
    $formas = $pdo->query('SELECT * FROM formas_pagamento WHERE ativo = 1 ORDER BY id ASC')->fetchAll();
    foreach ($formas as &$f) {
        $f['id'] = (int)$f['id'];
        $f['taxa_percentual'] = (float)$f['taxa_percentual'];
        $f['conta_destino_padrao_id'] = (int)$f['conta_destino_padrao_id'];
    }
    $categorias = $pdo->query('SELECT * FROM categorias_financeiras WHERE ativo = 1 ORDER BY tipo ASC, nome ASC')->fetchAll();

    return [
        'contas_financeiras' => $contas,
        'formas_pagamento' => $formas,
        'categorias' => $categorias,
        'categorias_financeiras' => $categorias,
        'costureiras' => listarCostureiras($pdo),
        'funcionarios' => listarFuncionarios($pdo),
        'credores' => listarCredores($pdo, true),
    ];
}

function obterResumoFinanceiroFase1(PDO $pdo, array|string|null $filtros = []): array
{
    if (is_string($filtros)) {
        $filtros = ['mes' => $filtros];
    } elseif ($filtros === null) {
        $filtros = [];
    }

    $dataInicio = !empty($filtros['data_inicio']) ? substr(trim((string)$filtros['data_inicio']), 0, 10) : null;
    $dataFim = !empty($filtros['data_fim']) ? substr(trim((string)$filtros['data_fim']), 0, 10) : null;
    $contaId = !empty($filtros['conta_id']) && (int)$filtros['conta_id'] > 0 ? (int)$filtros['conta_id'] : null;

    $contas = $pdo->query(
        "SELECT cf.id, cf.nome, cf.tipo, cf.saldo_inicial_centavos,
                COALESCE(SUM(CASE WHEN cm.tipo IN ('ENTRADA', 'SUPRIMENTO', 'TRANSFERENCIA_ENTRADA') THEN cm.valor_centavos ELSE 0 END), 0) AS entradas_centavos,
                COALESCE(SUM(CASE WHEN cm.tipo IN ('SAIDA', 'SANGRIA', 'TRANSFERENCIA_SAIDA') THEN cm.valor_centavos ELSE 0 END), 0) AS saidas_centavos,
                COALESCE(SUM(CASE WHEN cm.tipo = 'ESTORNO' THEN cm.valor_centavos ELSE 0 END), 0) AS estornos_centavos
         FROM contas_financeiras cf
         LEFT JOIN caixa_movimentos cm ON cm.conta_financeira_id = cf.id
         WHERE cf.ativo = 1
         GROUP BY cf.id
         ORDER BY cf.id ASC"
    )->fetchAll();

    $saldoTotal = 0;
    foreach ($contas as &$c) {
        $c['id'] = (int)$c['id'];
        $c['saldo_inicial_centavos'] = (int)$c['saldo_inicial_centavos'];
        $c['entradas_centavos'] = (int)$c['entradas_centavos'];
        $c['saidas_centavos'] = (int)$c['saidas_centavos'];
        $c['estornos_centavos'] = (int)$c['estornos_centavos'];
        $c['saldo_atual_centavos'] = $c['saldo_inicial_centavos'] + $c['entradas_centavos'] - $c['saidas_centavos'] - $c['estornos_centavos'];
        $saldoTotal += $c['saldo_atual_centavos'];
    }
    unset($c);

    // Contas a receber
    $whereRec = ["l.tipo = 'RECEITA'", "l.status != 'CANCELADO'"];
    $paramsRec = [];
    if ($dataInicio !== null) {
        $whereRec[] = 'COALESCE(l.data_baixa, l.data_vencimento) >= ?';
        $paramsRec[] = $dataInicio;
    }
    if ($dataFim !== null) {
        $whereRec[] = 'COALESCE(l.data_baixa, l.data_vencimento) <= ?';
        $paramsRec[] = $dataFim;
    }
    $stmtRec = $pdo->prepare(
        "SELECT l.*, DATE_FORMAT(l.data_vencimento, '%Y-%m-%d') AS data_vencimento_iso,
                DATE_FORMAT(l.data_baixa, '%Y-%m-%d') AS data_baixa_iso,
                a.numero_sequencial AS atendimento_numero, a.status AS atendimento_status,
                c.nome AS cliente_nome, cat.nome AS categoria_nome
         FROM lancamentos l
         LEFT JOIN atendimentos a ON a.id = l.atendimento_id
         LEFT JOIN clientes c ON c.id = a.cliente_id
         JOIN categorias_financeiras cat ON cat.id = l.categoria_id
         WHERE " . implode(' AND ', $whereRec) . '
         ORDER BY l.id DESC'
    );
    $stmtRec->execute($paramsRec);
    $contasReceber = $stmtRec->fetchAll();

    $totalAReceberAberto = 0;
    $totalRecebidoBruto = 0;
    foreach ($contasReceber as &$r) {
        $r['id'] = (int)$r['id'];
        $r['valor_total_centavos'] = (int)$r['valor_total_centavos'];
        $r['valor_ja_pago_centavos'] = (int)$r['valor_ja_pago_centavos'];
        $r['saldo_aberto_centavos'] = max(0, $r['valor_total_centavos'] - $r['valor_ja_pago_centavos']);
        $totalAReceberAberto += $r['saldo_aberto_centavos'];
        $totalRecebidoBruto += $r['valor_ja_pago_centavos'];
    }
    unset($r);

    // Saldo a receber de orçamentos/atendimentos ativos
    $whereOrc = ["a.status != 'CANCELADO'"];
    $paramsOrc = [];
    if ($dataInicio !== null) {
        $whereOrc[] = 'COALESCE(a.data_entrega_prometida, DATE(a.criado_em)) >= ?';
        $paramsOrc[] = $dataInicio;
    }
    if ($dataFim !== null) {
        $whereOrc[] = 'COALESCE(a.data_entrega_prometida, DATE(a.criado_em)) <= ?';
        $paramsOrc[] = $dataFim;
    }
    $stmtOrc = $pdo->prepare(
        "SELECT COALESCE(SUM(GREATEST(0, a.total_centavos - COALESCE((
            SELECT SUM(pr.valor_bruto_centavos) FROM pagamentos_recebidos pr
            WHERE pr.atendimento_id = a.id AND pr.estornado = 0
         ), 0))), 0) AS saldo_aberto
         FROM atendimentos a
         WHERE " . implode(' AND ', $whereOrc)
    );
    $stmtOrc->execute($paramsOrc);
    $totalAReceberOrcamentos = max($totalAReceberAberto, (int)$stmtOrc->fetchColumn());

    // Contas a pagar
    $wherePag = ["l.tipo = 'DESPESA'", "l.status != 'CANCELADO'"];
    $paramsPag = [];
    if ($dataInicio !== null) {
        $wherePag[] = 'COALESCE(l.data_baixa, l.data_vencimento) >= ?';
        $paramsPag[] = $dataInicio;
    }
    if ($dataFim !== null) {
        $wherePag[] = 'COALESCE(l.data_baixa, l.data_vencimento) <= ?';
        $paramsPag[] = $dataFim;
    }
    $stmtPag = $pdo->prepare(
        "SELECT l.*, DATE_FORMAT(l.data_vencimento, '%Y-%m-%d') AS data_vencimento_iso,
                DATE_FORMAT(l.data_baixa, '%Y-%m-%d') AS data_baixa_iso,
                cat.nome AS categoria_nome
         FROM lancamentos l
         JOIN categorias_financeiras cat ON cat.id = l.categoria_id
         WHERE " . implode(' AND ', $wherePag) . '
         ORDER BY l.id DESC'
    );
    $stmtPag->execute($paramsPag);
    $contasPagar = $stmtPag->fetchAll();

    $totalAPagarAberto = 0;
    $totalDespesasPagas = 0;
    foreach ($contasPagar as &$p) {
        $p['id'] = (int)$p['id'];
        $p['valor_total_centavos'] = (int)$p['valor_total_centavos'];
        $p['valor_ja_pago_centavos'] = (int)$p['valor_ja_pago_centavos'];
        $p['saldo_aberto_centavos'] = max(0, $p['valor_total_centavos'] - $p['valor_ja_pago_centavos']);
        $totalAPagarAberto += $p['saldo_aberto_centavos'];
        $totalDespesasPagas += $p['valor_ja_pago_centavos'];
    }
    unset($p);

    // Movimentos de caixa
    $whereMov = ['1=1'];
    $paramsMov = [];
    if ($dataInicio !== null) {
        $whereMov[] = 'COALESCE(cm.data_baixa, DATE(cm.criado_em)) >= ?';
        $paramsMov[] = $dataInicio;
    }
    if ($dataFim !== null) {
        $whereMov[] = 'COALESCE(cm.data_baixa, DATE(cm.criado_em)) <= ?';
        $paramsMov[] = $dataFim;
    }
    if ($contaId !== null) {
        $whereMov[] = 'cm.conta_financeira_id = ?';
        $paramsMov[] = $contaId;
    }
    $stmtMov = $pdo->prepare(
        "SELECT cm.*, cf.nome AS conta_nome, u.nome AS usuario_nome,
                DATE_FORMAT(COALESCE(l.data_competencia, DATE(l.criado_em), DATE(cm.criado_em)), '%Y-%m-%d') AS data_lancamento_iso,
                DATE_FORMAT(l.data_vencimento, '%Y-%m-%d') AS data_vencimento_iso,
                DATE_FORMAT(COALESCE(cm.data_baixa, DATE(cm.criado_em)), '%Y-%m-%d') AS data_baixa_iso
         FROM caixa_movimentos cm
         JOIN contas_financeiras cf ON cf.id = cm.conta_financeira_id
         LEFT JOIN usuarios u ON u.id = cm.criado_por_id
         LEFT JOIN lancamento_baixas lb ON lb.id = cm.lancamento_baixa_id
         LEFT JOIN lancamentos l ON l.id = lb.lancamento_id
         WHERE " . implode(' AND ', $whereMov) . '
         ORDER BY COALESCE(cm.data_baixa, DATE(cm.criado_em)) DESC, cm.id DESC
         LIMIT 200'
    );
    $stmtMov->execute($paramsMov);
    $movimentos = $stmtMov->fetchAll();

    // Calcular saldo corrente por conta (fluxo de conta corrente)
    $saldosCorrentes = [];
    foreach ($contas as $c) {
        $saldosCorrentes[(int)$c['id']] = (int)$c['saldo_atual_centavos'];
    }
    foreach ($movimentos as &$mov) {
        $cid = (int)$mov['conta_financeira_id'];
        $mov['saldo_apos_centavos'] = $saldosCorrentes[$cid] ?? 0;
        $tMov = strtoupper((string)$mov['tipo']);
        $valMov = (int)$mov['valor_centavos'];
        if (in_array($tMov, ['ENTRADA', 'SUPRIMENTO', 'TRANSFERENCIA_ENTRADA'], true)) {
            $saldosCorrentes[$cid] = ($saldosCorrentes[$cid] ?? 0) - $valMov;
        } else {
            $saldosCorrentes[$cid] = ($saldosCorrentes[$cid] ?? 0) + $valMov;
        }
    }
    unset($mov);

    if ($contaId !== null) {
        $contaSel = null;
        foreach ($contas as $c) {
            if ($c['id'] === $contaId) {
                $contaSel = $c;
                break;
            }
        }
        if ($dataInicio === null && $dataFim === null) {
            $saldoTotal = (int)($contaSel['saldo_atual_centavos'] ?? 0);
        } else {
            $saldoTotal = 0;
            foreach ($movimentos as $m) {
                $val = (int)($m['valor_centavos'] ?? 0);
                if (in_array($m['tipo'], ['ENTRADA', 'SUPRIMENTO', 'TRANSFERENCIA_ENTRADA'], true)) {
                    $saldoTotal += $val;
                } elseif (in_array($m['tipo'], ['SAIDA', 'SANGRIA', 'TRANSFERENCIA_SAIDA', 'ESTORNO'], true)) {
                    $saldoTotal -= $val;
                }
            }
        }

        $whereB = ['lb.estornado = 0', "l.status != 'CANCELADO'", 'lb.conta_financeira_id = ?'];
        $paramsB = [$contaId];
        if ($dataInicio !== null) {
            $whereB[] = 'lb.data_baixa >= ?';
            $paramsB[] = $dataInicio;
        }
        if ($dataFim !== null) {
            $whereB[] = 'lb.data_baixa <= ?';
            $paramsB[] = $dataFim;
        }
        $stmtB = $pdo->prepare(
            "SELECT
                COALESCE(SUM(CASE WHEN l.tipo = 'RECEITA' THEN lb.valor_bruto_centavos ELSE 0 END), 0) AS recebido_bruto,
                COALESCE(SUM(CASE WHEN l.tipo = 'DESPESA' THEN lb.valor_liquido_centavos WHEN l.tipo = 'RECEITA' THEN lb.taxa_centavos ELSE 0 END), 0) AS despesas_pagas
             FROM lancamento_baixas lb
             JOIN lancamentos l ON l.id = lb.lancamento_id
             WHERE " . implode(' AND ', $whereB)
        );
        $stmtB->execute($paramsB);
        $bRow = $stmtB->fetch();
        $totalRecebidoBruto = (int)($bRow['recebido_bruto'] ?? 0);
        $totalDespesasPagas = (int)($bRow['despesas_pagas'] ?? 0);
    }

    return [
        'resumo' => [
            'saldo_total_contas_centavos' => $saldoTotal,
            'total_recebido_bruto_centavos' => $totalRecebidoBruto,
            'total_a_receber_aberto_centavos' => $totalAReceberAberto,
            'total_a_receber_orcamentos_centavos' => $totalAReceberOrcamentos,
            'total_despesas_pagas_centavos' => $totalDespesasPagas,
            'total_a_pagar_aberto_centavos' => $totalAPagarAberto,
            'resultado_liquido_centavos' => $totalRecebidoBruto - $totalDespesasPagas,
        ],
        'contas' => $contas,
        'contas_a_receber' => $contasReceber,
        'contas_a_pagar' => $contasPagar,
        'movimentos_caixa' => $movimentos,
    ];
}

function criarContaFinanceira(PDO $pdo, array $input, int $usuarioId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    $tipo = strtoupper(trim((string)($input['tipo'] ?? 'CONTA_CORRENTE')));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome da conta financeira.');
    }
    if (!in_array($tipo, ['CAIXA_FISICO', 'CONTA_CORRENTE', 'CARTEIRA_PIX', 'MAQUININHA'], true)) {
        $tipo = 'CONTA_CORRENTE';
    }
    $saldoIni = (int)($input['saldo_inicial_centavos'] ?? 0);

    $stmt = $pdo->prepare('INSERT INTO contas_financeiras (nome, tipo, saldo_inicial_centavos, ativo) VALUES (?, ?, ?, 1)');
    $stmt->execute([$nome, $tipo, $saldoIni]);
    $id = (int)$pdo->lastInsertId();
    registrarAuditoria($pdo, $usuarioId, 'contas_financeiras', $id, 'CRIAR_CONTA', null, ['nome' => $nome, 'tipo' => $tipo]);

    $row = $pdo->prepare('SELECT * FROM contas_financeiras WHERE id = ?');
    $row->execute([$id]);
    return $row->fetch();
}

function excluirContaFinanceira(PDO $pdo, int $contaId, int $usuarioId): array
{
    $saldo = calcularSaldoConta($pdo, $contaId);
    if ($saldo !== 0) {
        throw new InvalidArgumentException('A conta só pode ser excluída quando estiver com o saldo zerado.');
    }
    $movCount = (int)$pdo->query("SELECT COUNT(*) FROM caixa_movimentos WHERE conta_financeira_id = {$contaId}")->fetchColumn();
    if ($movCount > 0) {
        $pdo->prepare('UPDATE contas_financeiras SET ativo = 0 WHERE id = ?')->execute([$contaId]);
        registrarAuditoria($pdo, $usuarioId, 'contas_financeiras', $contaId, 'DESATIVAR_CONTA');
        return ['acao' => 'DESATIVADA', 'mensagem' => 'Conta desativada mantendo o histórico.'];
    }
    $pdo->prepare('DELETE FROM contas_financeiras WHERE id = ?')->execute([$contaId]);
    registrarAuditoria($pdo, $usuarioId, 'contas_financeiras', $contaId, 'EXCLUIR_CONTA');
    return ['acao' => 'EXCLUIDA', 'mensagem' => 'Conta excluída com sucesso.'];
}

function listarContasAReceber(PDO $pdo, array $filtros = []): array
{
    $rows = $pdo->query(
        "SELECT l.*,
                cat.nome AS categoria_nome,
                DATE_FORMAT(COALESCE(l.data_competencia, DATE(l.criado_em)), '%Y-%m-%d') AS data_lancamento_iso,
                DATE_FORMAT(l.data_vencimento, '%Y-%m-%d') AS data_vencimento_iso,
                DATE_FORMAT(l.data_baixa, '%Y-%m-%d') AS data_baixa_iso,
                a.numero_sequencial AS atendimento_numero,
                a.numero_sequencial AS numero_sequencial,
                a.status AS atendimento_status,
                c_at.nome AS atendimento_cliente_nome,
                c_at.telefone_whatsapp AS atendimento_cliente_telefone,
                vp.numero_venda AS venda_numero,
                vp.numero_venda AS numero_venda,
                vp.status AS venda_status,
                COALESCE(c_vp.nome, vp.cliente_avulso_nome) AS venda_cliente_nome,
                c_vp.telefone_whatsapp AS venda_cliente_telefone
         FROM lancamentos l
         JOIN categorias_financeiras cat ON cat.id = l.categoria_id
         LEFT JOIN atendimentos a ON a.id = l.atendimento_id
         LEFT JOIN clientes c_at ON c_at.id = a.cliente_id
         LEFT JOIN vendas_produtos vp ON vp.id = l.venda_produto_id
         LEFT JOIN clientes c_vp ON c_vp.id = vp.cliente_id
         WHERE l.tipo = 'RECEITA' AND l.status != 'CANCELADO'
         ORDER BY l.id DESC"
    )->fetchAll();

    $origemFiltro = isset($filtros['origem']) && $filtros['origem'] !== '' && $filtros['origem'] !== 'TODAS'
        ? strtoupper(trim((string)$filtros['origem']))
        : null;
    $statusFiltro = isset($filtros['status']) && $filtros['status'] !== '' && $filtros['status'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['status']))
        : null;
    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);

    $contas = [];
    $totalGeral = 0;
    $totalRecebido = 0;
    $totalAberto = 0;
    $totalVencido = 0;

    foreach ($rows as $r) {
        if ($origemFiltro !== null && $r['origem'] !== $origemFiltro) {
            continue;
        }
        $total = (int)$r['valor_total_centavos'];
        $pago = (int)$r['valor_ja_pago_centavos'];
        $saldo = max(0, $total - $pago);
        $r['id'] = (int)$r['id'];
        $r['valor_total_centavos'] = $total;
        $r['valor_ja_pago_centavos'] = $pago;
        $r['saldo_aberto_centavos'] = $saldo;
        $r['cliente_nome'] = $r['origem'] === 'PRODUTO_VENDA'
            ? ($r['venda_cliente_nome'] ?: 'Cliente avulso')
            : ($r['atendimento_cliente_nome'] ?: '');

        // Anexar pagamentos realizados
        if ($r['origem'] === 'PRODUTO_VENDA' && !empty($r['venda_produto_id'])) {
            $pgStmt = $pdo->prepare(
                "SELECT p.*, fp.nome AS forma_pagamento_nome, cf.nome AS conta_financeira_nome, cf.nome AS conta_nome,
                        DATE_FORMAT(p.data_baixa, '%Y-%m-%d') AS data_baixa_iso
                 FROM pagamentos_recebidos p
                 JOIN formas_pagamento fp ON fp.id = p.forma_pagamento_id
                 JOIN contas_financeiras cf ON cf.id = p.conta_financeira_id
                 WHERE p.venda_produto_id = ?
                 ORDER BY p.id DESC"
            );
            $pgStmt->execute([(int)$r['venda_produto_id']]);
            $r['pagamentos'] = $pgStmt->fetchAll();
        } elseif (!empty($r['atendimento_id'])) {
            $pgStmt = $pdo->prepare(
                "SELECT p.*, fp.nome AS forma_pagamento_nome, cf.nome AS conta_financeira_nome, cf.nome AS conta_nome,
                        DATE_FORMAT(p.data_baixa, '%Y-%m-%d') AS data_baixa_iso
                 FROM pagamentos_recebidos p
                 JOIN formas_pagamento fp ON fp.id = p.forma_pagamento_id
                 JOIN contas_financeiras cf ON cf.id = p.conta_financeira_id
                 WHERE p.atendimento_id = ?
                 ORDER BY p.id DESC"
            );
            $pgStmt->execute([(int)$r['atendimento_id']]);
            $r['pagamentos'] = $pgStmt->fetchAll();
        } else {
            $r['pagamentos'] = [];
        }

        $pagsAtivos = array_values(array_filter($r['pagamentos'], static fn($p) => empty($p['estornado'])));
        $r['pagamentos_ativos'] = $pagsAtivos;
        $r['ultimo_pagamento_id'] = !empty($pagsAtivos[0]['id']) ? (int)$pagsAtivos[0]['id'] : null;
        if (empty($r['data_baixa_iso']) && !empty($pagsAtivos[0]['data_baixa_iso'])) {
            $r['data_baixa_iso'] = $pagsAtivos[0]['data_baixa_iso'];
        }
        if (empty($r['comprovante_url'])) {
            foreach ($pagsAtivos as $pa) {
                if (!empty($pa['comprovante_url'])) {
                    $r['comprovante_url'] = $pa['comprovante_url'];
                    $r['comprovante_nome'] = $pa['comprovante_nome'] ?? null;
                    break;
                }
            }
        }

        $r['status_exibicao'] = calcularStatusLancamento($total, $pago, $r['data_vencimento']);
        if (($r['atendimento_status'] ?? '') === 'ENTREGUE' && $pago === 0 && $saldo > 0) {
            $r['status_exibicao'] = 'ATRASADO';
        }
        if ($statusFiltro !== null) {
            if ($statusFiltro === 'PENDENTE' && !in_array($r['status_exibicao'], ['PENDENTE', 'PARCIAL', 'ATRASADO'], true)) {
                continue;
            } elseif ($statusFiltro !== 'PENDENTE' && $r['status_exibicao'] !== $statusFiltro) {
                continue;
            }
        }
        if ($buscaNorm !== '') {
            if (!correspondeFiltroValor($busca, [$total, $pago, $saldo])) {
                $txt = normalizarTextoBusca(implode(' ', [
                    $r['descricao'],
                    $r['cliente_nome'],
                    $r['categoria_nome'],
                    formatarDataBR($r['data_vencimento_iso']),
                    formatarCentavosParaBusca($total),
                    formatarCentavosParaBusca($saldo),
                ]));
                if (!str_contains($txt, $buscaNorm)) {
                    continue;
                }
            }
        }

        $totalGeral += $total;
        $totalRecebido += $pago;
        $totalAberto += $saldo;
        if ($r['status_exibicao'] === 'ATRASADO') {
            $totalVencido += $saldo;
        }
        $contas[] = $r;
    }

    return [
        'contas_a_receber' => $contas,
        'resumo' => [
            'total_previsto_centavos' => $totalGeral,
            'total_geral_centavos' => $totalGeral,
            'total_recebido_centavos' => $totalRecebido,
            'total_a_receber_centavos' => $totalAberto,
            'total_aberto_centavos' => $totalAberto,
            'total_vencido_centavos' => $totalVencido,
        ],
    ];
}

function listarDespesas(PDO $pdo, array $filtros = []): array
{
    $rows = $pdo->query(
        "SELECT l.*,
                cat.nome AS categoria_nome,
                u_ben.nome AS beneficiario_nome,
                cr.nome AS credor_nome,
                COALESCE(cr.nome, u_ben.nome) AS credor_exibicao,
                DATE_FORMAT(COALESCE(l.data_competencia, DATE(l.criado_em)), '%Y-%m-%d') AS data_lancamento_iso,
                DATE_FORMAT(l.data_vencimento, '%Y-%m-%d') AS data_vencimento_iso,
                DATE_FORMAT(l.data_baixa, '%Y-%m-%d') AS data_baixa_iso
         FROM lancamentos l
         JOIN categorias_financeiras cat ON cat.id = l.categoria_id
         LEFT JOIN usuarios u_ben ON u_ben.id = l.beneficiario_id
         LEFT JOIN credores cr ON cr.id = l.credor_id
         WHERE l.tipo = 'DESPESA' AND l.status != 'CANCELADO'
         ORDER BY l.id DESC"
    )->fetchAll();

    $statusFiltro = isset($filtros['status']) && $filtros['status'] !== '' && $filtros['status'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['status']))
        : null;
    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);

    $despesas = [];
    $totalGeral = 0;
    $totalPago = 0;
    $totalAberto = 0;
    $totalAtrasado = 0;

    foreach ($rows as $r) {
        $total = (int)$r['valor_total_centavos'];
        $pago = (int)$r['valor_ja_pago_centavos'];
        $saldo = max(0, $total - $pago);
        $r['id'] = (int)$r['id'];
        $r['valor_total_centavos'] = $total;
        $r['valor_ja_pago_centavos'] = $pago;
        $r['saldo_aberto_centavos'] = $saldo;
        $r['status_exibicao'] = calcularStatusLancamento($total, $pago, $r['data_vencimento']);
        if (($r['atendimento_status'] ?? '') === 'ENTREGUE' && $pago === 0 && $saldo > 0) {
            $r['status_exibicao'] = 'ATRASADO';
        }

        if ($statusFiltro !== null) {
            if ($statusFiltro === 'PENDENTE' && !in_array($r['status_exibicao'], ['PENDENTE', 'PARCIAL', 'ATRASADO'], true)) {
                continue;
            } elseif ($statusFiltro !== 'PENDENTE' && $r['status_exibicao'] !== $statusFiltro) {
                continue;
            }
        }
        if ($buscaNorm !== '') {
            if (!correspondeFiltroValor($busca, [$total, $pago, $saldo])) {
                $txt = normalizarTextoBusca(implode(' ', [
                    $r['descricao'],
                    $r['categoria_nome'],
                    $r['credor_exibicao'] ?? '',
                    formatarDataBR($r['data_vencimento_iso']),
                    formatarCentavosParaBusca($total),
                ]));
                if (!str_contains($txt, $buscaNorm)) {
                    continue;
                }
            }
        }
        $totalGeral += $total;
        $totalPago += $pago;
        $totalAberto += $saldo;
        if ($r['status_exibicao'] === 'ATRASADO') {
            $totalAtrasado += $saldo;
        }
        $despesas[] = $r;
    }

    return [
        'despesas' => $despesas,
        'resumo' => [
            'total_previsto_centavos' => $totalGeral,
            'total_geral_centavos' => $totalGeral,
            'total_pago_centavos' => $totalPago,
            'total_pendente_centavos' => $totalAberto,
            'total_aberto_centavos' => $totalAberto,
            'total_atrasado_centavos' => $totalAtrasado,
        ],
    ];
}

function criarDespesa(PDO $pdo, array $input, int $usuarioId): array
{
    $descricao = trim((string)($input['descricao'] ?? ''));
    $valorCentavos = (int)($input['valor_total_centavos'] ?? 0);
    $categoriaId = (int)($input['categoria_id'] ?? 0);
    $credorId = !empty($input['credor_id']) ? (int)$input['credor_id'] : null;
    $beneficiarioId = !empty($input['beneficiario_id']) ? (int)$input['beneficiario_id'] : null;

    if ($descricao === '' || $valorCentavos <= 0 || $categoriaId <= 0) {
        throw new InvalidArgumentException('Informe descrição, categoria e valor maior que zero.');
    }
    if ($credorId === null && $beneficiarioId === null) {
        throw new InvalidArgumentException('Selecione um credor para registrar a conta a pagar.');
    }

    $natureza = strtoupper((string)($input['natureza'] ?? 'VARIAVEL')) === 'FIXA' ? 'FIXA' : 'VARIAVEL';
    $totalParcelas = max(1, min(60, (int)($input['total_parcelas'] ?? 1)));
    $dataVencIni = substr((string)($input['data_vencimento'] ?? date('Y-m-d')), 0, 10);
    $grupoId = $totalParcelas > 1 ? gerarTokenAleatorio(8) : null;
    $jaPago = !empty($input['ja_pago']);

    $idsCriados = withTransaction($pdo, function (PDO $tx) use (
        $descricao, $valorCentavos, $categoriaId, $credorId, $beneficiarioId,
        $natureza, $totalParcelas, $dataVencIni, $grupoId, $input, $usuarioId
    ): array {
        $ids = [];
        $dtBase = new DateTimeImmutable($dataVencIni);
        for ($i = 1; $i <= $totalParcelas; $i++) {
            $dtVenc = $i === 1 ? $dtBase : $dtBase->modify('+' . ($i - 1) . ' month');
            $vencStr = $dtVenc->format('Y-m-d');
            $descParc = $totalParcelas > 1 ? "{$descricao} ({$i}/{$totalParcelas})" : $descricao;
            $statusIni = calcularStatusLancamento($valorCentavos, 0, $vencStr);

            $tx->prepare(
                "INSERT INTO lancamentos (
                    tipo, natureza, origem, categoria_id, beneficiario_id, credor_id,
                    descricao, valor_total_centavos, valor_ja_pago_centavos,
                    data_competencia, data_vencimento, status, recorrente, recorrencia_grupo_id,
                    parcela_atual, total_parcelas, comprovante_url, comprovante_nome, criado_por_id
                 ) VALUES (
                    'DESPESA', ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_DATE, ?, ?, ?, ?, ?, ?, ?, ?, ?
                 )"
            )->execute([
                $natureza,
                $totalParcelas > 1 ? 'RECORRENCIA' : 'MANUAL',
                $categoriaId,
                $beneficiarioId,
                $credorId,
                $descParc,
                $valorCentavos,
                $vencStr,
                $statusIni,
                $totalParcelas > 1 ? 1 : 0,
                $grupoId,
                $i,
                $totalParcelas,
                $input['comprovante_url'] ?? null,
                $input['comprovante_nome'] ?? null,
                $usuarioId,
            ]);
            $ids[] = (int)$tx->lastInsertId();
        }
        return $ids;
    });

    if ($jaPago && count($idsCriados) > 0) {
        darBaixaDespesa($pdo, $idsCriados[0], [
            'valor_pago_centavos' => $valorCentavos,
            'conta_financeira_id' => (int)($input['conta_financeira_id'] ?? 1),
            'forma_pagamento_id' => (int)($input['forma_pagamento_id'] ?? 1),
            'data_baixa' => $input['data_baixa'] ?? date('Y-m-d'),
            'credor_id' => $credorId,
            'beneficiario_id' => $beneficiarioId,
            'comprovante_url' => $input['comprovante_url'] ?? null,
            'comprovante_nome' => $input['comprovante_nome'] ?? null,
        ], $usuarioId);
    }

    return ['ok' => true, 'ids' => $idsCriados, 'total_parcelas' => $totalParcelas];
}

function atualizarDespesa(PDO $pdo, int $id, array $input, int $usuarioId): array
{
    $stmt = $pdo->prepare('SELECT * FROM lancamentos WHERE id = ?');
    $stmt->execute([$id]);
    $d = $stmt->fetch();
    if (!$d) {
        throw new RuntimeException('Despesa não encontrada.');
    }
    if ((int)$d['valor_ja_pago_centavos'] > 0) {
        throw new InvalidArgumentException('Estorne o pagamento antes de editar esta conta.');
    }
    $venc = substr((string)($input['data_vencimento'] ?? $d['data_vencimento']), 0, 10);
    $val = (int)($input['valor_total_centavos'] ?? $d['valor_total_centavos']);
    $status = calcularStatusLancamento($val, 0, $venc);
    $pdo->prepare(
        'UPDATE lancamentos SET descricao = ?, natureza = ?, categoria_id = ?,
         credor_id = ?, beneficiario_id = ?, valor_total_centavos = ?, data_vencimento = ?, status = ?
         WHERE id = ?'
    )->execute([
        trim((string)($input['descricao'] ?? $d['descricao'])),
        $input['natureza'] ?? $d['natureza'],
        (int)($input['categoria_id'] ?? $d['categoria_id']),
        array_key_exists('credor_id', $input) ? $input['credor_id'] : $d['credor_id'],
        array_key_exists('beneficiario_id', $input) ? $input['beneficiario_id'] : $d['beneficiario_id'],
        $val,
        $venc,
        $status,
        $id,
    ]);
    registrarAuditoria($pdo, $usuarioId, 'lancamentos', $id, 'ATUALIZAR_DESPESA');
    return ['ok' => true];
}

function darBaixaDespesa(PDO $pdo, int $lancamentoId, array $input, int $usuarioId): array
{
    $valorPago = (int)($input['valor_real_pago_centavos'] ?? $input['valor_pago_centavos'] ?? $input['valor_centavos'] ?? 0);
    if ($valorPago <= 0) {
        throw new InvalidArgumentException('Informe o valor pago maior que zero.');
    }
    $contaId = (int)($input['conta_financeira_id'] ?? 0);
    $formaId = (int)($input['forma_pagamento_id'] ?? 1);
    $dataBaixa = substr((string)($input['data_baixa'] ?? date('Y-m-d')), 0, 10);

    return withTransaction($pdo, function (PDO $tx) use ($lancamentoId, $valorPago, $contaId, $formaId, $dataBaixa, $input, $usuarioId): array {
        $stmt = $tx->prepare('SELECT * FROM lancamentos WHERE id = ?');
        $stmt->execute([$lancamentoId]);
        $l = $stmt->fetch();
        if (!$l) {
            throw new RuntimeException('Lançamento não encontrado.');
        }

        $credorId = !empty($input['credor_id']) ? (int)$input['credor_id'] : ($l['credor_id'] ? (int)$l['credor_id'] : null);
        $beneficiarioId = !empty($input['beneficiario_id']) ? (int)$input['beneficiario_id'] : ($l['beneficiario_id'] ? (int)$l['beneficiario_id'] : null);
        if ($credorId === null && $beneficiarioId === null) {
            throw new InvalidArgumentException('Selecione um credor para dar baixa na conta a pagar.');
        }

        $tx->prepare(
            'INSERT INTO lancamento_baixas (
                lancamento_id, conta_financeira_id, forma_pagamento_id, beneficiario_id, credor_id,
                valor_bruto_centavos, taxa_centavos, valor_liquido_centavos, data_baixa,
                comprovante_url, comprovante_nome, chave_idempotencia, criado_por_id
             ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $lancamentoId, $contaId, $formaId, $beneficiarioId, $credorId,
            $valorPago, $valorPago, $dataBaixa . ' 12:00:00',
            $input['comprovante_url'] ?? null,
            $input['comprovante_nome'] ?? null,
            $input['chave_idempotencia'] ?? null,
            $usuarioId,
        ]);
        $baixaId = (int)$tx->lastInsertId();

        $tx->prepare(
            "INSERT INTO caixa_movimentos (
                conta_financeira_id, tipo, origem, valor_centavos, descricao,
                lancamento_baixa_id, data_baixa, criado_por_id
             ) VALUES (?, 'SAIDA', 'BAIXA_LANCAMENTO', ?, ?, ?, ?, ?)"
        )->execute([$contaId, $valorPago, 'Pgto: ' . $l['descricao'], $baixaId, $dataBaixa, $usuarioId]);

        $novoTotal = max((int)$l['valor_total_centavos'], $valorPago);
        $novoPago = (int)$l['valor_ja_pago_centavos'] + $valorPago;
        $novoStatus = calcularStatusLancamento($novoTotal, $novoPago, $l['data_vencimento']);
        $tx->prepare(
            'UPDATE lancamentos SET valor_total_centavos = ?, valor_ja_pago_centavos = ?, status = ?, data_baixa = ?, credor_id = ?, beneficiario_id = ? WHERE id = ?'
        )->execute([$novoTotal, $novoPago, $novoStatus, $dataBaixa, $credorId, $beneficiarioId, $lancamentoId]);

        registrarAuditoria($tx, $usuarioId, 'lancamentos', $lancamentoId, 'BAIXA_DESPESA', null, ['valor_pago_centavos' => $valorPago]);
        return ['ok' => true];
    });
}

function alterarDataBaixaDespesa(PDO $pdo, int $lancamentoId, string $novaData, int $usuarioId): array
{
    $data = substr(trim($novaData), 0, 10);
    $pdo->prepare('UPDATE lancamentos SET data_baixa = ? WHERE id = ?')->execute([$data, $lancamentoId]);
    $pdo->prepare('UPDATE lancamento_baixas SET data_baixa = ? WHERE lancamento_id = ? AND estornado = 0')->execute([$data . ' 12:00:00', $lancamentoId]);
    $pdo->prepare(
        'UPDATE caixa_movimentos cm JOIN lancamento_baixas lb ON lb.id = cm.lancamento_baixa_id
         SET cm.data_baixa = ? WHERE lb.lancamento_id = ? AND lb.estornado = 0'
    )->execute([$data, $lancamentoId]);
    registrarAuditoria($pdo, $usuarioId, 'lancamentos', $lancamentoId, 'ALTERAR_DATA_BAIXA', null, ['data_baixa' => $data]);
    return ['ok' => true, 'data_baixa' => $data];
}

function anexarComprovanteDespesa(PDO $pdo, int $lancamentoId, ?string $url, ?string $nome, int $usuarioId): array
{
    $pdo->prepare('UPDATE lancamentos SET comprovante_url = ?, comprovante_nome = ? WHERE id = ?')
        ->execute([$url, $nome, $lancamentoId]);
    registrarAuditoria($pdo, $usuarioId, 'lancamentos', $lancamentoId, 'ANEXAR_COMPROVANTE');
    return ['ok' => true];
}

function estornarBaixaDespesa(PDO $pdo, int $lancamentoId, string $motivo, int $usuarioId): array
{
    return withTransaction($pdo, function (PDO $tx) use ($lancamentoId, $motivo, $usuarioId): array {
        $stmt = $tx->prepare('SELECT * FROM lancamentos WHERE id = ?');
        $stmt->execute([$lancamentoId]);
        $l = $stmt->fetch();
        if (!$l) {
            throw new RuntimeException('Despesa não encontrada.');
        }
        $baixas = $tx->prepare('SELECT * FROM lancamento_baixas WHERE lancamento_id = ? AND estornado = 0');
        $baixas->execute([$lancamentoId]);
        foreach ($baixas->fetchAll() as $b) {
            $tx->prepare('UPDATE lancamento_baixas SET estornado = 1 WHERE id = ?')->execute([(int)$b['id']]);
            $tx->prepare(
                "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, lancamento_baixa_id, data_baixa, criado_por_id)
                 VALUES (?, 'ENTRADA', 'BAIXA_LANCAMENTO', ?, ?, ?, CURRENT_DATE, ?)"
            )->execute([
                (int)$b['conta_financeira_id'],
                (int)$b['valor_liquido_centavos'],
                'Estorno despesa: ' . $l['descricao'] . ($motivo ? " ({$motivo})" : ''),
                (int)$b['id'],
                $usuarioId,
            ]);
        }
        $st = calcularStatusLancamento((int)$l['valor_total_centavos'], 0, $l['data_vencimento']);
        $tx->prepare('UPDATE lancamentos SET valor_ja_pago_centavos = 0, status = ?, data_baixa = NULL WHERE id = ?')
            ->execute([$st, $lancamentoId]);
        registrarAuditoria($tx, $usuarioId, 'lancamentos', $lancamentoId, 'ESTORNO_DESPESA', null, ['motivo' => $motivo]);
        return ['ok' => true];
    });
}

function cancelarDespesa(PDO $pdo, int $lancamentoId, string $motivo, int $usuarioId): array
{
    $stmt = $pdo->prepare('SELECT valor_ja_pago_centavos FROM lancamentos WHERE id = ?');
    $stmt->execute([$lancamentoId]);
    $pago = (int)$stmt->fetchColumn();
    if ($pago > 0) {
        throw new InvalidArgumentException('Estorne o pagamento antes de cancelar esta conta.');
    }
    $pdo->prepare("UPDATE lancamentos SET status = 'CANCELADO', cancelado_em = NOW(), motivo_cancelamento = ? WHERE id = ?")
        ->execute([$motivo ?: 'Cancelado', $lancamentoId]);
    registrarAuditoria($pdo, $usuarioId, 'lancamentos', $lancamentoId, 'CANCELAR_DESPESA', null, ['motivo' => $motivo]);
    return ['ok' => true];
}

function criarCategoriaFinanceira(PDO $pdo, array $input): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome da categoria.');
    }
    $tipo = strtoupper((string)($input['tipo'] ?? 'DESPESA')) === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    $natureza = strtoupper((string)($input['natureza'] ?? 'VARIAVEL')) === 'FIXA' ? 'FIXA' : 'VARIAVEL';
    $pdo->prepare('INSERT INTO categorias_financeiras (nome, tipo, natureza, sistema_padrao, ativo) VALUES (?, ?, ?, 0, 1)')
        ->execute([$nome, $tipo, $natureza]);
    $id = (int)$pdo->lastInsertId();
    $r = $pdo->prepare('SELECT * FROM categorias_financeiras WHERE id = ?');
    $r->execute([$id]);
    return $r->fetch();
}

function registrarMovimentoCaixaAvulso(PDO $pdo, array $input, int $usuarioId): array
{
    $tipo = strtoupper(trim((string)($input['tipo'] ?? 'ENTRADA')));
    $contaId = (int)($input['conta_financeira_id'] ?? 0);
    $valor = (int)($input['valor_centavos'] ?? 0);
    $descricao = trim((string)($input['descricao'] ?? ''));
    $data = substr((string)($input['data_baixa'] ?? date('Y-m-d')), 0, 10);

    if ($contaId <= 0 || $valor <= 0 || $descricao === '') {
        throw new InvalidArgumentException('Informe conta, valor maior que zero e descrição.');
    }

    return withTransaction($pdo, function (PDO $tx) use ($tipo, $contaId, $valor, $descricao, $data, $input, $usuarioId): array {
        if ($tipo === 'TRANSFERENCIA') {
            $destinoId = (int)($input['conta_destino_id'] ?? 0);
            if ($destinoId <= 0 || $destinoId === $contaId) {
                throw new InvalidArgumentException('Selecione uma conta de destino diferente da origem.');
            }
            $tx->prepare(
                "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, data_baixa, criado_por_id)
                 VALUES (?, 'TRANSFERENCIA_SAIDA', 'TRANSFERENCIA', ?, ?, ?, ?)"
            )->execute([$contaId, $valor, $descricao, $data, $usuarioId]);
            $tx->prepare(
                "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, data_baixa, criado_por_id)
                 VALUES (?, 'TRANSFERENCIA_ENTRADA', 'TRANSFERENCIA', ?, ?, ?, ?)"
            )->execute([$destinoId, $valor, $descricao, $data, $usuarioId]);
            return ['ok' => true];
        }

        if (!in_array($tipo, ['ENTRADA', 'SAIDA', 'SANGRIA', 'SUPRIMENTO'], true)) {
            throw new InvalidArgumentException('Tipo de movimento inválido.');
        }
        $tx->prepare(
            "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, data_baixa, criado_por_id)
             VALUES (?, ?, 'AVULSO', ?, ?, ?, ?)"
        )->execute([$contaId, $tipo, $valor, $descricao, $data, $usuarioId]);
        return ['ok' => true];
    });
}
