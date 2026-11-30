<?php
declare(strict_types=1);

/**
 * Carregador simples de variáveis de ambiente (.env) — compatível com hospedagem compartilhada.
 */
function carregarEnv(string $envPath): void
{
    if (!is_file($envPath)) {
        return;
    }
    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }
    foreach ($lines as $line) {
        $trim = trim($line);
        if ($trim === '' || str_starts_with($trim, '#')) {
            continue;
        }
        $pos = strpos($trim, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trim, 0, $pos));
        $val = trim(substr($trim, $pos + 1));
        if (
            (str_starts_with($val, '"') && str_ends_with($val, '"')) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'"))
        ) {
            $val = substr($val, 1, -1);
        }
        if ($key !== '' && getenv($key) === false) {
            putenv("$key=$val");
            $_ENV[$key] = $val;
        }
    }
}

$raizProjeto = dirname(__DIR__);
carregarEnv($raizProjeto . DIRECTORY_SEPARATOR . '.env');

function envOrDefault(string $key, string $default = ''): string
{
    $val = getenv($key);
    if ($val === false || $val === '') {
        return $default;
    }
    return $val;
}
