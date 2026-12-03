<?php

declare(strict_types=1);

ini_set('display_errors', '0');

require_once __DIR__ . '/../config/env.php';
require_once __DIR__ . '/../db/connection.php';
require_once __DIR__ . '/../utils/crypto.php';
require_once __DIR__ . '/../utils/money.php';
require_once __DIR__ . '/../utils/file_storage.php';
require_once __DIR__ . '/../utils/pdf_generator.php';
require_once __DIR__ . '/../services/AuthCadastrosService.php';
require_once __DIR__ . '/../services/AtendimentoService.php';
require_once __DIR__ . '/../services/FinanceiroService.php';
require_once __DIR__ . '/../services/ProdutosService.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Idempotency-Key');

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function sendJson(int $status, mixed $data): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function readJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        throw new RuntimeException('JSON inválido no corpo da requisição.');
    }
    return $decoded;
}

function getBearerOrQueryToken(): ?string
{
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($auth === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        foreach ($headers as $k => $v) {
            if (strtolower((string)$k) === 'authorization') {
                $auth = (string)$v;
                break;
            }
        }
    }
    if (preg_match('/^Bearer\s+(.+)$/i', trim($auth), $m)) {
        return trim($m[1]);
    }
    if (!empty($_GET['token']) && is_string($_GET['token'])) {
        return trim($_GET['token']);
    }
    return null;
}

function extrairUsuarioAutenticado(PDO $pdo): array
{
    $token = getBearerOrQueryToken();
    if ($token === null || $token === '') {
        throw new RuntimeException('NAO_AUTENTICADO: Token de acesso não informado.');
    }
    $payload = verifyJwt($token);
    if ($payload === null || empty($payload['sub'])) {
        throw new RuntimeException('NAO_AUTENTICADO: Sessão inválida ou expirada.');
    }
    $stmt = $pdo->prepare('SELECT id, nome, email, papel, ativo FROM usuarios WHERE id = ? LIMIT 1');
    $stmt->execute([(int)$payload['sub']]);
    $user = $stmt->fetch();
    if (!$user || !(bool)$user['ativo']) {
        throw new RuntimeException('NAO_AUTENTICADO: Usuário inativo ou não encontrado.');
    }
    return [
        'sub' => (int)$user['id'],
        'nome' => (string)$user['nome'],
        'email' => (string)$user['email'],
        'papel' => (string)$user['papel'],
    ];
}

function exigirPapel(array $usuario, array $papeisPermitidos): void
{
    if (!in_array($usuario['papel'] ?? '', $papeisPermitidos, true)) {
        throw new RuntimeException('ACESSO_NEGADO: Você não tem permissão para realizar esta ação.');
    }
}

$requestUri = $_SERVER['REQUEST_URI'] ?? '/';
$parsedPath = parse_url($requestUri, PHP_URL_PATH) ?: '/';

// Suporte a subdiretórios (ex.: /sistema_atelie/api/health -> /api/health)
$apiPos = strpos($parsedPath, '/api/');
if ($apiPos !== false) {
    $pathname = substr($parsedPath, $apiPos);
} elseif (str_ends_with($parsedPath, '/api')) {
    $pathname = '/api';
} else {
    $pathname = $parsedPath;
}

try {
    // =========================================================================
    // ROTAS PÚBLICAS
    // =========================================================================
    if ($pathname === '/api/health' && $method === 'GET') {
        sendJson(200, [
            'status' => 'ok',
            'atelie' => 'Jucy Lima Ateliê',
            'backend' => 'php',
            'timestamp' => gmdate('c'),
        ]);
    }

    if (preg_match('#^/api/uploads/produtos/([^/]+)$#', $pathname, $m) && $method === 'GET') {
        $arquivo = urldecode($m[1]);
        $res = servirArquivoUploadProduto($arquivo);
        if ($res === null) {
            sendJson(404, ['erro' => 'Arquivo não encontrado.']);
        }
        http_response_code(200);
        header('Content-Type: ' . $res['mime']);
        header('Content-Length: ' . strlen($res['bytes']));
        header('Cache-Control: public, max-age=86400');
        echo $res['bytes'];
        exit;
    }

    $pdo = getPdoConnection();

    if ($pathname === '/api/auth/login' && $method === 'POST') {
        $body = readJsonBody();
        $resultado = autenticarUsuario($pdo, (string)($body['email'] ?? ''), (string)($body['senha'] ?? ''));
        $configFiscal = obterConfigFiscal($pdo);
        $permissoes = obterPermissoesPapeis($pdo);
        $resultado['fiscal_habilitado'] = $configFiscal['fiscal_habilitado'];
        $resultado['permissoes'] = $permissoes;
        sendJson(200, $resultado);
    }

    // =========================================================================
    // ROTAS AUTENTICADAS
    // =========================================================================
    $usuario = extrairUsuarioAutenticado($pdo);

    if ($pathname === '/api/auth/me' && $method === 'GET') {
        $configFiscal = obterConfigFiscal($pdo);
        $catalogos = listarCatalogosFinanceiros($pdo);
        $permissoes = obterPermissoesPapeis($pdo);
        sendJson(200, [
            'usuario' => $usuario,
            'fiscal_habilitado' => $configFiscal['fiscal_habilitado'],
            'permissoes' => $permissoes,
            'config_fiscal_resumo' => [
                'razao_social' => $configFiscal['razao_social'] ?? '',
                'nome_fantasia' => $configFiscal['nome_fantasia'] ?? '',
                'cnpj' => $configFiscal['cnpj'] ?? '',
                'telefone_emitente' => $configFiscal['telefone_emitente'] ?? '',
                'endereco_municipio' => $configFiscal['endereco_municipio'] ?? '',
                'endereco_uf' => $configFiscal['endereco_uf'] ?? '',
            ],
            'catalogos' => $catalogos,
        ]);
    }

    // Permissões
    if ($pathname === '/api/permissoes' && $method === 'GET') {
        sendJson(200, obterPermissoesPapeis($pdo));
    }
    if ($pathname === '/api/permissoes' && $method === 'PUT') {
        exigirPapel($usuario, ['ADMIN']);
        $body = readJsonBody();
        $atualizado = salvarPermissoesPapel(
            $pdo,
            (string)($body['papel'] ?? ''),
            is_array($body['modulos'] ?? null) ? $body['modulos'] : [],
            $usuario['sub']
        );
        sendJson(200, $atualizado);
    }

    // Usuários
    if ($pathname === '/api/usuarios' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        sendJson(200, listarUsuarios($pdo));
    }
    if ($pathname === '/api/usuarios' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        $body = readJsonBody();
        sendJson(201, criarUsuario($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/usuarios/(\d+)$#', $pathname, $m)) {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        $uid = (int)$m[1];
        if ($method === 'PUT') {
            $body = readJsonBody();
            sendJson(200, atualizarUsuario($pdo, $uid, $body, $usuario['sub']));
        }
        if ($method === 'DELETE') {
            sendJson(200, excluirOuDesativarUsuario($pdo, $uid, $usuario['sub']));
        }
    }

    // Costureiras
    if ($pathname === '/api/costureiras' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        sendJson(200, listarCostureiras($pdo));
    }
    if ($pathname === '/api/costureiras' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        $body = readJsonBody();
        sendJson(201, criarCostureira($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/costureiras/(\d+)$#', $pathname, $m) && $method === 'DELETE') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        sendJson(200, excluirOuDesativarCostureira($pdo, (int)$m[1], $usuario['sub']));
    }

    // Funcionários
    if ($pathname === '/api/funcionarios' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        sendJson(200, listarFuncionarios($pdo));
    }
    if ($pathname === '/api/funcionarios' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        $body = readJsonBody();
        sendJson(201, criarFuncionario($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/funcionarios/(\d+)$#', $pathname, $m) && $method === 'DELETE') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        sendJson(200, excluirOuDesativarFuncionario($pdo, (int)$m[1], $usuario['sub']));
    }

    // Credores
    if ($pathname === '/api/credores' && $method === 'GET') {
        $apenasAtivos = ($_GET['ativos'] ?? '') === 'true';
        sendJson(200, listarCredores($pdo, $apenasAtivos));
    }
    if ($pathname === '/api/credores' && $method === 'POST') {
        $body = readJsonBody();
        sendJson(201, criarCredor($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/credores/(\d+)$#', $pathname, $m) && $method === 'DELETE') {
        exigirPermissaoModulo($pdo, $usuario, 'usuarios');
        sendJson(200, excluirOuDesativarCredor($pdo, (int)$m[1], $usuario['sub']));
    }

    // Tipos de peça
    if ($pathname === '/api/tipos-peca' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        sendJson(200, listarTiposPeca($pdo));
    }
    if ($pathname === '/api/tipos-peca' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(201, criarTipoPeca($pdo, (string)($body['nome'] ?? '')));
    }

    // Produtos (Estoque)
    if ($pathname === '/api/produtos' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $filtros = [
            'busca' => $_GET['busca'] ?? null,
            'tipo_peca_id' => !empty($_GET['tipo_peca_id']) ? (int)$_GET['tipo_peca_id'] : null,
            'tamanho' => $_GET['tamanho'] ?? null,
            'status' => $_GET['status'] ?? null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
            'valor' => $_GET['valor'] ?? null,
        ];
        sendJson(200, listarProdutos($pdo, $filtros, $usuario['papel']));
    }
    if ($pathname === '/api/produtos' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(201, criarProduto($pdo, $body, $usuario['sub'], $usuario['papel']));
    }
    if (preg_match('#^/api/produtos/(\d+)$#', $pathname, $m)) {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $prodId = (int)$m[1];
        if ($method === 'GET') {
            sendJson(200, obterProdutoDetalhado($pdo, $prodId, $usuario['papel']));
        }
        if ($method === 'PUT') {
            $body = readJsonBody();
            sendJson(200, atualizarProduto($pdo, $prodId, $body, $usuario['sub'], $usuario['papel']));
        }
        if ($method === 'DELETE') {
            sendJson(200, excluirProduto($pdo, $prodId, $usuario['sub']));
        }
    }
    if (preg_match('#^/api/produtos/(\d+)/estoque$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(200, ajustarEstoqueProduto($pdo, (int)$m[1], $body, $usuario['sub'], $usuario['papel']));
    }
    if (preg_match('#^/api/produtos/(\d+)/reservar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(200, reservarProduto(
            $pdo,
            (int)$m[1],
            (int)($body['cliente_id'] ?? 0),
            $body['observacao'] ?? null,
            $usuario['sub'],
            $usuario['papel']
        ));
    }
    if (preg_match('#^/api/produtos/(\d+)/liberar-reserva$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        sendJson(200, liberarReservaProduto($pdo, (int)$m[1], $usuario['sub'], $usuario['papel']));
    }
    if (preg_match('#^/api/produtos/(\d+)/ativo$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(200, alternarAtivoProduto($pdo, (int)$m[1], (bool)($body['ativo'] ?? true), $usuario['sub'], $usuario['papel']));
    }

    // Vendas de Produtos
    if ($pathname === '/api/vendas-produtos' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $filtros = [
            'status' => $_GET['status'] ?? null,
            'busca' => $_GET['busca'] ?? null,
            'cliente_id' => !empty($_GET['cliente_id']) ? (int)$_GET['cliente_id'] : null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
            'valor' => $_GET['valor'] ?? null,
        ];
        sendJson(200, listarVendasProdutos($pdo, $filtros));
    }
    if ($pathname === '/api/vendas-produtos' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(201, criarVendaProduto($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/vendas-produtos/(\d+)$#', $pathname, $m) && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        sendJson(200, obterVendaProdutoDetalhada($pdo, (int)$m[1]));
    }
    if (preg_match('#^/api/vendas-produtos/(\d+)/baixa$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(200, registrarBaixaVendaProduto($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/vendas-produtos/(\d+)/cancelar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $body = readJsonBody();
        sendJson(200, cancelarVendaProduto($pdo, (int)$m[1], (string)($body['motivo'] ?? ''), $usuario['sub']));
    }
    if (preg_match('#^/api/vendas-produtos/(\d+)/pdf$#', $pathname, $m) && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'produtos');
        $detalhada = obterVendaProdutoDetalhada($pdo, (int)$m[1]);
        $configFiscal = obterConfigFiscal($pdo);
        $pdfBuffer = gerarPdfVendaProdutoBuffer($detalhada, $configFiscal);
        http_response_code(200);
        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="recibo-venda-' . (int)$m[1] . '.pdf"');
        header('Content-Length: ' . strlen($pdfBuffer));
        echo $pdfBuffer;
        exit;
    }

    // Clientes & Medidas
    if ($pathname === '/api/clientes' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        sendJson(200, listarClientes($pdo, $_GET['busca'] ?? null));
    }
    if ($pathname === '/api/clientes' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        $body = readJsonBody();
        sendJson(201, salvarCliente($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/clientes/(\d+)$#', $pathname, $m)) {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        $cid = (int)$m[1];
        if ($method === 'GET') {
            sendJson(200, obterFichaCliente($pdo, $cid));
        }
        if ($method === 'PUT') {
            $body = readJsonBody();
            $body['id'] = $cid;
            sendJson(200, salvarCliente($pdo, $body, $usuario['sub']));
        }
    }
    if (preg_match('#^/api/clientes/(\d+)/medidas$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        $body = readJsonBody();
        sendJson(201, registrarMedidaCliente($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/clientes/(\d+)/medidas/(\d+)$#', $pathname, $m) && in_array($method, ['PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        $body = readJsonBody();
        sendJson(200, atualizarMedidaCliente($pdo, (int)$m[1], (int)$m[2], $body, $usuario['sub']));
    }
    if ($pathname === '/api/medidas/categorias' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        sendJson(200, listarCategoriasMedidas($pdo));
    }
    if ($pathname === '/api/medidas/categorias' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        $body = readJsonBody();
        sendJson(201, criarCategoriaMedida($pdo, $body));
    }
    if (preg_match('#^/api/medidas/categorias/(\d+)$#', $pathname, $m) && $method === 'DELETE') {
        exigirPermissaoModulo($pdo, $usuario, 'clientes');
        sendJson(200, excluirCategoriaMedida($pdo, (int)$m[1]));
    }

    // Atendimentos / Orçamentos / Produção
    if ($pathname === '/api/producao/historico' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $filtros = [
            'busca' => $_GET['busca'] ?? null,
            'responsavel_id' => !empty($_GET['responsavel_id']) ? (int)$_GET['responsavel_id'] : null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
        ];
        sendJson(200, obterHistoricoProducao($pdo, $filtros));
    }
    if ($pathname === '/api/atendimentos' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $filtros = [
            'status' => $_GET['status'] ?? null,
            'tipo' => $_GET['tipo'] ?? null,
            'busca' => $_GET['busca'] ?? null,
            'campo_data' => $_GET['campo_data'] ?? null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
            'cliente_id' => !empty($_GET['cliente_id']) ? (int)$_GET['cliente_id'] : null,
        ];
        sendJson(200, listarAtendimentos($pdo, $filtros));
    }
    if ($pathname === '/api/atendimentos' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        sendJson(201, criarOuAtualizarOrcamento($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/atendimentos/(\d+)$#', $pathname, $m)) {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $atId = (int)$m[1];
        if ($method === 'GET') {
            sendJson(200, obterAtendimentoDetalhado($pdo, $atId));
        }
        if ($method === 'PUT') {
            $body = readJsonBody();
            $body['id'] = $atId;
            sendJson(200, criarOuAtualizarOrcamento($pdo, $body, $usuario['sub']));
        }
        if ($method === 'DELETE') {
            sendJson(200, excluirOrcamento($pdo, $atId, $usuario['sub']));
        }
    }
    if (preg_match('#^/api/atendimentos/(\d+)/pdf$#', $pathname, $m) && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $detalhado = obterAtendimentoDetalhado($pdo, (int)$m[1]);
        $configFiscal = obterConfigFiscal($pdo);
        $reciboSelecionado = null;
        if (($_GET['tipo'] ?? '') === 'recibo' || !empty($_GET['recibo_id'])) {
            $recId = !empty($_GET['recibo_id']) ? (int)$_GET['recibo_id'] : null;
            if ($recId !== null) {
                foreach ($detalhado['pagamentos'] ?? [] as $pg) {
                    if ((int)$pg['id'] === $recId) {
                        $reciboSelecionado = $pg;
                        break;
                    }
                }
            }
            if ($reciboSelecionado === null) {
                $reciboSelecionado = ['consolidado' => true];
            }
        }
        $pdfBuffer = gerarPdfAtendimentoBuffer($detalhado, $configFiscal, $reciboSelecionado);
        http_response_code(200);
        header('Content-Type: application/pdf');
        header('Content-Disposition: inline; filename="atendimento-' . (int)$m[1] . '.pdf"');
        header('Content-Length: ' . strlen($pdfBuffer));
        echo $pdfBuffer;
        exit;
    }
    if (preg_match('#^/api/atendimentos/(\d+)/aprovar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        sendJson(200, aprovarOrcamento($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/atendimentos/(\d+)/status$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        sendJson(200, alterarStatusAtendimento(
            $pdo,
            (int)$m[1],
            (string)($body['status'] ?? ''),
            $body['motivo'] ?? null,
            $usuario['sub']
        ));
    }
    if (preg_match('#^/api/atendimentos/(\d+)/itens/(\d+)/status$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        sendJson(200, alterarStatusItemAtendimento(
            $pdo,
            (int)$m[1],
            (int)$m[2],
            (string)($body['status_item'] ?? $body['status'] ?? ''),
            $usuario['sub']
        ));
    }
    if (preg_match('#^/api/atendimentos/(\d+)/itens/(\d+)/responsavel$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        $respId = isset($body['responsavel_id']) && (int)$body['responsavel_id'] > 0 ? (int)$body['responsavel_id'] : null;
        sendJson(200, atribuirResponsavelItem($pdo, (int)$m[1], (int)$m[2], $respId, $usuario['sub']));
    }
    if (preg_match('#^/api/atendimentos/(\d+)/recebimentos$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'atendimentos');
        $body = readJsonBody();
        sendJson(201, registrarRecebimento($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/recebimentos/(\d+)/data-baixa$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, alterarDataBaixaRecebimento($pdo, (int)$m[1], (string)($body['data_baixa'] ?? $body['data_recebimento'] ?? ''), $usuario['sub']));
    }
    if (preg_match('#^/api/recebimentos/(\d+)/comprovante$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, anexarComprovanteRecebimento(
            $pdo,
            (int)$m[1],
            $body['comprovante_url'] ?? null,
            $body['comprovante_nome'] ?? null,
            $usuario['sub']
        ));
    }
    if (preg_match('#^/api/recebimentos/(\d+)/estornar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, estornarRecebimento($pdo, (int)$m[1], (string)($body['motivo'] ?? ''), $usuario['sub']));
    }

    // Financeiro
    if ($pathname === '/api/financeiro/resumo' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'financeiro');
        $filtros = [
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
            'conta_id' => !empty($_GET['conta_id']) ? (int)$_GET['conta_id'] : null,
        ];
        sendJson(200, obterResumoFinanceiroFase1($pdo, $filtros));
    }
    if ($pathname === '/api/financeiro/contas' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'financeiro');
        $body = readJsonBody();
        sendJson(201, criarContaFinanceira($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/contas/(\d+)$#', $pathname, $m) && $method === 'DELETE') {
        exigirPermissaoModulo($pdo, $usuario, 'financeiro');
        sendJson(200, excluirContaFinanceira($pdo, (int)$m[1], $usuario['sub']));
    }
    if ($pathname === '/api/financeiro/contas-a-receber' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $filtros = [
            'status' => $_GET['status'] ?? null,
            'mes' => $_GET['mes'] ?? null,
            'busca' => $_GET['busca'] ?? null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
        ];
        sendJson(200, listarContasAReceber($pdo, $filtros));
    }
    if ($pathname === '/api/financeiro/despesas' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $filtros = [
            'status' => $_GET['status'] ?? null,
            'mes' => $_GET['mes'] ?? null,
            'busca' => $_GET['busca'] ?? null,
            'categoria_id' => !empty($_GET['categoria_id']) ? (int)$_GET['categoria_id'] : null,
            'data_inicio' => $_GET['data_inicio'] ?? null,
            'data_fim' => $_GET['data_fim'] ?? null,
        ];
        sendJson(200, listarDespesas($pdo, $filtros));
    }
    if ($pathname === '/api/financeiro/despesas' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(201, criarDespesa($pdo, $body, $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)$#', $pathname, $m) && $method === 'PUT') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, atualizarDespesa($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)/baixa$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, darBaixaDespesa($pdo, (int)$m[1], $body, $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)/data-baixa$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, alterarDataBaixaDespesa($pdo, (int)$m[1], (string)($body['data_baixa'] ?? $body['data_pagamento'] ?? ''), $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)/comprovante$#', $pathname, $m) && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, anexarComprovanteDespesa(
            $pdo,
            (int)$m[1],
            $body['comprovante_url'] ?? null,
            $body['comprovante_nome'] ?? null,
            $usuario['sub']
        ));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)/estornar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, estornarBaixaDespesa($pdo, (int)$m[1], (string)($body['motivo'] ?? ''), $usuario['sub']));
    }
    if (preg_match('#^/api/financeiro/despesas/(\d+)/cancelar$#', $pathname, $m) && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(200, cancelarDespesa($pdo, (int)$m[1], (string)($body['motivo'] ?? ''), $usuario['sub']));
    }
    if ($pathname === '/api/financeiro/categorias' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'despesas');
        $body = readJsonBody();
        sendJson(201, criarCategoriaFinanceira($pdo, $body));
    }
    if ($pathname === '/api/financeiro/caixa/movimento' && $method === 'POST') {
        exigirPermissaoModulo($pdo, $usuario, 'financeiro');
        $body = readJsonBody();
        sendJson(201, registrarMovimentoCaixaAvulso($pdo, $body, $usuario['sub']));
    }

    // Fiscal
    if ($pathname === '/api/fiscal/config' && $method === 'GET') {
        exigirPermissaoModulo($pdo, $usuario, 'fiscal');
        sendJson(200, obterConfigFiscal($pdo));
    }
    if ($pathname === '/api/fiscal/config' && $method === 'PUT') {
        exigirPermissaoModulo($pdo, $usuario, 'fiscal');
        $body = readJsonBody();
        sendJson(200, atualizarConfigFiscal($pdo, $body, $usuario['sub']));
    }

    sendJson(404, ['erro' => "Rota de API não encontrada: {$method} {$pathname}"]);
} catch (Throwable $e) {
    $msg = $e->getMessage() ?: 'Erro interno no servidor.';
    if (str_starts_with($msg, 'NAO_AUTENTICADO:')) {
        sendJson(401, ['erro' => trim(substr($msg, strlen('NAO_AUTENTICADO:')))]);
    }
    if (str_starts_with($msg, 'ACESSO_NEGADO:')) {
        sendJson(403, ['erro' => trim(substr($msg, strlen('ACESSO_NEGADO:')))]);
    }
    sendJson(400, ['erro' => $msg]);
}
