<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    echo "Execute este script via linha de comando: php db/setup.php\n";
    exit(1);
}

require_once __DIR__ . '/../config/env.php';
require_once __DIR__ . '/connection.php';
require_once __DIR__ . '/seed.php';

$host = envOrDefault('DB_HOST', '127.0.0.1');
$port = envOrDefault('DB_PORT', '3306');
$dbName = envOrDefault('DB_NAME', 'atelie_jucy');
$user = envOrDefault('DB_USER', 'root');
$pass = envOrDefault('DB_PASS', '');

echo "Conectando ao MySQL em {$host}:{$port}...\n";
$dsnRoot = "mysql:host={$host};port={$port};charset=utf8mb4";
$pdoRoot = new PDO($dsnRoot, $user, $pass, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

$safeDbName = str_replace('`', '', $dbName);
$pdoRoot->exec("CREATE DATABASE IF NOT EXISTS `{$safeDbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
echo "Banco `{$safeDbName}` verificado/criado.\n";

$pdo = getPdoConnection();
echo "Aplicando schema_mysql.sql...\n";
runSchemaMysql($pdo);
echo "Aplicando seed inicial...\n";
runSeedMysql($pdo, false);
echo "Setup concluído com sucesso! Usuário padrão: jucy@atelie.com / 123456\n";
