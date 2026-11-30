<?php
declare(strict_types=1);

/**
 * Utilitários monetários em centavos (inteiros), idênticos ao backend Node.js.
 */

function calcularTaxaPagamento(int $valorBrutoCentavos, float $taxaPercentual): array
{
    $bruto = max(0, $valorBrutoCentavos);
    $taxaPct = max(0.0, min(100.0, $taxaPercentual));
    $taxaCentavos = (int) round(($bruto * $taxaPct) / 100.0);
    $liquidoCentavos = max(0, $bruto - $taxaCentavos);
    return [
        'valor_bruto_centavos' => $bruto,
        'taxa_centavos' => $taxaCentavos,
        'valor_liquido_centavos' => $liquidoCentavos,
    ];
}

function dividirEmParcelasCentavos(int $totalCentavos, int $numeroParcelas): array
{
    $n = max(1, $numeroParcelas);
    $total = max(0, $totalCentavos);
    $valorBase = intdiv($total, $n);
    $resto = $total - $valorBase * $n;
    $parcelas = [];
    for ($i = 0; $i < $n; $i++) {
        $parcelas[] = $i === $n - 1 ? $valorBase + $resto : $valorBase;
    }
    return $parcelas;
}

function calcularStatusLancamento(int $valorTotalCentavos, int $valorJaPagoCentavos, ?string $dataVencimento): string
{
    if ($valorJaPagoCentavos >= $valorTotalCentavos && $valorTotalCentavos > 0) {
        return 'PAGO';
    }
    if ($valorJaPagoCentavos > 0 && $valorJaPagoCentavos < $valorTotalCentavos) {
        return 'PARCIAL';
    }
    if ($dataVencimento !== null && $dataVencimento !== '') {
        $hoje = (new DateTimeImmutable('now', new DateTimeZone('America/Sao_Paulo')))->format('Y-m-d');
        if (substr($dataVencimento, 0, 10) < $hoje) {
            return 'ATRASADO';
        }
    }
    return 'PENDENTE';
}

function formatarBRL(int $centavos): string
{
    return 'R$ ' . number_format($centavos / 100.0, 2, ',', '.');
}

function formatarDataBR(?string $dataStr): string
{
    if ($dataStr === null || $dataStr === '') {
        return '-';
    }
    $apenasData = substr($dataStr, 0, 10);
    $partes = explode('-', $apenasData);
    if (count($partes) === 3) {
        return "{$partes[2]}/{$partes[1]}/{$partes[0]}";
    }
    return $dataStr;
}

function normalizarTextoBusca(?string $texto): string
{
    if ($texto === null || $texto === '') {
        return '';
    }
    $lower = mb_strtolower($texto, 'UTF-8');
    $semAcento = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $lower);
    $limpo = preg_replace('/\s+/', ' ', $semAcento !== false ? $semAcento : $lower);
    return trim((string)$limpo);
}

function formatarCentavosParaBusca(int $centavos): string
{
    $reais = number_format($centavos / 100.0, 2, ',', '');
    $semZeros = preg_replace('/,00$/', '', $reais);
    $ponto = str_replace(',', '.', $reais);
    return "$reais $semZeros $ponto " . number_format($centavos / 100.0, 2, ',', '.');
}

function correspondeFiltroValor(?string $busca, array $valoresCentavos): bool
{
    if ($busca === null) {
        return false;
    }
    $b = trim($busca);
    if ($b === '' || !preg_match('/^\s*(?:R\$\s*)?[\d.,]+\s*$/i', $b)) {
        return false;
    }
    $limpo = preg_replace('/[R$\s]/i', '', $b);
    if (str_contains((string)$limpo, ',')) {
        $norm = str_replace(',', '.', str_replace('.', '', (string)$limpo));
    } else {
        $norm = (string)$limpo;
    }
    if (!is_numeric($norm)) {
        return false;
    }
    $alvoCentavos = (int) round(((float)$norm) * 100);
    foreach ($valoresCentavos as $v) {
        if ((int)$v === $alvoCentavos) {
            return true;
        }
    }
    return false;
}
