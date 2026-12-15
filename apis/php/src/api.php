<?php
declare(strict_types=1);

require_once __DIR__ . '/helpers.php';

const STACK_NAME = 'php';
const STATUS_VALIDOS = ['ATIVO', 'FERIAS', 'AFASTADO', 'DESLIGADO'];
const PARENTESCOS = ['FILHO', 'FILHA', 'CONJUGE', 'COMPANHEIRO', 'ENTEADO', 'ENTEADA', 'PAI', 'MAE', 'OUTRO'];

function buscar_funcionario(int $id, bool $comDependentes = false): ?array
{
    $st = db()->prepare('SELECT * FROM vw_funcionarios_completo WHERE id = ?');
    $st->execute([$id]);
    $f = $st->fetch();
    if (!$f) {
        return null;
    }
    $f = map_funcionario($f);
    if ($comDependentes) {
        $st = db()->prepare('SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome');
        $st->execute([$id]);
        $f['dependentes'] = array_map('map_dependente', $st->fetchAll());
    }
    return $f;
}

/**
 * Valida e normaliza o payload de funcionário.
 * @return array{0: array<string,mixed>, 1: array<string,string>} [dados, erros]
 */
function validar_funcionario(array $in, ?int $ignorarId = null): array
{
    $erros = [];
    $pdo = db();

    $nome = str_or_null($in['nome'] ?? null, 160);
    if ($nome === null || mb_strlen($nome) < 3) {
        $erros['nome'] = 'Informe o nome completo (mínimo 3 caracteres).';
    }

    $cpf = so_digitos(isset($in['cpf']) ? (string) $in['cpf'] : '');
    if (strlen($cpf) !== 11 || !cpf_valido($cpf)) {
        $erros['cpf'] = 'CPF inválido.';
    }

    $nasc = $in['data_nascimento'] ?? null;
    if (!data_valida(is_string($nasc) ? $nasc : null)) {
        $erros['data_nascimento'] = 'Data de nascimento inválida (use AAAA-MM-DD).';
    } elseif ($nasc > hoje()) {
        $erros['data_nascimento'] = 'A data de nascimento não pode estar no futuro.';
    } else {
        $idade = idade_em($nasc);
        if ($idade < 16 || $idade > 100) {
            $erros['data_nascimento'] = 'Idade deve estar entre 16 e 100 anos (calculada: ' . $idade . ').';
        }
    }

    $email = mb_strtolower(str_or_null($in['email'] ?? null, 160) ?? '');
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $erros['email'] = 'E-mail inválido.';
    }

    $depto = filter_var($in['departamento_id'] ?? null, FILTER_VALIDATE_INT);
    if ($depto === false || $depto === null) {
        $erros['departamento_id'] = 'Selecione o departamento.';
    } else {
        $st = $pdo->prepare('SELECT 1 FROM departamentos WHERE id = ?');
        $st->execute([$depto]);
        if (!$st->fetchColumn()) {
            $erros['departamento_id'] = 'Departamento não encontrado.';
        }
    }

    $cargo = filter_var($in['cargo_id'] ?? null, FILTER_VALIDATE_INT);
    if ($cargo === false || $cargo === null) {
        $erros['cargo_id'] = 'Selecione o cargo.';
    } else {
        $st = $pdo->prepare('SELECT departamento_id FROM cargos WHERE id = ?');
        $st->execute([$cargo]);
        $cargoDepto = $st->fetchColumn();
        if ($cargoDepto === false) {
            $erros['cargo_id'] = 'Cargo não encontrado.';
        } elseif ($depto && (int) $cargoDepto !== (int) $depto) {
            $erros['cargo_id'] = 'O cargo selecionado não pertence ao departamento escolhido.';
        }
    }

    $salario = $in['salario'] ?? null;
    if (!is_numeric($salario) || (float) $salario < 0) {
        $erros['salario'] = 'Salário inválido.';
    }

    $admissao = $in['data_admissao'] ?? null;
    if (!data_valida(is_string($admissao) ? $admissao : null)) {
        $erros['data_admissao'] = 'Data de admissão inválida (use AAAA-MM-DD).';
    } elseif ($admissao > hoje()) {
        $erros['data_admissao'] = 'A data de admissão não pode estar no futuro.';
    }

    $status = strtoupper((string) ($in['status'] ?? 'ATIVO'));
    if (!in_array($status, STATUS_VALIDOS, true)) {
        $erros['status'] = 'Status inválido (ATIVO, FERIAS, AFASTADO ou DESLIGADO).';
    }

    $uf = str_or_null($in['uf'] ?? null, 2);
    if ($uf !== null) {
        $uf = strtoupper($uf);
        if (!preg_match('/^[A-Z]{2}$/', $uf)) {
            $erros['uf'] = 'UF inválida.';
        }
    }
    $cep = digits_to_null($in['cep'] ?? null);
    if ($cep !== null && strlen($cep) !== 8) {
        $erros['cep'] = 'CEP deve ter 8 dígitos.';
    }

    // Unicidade (considera inclusive registros na lixeira)
    if (!isset($erros['cpf']) || $cpf !== '') {
        $st = $pdo->prepare('SELECT id FROM funcionarios WHERE cpf = ? AND id <> ?');
        $st->execute([$cpf, $ignorarId ?? 0]);
        if ($st->fetchColumn()) {
            $erros['cpf'] = 'Já existe um funcionário cadastrado com este CPF.';
        }
    }
    if ($email !== '') {
        $st = $pdo->prepare('SELECT id FROM funcionarios WHERE lower(email) = ? AND id <> ?');
        $st->execute([$email, $ignorarId ?? 0]);
        if ($st->fetchColumn()) {
            $erros['email'] = 'Já existe um funcionário cadastrado com este e-mail.';
        }
    }

    $dados = [
        'nome' => $nome,
        'cpf' => $cpf,
        'data_nascimento' => $nasc,
        'email' => $email,
        'telefone' => str_or_null($in['telefone'] ?? null, 30),
        'celular' => str_or_null($in['celular'] ?? null, 30),
        'cep' => $cep,
        'logradouro' => str_or_null($in['logradouro'] ?? null, 160),
        'numero' => str_or_null($in['numero'] ?? null, 20),
        'complemento' => str_or_null($in['complemento'] ?? null, 80),
        'bairro' => str_or_null($in['bairro'] ?? null, 80),
        'cidade' => str_or_null($in['cidade'] ?? null, 80),
        'uf' => $uf,
        'departamento_id' => (int) $depto,
        'cargo_id' => (int) $cargo,
        'salario' => round((float) $salario, 2),
        'data_admissao' => $admissao,
        'status' => $status,
        'observacoes' => str_or_null($in['observacoes'] ?? null, 1000),
    ];

    return [$dados, $erros];
}

function inserir_funcionario(array $d): int
{
    $pdo = db();
    $st = $pdo->prepare(
        'INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular, cep, logradouro, numero,
            complemento, bairro, cidade, uf, departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    );
    $st->execute([
        'TMP-' . bin2hex(random_bytes(6)), $d['nome'], $d['cpf'], $d['data_nascimento'], $d['email'], $d['telefone'],
        $d['celular'], $d['cep'], $d['logradouro'], $d['numero'], $d['complemento'], $d['bairro'], $d['cidade'], $d['uf'],
        $d['departamento_id'], $d['cargo_id'], $d['salario'], $d['data_admissao'],
        $d['status'] === 'DESLIGADO' ? hoje() : null, $d['status'], $d['observacoes'],
    ]);
    $id = (int) $pdo->lastInsertId();
    $matricula = 'F' . str_pad((string) $id, 5, '0', STR_PAD_LEFT);
    $pdo->prepare('UPDATE funcionarios SET matricula = ? WHERE id = ?')->execute([$matricula, $id]);
    return $id;
}

function validar_dependente(array $in, ?int $ignorarId = null): array
{
    $erros = [];
    $nome = str_or_null($in['nome'] ?? null, 160);
    if ($nome === null || mb_strlen($nome) < 2) {
        $erros['nome'] = 'Informe o nome do dependente.';
    }
    $nasc = $in['data_nascimento'] ?? null;
    if (!data_valida(is_string($nasc) ? $nasc : null)) {
        $erros['data_nascimento'] = 'Data de nascimento inválida (use AAAA-MM-DD).';
    } elseif ($nasc > hoje()) {
        $erros['data_nascimento'] = 'A data de nascimento não pode estar no futuro.';
    } elseif (idade_em($nasc) > 110) {
        $erros['data_nascimento'] = 'Data de nascimento improvável (mais de 110 anos).';
    }
    $parentesco = strtoupper((string) ($in['parentesco'] ?? ''));
    if (!in_array($parentesco, PARENTESCOS, true)) {
        $erros['parentesco'] = 'Parentesco inválido.';
    }
    $cpf = digits_to_null($in['cpf'] ?? null);
    if ($cpf !== null) {
        if (!cpf_valido($cpf)) {
            $erros['cpf'] = 'CPF do dependente inválido.';
        } else {
            $st = db()->prepare('SELECT id FROM dependentes WHERE cpf = ? AND id <> ?');
            $st->execute([$cpf, $ignorarId ?? 0]);
            if ($st->fetchColumn()) {
                $erros['cpf'] = 'Já existe um dependente cadastrado com este CPF.';
            }
        }
    }
    $dados = [
        'nome' => $nome,
        'data_nascimento' => $nasc,
        'parentesco' => $parentesco,
        'cpf' => $cpf,
        'deficiente' => !empty($in['deficiente']) ? 1 : 0,
        'estudante' => !empty($in['estudante']) ? 1 : 0,
    ];
    return [$dados, $erros];
}

function api_handle(string $method, string $path): never
{
    $pdo = db();
    $path = rtrim($path, '/') ?: '/';

    // ---------- públicas ----------
    if ($method === 'GET' && $path === '/health') {
        $ok = $pdo->query('SELECT 1')->fetchColumn() === 1;
        json_out(['status' => $ok ? 'ok' : 'erro', 'stack' => STACK_NAME, 'versao' => '1.0', 'banco' => 'sqlite', 'hora' => date('c')]);
    }

    if ($method === 'POST' && $path === '/auth/login') {
        $in = body_json();
        $email = mb_strtolower(trim((string) ($in['email'] ?? '')));
        $senha = (string) ($in['senha'] ?? '');
        $st = $pdo->prepare('SELECT * FROM usuarios WHERE lower(email) = ? AND ativo = 1');
        $st->execute([$email]);
        $u = $st->fetch();
        if (!$u || !pbkdf2_check($senha, $u['senha_hash'])) {
            fail('Credenciais inválidas.', 401);
        }
        $payload = [
            'sub' => (int) $u['id'], 'nome' => $u['nome'], 'email' => $u['email'], 'papel' => $u['papel'],
            'iat' => time(), 'exp' => time() + JWT_TTL, 'stack' => STACK_NAME,
        ];
        json_out([
            'token' => jwt_encode($payload),
            'usuario' => ['id' => (int) $u['id'], 'nome' => $u['nome'], 'email' => $u['email'], 'papel' => $u['papel']],
        ]);
    }

    // ---------- autenticadas ----------
    $user = auth_user();

    if ($method === 'GET' && $path === '/auth/me') {
        json_out(['usuario' => ['id' => $user['sub'], 'nome' => $user['nome'], 'email' => $user['email'], 'papel' => $user['papel']]]);
    }

    if ($method === 'GET' && $path === '/departamentos') {
        $rows = $pdo->query(
            "SELECT d.id, d.nome, d.sigla, d.centro_custo, d.ativo,
                    (SELECT COUNT(*) FROM funcionarios f WHERE f.departamento_id = d.id AND f.excluido_em IS NULL) AS total_funcionarios
             FROM departamentos d ORDER BY d.nome"
        )->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['ativo'] = (int) $r['ativo'];
            $r['total_funcionarios'] = (int) $r['total_funcionarios'];
        }
        json_out(['dados' => $rows]);
    }

    if ($method === 'GET' && $path === '/cargos') {
        $sql = "SELECT c.id, c.titulo, c.nivel, c.salario_base_min, c.salario_base_max, c.departamento_id, d.nome AS departamento_nome
                FROM cargos c JOIN departamentos d ON d.id = c.departamento_id";
        $params = [];
        if (isset($_GET['departamento_id']) && $_GET['departamento_id'] !== '') {
            $sql .= ' WHERE c.departamento_id = ?';
            $params[] = (int) $_GET['departamento_id'];
        }
        $sql .= ' ORDER BY d.nome, c.titulo';
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $rows = $st->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['departamento_id'] = (int) $r['departamento_id'];
            $r['salario_base_min'] = (float) $r['salario_base_min'];
            $r['salario_base_max'] = $r['salario_base_max'] !== null ? (float) $r['salario_base_max'] : null;
        }
        json_out(['dados' => $rows]);
    }

    // ---------- funcionários: export CSV / import (extras da stack de referência) ----------
    if ($method === 'GET' && $path === '/funcionarios/export.csv') {
        $rows = $pdo->query('SELECT * FROM vw_funcionarios_completo WHERE excluido_em IS NULL ORDER BY nome')->fetchAll();
        $fh = fopen('php://temp', 'r+');
        fwrite($fh, "\xEF\xBB\xBF");
        fputcsv($fh, ['matricula', 'nome', 'cpf', 'data_nascimento', 'idade', 'email', 'celular', 'departamento', 'cargo', 'salario', 'data_admissao', 'status'], ';');
        foreach ($rows as $r) {
            fputcsv($fh, [$r['matricula'], $r['nome'], $r['cpf'], $r['data_nascimento'], $r['idade'], $r['email'], $r['celular'],
                $r['departamento_nome'], $r['cargo_titulo'], number_format((float) $r['salario'], 2, ',', ''), $r['data_admissao'], $r['status']], ';');
        }
        rewind($fh);
        $csv = stream_get_contents($fh);
        fclose($fh);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="funcionarios.csv"');
        echo $csv;
        exit;
    }

    if ($method === 'POST' && $path === '/funcionarios/import') {
        require_roles('ADMIN', 'RH');
        $in = body_json();
        $csv = (string) ($in['csv'] ?? '');
        $linhas = preg_split('/\r\n|\n|\r/', trim($csv)) ?: [];
        $importados = 0;
        $erros = [];
        foreach ($linhas as $idx => $linha) {
            if ($idx === 0 || trim($linha) === '') {
                continue; // cabeçalho
            }
            $cols = str_getcsv($linha, ';');
            if (count($cols) < 8) {
                $erros[] = ['linha' => $idx + 1, 'erro' => 'Colunas insuficientes (esperado: nome;cpf;data_nascimento;email;departamento_id;cargo_id;salario;data_admissao[;status]).'];
                continue;
            }
            [$d, $e] = validar_funcionario([
                'nome' => $cols[0], 'cpf' => $cols[1], 'data_nascimento' => $cols[2], 'email' => $cols[3],
                'departamento_id' => $cols[4], 'cargo_id' => $cols[5], 'salario' => str_replace(',', '.', $cols[6]),
                'data_admissao' => $cols[7], 'status' => $cols[8] ?? 'ATIVO',
            ]);
            if ($e) {
                $erros[] = ['linha' => $idx + 1, 'erro' => implode(' ', $e)];
                continue;
            }
            try {
                inserir_funcionario($d);
                $importados++;
            } catch (Throwable $t) {
                $erros[] = ['linha' => $idx + 1, 'erro' => 'Falha ao inserir: ' . $t->getMessage()];
            }
        }
        json_out(['importados' => $importados, 'erros' => $erros, 'total_linhas' => max(0, count($linhas) - 1)]);
    }

    // ---------- funcionários: coleção ----------
    if ($method === 'GET' && $path === '/funcionarios') {
        $where = [];
        $params = [];
        $excluidos = ($_GET['excluidos'] ?? '0') === '1';
        $where[] = $excluidos ? 'v.excluido_em IS NOT NULL' : 'v.excluido_em IS NULL';

        $busca = trim((string) ($_GET['busca'] ?? ''));
        if ($busca !== '') {
            $like = '%' . $busca . '%';
            $dig = so_digitos($busca);
            $where[] = '(v.nome LIKE ? OR v.email LIKE ? OR v.matricula LIKE ? OR REPLACE(REPLACE(REPLACE(v.cpf, \'.\', \'\'), \'-\', \'\'), \' \', \'\') LIKE ?)';
            array_push($params, $like, $like, $like, '%' . ($dig !== '' ? $dig : $busca) . '%');
        }
        if (($_GET['departamento_id'] ?? '') !== '') {
            $where[] = 'v.departamento_id = ?';
            $params[] = (int) $_GET['departamento_id'];
        }
        if (($_GET['cargo_id'] ?? '') !== '') {
            $where[] = 'v.cargo_id = ?';
            $params[] = (int) $_GET['cargo_id'];
        }
        if (($_GET['status'] ?? '') !== '') {
            $where[] = 'v.status = ?';
            $params[] = strtoupper((string) $_GET['status']);
        }
        if (($_GET['idade_min'] ?? '') !== '') {
            $where[] = 'v.idade >= ?';
            $params[] = (int) $_GET['idade_min'];
        }
        if (($_GET['idade_max'] ?? '') !== '') {
            $where[] = 'v.idade <= ?';
            $params[] = (int) $_GET['idade_max'];
        }
        $whereSql = 'WHERE ' . implode(' AND ', $where);

        $ordemMap = [
            'nome' => 'v.nome', 'data_nascimento' => 'v.data_nascimento', 'idade' => 'v.idade', 'salario' => 'v.salario',
            'data_admissao' => 'v.data_admissao', 'status' => 'v.status', 'id' => 'v.id', 'matricula' => 'v.matricula',
        ];
        $ordenar = $ordemMap[$_GET['ordenar'] ?? 'nome'] ?? 'v.nome';
        $ordem = strtolower((string) ($_GET['ordem'] ?? 'asc')) === 'desc' ? 'DESC' : 'ASC';

        $porPagina = max(1, min(100, (int) ($_GET['por_pagina'] ?? 10)));
        $pagina = max(1, (int) ($_GET['pagina'] ?? 1));

        $st = $pdo->prepare("SELECT COUNT(*) FROM vw_funcionarios_completo v $whereSql");
        $st->execute($params);
        $total = (int) $st->fetchColumn();

        $sql = "SELECT v.* FROM vw_funcionarios_completo v $whereSql ORDER BY $ordenar $ordem, v.id ASC LIMIT " . $porPagina . ' OFFSET ' . (($pagina - 1) * $porPagina);
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $dados = array_map('map_funcionario', $st->fetchAll());

        json_out([
            'dados' => $dados,
            'paginacao' => [
                'pagina' => $pagina, 'por_pagina' => $porPagina, 'total' => $total,
                'total_paginas' => (int) ceil($total / $porPagina),
            ],
        ]);
    }

    if ($method === 'POST' && $path === '/funcionarios') {
        require_roles('ADMIN', 'RH');
        [$d, $erros] = validar_funcionario(body_json());
        if ($erros) {
            fail('Erro de validação', 422, ['detalhes' => $erros]);
        }
        $id = inserir_funcionario($d);
        json_out(['funcionario' => buscar_funcionario($id, true), 'mensagem' => 'Funcionário cadastrado com sucesso.'], 201);
    }

    if (preg_match('#^/funcionarios/(\d+)$#', $path, $m)) {
        $id = (int) $m[1];
        if ($method === 'GET') {
            $f = buscar_funcionario($id, true);
            if (!$f) {
                fail('Funcionário não encontrado.', 404);
            }
            json_out(['funcionario' => $f]);
        }
        if ($method === 'PUT' || $method === 'PATCH') {
            require_roles('ADMIN', 'RH');
            $atual = $pdo->query("SELECT * FROM funcionarios WHERE id = $id")->fetch();
            if (!$atual) {
                fail('Funcionário não encontrado.', 404);
            }
            if ($atual['excluido_em'] !== null) {
                fail('Funcionário está na lixeira. Restaure antes de editar.', 409);
            }
            [$d, $erros] = validar_funcionario(body_json(), $id);
            if ($erros) {
                fail('Erro de validação', 422, ['detalhes' => $erros]);
            }
            $demissao = null;
            if ($d['status'] === 'DESLIGADO') {
                $demissao = $atual['data_demissao'] ?: hoje();
            }
            $st = $pdo->prepare(
                "UPDATE funcionarios SET nome=?, cpf=?, data_nascimento=?, email=?, telefone=?, celular=?, cep=?, logradouro=?, numero=?,
                    complemento=?, bairro=?, cidade=?, uf=?, departamento_id=?, cargo_id=?, salario=?, data_admissao=?, data_demissao=?,
                    status=?, observacoes=?, atualizado_em=datetime('now','localtime') WHERE id=?"
            );
            $st->execute([
                $d['nome'], $d['cpf'], $d['data_nascimento'], $d['email'], $d['telefone'], $d['celular'], $d['cep'], $d['logradouro'],
                $d['numero'], $d['complemento'], $d['bairro'], $d['cidade'], $d['uf'], $d['departamento_id'], $d['cargo_id'],
                $d['salario'], $d['data_admissao'], $demissao, $d['status'], $d['observacoes'], $id,
            ]);
            json_out(['funcionario' => buscar_funcionario($id, true), 'mensagem' => 'Funcionário atualizado com sucesso.']);
        }
        if ($method === 'DELETE') {
            require_roles('ADMIN', 'RH');
            $f = $pdo->query("SELECT * FROM funcionarios WHERE id = $id")->fetch();
            if (!$f || $f['excluido_em'] !== null) {
                fail('Funcionário não encontrado.', 404);
            }
            $st = $pdo->prepare('SELECT COUNT(*) FROM dependentes WHERE funcionario_id = ?');
            $st->execute([$id]);
            $n = (int) $st->fetchColumn();
            if ($n > 0) {
                fail("Não é possível excluir: o funcionário possui $n dependente(s) cadastrado(s). Remova os dependentes antes.", 409, ['dependentes' => $n]);
            }
            $pdo->prepare("UPDATE funcionarios SET excluido_em = datetime('now','localtime'), atualizado_em = datetime('now','localtime') WHERE id = ?")->execute([$id]);
            json_out(['mensagem' => 'Funcionário enviado para a lixeira (soft delete).', 'id' => $id]);
        }
    }

    if ($method === 'POST' && preg_match('#^/funcionarios/(\d+)/restaurar$#', $path, $m)) {
        require_roles('ADMIN', 'RH');
        $id = (int) $m[1];
        $f = $pdo->query("SELECT * FROM funcionarios WHERE id = $id")->fetch();
        if (!$f) {
            fail('Funcionário não encontrado.', 404);
        }
        $pdo->prepare("UPDATE funcionarios SET excluido_em = NULL, atualizado_em = datetime('now','localtime') WHERE id = ?")->execute([$id]);
        json_out(['mensagem' => 'Funcionário restaurado com sucesso.', 'funcionario' => buscar_funcionario($id, true)]);
    }

    // ---------- dependentes ----------
    if (preg_match('#^/funcionarios/(\d+)/dependentes$#', $path, $m)) {
        $fid = (int) $m[1];
        if ($method === 'GET') {
            if (!buscar_funcionario($fid)) {
                fail('Funcionário não encontrado.', 404);
            }
            $st = $pdo->prepare('SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome');
            $st->execute([$fid]);
            json_out(['dados' => array_map('map_dependente', $st->fetchAll())]);
        }
        if ($method === 'POST') {
            require_roles('ADMIN', 'RH');
            $f = $pdo->query("SELECT id, excluido_em FROM funcionarios WHERE id = $fid")->fetch();
            if (!$f) {
                fail('Funcionário não encontrado.', 404);
            }
            if ($f['excluido_em'] !== null) {
                fail('Funcionário está na lixeira.', 409);
            }
            [$d, $erros] = validar_dependente(body_json());
            if ($erros) {
                fail('Erro de validação', 422, ['detalhes' => $erros]);
            }
            $st = $pdo->prepare('INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante) VALUES (?,?,?,?,?,?,?)');
            $st->execute([$fid, $d['nome'], $d['data_nascimento'], $d['parentesco'], $d['cpf'], $d['deficiente'], $d['estudante']]);
            $did = (int) $pdo->lastInsertId();
            $dep = $pdo->query("SELECT * FROM dependentes WHERE id = $did")->fetch();
            json_out(['dependente' => map_dependente($dep), 'mensagem' => 'Dependente cadastrado com sucesso.'], 201);
        }
    }

    if (preg_match('#^/dependentes/(\d+)$#', $path, $m)) {
        $did = (int) $m[1];
        $dep = $pdo->query("SELECT * FROM dependentes WHERE id = $did")->fetch();
        if (!$dep) {
            fail('Dependente não encontrado.', 404);
        }
        if ($method === 'PUT' || $method === 'PATCH') {
            require_roles('ADMIN', 'RH');
            [$d, $erros] = validar_dependente(body_json(), $did);
            if ($erros) {
                fail('Erro de validação', 422, ['detalhes' => $erros]);
            }
            $pdo->prepare('UPDATE dependentes SET nome=?, data_nascimento=?, parentesco=?, cpf=?, deficiente=?, estudante=? WHERE id=?')
                ->execute([$d['nome'], $d['data_nascimento'], $d['parentesco'], $d['cpf'], $d['deficiente'], $d['estudante'], $did]);
            json_out(['dependente' => map_dependente($pdo->query("SELECT * FROM dependentes WHERE id = $did")->fetch()), 'mensagem' => 'Dependente atualizado com sucesso.']);
        }
        if ($method === 'DELETE') {
            require_roles('ADMIN', 'RH');
            $pdo->prepare('DELETE FROM dependentes WHERE id = ?')->execute([$did]);
            json_out(['mensagem' => 'Dependente removido com sucesso.', 'id' => $did]);
        }
    }

    // ---------- dashboard ----------
    if ($method === 'GET' && $path === '/dashboard') {
        $one = fn(string $sql) => $pdo->query($sql)->fetchColumn();
        $totais = $pdo->query(
            "SELECT COUNT(*) AS total_funcionarios,
                    SUM(CASE WHEN status='ATIVO' THEN 1 ELSE 0 END) AS ativos,
                    SUM(CASE WHEN status='FERIAS' THEN 1 ELSE 0 END) AS ferias,
                    SUM(CASE WHEN status='AFASTADO' THEN 1 ELSE 0 END) AS afastados,
                    SUM(CASE WHEN status='DESLIGADO' THEN 1 ELSE 0 END) AS desligados,
                    ROUND(AVG(idade), 1) AS idade_media, ROUND(AVG(salario), 2) AS salario_medio
             FROM vw_funcionarios_completo WHERE excluido_em IS NULL"
        )->fetch();
        $dep = (int) $one('SELECT COUNT(*) FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL');
        $excluidos = (int) $one('SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NOT NULL');
        $aniversariantes = $pdo->query('SELECT id, nome, dia, departamento_nome, data_nascimento FROM vw_aniversariantes_mes ORDER BY dia')->fetchAll();
        $porDepto = $pdo->query('SELECT departamento_id, departamento, sigla, quantidade, salario_medio FROM vw_headcount_departamento ORDER BY quantidade DESC, departamento')->fetchAll();
        $porCargo = $pdo->query(
            "SELECT c.titulo AS cargo, COUNT(f.id) AS quantidade FROM cargos c
             LEFT JOIN funcionarios f ON f.cargo_id = c.id AND f.excluido_em IS NULL
             GROUP BY c.id, c.titulo ORDER BY quantidade DESC, cargo"
        )->fetchAll();
        $porStatus = $pdo->query(
            "SELECT status, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status ORDER BY quantidade DESC"
        )->fetchAll();
        $porFaixa = $pdo->query('SELECT faixa, quantidade FROM vw_faixa_etaria ORDER BY faixa')->fetchAll();
        $admissoes = $pdo->query(
            "SELECT strftime('%Y-%m', data_admissao) AS mes, COUNT(*) AS quantidade FROM funcionarios
             WHERE excluido_em IS NULL GROUP BY mes ORDER BY mes"
        )->fetchAll();
        $admissoes = array_slice($admissoes, -12);

        json_out([
            'total_funcionarios' => (int) $totais['total_funcionarios'],
            'ativos' => (int) $totais['ativos'], 'ferias' => (int) $totais['ferias'], 'afastados' => (int) $totais['afastados'],
            'desligados' => (int) $totais['desligados'], 'excluidos' => $excluidos, 'total_dependentes' => $dep,
            'idade_media' => (float) $totais['idade_media'], 'salario_medio' => (float) $totais['salario_medio'],
            'aniversariantes_mes' => $aniversariantes,
            'por_departamento' => array_map(fn($r) => ['departamento_id' => (int) $r['departamento_id'], 'departamento' => $r['departamento'], 'sigla' => $r['sigla'], 'quantidade' => (int) $r['quantidade'], 'salario_medio' => (float) $r['salario_medio']], $porDepto),
            'por_cargo' => array_map(fn($r) => ['cargo' => $r['cargo'], 'quantidade' => (int) $r['quantidade']], $porCargo),
            'por_status' => array_map(fn($r) => ['status' => $r['status'], 'quantidade' => (int) $r['quantidade']], $porStatus),
            'por_faixa_etaria' => array_map(fn($r) => ['faixa' => $r['faixa'], 'quantidade' => (int) $r['quantidade']], $porFaixa),
            'admissoes_por_mes' => array_map(fn($r) => ['mes' => $r['mes'], 'quantidade' => (int) $r['quantidade']], $admissoes),
        ]);
    }

    // ---------- auditoria ----------
    if ($method === 'GET' && $path === '/auditoria') {
        require_roles('ADMIN', 'RH');
        $where = [];
        $params = [];
        if (($_GET['tabela'] ?? '') !== '') {
            $where[] = 'tabela = ?';
            $params[] = (string) $_GET['tabela'];
        }
        if (($_GET['registro_id'] ?? '') !== '') {
            $where[] = 'registro_id = ?';
            $params[] = (int) $_GET['registro_id'];
        }
        $limite = max(1, min(200, (int) ($_GET['limite'] ?? 30)));
        $sql = 'SELECT * FROM auditoria ' . ($where ? 'WHERE ' . implode(' AND ', $where) : '') . " ORDER BY id DESC LIMIT $limite";
        $st = $pdo->prepare($sql);
        $st->execute($params);
        $rows = $st->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['registro_id'] = $r['registro_id'] !== null ? (int) $r['registro_id'] : null;
            $r['dados_anteriores'] = $r['dados_anteriores'] ? json_decode($r['dados_anteriores'], true) : null;
            $r['dados_novos'] = $r['dados_novos'] ? json_decode($r['dados_novos'], true) : null;
        }
        json_out(['dados' => $rows]);
    }

    fail('Rota não encontrada: ' . $method . ' /api/v1' . $path, 404);
}
