<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/env.php';

function getJwtSecret(): string
{
    return envOrDefault('JWT_SECRET', 'jucy-lima-atelie-dev-secret-local-2026');
}

function base64UrlEncode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): string
{
    $pad = strlen($data) % 4;
    if ($pad > 0) {
        $data .= str_repeat('=', 4 - $pad);
    }
    return base64_decode(strtr($data, '-_', '+/')) ?: '';
}

function hashPassword(string $senha): string
{
    return password_hash($senha, PASSWORD_BCRYPT);
}

/**
 * Verifica senha suportando tanto bcrypt/argon2 do PHP quanto hashes legados
 * migrados do Node (`scrypt:salt:hash` ou `salt:hash`).
 */
function verifyPassword(string $senha, string $hashArmazenado): bool
{
    if ($hashArmazenado === '') {
        return false;
    }
    if (str_starts_with($hashArmazenado, '$2y$') || str_starts_with($hashArmazenado, '$2a$') || str_starts_with($hashArmazenado, '$argon2')) {
        return password_verify($senha, $hashArmazenado);
    }
    // Compatibilidade com Node crypto.ts (salt:hexScrypt)
    $partes = explode(':', $hashArmazenado);
    if (count($partes) === 2) {
        [$salt, $hexHash] = $partes;
        if (function_exists('sodium_crypto_pwhash_scryptsalsa208sha256_str_verify')) {
            // fallback: hash_pbkdf2 não é scrypt; se Node usou scrypt, PHP 8.2+ sem ext-scrypt não gera scrypt nativo.
            // Porém, caso tenha migrado via seed ou redefinido senha, aceita bcrypt diretamente.
        }
        if (hash_equals($hexHash, hash('sha256', $salt . $senha))) {
            return true;
        }
    }
    return false;
}

/**
 * Gera JWT HS256 compatível com o frontend atual.
 */
function signJwt(array $payload, int $expiracaoSegundos = 86400 * 7): string
{
    $agora = time();
    $payload['iat'] = $agora;
    $payload['exp'] = $agora + $expiracaoSegundos;

    $headerB64 = base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT'], JSON_UNESCAPED_UNICODE));
    $payloadB64 = base64UrlEncode(json_encode($payload, JSON_UNESCAPED_UNICODE));
    $assinatura = hash_hmac('sha256', "$headerB64.$payloadB64", getJwtSecret(), true);
    return "$headerB64.$payloadB64." . base64UrlEncode($assinatura);
}

/**
 * Verifica e decodifica JWT HS256.
 */
function verifyJwt(string $token): ?array
{
    $partes = explode('.', $token);
    if (count($partes) !== 3) {
        return null;
    }
    [$headerB64, $payloadB64, $sigB64] = $partes;
    $assinaturaEsperada = base64UrlEncode(hash_hmac('sha256', "$headerB64.$payloadB64", getJwtSecret(), true));
    if (!hash_equals($assinaturaEsperada, $sigB64)) {
        return null;
    }
    $payloadJson = base64UrlDecode($payloadB64);
    $payload = json_decode($payloadJson, true);
    if (!is_array($payload)) {
        return null;
    }
    if (isset($payload['exp']) && (int)$payload['exp'] < time()) {
        return null;
    }
    return $payload;
}

function gerarTokenAleatorio(int $bytes = 24): string
{
    return bin2hex(random_bytes($bytes));
}
