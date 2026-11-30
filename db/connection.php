<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/env.php';

/**
 * Conexão PDO MySQL / MariaDB (compatível com Laragon e HostGator cPanel).
 */
function getPdoConnection(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = envOrDefault('DB_HOST', '69.6.213.127');
    $port = envOrDefault('DB_PORT', '3306');
    $name = envOrDefault('DB_NAME', 'giov1630_atelie_jucy');
    $user = envOrDefault('DB_USER', 'giov1630_gio');
    $pass = envOrDefault('DB_PASS', 'Estherlima@1405');

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_STRINGIFY_FETCHES => false,
    ]);
    $pdo->exec("SET time_zone = '-03:00'");
    return $pdo;
}

/**
 * Executa uma operação atômica dentro de uma transação PDO.
 * @template T
 * @param callable(PDO): T $fn
 * @return T
 */
function withTransaction(PDO $pdo, callable $fn): mixed
{
    $jaEmTransacao = $pdo->inTransaction();
    if (!$jaEmTransacao) {
        $pdo->beginTransaction();
    }
    try {
        $res = $fn($pdo);
        if (!$jaEmTransacao && $pdo->inTransaction()) {
            $pdo->commit();
        }
        return $res;
    } catch (Throwable $e) {
        if (!$jaEmTransacao && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}
