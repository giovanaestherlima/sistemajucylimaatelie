<?php
declare(strict_types=1);

require_once __DIR__ . '/../db/connection.php';
require_once __DIR__ . '/../utils/money.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/../utils/file_storage.php';
require_once __DIR__ . '/AuthCadastrosService.php';

function listarTiposPeca(PDO $pdo): array
{
    return $pdo->query('SELECT * FROM tipos_peca WHERE ativo = 1 ORDER BY nome ASC')->fetchAll();
}

function criarTipoPeca(PDO $pdo, string $nome): array
{
    $n = trim($nome);
    if ($n === '') {
        throw new InvalidArgumentException('Informe o nome do tipo de peça.');
    }
    $pdo->prepare('INSERT IGNORE INTO tipos_peca (nome) VALUES (?)')->execute([$n]);
    $stmt = $pdo->prepare('SELECT * FROM tipos_peca WHERE LOWER(nome) = LOWER(?) LIMIT 1');
    $stmt->execute([$n]);
    return $stmt->fetch();
}

function sanitizarProdutoParaPapel(array $prod, string $papel): array
{
    $venda = (int)($prod['preco_venda_centavos'] ?? 0);
    $custo = $prod['preco_custo_centavos'] !== null ? (int)$prod['preco_custo_centavos'] : null;
    if ($papel === 'ATENDENTE') {
        $prod['preco_custo_centavos'] = null;
        $prod['margem_lucro_percentual'] = null;
        return $prod;
    }
    $margem = ($custo !== null && $custo > 0 && $venda > 0)
        ? round((($venda - $custo) / $venda) * 100, 1)
        : null;
    $prod['margem_lucro_percentual'] = $margem;
    return $prod;
}

function obterProdutoDetalhado(PDO $pdo, int $produtoId, string $papel): array
{
    $stmt = $pdo->prepare(
        "SELECT p.*,
                DATE_FORMAT(p.criado_em, '%Y-%m-%d') AS criado_em_iso,
                r.id AS reserva_ativa_id,
                r.cliente_id AS reserva_cliente_id,
                c.nome AS reserva_cliente_nome
         FROM produtos p
         LEFT JOIN reservas_produto r ON r.produto_id = p.id AND r.status = 'ATIVA'
         LEFT JOIN clientes c ON c.id = r.cliente_id
         WHERE p.id = ? LIMIT 1"
    );
    $stmt->execute([$produtoId]);
    $p = $stmt->fetch();
    if (!$p) {
        throw new RuntimeException('Peça não encontrada.');
    }

    $fotosStmt = $pdo->prepare('SELECT * FROM produto_fotos WHERE produto_id = ? ORDER BY ordem ASC, id ASC');
    $fotosStmt->execute([$produtoId]);
    $fotos = $fotosStmt->fetchAll();

    $movStmt = $pdo->prepare(
        "SELECT em.*, u.nome AS usuario_nome, DATE_FORMAT(em.criado_em, '%Y-%m-%d %H:%i') AS criado_em_br
         FROM estoque_movimentos em
         LEFT JOIN usuarios u ON u.id = em.criado_por_id
         WHERE em.produto_id = ?
         ORDER BY em.id DESC"
    );
    $movStmt->execute([$produtoId]);
    $movs = $movStmt->fetchAll();

    $p['id'] = (int)$p['id'];
    $p['preco_venda_centavos'] = (int)$p['preco_venda_centavos'];
    $p['preco_custo_centavos'] = $p['preco_custo_centavos'] !== null ? (int)$p['preco_custo_centavos'] : null;
    $p['quantidade_atual'] = (int)$p['quantidade_atual'];
    $p['estoque_minimo'] = (int)$p['estoque_minimo'];
    $p['fotos'] = $fotos;
    $p['movimentos'] = $movs;
    return sanitizarProdutoParaPapel($p, $papel);
}

function listarProdutos(PDO $pdo, array $filtros, string $papel): array
{
    $rows = $pdo->query(
        "SELECT p.*,
                DATE_FORMAT(p.criado_em, '%Y-%m-%d') AS criado_em_iso,
                r.cliente_id AS reserva_cliente_id,
                c.nome AS reserva_cliente_nome
         FROM produtos p
         LEFT JOIN reservas_produto r ON r.produto_id = p.id AND r.status = 'ATIVA'
         LEFT JOIN clientes c ON c.id = r.cliente_id
         ORDER BY p.id DESC"
    )->fetchAll();

    $fotosRows = $pdo->query('SELECT * FROM produto_fotos ORDER BY produto_id ASC, ordem ASC, id ASC')->fetchAll();
    $fotosPorProd = [];
    foreach ($fotosRows as $f) {
        $fotosPorProd[(int)$f['produto_id']][] = $f;
    }

    $tipoFiltro = isset($filtros['tipo']) && $filtros['tipo'] !== '' && $filtros['tipo'] !== 'TODOS'
        ? strtolower(trim((string)$filtros['tipo']))
        : null;
    $tamFiltro = isset($filtros['tamanho']) && $filtros['tamanho'] !== '' && $filtros['tamanho'] !== 'TODOS'
        ? strtolower(trim((string)$filtros['tamanho']))
        : null;
    $statusFiltro = isset($filtros['status']) && $filtros['status'] !== '' && $filtros['status'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['status']))
        : null;
    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);
    $tokens = $buscaNorm !== '' ? array_values(array_filter(explode(' ', $buscaNorm))) : [];

    $res = [];
    foreach ($rows as $r) {
        $id = (int)$r['id'];
        $r['id'] = $id;
        $r['preco_venda_centavos'] = (int)$r['preco_venda_centavos'];
        $r['preco_custo_centavos'] = $r['preco_custo_centavos'] !== null ? (int)$r['preco_custo_centavos'] : null;
        $r['quantidade_atual'] = (int)$r['quantidade_atual'];
        $r['estoque_minimo'] = (int)$r['estoque_minimo'];
        $r['fotos'] = $fotosPorProd[$id] ?? [];
        $r['foto_principal_thumb'] = $r['fotos'][0]['thumb_url'] ?? $r['fotos'][0]['url'] ?? null;

        if ($tipoFiltro !== null && strtolower((string)$r['tipo_peca_nome']) !== $tipoFiltro) continue;
        if ($tamFiltro !== null && strtolower((string)$r['tamanho']) !== $tamFiltro) continue;
        if ($statusFiltro !== null && $r['status'] !== $statusFiltro) continue;

        if ($buscaNorm !== '') {
            $valores = [$r['preco_venda_centavos']];
            if (!correspondeFiltroValor($busca, $valores)) {
                $txt = normalizarTextoBusca(implode(' ', [
                    $r['codigo'],
                    $r['tipo_peca_nome'],
                    $r['descricao'],
                    $r['tamanho'],
                    $r['cor'],
                    $r['tecido'] ?? '',
                    $r['marca'] ?? '',
                    $r['localizacao'] ?? '',
                    $r['reserva_cliente_nome'] ?? '',
                    formatarDataBR($r['criado_em_iso'] ?? ''),
                    formatarCentavosParaBusca($r['preco_venda_centavos']),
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
                if (!$ok) continue;
            }
        }
        $res[] = sanitizarProdutoParaPapel($r, $papel);
    }
    return $res;
}

function criarProduto(PDO $pdo, array $input, int $usuarioId, string $papel): array
{
    $tipoNome = trim((string)($input['tipo_peca_nome'] ?? ''));
    $descricao = trim((string)($input['descricao'] ?? ''));
    $precoVenda = (int)($input['preco_venda_centavos'] ?? 0);
    if ($tipoNome === '' || $descricao === '' || $precoVenda < 0) {
        throw new InvalidArgumentException('Informe tipo de peça, descrição e preço de venda.');
    }
    $fotos = is_array($input['fotos_novas'] ?? null)
        ? $input['fotos_novas']
        : (is_array($input['fotos'] ?? null) ? $input['fotos'] : []);
    if (count($fotos) > 3) {
        throw new InvalidArgumentException('Máximo de 3 fotos por peça.');
    }

    $prodId = withTransaction($pdo, function (PDO $tx) use ($input, $tipoNome, $descricao, $precoVenda, $fotos, $usuarioId): int {
        $tipoRow = criarTipoPeca($tx, $tipoNome);
        $codigo = trim((string)($input['codigo'] ?? ''));
        if ($codigo === '') {
            $seq = (int)$tx->query('SELECT COUNT(*) FROM produtos')->fetchColumn() + 1;
            $codigo = 'P' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
            while (true) {
                $chk = $tx->prepare('SELECT id FROM produtos WHERE LOWER(codigo) = LOWER(?) LIMIT 1');
                $chk->execute([$codigo]);
                if (!$chk->fetch()) break;
                $seq++;
                $codigo = 'P' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
            }
        } else {
            $chk = $tx->prepare('SELECT id FROM produtos WHERE LOWER(codigo) = LOWER(?) LIMIT 1');
            $chk->execute([$codigo]);
            if ($chk->fetch()) {
                throw new InvalidArgumentException("Já existe uma peça cadastrada com o código \"{$codigo}\".");
            }
        }

        $qtdIni = max(0, (int)($input['quantidade_inicial'] ?? $input['quantidade_atual'] ?? 1));
        $estMin = max(0, (int)($input['estoque_minimo'] ?? 1));
        $status = $qtdIni === 0 ? 'VENDIDA' : 'DISPONIVEL';
        $precoCusto = isset($input['preco_custo_centavos']) && $input['preco_custo_centavos'] !== null && $input['preco_custo_centavos'] !== ''
            ? max(0, (int)$input['preco_custo_centavos'])
            : null;

        $tx->prepare(
            'INSERT INTO produtos (
                codigo, tipo_peca_id, tipo_peca_nome, descricao, tamanho, cor,
                tecido, marca, preco_venda_centavos, preco_custo_centavos,
                quantidade_atual, estoque_minimo, localizacao, observacoes, status, criado_por_id
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $codigo,
            (int)$tipoRow['id'],
            $tipoRow['nome'],
            $descricao,
            trim((string)($input['tamanho'] ?? 'Único')) ?: 'Único',
            trim((string)($input['cor'] ?? '')),
            trim((string)($input['tecido'] ?? '')) ?: null,
            trim((string)($input['marca'] ?? '')) ?: null,
            $precoVenda,
            $precoCusto,
            $qtdIni,
            $estMin,
            trim((string)($input['localizacao'] ?? '')) ?: null,
            trim((string)($input['observacoes'] ?? '')) ?: null,
            $status,
            $usuarioId,
        ]);
        $pid = (int)$tx->lastInsertId();

        if ($qtdIni > 0) {
            $tx->prepare(
                "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, criado_por_id)
                 VALUES (?, 'ENTRADA', ?, 0, ?, 'Cadastro inicial da peça', ?)"
            )->execute([$pid, $qtdIni, $qtdIni, $usuarioId]);
        }

        foreach ($fotos as $idx => $f) {
            $url = (string)($f['dataUrl'] ?? $f['data_url'] ?? $f['url'] ?? '');
            $thumbUrl = $f['thumbDataUrl'] ?? $f['thumb_data_url'] ?? null;
            if (str_starts_with($url, 'data:image/')) {
                $saved = salvarFotoProdutoDisco($pid, $url, is_string($thumbUrl) ? $thumbUrl : null);
                $tx->prepare('INSERT INTO produto_fotos (produto_id, url, thumb_url, ordem) VALUES (?, ?, ?, ?)')
                    ->execute([$pid, $saved['url'], $saved['thumb_url'], $idx + 1]);
            }
        }

        registrarAuditoria($tx, $usuarioId, 'produtos', $pid, 'CRIAR_PRODUTO', null, ['codigo' => $codigo, 'descricao' => $descricao]);
        return $pid;
    });

    return obterProdutoDetalhado($pdo, $prodId, $papel);
}

function atualizarProduto(PDO $pdo, int $produtoId, array $input, int $usuarioId, string $papel): array
{
    withTransaction($pdo, function (PDO $tx) use ($produtoId, $input, $usuarioId): void {
        $stmt = $tx->prepare('SELECT * FROM produtos WHERE id = ?');
        $stmt->execute([$produtoId]);
        $atual = $stmt->fetch();
        if (!$atual) {
            throw new RuntimeException('Peça não encontrada.');
        }

        $codigo = trim((string)($input['codigo'] ?? $atual['codigo']));
        $dup = $tx->prepare('SELECT id FROM produtos WHERE LOWER(codigo) = LOWER(?) AND id != ? LIMIT 1');
        $dup->execute([$codigo, $produtoId]);
        if ($dup->fetch()) {
            throw new InvalidArgumentException("Já existe outra peça com o código \"{$codigo}\".");
        }

        $tipoNome = trim((string)($input['tipo_peca_nome'] ?? $atual['tipo_peca_nome']));
        $tipoRow = criarTipoPeca($tx, $tipoNome);
        $precoCusto = array_key_exists('preco_custo_centavos', $input)
            ? ($input['preco_custo_centavos'] !== null && $input['preco_custo_centavos'] !== '' ? (int)$input['preco_custo_centavos'] : null)
            : $atual['preco_custo_centavos'];

        $tx->prepare(
            'UPDATE produtos SET codigo = ?, tipo_peca_id = ?, tipo_peca_nome = ?, descricao = ?,
             tamanho = ?, cor = ?, tecido = ?, marca = ?, preco_venda_centavos = ?, preco_custo_centavos = ?,
             estoque_minimo = ?, localizacao = ?, observacoes = ?
             WHERE id = ?'
        )->execute([
            $codigo,
            (int)$tipoRow['id'],
            $tipoRow['nome'],
            trim((string)($input['descricao'] ?? $atual['descricao'])),
            trim((string)($input['tamanho'] ?? $atual['tamanho'])) ?: 'Único',
            trim((string)($input['cor'] ?? $atual['cor'])),
            $input['tecido'] ?? $atual['tecido'],
            $input['marca'] ?? $atual['marca'],
            (int)($input['preco_venda_centavos'] ?? $atual['preco_venda_centavos']),
            $precoCusto,
            max(0, (int)($input['estoque_minimo'] ?? $atual['estoque_minimo'])),
            $input['localizacao'] ?? $atual['localizacao'],
            $input['observacoes'] ?? $atual['observacoes'],
            $produtoId,
        ]);

        if (isset($input['fotos_novas']) || isset($input['fotos_mantidas_ids'])) {
            $mantidasIds = array_map('intval', is_array($input['fotos_mantidas_ids'] ?? null) ? $input['fotos_mantidas_ids'] : []);
            $novas = is_array($input['fotos_novas'] ?? null) ? $input['fotos_novas'] : [];
            if (count($mantidasIds) + count($novas) > 3) {
                throw new InvalidArgumentException('Máximo de 3 fotos por peça.');
            }
            $antFotos = $tx->prepare('SELECT * FROM produto_fotos WHERE produto_id = ? ORDER BY ordem ASC, id ASC');
            $antFotos->execute([$produtoId]);
            $ordem = 1;
            foreach ($antFotos->fetchAll() as $af) {
                if (!in_array((int)$af['id'], $mantidasIds, true)) {
                    removerFotoProdutoDisco($af['url'], $af['thumb_url']);
                    $tx->prepare('DELETE FROM produto_fotos WHERE id = ?')->execute([(int)$af['id']]);
                } else {
                    $tx->prepare('UPDATE produto_fotos SET ordem = ? WHERE id = ?')->execute([$ordem++, (int)$af['id']]);
                }
            }
            foreach ($novas as $f) {
                $dataUrl = (string)($f['dataUrl'] ?? $f['data_url'] ?? '');
                $thumbUrl = $f['thumbDataUrl'] ?? $f['thumb_data_url'] ?? null;
                if (str_starts_with($dataUrl, 'data:image/')) {
                    $saved = salvarFotoProdutoDisco($produtoId, $dataUrl, is_string($thumbUrl) ? $thumbUrl : null);
                    $tx->prepare('INSERT INTO produto_fotos (produto_id, url, thumb_url, ordem) VALUES (?, ?, ?, ?)')
                        ->execute([$produtoId, $saved['url'], $saved['thumb_url'], $ordem++]);
                }
            }
        } elseif (isset($input['fotos']) && is_array($input['fotos'])) {
            if (count($input['fotos']) > 3) {
                throw new InvalidArgumentException('Máximo de 3 fotos por peça.');
            }
            $antFotos = $tx->prepare('SELECT * FROM produto_fotos WHERE produto_id = ?');
            $antFotos->execute([$produtoId]);
            $urlsMantidas = [];
            foreach ($input['fotos'] as $f) {
                if (!empty($f['url']) && !str_starts_with((string)$f['url'], 'data:')) {
                    $urlsMantidas[] = $f['url'];
                }
            }
            foreach ($antFotos->fetchAll() as $af) {
                if (!in_array($af['url'], $urlsMantidas, true)) {
                    removerFotoProdutoDisco($af['url'], $af['thumb_url']);
                }
            }
            $tx->prepare('DELETE FROM produto_fotos WHERE produto_id = ?')->execute([$produtoId]);
            foreach ($input['fotos'] as $idx => $f) {
                $dataUrl = (string)($f['dataUrl'] ?? $f['data_url'] ?? '');
                $thumbUrl = $f['thumbDataUrl'] ?? $f['thumb_data_url'] ?? null;
                if (str_starts_with($dataUrl, 'data:image/')) {
                    $saved = salvarFotoProdutoDisco($produtoId, $dataUrl, is_string($thumbUrl) ? $thumbUrl : null);
                    $tx->prepare('INSERT INTO produto_fotos (produto_id, url, thumb_url, ordem) VALUES (?, ?, ?, ?)')
                        ->execute([$produtoId, $saved['url'], $saved['thumb_url'], $idx + 1]);
                } elseif (!empty($f['url'])) {
                    $tx->prepare('INSERT INTO produto_fotos (produto_id, url, thumb_url, ordem) VALUES (?, ?, ?, ?)')
                        ->execute([$produtoId, $f['url'], $f['thumb_url'] ?? $f['url'], $idx + 1]);
                }
            }
        }

        registrarAuditoria($tx, $usuarioId, 'produtos', $produtoId, 'ATUALIZAR_PRODUTO');
    });

    return obterProdutoDetalhado($pdo, $produtoId, $papel);
}

function ajustarEstoqueProduto(PDO $pdo, int $produtoId, array $input, int $usuarioId, string $papel): array
{
    $tipo = strtoupper(trim((string)($input['tipo'] ?? 'AJUSTE')));
    $delta = (int)($input['quantidade_delta'] ?? $input['delta'] ?? 0);
    $motivo = trim((string)($input['motivo'] ?? ''));
    if ($delta === 0 || $motivo === '') {
        throw new InvalidArgumentException('Informe a quantidade e o motivo obrigatório do ajuste.');
    }

    withTransaction($pdo, function (PDO $tx) use ($produtoId, $tipo, $delta, $motivo, $usuarioId): void {
        $stmt = $tx->prepare('SELECT quantidade_atual, status FROM produtos WHERE id = ?');
        $stmt->execute([$produtoId]);
        $p = $stmt->fetch();
        if (!$p) {
            throw new RuntimeException('Peça não encontrada.');
        }
        $ant = (int)$p['quantidade_atual'];
        $post = $ant + $delta;
        if ($post < 0) {
            throw new InvalidArgumentException('ESTOQUE_NEGATIVO: O ajuste não pode deixar o saldo menor que zero.');
        }
        $novoStatus = $p['status'] === 'INATIVA' ? 'INATIVA' : ($post === 0 ? 'VENDIDA' : 'DISPONIVEL');
        $tx->prepare('UPDATE produtos SET quantidade_atual = ?, status = ? WHERE id = ?')->execute([$post, $novoStatus, $produtoId]);
        $tx->prepare(
            'INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, criado_por_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        )->execute([$produtoId, $tipo, $delta, $ant, $post, $motivo, $usuarioId]);
    });

    return obterProdutoDetalhado($pdo, $produtoId, $papel);
}

function reservarProduto(PDO $pdo, int $produtoId, int $clienteId, ?string $obs, int $usuarioId, string $papel): array
{
    withTransaction($pdo, function (PDO $tx) use ($produtoId, $clienteId, $obs, $usuarioId): void {
        $stmt = $tx->prepare('SELECT status, quantidade_atual FROM produtos WHERE id = ?');
        $stmt->execute([$produtoId]);
        $p = $stmt->fetch();
        if (!$p || (int)$p['quantidade_atual'] <= 0 || $p['status'] !== 'DISPONIVEL') {
            throw new InvalidArgumentException('Somente peças disponíveis com saldo em estoque podem ser reservadas.');
        }
        $tx->prepare("UPDATE produtos SET status = 'RESERVADA' WHERE id = ?")->execute([$produtoId]);
        $tx->prepare("INSERT INTO reservas_produto (produto_id, cliente_id, observacoes, status, criado_por_id) VALUES (?, ?, ?, 'ATIVA', ?)")
            ->execute([$produtoId, $clienteId, $obs, $usuarioId]);
    });
    return obterProdutoDetalhado($pdo, $produtoId, $papel);
}

function liberarReservaProduto(PDO $pdo, int $produtoId, int $usuarioId, string $papel): array
{
    withTransaction($pdo, function (PDO $tx) use ($produtoId): void {
        $tx->prepare("UPDATE reservas_produto SET status = 'LIBERADA', encerrado_em = NOW() WHERE produto_id = ? AND status = 'ATIVA'")
            ->execute([$produtoId]);
        $tx->prepare("UPDATE produtos SET status = CASE WHEN quantidade_atual > 0 THEN 'DISPONIVEL' ELSE 'VENDIDA' END WHERE id = ? AND status = 'RESERVADA'")
            ->execute([$produtoId]);
    });
    return obterProdutoDetalhado($pdo, $produtoId, $papel);
}

function alternarAtivoProduto(PDO $pdo, int $produtoId, bool $ativo, int $usuarioId, string $papel): array
{
    $stmt = $pdo->prepare('SELECT quantidade_atual FROM produtos WHERE id = ?');
    $stmt->execute([$produtoId]);
    $qtd = (int)$stmt->fetchColumn();
    $novoStatus = $ativo ? ($qtd > 0 ? 'DISPONIVEL' : 'VENDIDA') : 'INATIVA';
    $pdo->prepare('UPDATE produtos SET status = ? WHERE id = ?')->execute([$novoStatus, $produtoId]);
    registrarAuditoria($pdo, $usuarioId, 'produtos', $produtoId, $ativo ? 'REATIVAR_PRODUTO' : 'INATIVAR_PRODUTO');
    return obterProdutoDetalhado($pdo, $produtoId, $papel);
}

function excluirProduto(PDO $pdo, int $produtoId, int $usuarioId): array
{
    $vinc = $pdo->prepare('SELECT COUNT(*) FROM venda_itens WHERE produto_id = ?');
    $vinc->execute([$produtoId]);
    if ((int)$vinc->fetchColumn() > 0) {
        throw new InvalidArgumentException('Esta peça já possui venda registrada. Apenas inative a peça.');
    }
    $fotos = $pdo->prepare('SELECT url, thumb_url FROM produto_fotos WHERE produto_id = ?');
    $fotos->execute([$produtoId]);
    foreach ($fotos->fetchAll() as $f) {
        removerFotoProdutoDisco($f['url'], $f['thumb_url']);
    }
    $pdo->prepare('DELETE FROM estoque_movimentos WHERE produto_id = ?')->execute([$produtoId]);
    $pdo->prepare('DELETE FROM produtos WHERE id = ?')->execute([$produtoId]);
    registrarAuditoria($pdo, $usuarioId, 'produtos', $produtoId, 'EXCLUIR_PRODUTO');
    return ['ok' => true];
}

function registrarPagamentoVendaInterno(PDO $tx, array $params): void
{
    $vendaId = (int)$params['venda_id'];
    $linhas = $params['linhas'] ?? [];
    $chaveBase = $params['chave_idempotencia'] ?? null;
    $usuarioId = (int)$params['usuario_id'];

    if ($chaveBase !== null) {
        $dup = $tx->prepare('SELECT id FROM pagamentos_recebidos WHERE chave_idempotencia = ? LIMIT 1');
        $dup->execute([$chaveBase . '_0']);
        if ($dup->fetch()) return;
    }

    $vStmt = $tx->prepare('SELECT * FROM vendas_produtos WHERE id = ?');
    $vStmt->execute([$vendaId]);
    $venda = $vStmt->fetch();
    $lStmt = $tx->prepare('SELECT * FROM lancamentos WHERE venda_produto_id = ? LIMIT 1');
    $lStmt->execute([$vendaId]);
    $lanc = $lStmt->fetch();

    $catTaxaId = (int)($tx->query("SELECT id FROM categorias_financeiras WHERE codigo_interno = 'DESP_TAXA_CARTAO' LIMIT 1")->fetchColumn() ?: 1);
    $grupoMisto = count($linhas) > 1 ? gerarTokenAleatorio(8) : null;

    foreach ($linhas as $idx => $pg) {
        $valor = (int)($pg['valor_centavos'] ?? 0);
        if ($valor <= 0) continue;

        $formaId = (int)$pg['forma_pagamento_id'];
        $fStmt = $tx->prepare('SELECT * FROM formas_pagamento WHERE id = ?');
        $fStmt->execute([$formaId]);
        $forma = $fStmt->fetch();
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
        $dataBaixa = substr((string)($pg['data_baixa'] ?? date('Y-m-d')), 0, 10);
        $numRecibo = (int)$tx->query('SELECT COALESCE(MAX(numero_recibo), 0) FROM pagamentos_recebidos')->fetchColumn() + 1;
        $chaveItem = $chaveBase !== null ? "{$chaveBase}_{$idx}" : null;

        $tx->prepare(
            'INSERT INTO pagamentos_recebidos (
                numero_recibo, venda_produto_id, tipo_parcela, grupo_pagamento_misto_id,
                forma_pagamento_id, conta_financeira_id, parcelas_cartao,
                valor_bruto_centavos, taxa_centavos, valor_liquido_centavos,
                data_baixa, data_prevista_credito, observacoes, comprovante_url, comprovante_nome,
                chave_idempotencia, recebido_por_id
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $numRecibo,
            $vendaId,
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
            $pg['comprovante_url'] ?? null,
            $pg['comprovante_nome'] ?? null,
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
            $pg['comprovante_url'] ?? null,
            $pg['comprovante_nome'] ?? null,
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
            "Recibo #{$numRecibo} — Venda #{$venda['numero_venda']} [{$forma['nome']}]",
            $pgId,
            $baixaId,
            $dataBaixa,
            $usuarioId,
        ]);

        if ($calc['taxa_centavos'] > 0) {
            $tx->prepare(
                "INSERT INTO lancamentos (
                    tipo, natureza, origem, venda_produto_id, categoria_id, descricao,
                    valor_total_centavos, valor_ja_pago_centavos, data_competencia, data_vencimento, data_baixa, status, criado_por_id
                 ) VALUES ('DESPESA', 'VARIAVEL', 'TAXA_CARTAO', ?, ?, ?, ?, ?, ?, ?, ?, 'PAGO', ?)"
            )->execute([
                $vendaId, $catTaxaId,
                "Taxa {$forma['nome']} — Recibo #{$numRecibo} (Venda #{$venda['numero_venda']})",
                $calc['taxa_centavos'], $calc['taxa_centavos'],
                $dataBaixa, $dataBaixa, $dataBaixa, $usuarioId,
            ]);
        }
    }

    $somaPago = (int)$tx->query("SELECT COALESCE(SUM(valor_bruto_centavos), 0) FROM pagamentos_recebidos WHERE venda_produto_id = {$vendaId} AND estornado = 0")->fetchColumn();
    $stVenda = $somaPago >= (int)$venda['total_centavos'] ? 'QUITADA' : ($somaPago > 0 ? 'PARCIAL' : 'ABERTA');
    $tx->prepare('UPDATE vendas_produtos SET valor_pago_centavos = ?, status = ? WHERE id = ?')->execute([$somaPago, $stVenda, $vendaId]);

    $stLanc = calcularStatusLancamento((int)$lanc['valor_total_centavos'], $somaPago, $lanc['data_vencimento']);
    $tx->prepare('UPDATE lancamentos SET valor_ja_pago_centavos = ?, status = ?, data_baixa = CURRENT_DATE WHERE id = ?')
        ->execute([$somaPago, $stLanc, (int)$lanc['id']]);
}

function criarVendaProduto(PDO $pdo, array $input, int $usuarioId): array
{
    $itens = $input['itens'] ?? [];
    if (!is_array($itens) || count($itens) === 0) {
        throw new InvalidArgumentException('Adicione pelo menos 1 peça na venda.');
    }

    if (!empty($input['chave_idempotencia'])) {
        $dup = $pdo->prepare('SELECT id FROM vendas_produtos WHERE chave_idempotencia = ? LIMIT 1');
        $dup->execute([trim((string)$input['chave_idempotencia'])]);
        if ($row = $dup->fetch()) {
            return obterVendaProdutoDetalhada($pdo, (int)$row['id']);
        }
    }

    $vendaId = withTransaction($pdo, function (PDO $tx) use ($input, $itens, $usuarioId): int {
        $clienteId = !empty($input['cliente_id']) ? (int)$input['cliente_id'] : null;
        $clienteNome = 'Cliente avulso';
        if ($clienteId !== null) {
            $cStmt = $tx->prepare('SELECT nome FROM clientes WHERE id = ?');
            $cStmt->execute([$clienteId]);
            $clienteNome = (string)($cStmt->fetchColumn() ?: throw new RuntimeException('Cliente não encontrado.'));
        }

        $subtotal = 0;
        $itensProc = [];
        foreach ($itens as $it) {
            $qtd = max(1, (int)($it['quantidade'] ?? 1));
            $precoUnit = max(0, (int)($it['preco_unitario_centavos'] ?? 0));
            if ($precoUnit <= 0) {
                throw new InvalidArgumentException('Todos os itens da venda devem ter valor maior que zero.');
            }
            $origem = ($it['origem_item'] ?? 'ESTOQUE') === 'AVULSO' ? 'AVULSO' : 'ESTOQUE';

            if ($origem === 'ESTOQUE') {
                $pid = (int)($it['produto_id'] ?? 0);
                $pStmt = $tx->prepare(
                    "SELECT p.*, r.cliente_id AS reserva_cliente_id, c.nome AS reserva_cliente_nome
                     FROM produtos p
                     LEFT JOIN reservas_produto r ON r.produto_id = p.id AND r.status = 'ATIVA'
                     LEFT JOIN clientes c ON c.id = r.cliente_id
                     WHERE p.id = ?"
                );
                $pStmt->execute([$pid]);
                $p = $pStmt->fetch();
                if (!$p) throw new RuntimeException('Produto do estoque não encontrado.');
                if ((int)$p['quantidade_atual'] < $qtd) {
                    throw new InvalidArgumentException("ESTOQUE_INSUFICIENTE: A peça \"{$p['codigo']}\" possui apenas {$p['quantidade_atual']} unidade(s).");
                }
                if ($p['status'] === 'RESERVADA' && ((int)$p['reserva_cliente_id'] !== (int)$clienteId) && empty($input['confirmar_venda_reservada_outro_cliente'])) {
                    throw new InvalidArgumentException("PRODUTO_RESERVADO_OUTRO_CLIENTE: A peça \"{$p['codigo']}\" está reservada para {$p['reserva_cliente_nome']}.");
                }
                $sub = $precoUnit * $qtd;
                $subtotal += $sub;
                $itensProc[] = [
                    'produto_id' => $pid,
                    'origem_item' => 'ESTOQUE',
                    'codigo_snapshot' => $p['codigo'],
                    'tipo_peca_nome' => $p['tipo_peca_nome'],
                    'descricao' => $p['descricao'],
                    'tamanho' => $p['tamanho'] ?: 'Único',
                    'quantidade' => $qtd,
                    'preco_unitario_centavos' => $precoUnit,
                    'subtotal_centavos' => $sub,
                ];
            } else {
                $tipoNome = trim((string)($it['tipo_peca_nome'] ?? ''));
                $desc = trim((string)($it['descricao'] ?? ''));
                if ($tipoNome === '' || $desc === '') {
                    throw new InvalidArgumentException('Informe tipo de peça e descrição do item avulso.');
                }
                $tipoRow = criarTipoPeca($tx, $tipoNome);
                $codigoAv = trim((string)($it['codigo'] ?? ''));
                if ($codigoAv === '') {
                    $seq = (int)$tx->query('SELECT COUNT(*) FROM produtos')->fetchColumn() + 1;
                    $codigoAv = 'P' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
                    while (true) {
                        $chk = $tx->prepare('SELECT id FROM produtos WHERE LOWER(codigo) = LOWER(?) LIMIT 1');
                        $chk->execute([$codigoAv]);
                        if (!$chk->fetch()) break;
                        $seq++;
                        $codigoAv = 'P' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);
                    }
                } else {
                    $chk = $tx->prepare('SELECT id FROM produtos WHERE LOWER(codigo) = LOWER(?) LIMIT 1');
                    $chk->execute([$codigoAv]);
                    if ($chk->fetch()) {
                        throw new InvalidArgumentException("Já existe uma peça cadastrada com o código \"{$codigoAv}\".");
                    }
                }

                $tx->prepare(
                    "INSERT INTO produtos (codigo, tipo_peca_id, tipo_peca_nome, descricao, tamanho, cor, preco_venda_centavos, quantidade_atual, estoque_minimo, status, criado_por_id)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'DISPONIVEL', ?)"
                )->execute([
                    $codigoAv,
                    (int)$tipoRow['id'],
                    $tipoRow['nome'],
                    $desc,
                    trim((string)($it['tamanho'] ?? 'Único')) ?: 'Único',
                    trim((string)($it['cor'] ?? '')),
                    $precoUnit,
                    $qtd,
                    $usuarioId,
                ]);
                $novoPid = (int)$tx->lastInsertId();
                $tx->prepare(
                    "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, criado_por_id)
                     VALUES (?, 'ENTRADA', ?, 0, ?, 'Cadastro na venda (item avulso)', ?)"
                )->execute([$novoPid, $qtd, $qtd, $usuarioId]);

                $sub = $precoUnit * $qtd;
                $subtotal += $sub;
                $itensProc[] = [
                    'produto_id' => $novoPid,
                    'origem_item' => 'AVULSO',
                    'codigo_snapshot' => $codigoAv,
                    'tipo_peca_nome' => $tipoRow['nome'],
                    'descricao' => $desc,
                    'tamanho' => trim((string)($it['tamanho'] ?? 'Único')) ?: 'Único',
                    'quantidade' => $qtd,
                    'preco_unitario_centavos' => $precoUnit,
                    'subtotal_centavos' => $sub,
                ];
            }
        }

        $descTipo = strtoupper((string)($input['desconto_tipo'] ?? 'NENHUM'));
        $descVal = max(0, (int)($input['desconto_valor'] ?? 0));
        $desconto = 0;
        if ($descTipo === 'VALOR') $desconto = min($subtotal, $descVal);
        elseif ($descTipo === 'PERCENTUAL') $desconto = (int)round(($subtotal * min(100, $descVal)) / 100.0);
        $total = max(0, $subtotal - $desconto);

        $pagamentos = array_values(array_filter($input['pagamentos'] ?? [], static fn($p) => (int)($p['valor_centavos'] ?? 0) > 0));
        $somaPgtos = array_sum(array_map(static fn($p) => (int)$p['valor_centavos'], $pagamentos));
        if ($clienteId === null && $somaPgtos !== $total) {
            throw new InvalidArgumentException('VENDA_AVULSA_EXIGE_QUITACAO: Na venda sem cliente (balcão), o valor pago no ato deve ser igual ao total da venda.');
        }

        $numVenda = (int)$tx->query('SELECT COALESCE(MAX(numero_venda), 0) FROM vendas_produtos')->fetchColumn() + 1;
        $dataVenc = substr((string)($input['data_vencimento'] ?? date('Y-m-d')), 0, 10);

        $tx->prepare(
            "INSERT INTO vendas_produtos (
                numero_venda, cliente_id, cliente_avulso_nome, subtotal_centavos, desconto_centavos,
                total_centavos, valor_pago_centavos, data_vencimento, status, observacoes, vendedor_id, chave_idempotencia
             ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'ABERTA', ?, ?, ?)"
        )->execute([
            $numVenda,
            $clienteId,
            $clienteId === null ? 'Cliente avulso' : null,
            $subtotal,
            $desconto,
            $total,
            $dataVenc,
            $input['observacoes'] ?? null,
            $usuarioId,
            $input['chave_idempotencia'] ?? null,
        ]);
        $vid = (int)$tx->lastInsertId();

        foreach ($itensProc as $idx => $ip) {
            $tx->prepare(
                'INSERT INTO venda_itens (venda_id, produto_id, origem_item, codigo_snapshot, tipo_peca_nome, descricao, tamanho, quantidade, preco_unitario_centavos, subtotal_centavos, ordem)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            )->execute([
                $vid, $ip['produto_id'], $ip['origem_item'], $ip['codigo_snapshot'],
                $ip['tipo_peca_nome'], $ip['descricao'], $ip['tamanho'],
                $ip['quantidade'], $ip['preco_unitario_centavos'], $ip['subtotal_centavos'], $idx + 1,
            ]);

            if (!empty($ip['produto_id'])) {
                $pid = (int)$ip['produto_id'];
                $saldoAnt = (int)$tx->query("SELECT quantidade_atual FROM produtos WHERE id = {$pid}")->fetchColumn();
                $saldoPost = $saldoAnt - $ip['quantidade'];
                if ($saldoPost < 0) throw new InvalidArgumentException('Saldo de estoque insuficiente.');
                $tx->prepare("UPDATE reservas_produto SET status = 'CONCLUIDA', encerrado_em = NOW() WHERE produto_id = ? AND status = 'ATIVA'")->execute([$pid]);
                $stProd = $saldoPost === 0 ? 'VENDIDA' : 'DISPONIVEL';
                $tx->prepare('UPDATE produtos SET quantidade_atual = ?, status = ? WHERE id = ?')->execute([$saldoPost, $stProd, $pid]);
                $tx->prepare(
                    "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, venda_id, criado_por_id)
                     VALUES (?, 'VENDA', ?, ?, ?, ?, ?, ?)"
                )->execute([$pid, -$ip['quantidade'], $saldoAnt, $saldoPost, "Venda #{$numVenda}", $vid, $usuarioId]);
            }
        }

        $catId = (int)($tx->query("SELECT id FROM categorias_financeiras WHERE codigo_interno = 'REC_VENDA_PRONTA' LIMIT 1")->fetchColumn() ?: 1);
        $stLanc = calcularStatusLancamento($total, 0, $dataVenc);
        $tx->prepare(
            "INSERT INTO lancamentos (tipo, natureza, origem, venda_produto_id, categoria_id, descricao, valor_total_centavos, valor_ja_pago_centavos, data_competencia, data_vencimento, status, criado_por_id)
             VALUES ('RECEITA', 'VARIAVEL', 'PRODUTO_VENDA', ?, ?, ?, ?, 0, CURRENT_DATE, ?, ?, ?)"
        )->execute([$vid, $catId, "Venda #{$numVenda} — {$clienteNome}", $total, $dataVenc, $stLanc, $usuarioId]);

        if (count($pagamentos) > 0) {
            registrarPagamentoVendaInterno($tx, [
                'venda_id' => $vid,
                'linhas' => $pagamentos,
                'chave_idempotencia' => !empty($input['chave_idempotencia']) ? $input['chave_idempotencia'] . '_pg' : null,
                'usuario_id' => $usuarioId,
            ]);
        }

        registrarAuditoria($tx, $usuarioId, 'vendas_produtos', $vid, 'CRIAR_VENDA_PRODUTO', null, ['numero_venda' => $numVenda, 'total_centavos' => $total]);
        return $vid;
    });

    return obterVendaProdutoDetalhada($pdo, $vendaId);
}

function registrarBaixaVendaProduto(PDO $pdo, int $vendaId, array $input, int $usuarioId): array
{
    withTransaction($pdo, function (PDO $tx) use ($vendaId, $input, $usuarioId): void {
        registrarPagamentoVendaInterno($tx, [
            'venda_id' => $vendaId,
            'linhas' => $input['linhas'] ?? [],
            'chave_idempotencia' => $input['chave_idempotencia'] ?? null,
            'usuario_id' => $usuarioId,
        ]);
    });
    return obterVendaProdutoDetalhada($pdo, $vendaId);
}

function cancelarVendaProduto(PDO $pdo, int $vendaId, string $motivo, int $usuarioId): array
{
    $m = trim($motivo);
    if ($m === '') {
        throw new InvalidArgumentException('Informe o motivo do cancelamento.');
    }

    withTransaction($pdo, function (PDO $tx) use ($vendaId, $m, $usuarioId): void {
        $vStmt = $tx->prepare('SELECT * FROM vendas_produtos WHERE id = ?');
        $vStmt->execute([$vendaId]);
        $venda = $vStmt->fetch();
        if (!$venda) throw new RuntimeException('Venda não encontrada.');
        if ($venda['status'] === 'CANCELADA') throw new InvalidArgumentException('Venda já cancelada.');

        $itensStmt = $tx->prepare('SELECT * FROM venda_itens WHERE venda_id = ?');
        $itensStmt->execute([$vendaId]);
        foreach ($itensStmt->fetchAll() as $it) {
            if (!empty($it['produto_id'])) {
                $pid = (int)$it['produto_id'];
                $saldoAnt = (int)$tx->query("SELECT quantidade_atual FROM produtos WHERE id = {$pid}")->fetchColumn();
                $saldoPost = $saldoAnt + (int)$it['quantidade'];
                $tx->prepare("UPDATE produtos SET quantidade_atual = ?, status = CASE WHEN status = 'INATIVA' THEN 'INATIVA' ELSE 'DISPONIVEL' END WHERE id = ?")
                    ->execute([$saldoPost, $pid]);
                $tx->prepare(
                    "INSERT INTO estoque_movimentos (produto_id, tipo, quantidade_delta, saldo_anterior, saldo_posterior, motivo, venda_id, criado_por_id)
                     VALUES (?, 'CANCELAMENTO_VENDA', ?, ?, ?, ?, ?, ?)"
                )->execute([$pid, (int)$it['quantidade'], $saldoAnt, $saldoPost, "Cancelamento Venda #{$venda['numero_venda']}: {$m}", $vendaId, $usuarioId]);
            }
        }

        $pgsStmt = $tx->prepare('SELECT * FROM pagamentos_recebidos WHERE venda_produto_id = ? AND estornado = 0');
        $pgsStmt->execute([$vendaId]);
        foreach ($pgsStmt->fetchAll() as $pg) {
            $tx->prepare('UPDATE pagamentos_recebidos SET estornado = 1, estornado_em = NOW(), motivo_estorno = ? WHERE id = ?')
                ->execute(["Cancelamento Venda #{$venda['numero_venda']}: {$m}", (int)$pg['id']]);
            $tx->prepare('UPDATE lancamento_baixas SET estornado = 1 WHERE pagamento_recebido_id = ?')->execute([(int)$pg['id']]);
            $tx->prepare(
                "INSERT INTO caixa_movimentos (conta_financeira_id, tipo, origem, valor_centavos, descricao, pagamento_recebido_id, data_baixa, criado_por_id)
                 VALUES (?, 'ESTORNO', 'RECEBIMENTO_OS', ?, ?, ?, CURRENT_DATE, ?)"
            )->execute([(int)$pg['conta_financeira_id'], (int)$pg['valor_liquido_centavos'], "Estorno Venda #{$venda['numero_venda']} (Recibo #{$pg['numero_recibo']})", (int)$pg['id'], $usuarioId]);
        }

        $tx->prepare("UPDATE lancamentos SET status = 'CANCELADO', cancelado_em = NOW(), motivo_cancelamento = ? WHERE venda_produto_id = ? AND status != 'CANCELADO'")
            ->execute(["Cancelamento Venda #{$venda['numero_venda']}: {$m}", $vendaId]);
        $tx->prepare("UPDATE vendas_produtos SET status = 'CANCELADA', cancelado_em = NOW(), motivo_cancelamento = ?, cancelado_por_id = ? WHERE id = ?")
            ->execute([$m, $usuarioId, $vendaId]);
    });

    return obterVendaProdutoDetalhada($pdo, $vendaId);
}

function listarVendasProdutos(PDO $pdo, array $filtros = []): array
{
    $rows = $pdo->query(
        "SELECT v.*,
                COALESCE(c.nome, v.cliente_avulso_nome, 'Cliente avulso') AS cliente_nome,
                c.telefone_whatsapp AS cliente_telefone,
                c.cpf_cnpj AS cliente_cpf_cnpj,
                u.nome AS vendedor_nome,
                DATE_FORMAT(v.data_venda, '%Y-%m-%d') AS data_venda_iso,
                DATE_FORMAT(v.data_venda, '%d/%m/%Y') AS data_venda_br,
                DATE_FORMAT(v.data_vencimento, '%d/%m/%Y') AS data_vencimento_br
         FROM vendas_produtos v
         LEFT JOIN clientes c ON c.id = v.cliente_id
         LEFT JOIN usuarios u ON u.id = v.vendedor_id
         ORDER BY v.id DESC"
    )->fetchAll();

    $itensRows = $pdo->query('SELECT * FROM venda_itens ORDER BY venda_id ASC, ordem ASC, id ASC')->fetchAll();
    $itensPorVenda = [];
    foreach ($itensRows as $ir) {
        $itensPorVenda[(int)$ir['venda_id']][] = $ir;
    }

    $statusFiltro = isset($filtros['status']) && $filtros['status'] !== '' && $filtros['status'] !== 'TODOS'
        ? strtoupper(trim((string)$filtros['status']))
        : null;
    $busca = isset($filtros['busca']) ? trim((string)$filtros['busca']) : '';
    $buscaNorm = normalizarTextoBusca($busca);

    $res = [];
    foreach ($rows as $v) {
        $id = (int)$v['id'];
        $itens = $itensPorVenda[$id] ?? [];
        $total = (int)$v['total_centavos'];
        $pago = (int)$v['valor_pago_centavos'];
        $saldo = $v['status'] === 'CANCELADA' ? 0 : max(0, $total - $pago);
        $v['id'] = $id;
        $v['numero_venda'] = (int)$v['numero_venda'];
        $v['total_centavos'] = $total;
        $v['valor_pago_centavos'] = $pago;
        $v['saldo_centavos'] = $saldo;
        $v['itens'] = $itens;
        $v['itens_resumo'] = implode(' • ', array_map(static function ($it) {
            $cod = !empty($it['codigo_snapshot']) ? "[{$it['codigo_snapshot']}] " : '';
            $qtd = (int)$it['quantidade'] > 1 ? " ({$it['quantidade']}x)" : '';
            return "{$cod}{$it['tipo_peca_nome']}: {$it['descricao']}{$qtd}";
        }, $itens));

        if ($statusFiltro !== null && $v['status'] !== $statusFiltro) continue;
        if ($buscaNorm !== '') {
            if (!correspondeFiltroValor($busca, [$total, $pago, $saldo])) {
                $txt = normalizarTextoBusca(implode(' ', [
                    '#' . $v['numero_venda'], (string)$v['numero_venda'],
                    $v['cliente_nome'], $v['vendedor_nome'] ?? '',
                    $v['data_venda_br'], $v['itens_resumo'],
                    formatarCentavosParaBusca($total),
                ]));
                if (!str_contains($txt, $buscaNorm)) continue;
            }
        }
        $res[] = $v;
    }
    return $res;
}

function obterVendaProdutoDetalhada(PDO $pdo, int $vendaId): array
{
    $stmt = $pdo->prepare(
        "SELECT v.*,
                COALESCE(c.nome, v.cliente_avulso_nome, 'Cliente avulso') AS cliente_nome,
                c.telefone_whatsapp AS cliente_telefone,
                c.cpf_cnpj AS cliente_cpf_cnpj,
                u.nome AS vendedor_nome,
                DATE_FORMAT(v.data_venda, '%Y-%m-%d') AS data_venda_iso,
                DATE_FORMAT(v.data_venda, '%d/%m/%Y') AS data_venda_br,
                DATE_FORMAT(v.data_vencimento, '%d/%m/%Y') AS data_vencimento_br
         FROM vendas_produtos v
         LEFT JOIN clientes c ON c.id = v.cliente_id
         LEFT JOIN usuarios u ON u.id = v.vendedor_id
         WHERE v.id = ? LIMIT 1"
    );
    $stmt->execute([$vendaId]);
    $v = $stmt->fetch();
    if (!$v) throw new RuntimeException('Venda não encontrada.');

    $itensStmt = $pdo->prepare('SELECT * FROM venda_itens WHERE venda_id = ? ORDER BY ordem ASC, id ASC');
    $itensStmt->execute([$vendaId]);
    $pgStmt = $pdo->prepare(
        "SELECT p.*, fp.nome AS forma_pagamento_nome, cf.nome AS conta_financeira_nome,
                DATE_FORMAT(p.data_baixa, '%Y-%m-%d') AS data_baixa_iso
         FROM pagamentos_recebidos p
         JOIN formas_pagamento fp ON fp.id = p.forma_pagamento_id
         JOIN contas_financeiras cf ON cf.id = p.conta_financeira_id
         WHERE p.venda_produto_id = ?
         ORDER BY p.id DESC"
    );
    $pgStmt->execute([$vendaId]);

    $v['id'] = (int)$v['id'];
    $v['numero_venda'] = (int)$v['numero_venda'];
    $v['total_centavos'] = (int)$v['total_centavos'];
    $v['valor_pago_centavos'] = (int)$v['valor_pago_centavos'];
    $v['saldo_centavos'] = $v['status'] === 'CANCELADA' ? 0 : max(0, $v['total_centavos'] - $v['valor_pago_centavos']);
    $v['itens'] = $itensStmt->fetchAll();
    $v['pagamentos'] = $pgStmt->fetchAll();
    return $v;
}
