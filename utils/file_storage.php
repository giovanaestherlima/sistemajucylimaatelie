<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/env.php';

/**
 * Camada única de armazenamento em disco para fotos de produtos.
 * Configurável por UPLOADS_DIR (ideal para manter fora da pasta de deploy na HostGator).
 */
function obterDiretorioUploadsProdutos(): string
{
    $dir = envOrDefault(
        'UPLOADS_PRODUTOS_DIR',
        envOrDefault(
            'UPLOADS_DIR',
            dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'produtos_uploads'
        )
    );
    if (!is_dir($dir)) {
        mkdir($dir, 0755, true);
    }
    return $dir;
}

function extrairBytesDataUrlImagem(string $dataUrl): array
{
    if (!preg_match('/^data:(image\/(jpeg|jpg|png|webp));base64,(.+)$/i', trim($dataUrl), $m)) {
        throw new InvalidArgumentException('Formato de imagem inválido. Envie JPEG, PNG ou WebP.');
    }
    $mime = strtolower($m[1]);
    $ext = $m[2] === 'jpeg' || $m[2] === 'jpg' ? 'jpg' : strtolower($m[2]);
    $bytes = base64_decode($m[3], true);
    if ($bytes === false || strlen($bytes) === 0) {
        throw new InvalidArgumentException('Arquivo de imagem vazio ou inválido.');
    }
    if (strlen($bytes) > 512 * 1024) {
        throw new InvalidArgumentException('Imagem excede o limite de 512 KB após compressão.');
    }
    return ['bytes' => $bytes, 'ext' => $ext, 'mime' => $mime];
}

function salvarFotoProdutoDisco(int $produtoId, string $dataUrl, ?string $thumbDataUrl = null): array
{
    $dir = obterDiretorioUploadsProdutos();
    $img = extrairBytesDataUrlImagem($dataUrl);
    $uid = bin2hex(random_bytes(8));
    $nomePrincipal = "prod-{$produtoId}-{$uid}.{$img['ext']}";
    file_put_contents($dir . DIRECTORY_SEPARATOR . $nomePrincipal, $img['bytes']);

    $nomeThumb = $nomePrincipal;
    if ($thumbDataUrl !== null && $thumbDataUrl !== '' && $thumbDataUrl !== $dataUrl) {
        try {
            $thumb = extrairBytesDataUrlImagem($thumbDataUrl);
            $nomeThumb = "prod-{$produtoId}-{$uid}-thumb.{$thumb['ext']}";
            file_put_contents($dir . DIRECTORY_SEPARATOR . $nomeThumb, $thumb['bytes']);
        } catch (Throwable) {
            $nomeThumb = $nomePrincipal;
        }
    }

    return [
        'url' => "/api/uploads/produtos/{$nomePrincipal}",
        'thumb_url' => "/api/uploads/produtos/{$nomeThumb}",
    ];
}

function removerFotoProdutoDisco(string $url, ?string $thumbUrl = null): void
{
    $dir = obterDiretorioUploadsProdutos();
    $urls = array_unique(array_filter([$url, $thumbUrl]));
    foreach ($urls as $u) {
        if (!str_starts_with($u, '/api/uploads/produtos/')) {
            continue;
        }
        $nome = basename($u);
        if ($nome === '' || str_contains($nome, '..')) {
            continue;
        }
        $caminho = $dir . DIRECTORY_SEPARATOR . $nome;
        if (is_file($caminho)) {
            @unlink($caminho);
        }
    }
}

function servirArquivoUploadProduto(string $nomeArquivo): ?array
{
    $seguro = basename($nomeArquivo);
    if ($seguro === '' || $seguro !== $nomeArquivo || str_contains($seguro, '..')) {
        return null;
    }

    $caminho = obterDiretorioUploadsProdutos() . DIRECTORY_SEPARATOR . $seguro;
    if (!is_file($caminho)) {
        return null;
    }

    $bytes = file_get_contents($caminho);
    if ($bytes === false) {
        return null;
    }

    $ext = strtolower(pathinfo($seguro, PATHINFO_EXTENSION));
    $mime = match ($ext) {
        'png' => 'image/png',
        'webp' => 'image/webp',
        default => 'image/jpeg',
    };

    return ['mime' => $mime, 'bytes' => $bytes];
}
