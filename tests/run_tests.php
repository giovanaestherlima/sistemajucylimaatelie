<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit(1);
}

require_once __DIR__ . '/../config/env.php';
require_once __DIR__ . '/../db/connection.php';
require_once __DIR__ . '/../db/seed.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/../utils/money.php';
require_once __DIR__ . '/../utils/file_storage.php';
require_once __DIR__ . '/../utils/pdf_generator.php';
require_once __DIR__ . '/../services/AuthCadastrosService.php';
require_once __DIR__ . '/../services/AtendimentoService.php';
require_once __DIR__ . '/../services/FinanceiroService.php';
require_once __DIR__ . '/../services/ProdutosService.php';

function assertTrue(bool $cond, string $msg): void
{
    if (!$cond) {
        throw new RuntimeException("FALHA NO TESTE: {$msg}");
    }
}

$host = envOrDefault('DB_HOST', '127.0.0.1');
$port = envOrDefault('DB_PORT', '3306');
$user = envOrDefault('DB_USER', 'root');
$pass = envOrDefault('DB_PASS', '');
$testDb = 'atelie_jucy_php_test';

echo "Preparando banco de testes `{$testDb}`...\n";
$pdoRoot = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", $user, $pass, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);
$pdoRoot->exec("DROP DATABASE IF EXISTS `{$testDb}`");
$pdoRoot->exec("CREATE DATABASE `{$testDb}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

$_ENV['DB_NAME'] = $testDb;
putenv("DB_NAME={$testDb}");

$pdo = getPdoConnection();
runSchemaMysql($pdo);
runSeedMysql($pdo, true);

// 1. Login
$auth = autenticarUsuario($pdo, 'jucy@atelie.com', '123456');
assertTrue(!empty($auth['token']), 'Token JWT deve ser gerado no login.');
$adminId = (int)$auth['usuario']['id'];
echo "[OK] 1. Autenticação e JWT\n";

// 2. Cliente + Orçamento + Aprovação + PDF
$cliente = salvarCliente($pdo, ['nome' => 'Ana Teste PHP', 'telefone_whatsapp' => '86999990000'], $adminId);
$clienteId = (int)$cliente['id'];
$orc = criarOuAtualizarOrcamento($pdo, [
    'cliente_id' => $clienteId,
    'tipo' => 'SOB_MEDIDA',
    'data_entrega_prevista' => date('Y-m-d', strtotime('+7 days')),
    'itens' => [
        ['descricao' => 'Vestido Longo Seda', 'quantidade' => 1, 'valor_unitario_centavos' => 50000],
    ],
], $adminId);
$atendimentoId = (int)$orc['id'];
assertTrue($orc['status'] === 'ORCAMENTO', 'Status inicial deve ser ORCAMENTO.');

$aprovado = aprovarOrcamento($pdo, $atendimentoId, [], $adminId);
assertTrue($aprovado['status'] === 'APROVADO', 'Orçamento aprovado deve mudar para APROVADO.');

$pdfOrc = gerarPdfAtendimentoBuffer($aprovado, obterConfigFiscal($pdo));
assertTrue(str_starts_with($pdfOrc, '%PDF-'), 'PDF do orçamento deve iniciar com %PDF-.');
echo "[OK] 2. Cliente, Orçamento, Aprovação e PDF\n";

// 3. Baixa de recebimento + Estorno + Resumo Caixa
$catalogos = listarCatalogosFinanceiros($pdo);
$contaDinheiro = $catalogos['contas_financeiras'][0]['id'];
$formaPix = $catalogos['formas_pagamento'][0]['id'];

$aposBaixa = registrarRecebimento($pdo, $atendimentoId, [
    'linhas' => [
        [
            'valor_centavos' => 20000,
            'forma_pagamento_id' => $formaPix,
            'conta_financeira_id' => $contaDinheiro,
        ],
    ],
    'data_recebimento' => date('Y-m-d'),
], $adminId);
assertTrue((int)$aposBaixa['valor_pago_centavos'] === 20000, 'Valor pago deve ser 20000 centavos.');

$pagamentoId = (int)$aposBaixa['pagamentos'][0]['id'];
$resEstorno = estornarRecebimento($pdo, $pagamentoId, 'Teste de estorno', $adminId);
assertTrue(!empty($resEstorno['ok']), 'Estorno deve retornar ok=true.');
$aposEstorno = obterAtendimentoDetalhado($pdo, $atendimentoId);
assertTrue((int)$aposEstorno['valor_pago_centavos'] === 0, 'Após estorno, valor pago deve voltar a 0.');

$resumo = obterResumoFinanceiroFase1($pdo, date('Y-m'));
assertTrue(isset($resumo['contas']) && count($resumo['contas']) >= 1, 'Resumo financeiro deve listar contas.');
echo "[OK] 3. Baixa de Recebimento, Estorno e Caixa\n";

// 4. Credores + Conta a pagar + Baixa + Estorno
$credor = criarCredor($pdo, ['nome' => 'Equatorial Energia Teste', 'tipo' => 'CONCESSIONARIA'], $adminId);
$catDespesa = $catalogos['categorias'][0]['id'];
$despesa = criarDespesa($pdo, [
    'descricao' => 'Energia Ateliê',
    'categoria_id' => $catDespesa,
    'credor_id' => (int)$credor['id'],
    'valor_total_centavos' => 15000,
    'data_vencimento' => date('Y-m-d'),
    'parcelas' => 1,
], $adminId);
$despId = (int)$despesa['ids'][0];
$despPaga = darBaixaDespesa($pdo, $despId, [
    'conta_financeira_id' => $contaDinheiro,
    'forma_pagamento_id' => $formaPix,
    'valor_pago_centavos' => 15000,
    'data_baixa' => date('Y-m-d'),
], $adminId);
assertTrue(!empty($despPaga['ok']), 'Baixa da despesa deve retornar ok=true.');
$stDesp = $pdo->query("SELECT status FROM lancamentos WHERE id = {$despId}")->fetchColumn();
assertTrue($stDesp === 'PAGO', 'Despesa baixada deve ficar PAGO.');
$despEstornada = estornarBaixaDespesa($pdo, $despId, 'Lançamento errado', $adminId);
assertTrue(!empty($despEstornada['ok']), 'Estorno da despesa deve retornar ok=true.');
$stDespPos = $pdo->query("SELECT status FROM lancamentos WHERE id = {$despId}")->fetchColumn();
assertTrue($stDespPos !== 'PAGO', 'Despesa estornada não pode permanecer PAGO.');
echo "[OK] 4. Credores, Conta a Pagar, Baixa e Estorno\n";

// 5. Produtos (Peça + Estoque + Venda com item avulso + Baixa + PDF + Cancelamento)
$tipos = listarTiposPeca($pdo);
$tipoNome = (string)$tipos[0]['nome'];
$peca = criarProduto($pdo, [
    'codigo' => 'TST-001',
    'tipo_peca_nome' => $tipoNome,
    'descricao' => 'Vestido Midi Teste',
    'tamanho' => 'M',
    'cor' => 'Verde',
    'preco_venda_centavos' => 30000,
    'quantidade_inicial' => 2,
], $adminId, 'ADMIN');
$pecaId = (int)$peca['id'];

$venda = criarVendaProduto($pdo, [
    'cliente_id' => $clienteId,
    'itens' => [
        ['produto_id' => $pecaId, 'origem_item' => 'ESTOQUE', 'quantidade' => 1, 'preco_unitario_centavos' => 30000],
        ['origem_item' => 'AVULSO', 'codigo' => 'AV-99', 'tipo_peca_nome' => 'Cinto', 'descricao' => 'Cinto Dourado', 'tamanho' => 'U', 'quantidade' => 1, 'preco_unitario_centavos' => 5000],
    ],
    'pagamentos' => [
        ['forma_pagamento_id' => $formaPix, 'conta_financeira_id' => $contaDinheiro, 'valor_centavos' => 10000],
    ],
], $adminId);
$vendaId = (int)$venda['id'];
assertTrue((int)$venda['total_centavos'] === 35000, 'Total da venda deve ser 35000 centavos.');
assertTrue((int)$venda['valor_pago_centavos'] === 10000, 'Entrada da venda deve ser 10000 centavos.');

$pecaPosVenda = obterProdutoDetalhado($pdo, $pecaId, 'ADMIN');
assertTrue((int)$pecaPosVenda['quantidade_atual'] === 1, 'Estoque da peça deve ter baixado para 1.');

$vendaQuitada = registrarBaixaVendaProduto($pdo, $vendaId, [
    'linhas' => [
        ['forma_pagamento_id' => $formaPix, 'conta_financeira_id' => $contaDinheiro, 'valor_centavos' => 25000],
    ],
], $adminId);
assertTrue($vendaQuitada['status'] === 'QUITADA', 'Venda deve ficar QUITADA após quitação do saldo.');

$pdfVenda = gerarPdfVendaProdutoBuffer($vendaQuitada, obterConfigFiscal($pdo));
assertTrue(str_starts_with($pdfVenda, '%PDF-'), 'PDF da venda deve iniciar com %PDF-.');

$vendaCancelada = cancelarVendaProduto($pdo, $vendaId, 'Cancelamento teste', $adminId);
assertTrue($vendaCancelada['status'] === 'CANCELADA', 'Venda cancelada deve ficar CANCELADA.');

$pecaPosCancel = obterProdutoDetalhado($pdo, $pecaId, 'ADMIN');
assertTrue((int)$pecaPosCancel['quantidade_atual'] === 2, 'Cancelamento da venda deve devolver 1 unidade ao estoque.');
echo "[OK] 5. Produtos, Estoque, Venda (Peça + Avulso), Baixa, PDF e Cancelamento\n";

$pdoRoot->exec("DROP DATABASE IF EXISTS `{$testDb}`");
echo "\nTODOS OS TESTES PHP PASSARAM COM SUCESSO!\n";
