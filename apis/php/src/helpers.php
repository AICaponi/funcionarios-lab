<?php
declare(strict_types=1);

/**
 * funcionarios-lab | stack de referência (PHP 8.4 puro, sem framework)
 * Helpers: banco, JWT HS256, validação, respostas JSON e CORS.
 */

const LAB_ROOT = __DIR__ . '/../../..';
const JWT_SECRET_DEFAULT = 'funcionarios-lab-secret-2026';
const JWT_TTL = 7200;

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $path = getenv('LAB_DB_PATH') ?: LAB_ROOT . '/data/empresa.sqlite';
    $pdo = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return $pdo;
}

function jwt_secret(): string
{
    $s = getenv('JWT_SECRET');
    return $s !== false && $s !== '' ? $s : JWT_SECRET_DEFAULT;
}

function b64url_encode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function b64url_decode(string $data): string|false
{
    $pad = strlen($data) % 4;
    if ($pad) {
        $data .= str_repeat('=', 4 - $pad);
    }
    return base64_decode(strtr($data, '-_', '+/'), true);
}

function jwt_encode(array $payload): string
{
    $header = b64url_encode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $body = b64url_encode(json_encode($payload, JSON_UNESCAPED_UNICODE));
    $sig = b64url_encode(hash_hmac('sha256', "$header.$body", jwt_secret(), true));
    return "$header.$body.$sig";
}

function jwt_decode(string $token): ?array
{
    $parts = explode('.', $token);
    if (count($parts) !== 3) {
        return null;
    }
    [$h, $b, $s] = $parts;
    $expected = b64url_encode(hash_hmac('sha256', "$h.$b", jwt_secret(), true));
    if (!hash_equals($expected, $s)) {
        return null;
    }
    $payload = json_decode((string) b64url_decode($b), true);
    if (!is_array($payload) || (int) ($payload['exp'] ?? 0) < time()) {
        return null;
    }
    return $payload;
}

function cors(): void
{
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
    header('Access-Control-Max-Age: 86400');
}

function json_out(mixed $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
    exit;
}

function fail(string $mensagem, int $status = 400, array $extra = []): never
{
    json_out(['erro' => $mensagem] + $extra, $status);
}

function body_json(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        fail('JSON inválido no corpo da requisição.', 400);
    }
    return $data;
}

function auth_user(): array
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strcasecmp($k, 'Authorization') === 0) {
                $header = $v;
            }
        }
    }
    if (!preg_match('/^Bearer\s+(.+)$/i', $header, $m)) {
        fail('Token de autenticação ausente.', 401);
    }
    $payload = jwt_decode(trim($m[1]));
    if ($payload === null) {
        fail('Token inválido ou expirado.', 401);
    }
    return $payload;
}

function require_roles(string ...$roles): array
{
    $user = auth_user();
    if ($roles && !in_array($user['papel'] ?? '', $roles, true)) {
        fail('Acesso negado para o seu perfil (' . ($user['papel'] ?? '?') . ').', 403);
    }
    return $user;
}

function pbkdf2_check(string $senha, string $armazenado): bool
{
    $p = explode('$', $armazenado);
    if (count($p) !== 4 || $p[0] !== 'pbkdf2_sha256') {
        return false;
    }
    $salt = hex2bin($p[2]);
    if ($salt === false) {
        return false;
    }
    $calcHex = bin2hex(hash_pbkdf2('sha256', $senha, $salt, (int) $p[1], 32, true));
    return hash_equals($p[3], $calcHex);
}

function so_digitos(?string $s): string
{
    return preg_replace('/\D+/', '', (string) $s) ?? '';
}

function cpf_valido(string $cpf): bool
{
    $cpf = so_digitos($cpf);
    if (strlen($cpf) !== 11 || preg_match('/^(\d)\1{10}$/', $cpf)) {
        return false;
    }
    for ($t = 9; $t < 11; $t++) {
        $soma = 0;
        for ($i = 0; $i < $t; $i++) {
            $soma += (int) $cpf[$i] * (($t + 1) - $i);
        }
        $dv = ($soma * 10) % 11;
        $dv = $dv === 10 ? 0 : $dv;
        if ((int) $cpf[$t] !== $dv) {
            return false;
        }
    }
    return true;
}

function data_valida(?string $s): bool
{
    if (!is_string($s) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $s)) {
        return false;
    }
    $d = DateTime::createFromFormat('Y-m-d', $s);
    return $d !== false && $d->format('Y-m-d') === $s;
}

function idade_em(string $nasc): int
{
    $n = new DateTime($nasc);
    $hoje = new DateTime('today');
    return (int) $n->diff($hoje)->y;
}

function hoje(): string
{
    return date('Y-m-d');
}

function digits_to_null(mixed $v): ?string
{
    $d = so_digitos(is_scalar($v) ? (string) $v : '');
    return $d === '' ? null : $d;
}

function str_or_null(mixed $v, int $max = 160): ?string
{
    if ($v === null) {
        return null;
    }
    $s = trim((string) $v);
    if ($s === '') {
        return null;
    }
    return mb_substr($s, 0, $max);
}

function map_funcionario(array $r): array
{
    foreach (['id', 'departamento_id', 'cargo_id', 'idade', 'total_dependentes'] as $k) {
        if (isset($r[$k])) {
            $r[$k] = (int) $r[$k];
        }
    }
    if (isset($r['salario'])) {
        $r['salario'] = (float) $r['salario'];
    }
    return $r;
}

function map_dependente(array $r): array
{
    foreach (['id', 'funcionario_id', 'deficiente', 'estudante'] as $k) {
        if (isset($r[$k])) {
            $r[$k] = (int) $r[$k];
        }
    }
    if (isset($r['data_nascimento'])) {
        $r['idade'] = idade_em($r['data_nascimento']);
    }
    return $r;
}
