<?php
declare(strict_types=1);

/**
 * funcionarios-lab | front controller da stack de referência (PHP 8.4 + SQLite)
 * - /api/v1/*  -> API REST JSON (src/api.php)
 * - /docs      -> Swagger UI (CDN) apontando para /openapi.yaml
 * - demais GET -> SPA (app.html + assets/app.js)
 */
const ROOT = __DIR__ . '/../../..';

if (PHP_SAPI === 'cli-server') {
    $file = __DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if ($file !== __DIR__ . '/' && is_file($file)) {
        return false; // serve assets estáticos
    }
}

require __DIR__ . '/../src/helpers.php';
require __DIR__ . '/../src/api.php';

cors();
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if (str_starts_with($path, '/api/v1')) {
    try {
        api_handle($method, substr($path, strlen('/api/v1')));
    } catch (Throwable $t) {
        error_log('[api] ' . $t->getMessage() . ' @ ' . $t->getFile() . ':' . $t->getLine());
        fail('Erro interno: ' . $t->getMessage(), 500);
    }
}

if ($path === '/openapi.yaml') {
    header('Content-Type: application/yaml; charset=utf-8');
    readfile(ROOT . '/spec/openapi.yaml');
    exit;
}

if ($path === '/docs') {
    header('Content-Type: text/html; charset=utf-8');
    echo <<<'HTML'
<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>API Docs · funcionarios-lab</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>window.onload=()=>SwaggerUIBundle({url:'/openapi.yaml',dom_id:'#swagger-ui'});</script>
</body></html>
HTML;
    exit;
}

if ($method === 'GET' && ($path === '/' || $path === '/index.html')) {
    header('Content-Type: text/html; charset=utf-8');
    readfile(__DIR__ . '/app.html');
    exit;
}

http_response_code(404);
header('Content-Type: text/plain; charset=utf-8');
echo '404';
