<?php
declare(strict_types=1);

require_once __DIR__ . '/connection.php';
require_once __DIR__ . '/../utils/crypto.php';

function runSchemaMysql(PDO $pdo): void
{
    $sql = file_get_contents(__DIR__ . '/schema_mysql.sql');
    if ($sql === false) {
        throw new RuntimeException('Não foi possível ler schema_mysql.sql');
    }
    // Executar cada statement separado por ;
    $statements = array_filter(
        array_map('trim', explode(";\n", str_replace("\r\n", "\n", $sql))),
        static fn(string $s) => $s !== '' && !str_starts_with($s, '--')
    );
    foreach ($statements as $stmt) {
        $pdo->exec($stmt);
    }
}

function runSeedMysql(PDO $pdo, bool $skipSampleClients = false): void
{
    // 1. Usuários padrão
    $countUsers = (int)$pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    if ($countUsers === 0) {
        $senhaHash = hashPassword('123456');
        $stmt = $pdo->prepare(
            'INSERT INTO usuarios (nome, email, senha_hash, papel, costureira, funcionario, ativo)
             VALUES (?, ?, ?, ?, ?, ?, 1)'
        );
        $stmt->execute(['Jucy Lima (Dona / Admin)', 'jucy@atelie.com', $senhaHash, 'ADMIN', 1, 0]);
        $stmt->execute(['Gerente do Ateliê', 'gerente@atelie.com', $senhaHash, 'GERENTE', 0, 1]);
        $stmt->execute(['Maria Costureira / Atendente', 'atendente@atelie.com', $senhaHash, 'ATENDENTE', 1, 1]);
    }

    // 2. Contas financeiras padrão
    $countContas = (int)$pdo->query('SELECT COUNT(*) FROM contas_financeiras')->fetchColumn();
    if ($countContas === 0) {
        $stmt = $pdo->prepare(
            'INSERT IGNORE INTO contas_financeiras (nome, tipo, saldo_inicial_centavos) VALUES (?, ?, 0)'
        );
        $stmt->execute(['Dinheiro em espécie (Cx. físico)', 'CAIXA_FISICO']);
        $stmt->execute(['Conta Mercado Pago', 'CARTEIRA_PIX']);
    }

    // 3. Categorias financeiras
    $categoriasPadrao = [
        ['REC_CONSERTO', 'Consertos e Ajustes', 'RECEITA', 'VARIAVEL', 1],
        ['REC_ENCOMENDA', 'Encomendas Sob Medida', 'RECEITA', 'VARIAVEL', 1],
        ['REC_VENDA_PRONTA', 'Venda de Peça Pronta', 'RECEITA', 'VARIAVEL', 1],
        ['REC_OUTROS', 'Outras Receitas', 'RECEITA', 'VARIAVEL', 1],
        ['DESP_TAXA_CARTAO', 'Taxas de Cartão / Maquininha', 'DESPESA', 'VARIAVEL', 1],
        ['DESP_MATERIAL', 'Tecidos, Linhas e Aviamentos', 'DESPESA', 'VARIAVEL', 0],
        ['DESP_ALUGUEL', 'Aluguel do Espaço', 'DESPESA', 'FIXA', 0],
        ['DESP_ENERGIA', 'Energia, Água e Internet', 'DESPESA', 'FIXA', 0],
        ['DESP_PESSOAL', 'Pagamento de Costureiras / Pessoal', 'DESPESA', 'FIXA', 0],
    ];
    $stmtCat = $pdo->prepare(
        'INSERT IGNORE INTO categorias_financeiras (codigo_interno, nome, tipo, natureza, sistema_padrao)
         VALUES (?, ?, ?, ?, ?)'
    );
    foreach ($categoriasPadrao as $c) {
        $stmtCat->execute($c);
    }

    // 4. Tipos de peça
    $tiposPeca = ['Vestido', 'Blusa', 'Saia', 'Calça', 'Conjunto', 'Macacão', 'Casaco', 'Acessório'];
    $stmtTipo = $pdo->prepare('INSERT IGNORE INTO tipos_peca (nome) VALUES (?)');
    foreach ($tiposPeca as $t) {
        $stmtTipo->execute([$t]);
    }

    // 5. Formas de pagamento
    $contasRows = $pdo->query('SELECT id, tipo FROM contas_financeiras')->fetchAll();
    $idCaixa = 1;
    $idPix = 1;
    $idBanco = 1;
    $idMaq = 1;
    foreach ($contasRows as $cr) {
        if ($cr['tipo'] === 'CAIXA_FISICO') $idCaixa = (int)$cr['id'];
        if ($cr['tipo'] === 'CARTEIRA_PIX') $idPix = (int)$cr['id'];
        if ($cr['tipo'] === 'CONTA_CORRENTE') $idBanco = (int)$cr['id'];
        if ($cr['tipo'] === 'MAQUININHA') $idMaq = (int)$cr['id'];
    }
    if ($idPix === 1 && count($contasRows) > 1) {
        foreach ($contasRows as $cr) {
            if ($cr['tipo'] === 'CARTEIRA_PIX') $idPix = (int)$cr['id'];
        }
    }
    $idBanco = $idBanco !== 1 ? $idBanco : $idCaixa;
    $idMaq = $idMaq !== 1 ? $idMaq : $idCaixa;

    $formas = [
        ['DINHEIRO', 'Dinheiro', 'DINHEIRO', 0.00, 0, 1, $idCaixa],
        ['PIX', 'PIX', 'PIX', 0.00, 0, 1, $idPix],
        ['CARTAO_DEBITO', 'Cartão de Débito', 'CARTAO_DEBITO', 1.99, 1, 1, $idMaq],
        ['CARTAO_CREDITO', 'Cartão de Crédito', 'CARTAO_CREDITO', 3.99, 30, 6, $idMaq],
        ['TRANSFERENCIA', 'Transferência Bancária', 'TRANSFERENCIA', 0.00, 0, 1, $idBanco],
        ['CREDIARIO', 'Fiado / Crediário da Casa', 'CREDIARIO', 0.00, 30, 3, $idCaixa],
    ];
    $stmtForma = $pdo->prepare(
        'INSERT IGNORE INTO formas_pagamento
         (codigo, nome, tipo, taxa_percentual, prazo_recebimento_dias, max_parcelas, conta_destino_padrao_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    foreach ($formas as $f) {
        $stmtForma->execute($f);
    }

    // 6. Config fiscal singleton
    $pdo->exec(
        "INSERT IGNORE INTO config_fiscal (
            id, fiscal_habilitado, razao_social, nome_fantasia, regime_tributario,
            codigo_servico_padrao, descricao_servico_padrao, aliquota_iss_padrao,
            ambiente, provedor_ativo, telefone_emitente, instagram_emitente
         ) VALUES (
            1, 0, 'Jucy Lima Ateliê', 'Jucy Lima Ateliê', 'MEI',
            '14.09', 'Alfaiataria, costura sob medida e consertos de vestuário', 0.00,
            'HOMOLOGACAO', 'FAKE_TESTE', '(86) 99909-2294', '@jucylima_atelie'
         )"
    );

    // 7. Permissões padrão por papel
    $permissoesPadrao = [
        'ADMIN' => [
            'atendimentos' => true, 'producao' => true, 'produtos' => true, 'clientes' => true,
            'despesas' => true, 'financeiro' => true, 'fiscal' => true, 'permissoes' => true,
        ],
        'GERENTE' => [
            'atendimentos' => true, 'producao' => true, 'produtos' => true, 'clientes' => true,
            'despesas' => true, 'financeiro' => true, 'fiscal' => true, 'permissoes' => false,
        ],
        'ATENDENTE' => [
            'atendimentos' => true, 'producao' => true, 'produtos' => true, 'clientes' => true,
            'despesas' => false, 'financeiro' => false, 'fiscal' => false, 'permissoes' => false,
        ],
    ];
    $stmtPerm = $pdo->prepare('INSERT IGNORE INTO permissoes_papeis (papel, modulos) VALUES (?, ?)');
    foreach ($permissoesPadrao as $papel => $mods) {
        $stmtPerm->execute([$papel, json_encode($mods, JSON_UNESCAPED_UNICODE)]);
    }

    // 8. Categorias de medidas padrão
    $stmtMed = $pdo->prepare("INSERT IGNORE INTO categorias_medidas (nome, unidade) VALUES (?, 'cm')");
    $stmtMed->execute(['Busto']);
    $stmtMed->execute(['Cintura']);
}
