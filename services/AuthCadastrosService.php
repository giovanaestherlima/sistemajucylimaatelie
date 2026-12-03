<?php
declare(strict_types=1);

require_once __DIR__ . '/../utils/crypto.php';

function registrarAuditoria(
    PDO $pdo,
    ?int $usuarioId,
    string $entidade,
    int $entidadeId,
    string $acao,
    ?array $dadosAnteriores = null,
    ?array $dadosNovos = null
): void {
    $stmt = $pdo->prepare(
        'INSERT INTO auditoria_log (usuario_id, entidade, entidade_id, acao, dados_anteriores, dados_novos)
         VALUES (?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([
        $usuarioId,
        $entidade,
        $entidadeId,
        $acao,
        $dadosAnteriores !== null ? json_encode($dadosAnteriores, JSON_UNESCAPED_UNICODE) : null,
        $dadosNovos !== null ? json_encode($dadosNovos, JSON_UNESCAPED_UNICODE) : null,
    ]);
}

function obterPermissoesDefault(): array
{
    return [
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
}

function obterPermissoesPapeis(PDO $pdo): array
{
    $padrao = obterPermissoesDefault();
    $rows = $pdo->query('SELECT papel, modulos FROM permissoes_papeis')->fetchAll();
    foreach ($rows as $r) {
        $papel = $r['papel'];
        if (!isset($padrao[$papel])) {
            continue;
        }
        $mods = is_string($r['modulos']) ? (json_decode($r['modulos'], true) ?: []) : (array)$r['modulos'];
        $padrao[$papel] = array_merge($padrao[$papel], $mods);
    }
    $padrao['ADMIN']['permissoes'] = true;
    return $padrao;
}

function salvarPermissoesPapel(PDO $pdo, string $papel, array $modulos, int $adminId): array
{
    if (!in_array($papel, ['GERENTE', 'ATENDENTE'], true)) {
        throw new InvalidArgumentException('Apenas permissões de GERENTE ou ATENDENTE podem ser editadas.');
    }
    $atuais = obterPermissoesPapeis($pdo);
    $novos = [
        'atendimentos' => (bool)($modulos['atendimentos'] ?? $atuais[$papel]['atendimentos']),
        'producao' => (bool)($modulos['producao'] ?? $atuais[$papel]['producao']),
        'produtos' => (bool)($modulos['produtos'] ?? $atuais[$papel]['produtos']),
        'clientes' => (bool)($modulos['clientes'] ?? $atuais[$papel]['clientes']),
        'despesas' => (bool)($modulos['despesas'] ?? $atuais[$papel]['despesas']),
        'financeiro' => (bool)($modulos['financeiro'] ?? $atuais[$papel]['financeiro']),
        'fiscal' => (bool)($modulos['fiscal'] ?? $atuais[$papel]['fiscal']),
        'permissoes' => false,
    ];

    $stmt = $pdo->prepare(
        'INSERT INTO permissoes_papeis (papel, modulos) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE modulos = VALUES(modulos)'
    );
    $stmt->execute([$papel, json_encode($novos, JSON_UNESCAPED_UNICODE)]);
    registrarAuditoria($pdo, $adminId, 'permissoes_papeis', 1, 'ATUALIZAR_PERMISSOES', $atuais[$papel], $novos);
    return obterPermissoesPapeis($pdo);
}

function exigirPermissaoModulo(PDO $pdo, array $usuario, string $modulo): void
{
    if (($usuario['papel'] ?? '') === 'ADMIN') {
        return;
    }
    $perms = obterPermissoesPapeis($pdo);
    $papel = $usuario['papel'] ?? 'ATENDENTE';
    if (empty($perms[$papel][$modulo])) {
        throw new RuntimeException('FORBIDDEN: Você não tem permissão para acessar este módulo.');
    }
}

function autenticarUsuario(PDO $pdo, string $login, string $senha): array
{
    $termo = trim($login);
    $stmt = $pdo->prepare(
        'SELECT id, nome, username, email, senha_hash, papel, costureira, ativo
         FROM usuarios
         WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)) AND ativo = 1
         LIMIT 1'
    );
    $stmt->execute([$termo, $termo]);
    $u = $stmt->fetch();
    if (!$u || empty($u['senha_hash']) || !verifyPassword($senha, $u['senha_hash'])) {
        throw new RuntimeException('Usuário ou senha inválidos.');
    }

    $token = signJwt([
        'sub' => (int)$u['id'],
        'nome' => $u['nome'],
        'username' => $u['username'],
        'email' => $u['email'],
        'papel' => $u['papel'],
    ]);

    return [
        'token' => $token,
        'usuario' => [
            'id' => (int)$u['id'],
            'nome' => $u['nome'],
            'username' => $u['username'],
            'email' => $u['email'],
            'papel' => $u['papel'],
            'costureira' => (bool)$u['costureira'],
        ],
    ];
}

// ============================================================================
// USUÁRIOS, COSTUREIRAS, FUNCIONÁRIOS E CREDORES
// ============================================================================

function listarUsuarios(PDO $pdo): array
{
    $rows = $pdo->query(
        'SELECT id, nome, username, email, papel, costureira, funcionario, cargo, telefone, ativo, criado_em
         FROM usuarios
         WHERE username IS NOT NULL OR email IS NOT NULL
         ORDER BY ativo DESC, nome ASC'
    )->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['costureira'] = (bool)$r['costureira'];
        $r['funcionario'] = (bool)$r['funcionario'];
        $r['ativo'] = (bool)$r['ativo'];
    }
    return $rows;
}

function criarUsuario(PDO $pdo, array $input, int $criadoPorId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    $username = strtolower(trim((string)($input['username'] ?? $input['email'] ?? '')));
    $emailRaw = strtolower(trim((string)($input['email'] ?? '')));
    $email = ($emailRaw !== '' && str_contains($emailRaw, '@')) ? $emailRaw : null;
    $senha = (string)($input['senha'] ?? '');
    $papel = strtoupper(trim((string)($input['papel'] ?? 'ATENDENTE')));

    if ($nome === '' || $username === '' || strlen($senha) < 4) {
        throw new InvalidArgumentException('Informe nome, nome de usuário e senha (mín. 4 caracteres).');
    }
    if (!in_array($papel, ['ADMIN', 'GERENTE', 'ATENDENTE'], true)) {
        throw new InvalidArgumentException('Papel inválido.');
    }

    $dup = $pdo->prepare('SELECT id FROM usuarios WHERE LOWER(username) = LOWER(?) OR (email IS NOT NULL AND LOWER(email) = LOWER(?)) LIMIT 1');
    $dup->execute([$username, $email ?? $username]);
    if ($dup->fetch()) {
        throw new InvalidArgumentException('Já existe um usuário com este nome de usuário ou e-mail.');
    }

    $hash = hashPassword($senha);
    $stmt = $pdo->prepare(
        'INSERT INTO usuarios (nome, username, email, senha_hash, papel, costureira, funcionario, cargo, telefone, ativo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );
    $stmt->execute([
        $nome,
        $username,
        $email,
        $hash,
        $papel,
        !empty($input['costureira']) ? 1 : 0,
        !empty($input['funcionario']) ? 1 : 0,
        trim((string)($input['cargo'] ?? '')) ?: null,
        trim((string)($input['telefone'] ?? '')) ?: null,
    ]);
    $id = (int)$pdo->lastInsertId();
    registrarAuditoria($pdo, $criadoPorId, 'usuarios', $id, 'CRIAR_USUARIO', null, ['nome' => $nome, 'username' => $username, 'papel' => $papel]);

    $row = $pdo->prepare('SELECT id, nome, username, email, papel, costureira, funcionario, cargo, telefone, ativo FROM usuarios WHERE id = ?');
    $row->execute([$id]);
    return $row->fetch();
}

function atualizarUsuario(PDO $pdo, int $id, array $input, int $adminId): array
{
    $atualStmt = $pdo->prepare('SELECT * FROM usuarios WHERE id = ? LIMIT 1');
    $atualStmt->execute([$id]);
    $atual = $atualStmt->fetch();
    if (!$atual) {
        throw new RuntimeException('Usuário não encontrado.');
    }

    $nome = trim((string)($input['nome'] ?? $atual['nome']));
    $username = strtolower(trim((string)($input['username'] ?? $atual['username'] ?? '')));
    if ($username === '') {
        $username = strtolower(trim((string)($atual['email'] ?? '')));
    }
    $email = array_key_exists('email', $input)
        ? (strtolower(trim((string)($input['email'] ?? ''))) ?: null)
        : ($atual['email'] ?? null);
    $papel = strtoupper(trim((string)($input['papel'] ?? $atual['papel'])));
    $cargo = array_key_exists('cargo', $input) ? (trim((string)($input['cargo'] ?? '')) ?: null) : ($atual['cargo'] ?? null);
    $telefone = array_key_exists('telefone', $input) ? (trim((string)($input['telefone'] ?? '')) ?: null) : ($atual['telefone'] ?? null);
    $costureira = array_key_exists('costureira', $input) ? (!empty($input['costureira']) ? 1 : 0) : (int)$atual['costureira'];
    $funcionario = array_key_exists('funcionario', $input) ? (!empty($input['funcionario']) ? 1 : 0) : (int)$atual['funcionario'];

    if ($nome === '' || $username === '') {
        throw new InvalidArgumentException('Nome e nome de usuário são obrigatórios.');
    }
    if (!in_array($papel, ['ADMIN', 'GERENTE', 'ATENDENTE'], true)) {
        throw new InvalidArgumentException('Papel inválido.');
    }
    if ($atual['papel'] === 'ADMIN' && $papel !== 'ADMIN') {
        $adminsAtivos = (int)$pdo->query("SELECT COUNT(*) FROM usuarios WHERE papel = 'ADMIN' AND ativo = 1")->fetchColumn();
        if ($adminsAtivos <= 1) {
            throw new InvalidArgumentException('Não é possível remover o perfil ADMIN do último administrador ativo.');
        }
    }

    $dup = $pdo->prepare('SELECT id FROM usuarios WHERE id != ? AND (LOWER(username) = LOWER(?) OR (email IS NOT NULL AND LOWER(email) = LOWER(?))) LIMIT 1');
    $dup->execute([$id, $username, $email ?? $username]);
    if ($dup->fetch()) {
        throw new InvalidArgumentException('Já existe outro usuário com este nome de usuário ou e-mail.');
    }

    $novaSenha = (string)($input['senha'] ?? '');
    if ($novaSenha !== '') {
        if (strlen($novaSenha) < 4) {
            throw new InvalidArgumentException('A nova senha deve ter pelo menos 4 caracteres.');
        }
        $hash = hashPassword($novaSenha);
        $pdo->prepare(
            'UPDATE usuarios SET nome = ?, username = ?, email = ?, senha_hash = ?, papel = ?, costureira = ?, funcionario = ?, cargo = ?, telefone = ? WHERE id = ?'
        )->execute([$nome, $username, $email, $hash, $papel, $costureira, $funcionario, $cargo, $telefone, $id]);
    } else {
        $pdo->prepare(
            'UPDATE usuarios SET nome = ?, username = ?, email = ?, papel = ?, costureira = ?, funcionario = ?, cargo = ?, telefone = ? WHERE id = ?'
        )->execute([$nome, $username, $email, $papel, $costureira, $funcionario, $cargo, $telefone, $id]);
    }

    registrarAuditoria($pdo, $adminId, 'usuarios', $id, 'ATUALIZAR_USUARIO', null, ['nome' => $nome, 'username' => $username, 'papel' => $papel, 'cargo' => $cargo]);

    $row = $pdo->prepare('SELECT id, nome, username, email, papel, costureira, funcionario, cargo, telefone, ativo FROM usuarios WHERE id = ?');
    $row->execute([$id]);
    $res = $row->fetch();
    $res['id'] = (int)$res['id'];
    $res['costureira'] = (bool)$res['costureira'];
    $res['funcionario'] = (bool)$res['funcionario'];
    $res['ativo'] = (bool)$res['ativo'];
    return $res;
}

function excluirOuDesativarUsuario(PDO $pdo, int $id, int $adminId): array
{
    if ($id === $adminId) {
        throw new InvalidArgumentException('Você não pode excluir seu próprio usuário.');
    }
    $vinc = $pdo->prepare(
        'SELECT
           (SELECT COUNT(*) FROM atendimentos WHERE criado_por_id = ?) +
           (SELECT COUNT(*) FROM atendimento_itens WHERE responsavel_id = ?) +
           (SELECT COUNT(*) FROM atendimento_historico WHERE usuario_id = ?) +
           (SELECT COUNT(*) FROM lancamentos WHERE criado_por_id = ? OR beneficiario_id = ?) +
           (SELECT COUNT(*) FROM lancamento_baixas WHERE criado_por_id = ? OR beneficiario_id = ?) +
           (SELECT COUNT(*) FROM pagamentos_recebidos WHERE recebido_por_id = ?) +
           (SELECT COUNT(*) FROM caixa_movimentos WHERE criado_por_id = ?) +
           (SELECT COUNT(*) FROM vendas_produtos WHERE vendedor_id = ?) AS total'
    );
    $vinc->execute([$id, $id, $id, $id, $id, $id, $id, $id, $id, $id]);
    $total = (int)$vinc->fetchColumn();
    if ($total > 0) {
        $pdo->prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?')->execute([$id]);
        registrarAuditoria($pdo, $adminId, 'usuarios', $id, 'DESATIVAR_USUARIO');
        return ['acao' => 'DESATIVADO', 'mensagem' => 'Usuário desativado mantendo o histórico.'];
    }
    try {
        $pdo->prepare('DELETE FROM usuarios WHERE id = ?')->execute([$id]);
        registrarAuditoria($pdo, $adminId, 'usuarios', $id, 'EXCLUIR_USUARIO');
        return ['acao' => 'EXCLUIDO', 'mensagem' => 'Usuário excluído permanentemente.'];
    } catch (PDOException $e) {
        $pdo->prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?')->execute([$id]);
        registrarAuditoria($pdo, $adminId, 'usuarios', $id, 'DESATIVAR_USUARIO');
        return ['acao' => 'DESATIVADO', 'mensagem' => 'Usuário desativado mantendo o histórico.'];
    }
}

function listarCostureiras(PDO $pdo): array
{
    $rows = $pdo->query(
        "SELECT u.id, u.nome, u.telefone, u.email, u.ativo,
                COALESCE((
                    SELECT COUNT(*)
                    FROM atendimento_itens ai
                    JOIN atendimentos a ON a.id = ai.atendimento_id
                    WHERE ai.responsavel_id = u.id AND a.status != 'CANCELADO'
                ), 0) AS total_pecas_vinculadas
         FROM usuarios u
         WHERE u.costureira = 1 AND u.ativo = 1
         ORDER BY u.nome ASC"
    )->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['ativo'] = (bool)$r['ativo'];
        $r['total_pecas_vinculadas'] = (int)$r['total_pecas_vinculadas'];
    }
    return $rows;
}

function criarCostureira(PDO $pdo, array $input, int $criadoPorId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome da costureira.');
    }
    $stmt = $pdo->prepare(
        "INSERT INTO usuarios (nome, telefone, papel, costureira, funcionario, ativo)
         VALUES (?, ?, 'ATENDENTE', 1, 0, 1)"
    );
    $stmt->execute([$nome, trim((string)($input['telefone'] ?? '')) ?: null]);
    $id = (int)$pdo->lastInsertId();
    registrarAuditoria($pdo, $criadoPorId, 'usuarios', $id, 'CRIAR_COSTUREIRA', null, ['nome' => $nome]);
    $r = $pdo->prepare('SELECT id, nome, telefone, ativo FROM usuarios WHERE id = ?');
    $r->execute([$id]);
    return $r->fetch();
}

function excluirOuDesativarCostureira(PDO $pdo, int $id, int $usuarioId): array
{
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM atendimento_itens WHERE responsavel_id = ?');
    $stmt->execute([$id]);
    $vinc = (int)$stmt->fetchColumn();
    if ($vinc > 0) {
        $pdo->prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?')->execute([$id]);
        registrarAuditoria($pdo, $usuarioId, 'usuarios', $id, 'DESATIVAR_COSTUREIRA');
        return ['acao' => 'DESATIVADO', 'mensagem' => 'Costureira desativada mantendo o histórico.'];
    }
    $pdo->prepare('DELETE FROM usuarios WHERE id = ? AND email IS NULL')->execute([$id]);
    $pdo->prepare('UPDATE usuarios SET costureira = 0 WHERE id = ?')->execute([$id]);
    registrarAuditoria($pdo, $usuarioId, 'usuarios', $id, 'EXCLUIR_COSTUREIRA');
    return ['acao' => 'EXCLUIDO', 'mensagem' => 'Costureira removida com sucesso.'];
}

function listarFuncionarios(PDO $pdo): array
{
    return $pdo->query(
        'SELECT id, nome, cargo, telefone, email, papel, ativo
         FROM usuarios
         WHERE funcionario = 1 AND ativo = 1
         ORDER BY nome ASC'
    )->fetchAll();
}

function criarFuncionario(PDO $pdo, array $input, int $criadoPorId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome do funcionário.');
    }
    $stmt = $pdo->prepare(
        "INSERT INTO usuarios (nome, cargo, telefone, papel, costureira, funcionario, ativo)
         VALUES (?, ?, ?, 'ATENDENTE', 0, 1, 1)"
    );
    $stmt->execute([
        $nome,
        trim((string)($input['cargo'] ?? '')) ?: null,
        trim((string)($input['telefone'] ?? '')) ?: null,
    ]);
    $id = (int)$pdo->lastInsertId();
    registrarAuditoria($pdo, $criadoPorId, 'usuarios', $id, 'CRIAR_FUNCIONARIO', null, ['nome' => $nome]);
    $r = $pdo->prepare('SELECT id, nome, cargo, telefone, ativo FROM usuarios WHERE id = ?');
    $r->execute([$id]);
    return $r->fetch();
}

function excluirOuDesativarFuncionario(PDO $pdo, int $id, int $usuarioId): array
{
    $stmt = $pdo->prepare('SELECT COUNT(*) FROM lancamentos WHERE beneficiario_id = ?');
    $stmt->execute([$id]);
    $vinc = (int)$stmt->fetchColumn();
    if ($vinc > 0) {
        $pdo->prepare('UPDATE usuarios SET ativo = 0 WHERE id = ?')->execute([$id]);
        return ['acao' => 'DESATIVADO', 'mensagem' => 'Funcionário desativado mantendo o histórico.'];
    }
    $pdo->prepare('DELETE FROM usuarios WHERE id = ? AND email IS NULL')->execute([$id]);
    $pdo->prepare('UPDATE usuarios SET funcionario = 0 WHERE id = ?')->execute([$id]);
    return ['acao' => 'EXCLUIDO', 'mensagem' => 'Funcionário removido com sucesso.'];
}

function listarCredores(PDO $pdo, bool $apenasAtivos = false): array
{
    $where = $apenasAtivos ? 'WHERE c.ativo = 1' : '';
    return $pdo->query(
        "SELECT c.*,
                (SELECT COUNT(*) FROM lancamentos l WHERE l.credor_id = c.id) +
                (SELECT COUNT(*) FROM lancamento_baixas lb WHERE lb.credor_id = c.id) AS total_vinculos
         FROM credores c
         {$where}
         ORDER BY c.ativo DESC, c.nome ASC"
    )->fetchAll();
}

function criarCredor(PDO $pdo, array $input, int $usuarioId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome do credor.');
    }
    $dup = $pdo->prepare('SELECT id FROM credores WHERE LOWER(nome) = LOWER(?) AND ativo = 1 LIMIT 1');
    $dup->execute([$nome]);
    if ($dup->fetch()) {
        throw new InvalidArgumentException("Já existe um credor ativo chamado \"{$nome}\".");
    }
    $stmt = $pdo->prepare(
        'INSERT INTO credores (nome, documento, telefone, observacoes, ativo) VALUES (?, ?, ?, ?, 1)'
    );
    $stmt->execute([
        $nome,
        trim((string)($input['documento'] ?? '')) ?: null,
        trim((string)($input['telefone'] ?? '')) ?: null,
        trim((string)($input['observacoes'] ?? '')) ?: null,
    ]);
    $id = (int)$pdo->lastInsertId();
    registrarAuditoria($pdo, $usuarioId, 'credores', $id, 'CRIAR_CREDOR', null, ['nome' => $nome]);
    $r = $pdo->prepare('SELECT * FROM credores WHERE id = ?');
    $r->execute([$id]);
    return $r->fetch();
}

function excluirOuDesativarCredor(PDO $pdo, int $credorId, int $usuarioId): array
{
    $vinc = $pdo->prepare(
        'SELECT (SELECT COUNT(*) FROM lancamentos WHERE credor_id = ?) +
                (SELECT COUNT(*) FROM lancamento_baixas WHERE credor_id = ?) AS total'
    );
    $vinc->execute([$credorId, $credorId]);
    $total = (int)$vinc->fetchColumn();
    if ($total > 0) {
        $pdo->prepare('UPDATE credores SET ativo = 0 WHERE id = ?')->execute([$credorId]);
        registrarAuditoria($pdo, $usuarioId, 'credores', $credorId, 'DESATIVAR_CREDOR');
        return ['acao' => 'DESATIVADO', 'mensagem' => 'Credor desativado mantendo o histórico das contas vinculadas.'];
    }
    $pdo->prepare('DELETE FROM credores WHERE id = ?')->execute([$credorId]);
    registrarAuditoria($pdo, $usuarioId, 'credores', $credorId, 'EXCLUIR_CREDOR');
    return ['acao' => 'EXCLUIDO', 'mensagem' => 'Credor excluído permanentemente.'];
}

// ============================================================================
// CLIENTES E MEDIDAS CORPORAIS
// ============================================================================

function listarClientes(PDO $pdo, ?string $busca = null): array
{
    $where = '';
    $params = [];
    if ($busca !== null && trim($busca) !== '') {
        $like = '%' . trim($busca) . '%';
        $where = 'WHERE c.nome LIKE ? OR c.telefone_whatsapp LIKE ? OR c.cpf_cnpj LIKE ?';
        $params = [$like, $like, $like];
    }

    $sql = "SELECT c.*,
                COALESCE((
                    SELECT COUNT(*) FROM atendimentos a
                    WHERE a.cliente_id = c.id AND a.status != 'CANCELADO'
                ), 0) AS total_atendimentos,
                COALESCE((
                    SELECT SUM(GREATEST(0, a.total_centavos - COALESCE((
                        SELECT SUM(pr.valor_bruto_centavos)
                        FROM pagamentos_recebidos pr
                        WHERE pr.atendimento_id = a.id AND pr.estornado = 0
                    ), 0)))
                    FROM atendimentos a
                    WHERE a.cliente_id = c.id AND a.status NOT IN ('ORCAMENTO', 'CANCELADO')
                ), 0)
                +
                COALESCE((
                    SELECT SUM(GREATEST(0, vp.total_centavos - vp.valor_pago_centavos))
                    FROM vendas_produtos vp
                    WHERE vp.cliente_id = c.id AND vp.atendimento_id IS NULL AND vp.status NOT IN ('QUITADA', 'CANCELADA')
                ), 0) AS saldo_devedor_centavos,
                COALESCE((
                    SELECT COUNT(*)
                    FROM atendimentos a
                    WHERE a.cliente_id = c.id
                      AND a.status = 'ENTREGUE'
                      AND a.total_centavos > 0
                      AND COALESCE((
                          SELECT SUM(pr.valor_bruto_centavos)
                          FROM pagamentos_recebidos pr
                          WHERE pr.atendimento_id = a.id AND pr.estornado = 0
                      ), 0) = 0
                ), 0) AS qtd_entregues_sem_baixa
            FROM clientes c
            {$where}
            ORDER BY c.nome ASC";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['total_atendimentos'] = (int)$r['total_atendimentos'];
        $r['saldo_devedor_centavos'] = (int)$r['saldo_devedor_centavos'];
        $r['inadimplente'] = (int)$r['qtd_entregues_sem_baixa'] > 0;
    }
    return $rows;
}

function salvarCliente(PDO $pdo, array $input, int $usuarioId): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    $fone = trim((string)($input['telefone_whatsapp'] ?? ''));
    if ($nome === '' || $fone === '') {
        throw new InvalidArgumentException('Nome e telefone WhatsApp do cliente são obrigatórios.');
    }

    if (!empty($input['id'])) {
        $id = (int)$input['id'];
        $pdo->prepare(
            'UPDATE clientes SET nome = ?, telefone_whatsapp = ?, cpf_cnpj = ?, email = ?,
             data_nascimento = ?, endereco_logradouro = ?, endereco_numero = ?, endereco_complemento = ?,
             endereco_bairro = ?, endereco_cidade = ?, endereco_uf = ?, endereco_cep = ?, observacoes = ?
             WHERE id = ?'
        )->execute([
            $nome, $fone,
            $input['cpf_cnpj'] ?? null, $input['email'] ?? null, ($input['data_nascimento'] ?? null) ?: null,
            $input['endereco_logradouro'] ?? null, $input['endereco_numero'] ?? null, $input['endereco_complemento'] ?? null,
            $input['endereco_bairro'] ?? null, $input['endereco_cidade'] ?? null, $input['endereco_uf'] ?? null,
            $input['endereco_cep'] ?? null, $input['observacoes'] ?? null,
            $id,
        ]);
        registrarAuditoria($pdo, $usuarioId, 'clientes', $id, 'ATUALIZAR_CLIENTE', null, ['nome' => $nome]);
    } else {
        $pdo->prepare(
            'INSERT INTO clientes (nome, telefone_whatsapp, cpf_cnpj, email, data_nascimento,
             endereco_logradouro, endereco_numero, endereco_complemento, endereco_bairro,
             endereco_cidade, endereco_uf, endereco_cep, observacoes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $nome, $fone,
            $input['cpf_cnpj'] ?? null, $input['email'] ?? null, ($input['data_nascimento'] ?? null) ?: null,
            $input['endereco_logradouro'] ?? null, $input['endereco_numero'] ?? null, $input['endereco_complemento'] ?? null,
            $input['endereco_bairro'] ?? null, $input['endereco_cidade'] ?? null, $input['endereco_uf'] ?? null,
            $input['endereco_cep'] ?? null, $input['observacoes'] ?? null,
        ]);
        $id = (int)$pdo->lastInsertId();
        registrarAuditoria($pdo, $usuarioId, 'clientes', $id, 'CRIAR_CLIENTE', null, ['nome' => $nome]);
    }

    $stmt = $pdo->prepare('SELECT * FROM clientes WHERE id = ?');
    $stmt->execute([$id]);
    return $stmt->fetch();
}

function obterFichaCliente(PDO $pdo, int $clienteId): array
{
    $stmt = $pdo->prepare('SELECT * FROM clientes WHERE id = ?');
    $stmt->execute([$clienteId]);
    $cli = $stmt->fetch();
    if (!$cli) {
        throw new RuntimeException('Cliente não encontrado.');
    }

    $medStmt = $pdo->prepare('SELECT * FROM clientes_medidas WHERE cliente_id = ? ORDER BY data_medicao DESC, id DESC');
    $medStmt->execute([$clienteId]);
    $medidas = $medStmt->fetchAll();

    $atStmt = $pdo->prepare('SELECT * FROM atendimentos WHERE cliente_id = ? ORDER BY id DESC');
    $atStmt->execute([$clienteId]);
    $atendimentos = $atStmt->fetchAll();

    $cli['medidas'] = $medidas;
    $cli['atendimentos'] = $atendimentos;
    return $cli;
}

function registrarMedidaCliente(PDO $pdo, int $clienteId, array $input, int $usuarioId): array
{
    $val = static fn(string $k) => isset($input[$k]) && $input[$k] !== '' ? $input[$k] : null;
    $stmt = $pdo->prepare(
        'INSERT INTO clientes_medidas (
            cliente_id, data_medicao, busto_cm, cintura_cm, quadril_cm, ombro_a_ombro_cm,
            comprimento_braco_cm, altura_corpo_cm, comprimento_calca_cm, comprimento_vestido_cm,
            medidas_extras, observacoes, registrado_por_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([
        $clienteId,
        $input['data_medicao'] ?? date('Y-m-d'),
        $val('busto_cm'),
        $val('cintura_cm'),
        $val('quadril_cm'),
        $val('ombro_a_ombro_cm'),
        $val('comprimento_braco_cm'),
        $val('altura_corpo_cm'),
        $val('comprimento_calca_cm'),
        $val('comprimento_vestido_cm'),
        isset($input['medidas_extras']) ? json_encode($input['medidas_extras'], JSON_UNESCAPED_UNICODE) : '{}',
        $val('observacoes'),
        $usuarioId,
    ]);
    $id = (int)$pdo->lastInsertId();
    $r = $pdo->prepare('SELECT * FROM clientes_medidas WHERE id = ?');
    $r->execute([$id]);
    return $r->fetch();
}

function atualizarMedidaCliente(PDO $pdo, int $clienteId, int $medidaId, array $input, int $usuarioId): array
{
    $val = static fn(string $k) => isset($input[$k]) && $input[$k] !== '' ? $input[$k] : null;
    $chk = $pdo->prepare('SELECT id FROM clientes_medidas WHERE id = ? AND cliente_id = ?');
    $chk->execute([$medidaId, $clienteId]);
    if (!$chk->fetch()) {
        throw new RuntimeException('Medida não encontrada para este cliente.');
    }
    $stmt = $pdo->prepare(
        'UPDATE clientes_medidas
         SET data_medicao = ?,
             busto_cm = ?,
             cintura_cm = ?,
             quadril_cm = ?,
             ombro_a_ombro_cm = ?,
             comprimento_braco_cm = ?,
             altura_corpo_cm = ?,
             comprimento_calca_cm = ?,
             comprimento_vestido_cm = ?,
             medidas_extras = ?,
             observacoes = ?,
             registrado_por_id = ?
         WHERE id = ? AND cliente_id = ?'
    );
    $stmt->execute([
        $input['data_medicao'] ?? date('Y-m-d'),
        $val('busto_cm'),
        $val('cintura_cm'),
        $val('quadril_cm'),
        $val('ombro_a_ombro_cm'),
        $val('comprimento_braco_cm'),
        $val('altura_corpo_cm'),
        $val('comprimento_calca_cm'),
        $val('comprimento_vestido_cm'),
        isset($input['medidas_extras']) ? json_encode($input['medidas_extras'], JSON_UNESCAPED_UNICODE) : '{}',
        $val('observacoes'),
        $usuarioId,
        $medidaId,
        $clienteId,
    ]);
    $r = $pdo->prepare('SELECT * FROM clientes_medidas WHERE id = ?');
    $r->execute([$medidaId]);
    return $r->fetch();
}

function listarCategoriasMedidas(PDO $pdo): array
{
    return $pdo->query('SELECT * FROM categorias_medidas WHERE ativo = 1 ORDER BY nome ASC')->fetchAll();
}

function criarCategoriaMedida(PDO $pdo, array $input): array
{
    $nome = trim((string)($input['nome'] ?? ''));
    if ($nome === '') {
        throw new InvalidArgumentException('Informe o nome da medida.');
    }
    $unidade = trim((string)($input['unidade'] ?? 'cm')) ?: 'cm';
    $pdo->prepare('INSERT IGNORE INTO categorias_medidas (nome, unidade) VALUES (?, ?)')->execute([$nome, $unidade]);
    $r = $pdo->prepare('SELECT * FROM categorias_medidas WHERE nome = ?');
    $r->execute([$nome]);
    return $r->fetch();
}

function excluirCategoriaMedida(PDO $pdo, int $id): array
{
    $pdo->prepare('DELETE FROM categorias_medidas WHERE id = ?')->execute([$id]);
    return ['ok' => true];
}
