using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;

// =====================================================================
// funcionarios-lab | API ASP.NET Core 8 (minimal API + Microsoft.Data.Sqlite)
// Mesmo contrato /api/v1 da stack de referÃªncia PHP. Porta 5080.
// =====================================================================

const string STACK = "dotnet";
const string SecretDefault = "funcionarios-lab-secret-2026";
const int JwtTtl = 7200;
string[] statusValidos = { "ATIVO", "FERIAS", "AFASTADO", "DESLIGADO" };
string[] parentescos = { "FILHO", "FILHA", "CONJUGE", "COMPANHEIRO", "ENTEADO", "ENTEADA", "PAI", "MAE", "OUTRO" };
string[] rolesWrite = { "ADMIN", "RH" };

string secret = Environment.GetEnvironmentVariable("JWT_SECRET") ?? SecretDefault;
string dbPath = Environment.GetEnvironmentVariable("LAB_DB_PATH") ?? FindDb();

var builder = WebApplication.CreateBuilder(args);
builder.Logging.SetMinimumLevel(LogLevel.Warning);
var app = builder.Build();

app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["Access-Control-Allow-Origin"] = "*";
    ctx.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With";
    ctx.Response.Headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
    if (ctx.Request.Method == "OPTIONS") { ctx.Response.StatusCode = 204; return; }
    try { await next(); }
    catch (ApiEx ex)
    {
        var payload = new Dictionary<string, object?> { ["erro"] = ex.Message };
        if (ex.Extra != null) foreach (var kv in ex.Extra) payload[kv.Key] = kv.Value;
        ctx.Response.StatusCode = ex.Status;
        await ctx.Response.WriteAsJsonAsync(payload);
    }
    catch (Exception ex)
    {
        Console.Error.WriteLine("[dotnet api] " + ex);
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new { erro = "Erro interno: " + ex.Message });
    }
});

// ----------------------------- pÃºblicas -----------------------------
app.MapGet("/api/v1/health", (HttpContext ctx) =>
{
    var ok = Scalar("SELECT 1")?.ToString() == "1";
    return Results.Json(new { status = ok ? "ok" : "erro", stack = STACK, versao = "1.0", banco = "sqlite", hora = DateTimeOffset.Now.ToString("o") });
});

app.MapPost("/api/v1/auth/login", async (HttpContext ctx) =>
{
    var inp = await BodyJson(ctx);
    var email = GetStr(inp, "email")?.Trim().ToLowerInvariant() ?? "";
    var senha = GetStr(inp, "senha") ?? "";
    var u = QueryOne("SELECT * FROM usuarios WHERE lower(email) = $email AND ativo = 1", ("$email", email));
    if (u == null || !Pbkdf2Check(senha, Str(u, "senha_hash"))) throw new ApiEx(401, "Credenciais invÃ¡lidas.");
    var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    var payload = new Dictionary<string, object?>
    {
        ["sub"] = Convert.ToInt32(u["id"]), ["nome"] = Str(u, "nome"), ["email"] = Str(u, "email"), ["papel"] = Str(u, "papel"),
        ["iat"] = now, ["exp"] = now + JwtTtl, ["stack"] = STACK
    };
    return Results.Json(new
    {
        token = JwtEncode(payload),
        usuario = new { id = Convert.ToInt32(u["id"]), nome = Str(u, "nome"), email = Str(u, "email"), papel = Str(u, "papel") }
    });
});

// ----------------------------- autenticadas -----------------------------
app.MapGet("/api/v1/auth/me", (HttpContext ctx) =>
{
    var user = Auth(ctx);
    return Results.Json(new { usuario = new { id = Convert.ToInt32(user["sub"]), nome = user["nome"], email = user["email"], papel = user["papel"] } });
});

app.MapGet("/api/v1/departamentos", (HttpContext ctx) =>
{
    Auth(ctx);
    var rows = Query(@"SELECT d.id, d.nome, d.sigla, d.centro_custo, d.ativo,
        (SELECT COUNT(*) FROM funcionarios f WHERE f.departamento_id = d.id AND f.excluido_em IS NULL) AS total_funcionarios
        FROM departamentos d ORDER BY d.nome");
    return Results.Json(new { dados = rows.Select(r => new
    {
        id = Convert.ToInt32(r["id"]), nome = Str(r, "nome"), sigla = Str(r, "sigla"), centro_custo = r["centro_custo"] == DBNull.Value ? null : Str(r, "centro_custo"),
        ativo = Convert.ToInt32(r["ativo"]), total_funcionarios = Convert.ToInt32(r["total_funcionarios"])
    }) });
});

app.MapGet("/api/v1/cargos", (HttpContext ctx) =>
{
    Auth(ctx);
    var sql = @"SELECT c.id, c.titulo, c.nivel, c.salario_base_min, c.salario_base_max, c.departamento_id, d.nome AS departamento_nome
                FROM cargos c JOIN departamentos d ON d.id = c.departamento_id";
    var qs = ctx.Request.Query;
    var p = new List<(string, object?)>();
    if (!string.IsNullOrEmpty(qs["departamento_id"].ToString())) { sql += " WHERE c.departamento_id = $d"; p.Add(("$d", ToInt(qs["departamento_id"].ToString()) ?? 0)); }
    sql += " ORDER BY d.nome, c.titulo";
    var rows = Query(sql, p.ToArray());
    return Results.Json(new { dados = rows.Select(r => new
    {
        id = Convert.ToInt32(r["id"]), titulo = Str(r, "titulo"), nivel = Str(r, "nivel"),
        salario_base_min = Convert.ToDouble(r["salario_base_min"]),
        salario_base_max = r["salario_base_max"] == DBNull.Value ? (double?)null : Convert.ToDouble(r["salario_base_max"]),
        departamento_id = Convert.ToInt32(r["departamento_id"]), departamento_nome = Str(r, "departamento_nome")
    }) });
});

app.MapGet("/api/v1/funcionarios", (HttpContext ctx) =>
{
    Auth(ctx);
    var q = ctx.Request.Query;
    var where = new List<string>();
    var p = new List<(string, object?)>();
    var excluidos = q["excluidos"].ToString() == "1";
    where.Add(excluidos ? "v.excluido_em IS NOT NULL" : "v.excluido_em IS NULL");
    var busca = q["busca"].ToString().Trim();
    if (busca.Length > 0)
    {
        var like = "%" + busca + "%";
        var dig = OnlyDigits(busca);
        where.Add("(v.nome LIKE $b1 OR v.email LIKE $b2 OR v.matricula LIKE $b3 OR REPLACE(REPLACE(REPLACE(v.cpf,'.',''),'-',''),' ','') LIKE $b4)");
        p.Add(("$b1", like)); p.Add(("$b2", like)); p.Add(("$b3", like)); p.Add(("$b4", "%" + (dig.Length > 0 ? dig : busca) + "%"));
    }
    if (!string.IsNullOrEmpty(q["departamento_id"].ToString())) { where.Add("v.departamento_id = $dep"); p.Add(("$dep", ToInt(q["departamento_id"].ToString()) ?? 0)); }
    if (!string.IsNullOrEmpty(q["cargo_id"].ToString())) { where.Add("v.cargo_id = $cargo"); p.Add(("$cargo", ToInt(q["cargo_id"].ToString()) ?? 0)); }
    if (!string.IsNullOrEmpty(q["status"].ToString())) { where.Add("v.status = $st"); p.Add(("$st", q["status"].ToString().ToUpperInvariant())); }
    if (!string.IsNullOrEmpty(q["idade_min"].ToString())) { where.Add("v.idade >= $imin"); p.Add(("$imin", ToInt(q["idade_min"].ToString()) ?? 0)); }
    if (!string.IsNullOrEmpty(q["idade_max"].ToString())) { where.Add("v.idade <= $imax"); p.Add(("$imax", ToInt(q["idade_max"].ToString()) ?? 0)); }
    var whereSql = "WHERE " + string.Join(" AND ", where);
    var ordemMap = new Dictionary<string, string> { ["nome"] = "v.nome", ["data_nascimento"] = "v.data_nascimento", ["idade"] = "v.idade", ["salario"] = "v.salario", ["data_admissao"] = "v.data_admissao", ["status"] = "v.status", ["id"] = "v.id", ["matricula"] = "v.matricula" };
    var ordenar = ordemMap.TryGetValue(q["ordenar"].ToString(), out var col) ? col : "v.nome";
    var ordem = q["ordem"].ToString().ToLowerInvariant() == "desc" ? "DESC" : "ASC";
    var porPagina = Math.Max(1, Math.Min(100, ToInt(q["por_pagina"].ToString()) ?? 10));
    var pagina = Math.Max(1, ToInt(q["pagina"].ToString()) ?? 1);
    var total = Convert.ToInt32(Scalar($"SELECT COUNT(*) FROM vw_funcionarios_completo v {whereSql}", p.ToArray()));
    var rows = Query($"SELECT v.* FROM vw_funcionarios_completo v {whereSql} ORDER BY {ordenar} {ordem}, v.id ASC LIMIT {porPagina} OFFSET {(pagina - 1) * porPagina}", p.ToArray());
    return Results.Json(new
    {
        dados = rows.Select(MapFunc).ToList(),
        paginacao = new { pagina, por_pagina = porPagina, total, total_paginas = (int)Math.Ceiling(total / (double)porPagina) }
    });
});

app.MapPost("/api/v1/funcionarios", async (HttpContext ctx) =>
{
    Auth(ctx, rolesWrite);
    var inp = await BodyJson(ctx);
    var (d, erros) = ValidarFuncionario(inp, null);
    if (erros.Count > 0) throw new ApiEx(422, "Erro de validaÃ§Ã£o", new Dictionary<string, object?> { ["detalhes"] = erros });
    var id = InserirFuncionario(d);
    return Results.Json(new { funcionario = BuscarFuncionario(id, true), mensagem = "FuncionÃ¡rio cadastrado com sucesso." }, statusCode: 201);
});

app.MapGet("/api/v1/funcionarios/{id}", (HttpContext ctx, string id) =>
{
    Auth(ctx);
    if (!int.TryParse(id, out var fid)) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var f = BuscarFuncionario(fid, true);
    if (f == null) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    return Results.Json(new { funcionario = f });
});

app.MapPut("/api/v1/funcionarios/{id}", async (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var fid)) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var atual = QueryOne("SELECT * FROM funcionarios WHERE id = $id", ("$id", fid));
    if (atual == null) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    if (atual["excluido_em"] != DBNull.Value) throw new ApiEx(409, "FuncionÃ¡rio estÃ¡ na lixeira. Restaure antes de editar.");
    var inp = await BodyJson(ctx);
    var (d, erros) = ValidarFuncionario(inp, fid);
    if (erros.Count > 0) throw new ApiEx(422, "Erro de validaÃ§Ã£o", new Dictionary<string, object?> { ["detalhes"] = erros });
    string? demissao = null;
    if ((string)d["status"]! == "DESLIGADO") demissao = atual["data_demissao"] == DBNull.Value ? Hoje() : Str(atual, "data_demissao");
    Exec(@"UPDATE funcionarios SET nome=$nome, cpf=$cpf, data_nascimento=$nasc, email=$email, telefone=$tel, celular=$cel, cep=$cep,
           logradouro=$log, numero=$num, complemento=$comp, bairro=$bairro, cidade=$cidade, uf=$uf, departamento_id=$dep, cargo_id=$cargo,
           salario=$sal, data_admissao=$adm, data_demissao=$dem, status=$st, observacoes=$obs, atualizado_em=datetime('now','localtime') WHERE id=$id",
        ("$nome", d["nome"]), ("$cpf", d["cpf"]), ("$nasc", d["data_nascimento"]), ("$email", d["email"]), ("$tel", d["telefone"]), ("$cel", d["celular"]),
        ("$cep", d["cep"]), ("$log", d["logradouro"]), ("$num", d["numero"]), ("$comp", d["complemento"]), ("$bairro", d["bairro"]),
        ("$cidade", d["cidade"]), ("$uf", d["uf"]), ("$dep", d["departamento_id"]), ("$cargo", d["cargo_id"]), ("$sal", d["salario"]),
        ("$adm", d["data_admissao"]), ("$dem", demissao), ("$st", d["status"]), ("$obs", d["observacoes"]), ("$id", fid));
    return Results.Json(new { funcionario = BuscarFuncionario(fid, true), mensagem = "FuncionÃ¡rio atualizado com sucesso." });
});

app.MapDelete("/api/v1/funcionarios/{id}", (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var fid)) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var f = QueryOne("SELECT * FROM funcionarios WHERE id = $id", ("$id", fid));
    if (f == null || f["excluido_em"] != DBNull.Value) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var n = Convert.ToInt32(Scalar("SELECT COUNT(*) FROM dependentes WHERE funcionario_id = $id", ("$id", fid)));
    if (n > 0) throw new ApiEx(409, $"NÃ£o Ã© possÃ­vel excluir: o funcionÃ¡rio possui {n} dependente(s) cadastrado(s). Remova os dependentes antes.",
        new Dictionary<string, object?> { ["dependentes"] = n });
    Exec("UPDATE funcionarios SET excluido_em = datetime('now','localtime'), atualizado_em = datetime('now','localtime') WHERE id = $id", ("$id", fid));
    return Results.Json(new { mensagem = "FuncionÃ¡rio enviado para a lixeira (soft delete).", id = fid });
});

app.MapPost("/api/v1/funcionarios/{id}/restaurar", (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var fid)) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    if (Scalar("SELECT id FROM funcionarios WHERE id = $id", ("$id", fid)) == null) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    Exec("UPDATE funcionarios SET excluido_em = NULL, atualizado_em = datetime('now','localtime') WHERE id = $id", ("$id", fid));
    return Results.Json(new { mensagem = "FuncionÃ¡rio restaurado com sucesso.", funcionario = BuscarFuncionario(fid, true) });
});

app.MapGet("/api/v1/funcionarios/{id}/dependentes", (HttpContext ctx, string id) =>
{
    Auth(ctx);
    if (!int.TryParse(id, out var fid) || BuscarFuncionario(fid, false) == null) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var rows = Query("SELECT * FROM dependentes WHERE funcionario_id = $id ORDER BY data_nascimento, nome", ("$id", fid));
    return Results.Json(new { dados = rows.Select(MapDep).ToList() });
});

app.MapPost("/api/v1/funcionarios/{id}/dependentes", async (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var fid)) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    var f = QueryOne("SELECT id, excluido_em FROM funcionarios WHERE id = $id", ("$id", fid));
    if (f == null) throw new ApiEx(404, "FuncionÃ¡rio nÃ£o encontrado.");
    if (f["excluido_em"] != DBNull.Value) throw new ApiEx(409, "FuncionÃ¡rio estÃ¡ na lixeira.");
    var inp = await BodyJson(ctx);
    var (d, erros) = ValidarDependente(inp, null);
    if (erros.Count > 0) throw new ApiEx(422, "Erro de validaÃ§Ã£o", new Dictionary<string, object?> { ["detalhes"] = erros });
    var did = ExecReturningId(@"INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante) VALUES
        ($fid, $nome, $nasc, $par, $cpf, $def, $est)",
        ("$fid", fid), ("$nome", d["nome"]), ("$nasc", d["data_nascimento"]), ("$par", d["parentesco"]), ("$cpf", d["cpf"]), ("$def", d["deficiente"]), ("$est", d["estudante"]));
    var dep = QueryOne("SELECT * FROM dependentes WHERE id = $id", ("$id", did))!;
    return Results.Json(new { dependente = MapDep(dep), mensagem = "Dependente cadastrado com sucesso." }, statusCode: 201);
});

app.MapPut("/api/v1/dependentes/{id}", async (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var did)) throw new ApiEx(404, "Dependente nÃ£o encontrado.");
    if (Scalar("SELECT id FROM dependentes WHERE id = $id", ("$id", did)) == null) throw new ApiEx(404, "Dependente nÃ£o encontrado.");
    var inp = await BodyJson(ctx);
    var (d, erros) = ValidarDependente(inp, did);
    if (erros.Count > 0) throw new ApiEx(422, "Erro de validaÃ§Ã£o", new Dictionary<string, object?> { ["detalhes"] = erros });
    Exec("UPDATE dependentes SET nome=$nome, data_nascimento=$nasc, parentesco=$par, cpf=$cpf, deficiente=$def, estudante=$est WHERE id=$id",
        ("$nome", d["nome"]), ("$nasc", d["data_nascimento"]), ("$par", d["parentesco"]), ("$cpf", d["cpf"]), ("$def", d["deficiente"]), ("$est", d["estudante"]), ("$id", did));
    var dep = QueryOne("SELECT * FROM dependentes WHERE id = $id", ("$id", did))!;
    return Results.Json(new { dependente = MapDep(dep), mensagem = "Dependente atualizado com sucesso." });
});

app.MapDelete("/api/v1/dependentes/{id}", (HttpContext ctx, string id) =>
{
    Auth(ctx, rolesWrite);
    if (!int.TryParse(id, out var did)) throw new ApiEx(404, "Dependente nÃ£o encontrado.");
    if (Scalar("SELECT id FROM dependentes WHERE id = $id", ("$id", did)) == null) throw new ApiEx(404, "Dependente nÃ£o encontrado.");
    Exec("DELETE FROM dependentes WHERE id = $id", ("$id", did));
    return Results.Json(new { mensagem = "Dependente removido com sucesso.", id = did });
});

app.MapGet("/api/v1/dashboard", (HttpContext ctx) =>
{
    Auth(ctx);
    var t = QueryOne(@"SELECT COUNT(*) AS total_funcionarios,
        SUM(CASE WHEN status='ATIVO' THEN 1 ELSE 0 END) AS ativos, SUM(CASE WHEN status='FERIAS' THEN 1 ELSE 0 END) AS ferias,
        SUM(CASE WHEN status='AFASTADO' THEN 1 ELSE 0 END) AS afastados, SUM(CASE WHEN status='DESLIGADO' THEN 1 ELSE 0 END) AS desligados,
        ROUND(AVG(idade), 1) AS idade_media, ROUND(AVG(salario), 2) AS salario_medio
        FROM vw_funcionarios_completo WHERE excluido_em IS NULL")!;
    var dep = Convert.ToInt32(Scalar("SELECT COUNT(*) FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL"));
    var excluidos = Convert.ToInt32(Scalar("SELECT COUNT(*) FROM funcionarios WHERE excluido_em IS NOT NULL"));
    var aniv = Query("SELECT id, nome, dia, departamento_nome, data_nascimento FROM vw_aniversariantes_mes ORDER BY dia")
        .Select(r => new { id = Convert.ToInt32(r["id"]), nome = Str(r, "nome"), dia = Convert.ToInt32(r["dia"]), departamento_nome = Str(r, "departamento_nome"), data_nascimento = Str(r, "data_nascimento") }).ToList();
    var porDepto = Query("SELECT departamento_id, departamento, sigla, quantidade, salario_medio FROM vw_headcount_departamento ORDER BY quantidade DESC, departamento")
        .Select(r => new { departamento_id = Convert.ToInt32(r["departamento_id"]), departamento = Str(r, "departamento"), sigla = Str(r, "sigla"), quantidade = Convert.ToInt32(r["quantidade"]), salario_medio = Convert.ToDouble(r["salario_medio"]) }).ToList();
    var porCargo = Query(@"SELECT c.titulo AS cargo, COUNT(f.id) AS quantidade FROM cargos c
        LEFT JOIN funcionarios f ON f.cargo_id = c.id AND f.excluido_em IS NULL GROUP BY c.id, c.titulo ORDER BY quantidade DESC, cargo")
        .Select(r => new { cargo = Str(r, "cargo"), quantidade = Convert.ToInt32(r["quantidade"]) }).ToList();
    var porStatus = Query("SELECT status, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status ORDER BY quantidade DESC")
        .Select(r => new { status = Str(r, "status"), quantidade = Convert.ToInt32(r["quantidade"]) }).ToList();
    var porFaixa = Query("SELECT faixa, quantidade FROM vw_faixa_etaria ORDER BY faixa")
        .Select(r => new { faixa = Str(r, "faixa"), quantidade = Convert.ToInt32(r["quantidade"]) }).ToList();
    var adm = Query("SELECT strftime('%Y-%m', data_admissao) AS mes, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY mes ORDER BY mes")
        .Select(r => new { mes = Str(r, "mes"), quantidade = Convert.ToInt32(r["quantidade"]) }).ToList();
    if (adm.Count > 12) adm = adm.Skip(adm.Count - 12).ToList();
    return Results.Json(new
    {
        total_funcionarios = Convert.ToInt32(t["total_funcionarios"]), ativos = Convert.ToInt32(t["ativos"]), ferias = Convert.ToInt32(t["ferias"]),
        afastados = Convert.ToInt32(t["afastados"]), desligados = Convert.ToInt32(t["desligados"]), excluidos, total_dependentes = dep,
        idade_media = Convert.ToDouble(t["idade_media"]), salario_medio = Convert.ToDouble(t["salario_medio"]),
        aniversariantes_mes = aniv, por_departamento = porDepto, por_cargo = porCargo, por_status = porStatus, por_faixa_etaria = porFaixa, admissoes_por_mes = adm
    });
});

app.MapGet("/api/v1/auditoria", (HttpContext ctx) =>
{
    Auth(ctx, rolesWrite);
    var q = ctx.Request.Query;
    var where = new List<string>(); var p = new List<(string, object?)>();
    if (!string.IsNullOrEmpty(q["tabela"].ToString())) { where.Add("tabela = $t"); p.Add(("$t", q["tabela"].ToString())); }
    if (!string.IsNullOrEmpty(q["registro_id"].ToString())) { where.Add("registro_id = $r"); p.Add(("$r", ToInt(q["registro_id"].ToString()) ?? 0)); }
    var limite = Math.Max(1, Math.Min(200, ToInt(q["limite"].ToString()) ?? 30));
    var sql = $"SELECT * FROM auditoria {(where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "")} ORDER BY id DESC LIMIT {limite}";
    var rows = Query(sql, p.ToArray()).Select(r => new
    {
        id = Convert.ToInt32(r["id"]), tabela = Str(r, "tabela"), registro_id = r["registro_id"] == DBNull.Value ? (int?)null : Convert.ToInt32(r["registro_id"]),
        acao = Str(r, "acao"), dados_anteriores = ParseJsonOrNull(r["dados_anteriores"]), dados_novos = ParseJsonOrNull(r["dados_novos"]),
        usuario = Str(r, "usuario"), criado_em = Str(r, "criado_em")
    });
    return Results.Json(new { dados = rows });
});

app.MapFallback((HttpContext ctx) =>
{
    ctx.Response.StatusCode = 404;
    return ctx.Response.WriteAsJsonAsync(new { erro = $"Rota nÃ£o encontrada: {ctx.Request.Method} {ctx.Request.Path}" });
});

Console.WriteLine($"[dotnet] funcionarios-lab API on http://127.0.0.1:5080/api/v1  db={dbPath}");
app.Run("http://127.0.0.1:5080");

// =====================================================================
// Helpers (local functions)
// =====================================================================
static string FindDb()
{
    foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
    {
        var dir = new DirectoryInfo(start);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "data", "empresa.sqlite");
            if (File.Exists(candidate)) return candidate;
            dir = dir.Parent;
        }
    }
    return Path.GetFullPath("data/empresa.sqlite");
}

static string? Str(Dictionary<string, object?> r, string key) => r.TryGetValue(key, out var v) && v != null && v != DBNull.Value ? Convert.ToString(v) : null;
void Exec(string sql, params (string, object?)[] p) { using var con = Open(); using var cmd = Cmd(con, sql, p); cmd.ExecuteNonQuery(); }
object? Scalar(string sql, params (string, object?)[] p) { using var con = Open(); using var cmd = Cmd(con, sql, p); return cmd.ExecuteScalar(); }
List<Dictionary<string, object?>> Query(string sql, params (string, object?)[] p)
{
    using var con = Open(); using var cmd = Cmd(con, sql, p); using var rd = cmd.ExecuteReader();
    var list = new List<Dictionary<string, object?>>();
    while (rd.Read())
    {
        var row = new Dictionary<string, object?>();
        for (int i = 0; i < rd.FieldCount; i++) row[rd.GetName(i)] = rd.IsDBNull(i) ? DBNull.Value : rd.GetValue(i);
        list.Add(row);
    }
    return list;
}
Dictionary<string, object?>? QueryOne(string sql, params (string, object?)[] p) => Query(sql, p).FirstOrDefault();
int ExecReturningId(string sql, params (string, object?)[] p)
{
    using var con = Open(); using var cmd = Cmd(con, sql + "; SELECT last_insert_rowid();", p);
    return Convert.ToInt32(cmd.ExecuteScalar());
}
static SqliteCommand Cmd(SqliteConnection con, string sql, params (string, object?)[] p)
{
    var cmd = con.CreateCommand(); cmd.CommandText = sql;
    foreach (var (name, val) in p) cmd.Parameters.AddWithValue(name, val ?? DBNull.Value);
    return cmd;
}
SqliteConnection Open()
{
    var con = new SqliteConnection($"Data Source={dbPath};Mode=ReadWriteCreate;Cache=Shared");
    con.Open();
    using var c1 = con.CreateCommand(); c1.CommandText = "PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"; c1.ExecuteNonQuery();
    return con;
}

static string Hoje() => DateTime.Today.ToString("yyyy-MM-dd");
static string OnlyDigits(string? v) => new string((v ?? "").Where(char.IsDigit).ToArray());
static int? ToInt(string? v) => int.TryParse(v, out var n) ? n : null;
static string? StrOrNull(JsonElement e, string name, int max = 160)
{
    if (!TryGet(e, name, out var v) || v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return null;
    var s = v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : v.ToString();
    s = s.Trim();
    return s.Length == 0 ? null : s[..Math.Min(s.Length, max)];
}
static bool TryGet(JsonElement e, string name, out JsonElement v)
{
    if (e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out v)) return true;
    v = default; return false;
}
static bool DataValida(string? s)
{
    if (string.IsNullOrEmpty(s) || s.Length != 10) return false;
    return DateTime.TryParseExact(s, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var dt)
        && dt.ToString("yyyy-MM-dd") == s;
}
static int IdadeEm(string nasc)
{
    var n = DateTime.ParseExact(nasc, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
    var h = DateTime.Today; var age = h.Year - n.Year;
    if (h.Month < n.Month || (h.Month == n.Month && h.Day < n.Day)) age--;
    return age;
}
static bool CpfValido(string cpf)
{
    cpf = OnlyDigits(cpf);
    if (cpf.Length != 11 || cpf.Distinct().Count() == 1) return false;
    for (int t = 9; t < 11; t++)
    {
        int soma = 0; for (int i = 0; i < t; i++) soma += (cpf[i] - '0') * ((t + 1) - i);
        int dv = (soma * 10) % 11; if (dv == 10) dv = 0;
        if ((cpf[t] - '0') != dv) return false;
    }
    return true;
}
static string B64Url(byte[] data) => Convert.ToBase64String(data).TrimEnd('=').Replace('+', '-').Replace('/', '_');
static byte[] FromB64Url(string s)
{
    s = s.Replace('-', '+').Replace('_', '/'); s += new string('=', (4 - s.Length % 4) % 4);
    return Convert.FromBase64String(s);
}
string JwtEncode(Dictionary<string, object?> payload)
{
    var h = B64Url(Encoding.UTF8.GetBytes("{\"alg\":\"HS256\",\"typ\":\"JWT\"}"));
    var b = B64Url(JsonSerializer.SerializeToUtf8Bytes(payload, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
    using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
    var sig = B64Url(hmac.ComputeHash(Encoding.UTF8.GetBytes(h + "." + b)));
    return $"{h}.{b}.{sig}";
}
Dictionary<string, object?>? JwtDecode(string token)
{
    var parts = token.Split('.');
    if (parts.Length != 3) return null;
    using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
    var expected = Encoding.UTF8.GetBytes(B64Url(hmac.ComputeHash(Encoding.UTF8.GetBytes(parts[0] + "." + parts[1]))));
    var actual = Encoding.UTF8.GetBytes(parts[2]);
    if (expected.Length != actual.Length || !CryptographicOperations.FixedTimeEquals(expected, actual)) return null;
    try
    {
        using var doc = JsonDocument.Parse(FromB64Url(parts[1]));
        var root = doc.RootElement;
        var exp = root.TryGetProperty("exp", out var e) ? e.GetInt64() : 0;
        if (exp < DateTimeOffset.UtcNow.ToUnixTimeSeconds()) return null;
        var result = new Dictionary<string, object?>();
        foreach (var prop in root.EnumerateObject())
            result[prop.Name] = prop.Value.ValueKind switch
            {
                JsonValueKind.String => prop.Value.GetString(), JsonValueKind.Number => prop.Value.TryGetInt64(out var l) ? l : prop.Value.GetDouble(),
                JsonValueKind.True => true, JsonValueKind.False => false, _ => null
            };
        return result;
    }
    catch { return null; }
}
static bool Pbkdf2Check(string senha, string stored)
{
    var p = stored.Split('$');
    if (p.Length != 4 || p[0] != "pbkdf2_sha256") return false;
    var calc = Convert.ToHexString(Rfc2898DeriveBytes.Pbkdf2(senha, Convert.FromHexString(p[2]), int.Parse(p[1]), HashAlgorithmName.SHA256, 32)).ToLowerInvariant();
    return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(calc), Encoding.ASCII.GetBytes(p[3].ToLowerInvariant()));
}
Dictionary<string, object?> Auth(HttpContext ctx, string[]? roles = null)
{
    var hd = ctx.Request.Headers.Authorization.ToString();
    if (!hd.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) throw new ApiEx(401, "Token de autenticaÃ§Ã£o ausente.");
    var payload = JwtDecode(hd[7..].Trim()) ?? throw new ApiEx(401, "Token invÃ¡lido ou expirado.");
    var papel = payload.GetValueOrDefault("papel")?.ToString() ?? "";
    if (roles != null && roles.Length > 0 && !roles.Contains(papel)) throw new ApiEx(403, $"Acesso negado para o seu perfil ({papel}).");
    return payload;
}
static async Task<JsonElement> BodyJson(HttpContext ctx)
{
    using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
    var raw = await reader.ReadToEndAsync();
    if (string.IsNullOrWhiteSpace(raw)) return JsonDocument.Parse("{}").RootElement.Clone();
    try { return JsonDocument.Parse(raw).RootElement.Clone(); }
    catch { throw new ApiEx(400, "JSON invÃ¡lido no corpo da requisiÃ§Ã£o."); }
}

static Dictionary<string, object?> Clean(Dictionary<string, object?> r)
{
    var d = new Dictionary<string, object?>();
    foreach (var kv in r) d[kv.Key] = kv.Value == DBNull.Value ? null : kv.Value;
    return d;
}
object MapFunc(Dictionary<string, object?> r)
{
    var d = Clean(r);
    foreach (var k in new[] { "id", "departamento_id", "cargo_id", "idade", "total_dependentes" }) if (d.TryGetValue(k, out var v) && v != null) d[k] = Convert.ToInt32(v);
    if (d.TryGetValue("salario", out var s) && s != null) d["salario"] = Convert.ToDouble(s);
    return d;
}
object MapDep(Dictionary<string, object?> r)
{
    var d = Clean(r);
    foreach (var k in new[] { "id", "funcionario_id", "deficiente", "estudante" }) d[k] = Convert.ToInt32(d[k]);
    d["idade"] = IdadeEm(Str(r, "data_nascimento")!);
    return d;
}
object? BuscarFuncionario(int id, bool comDeps)
{
    var f = QueryOne("SELECT * FROM vw_funcionarios_completo WHERE id = $id", ("$id", id));
    if (f == null) return null;
    var d = Clean(f);
    foreach (var k in new[] { "id", "departamento_id", "cargo_id", "idade", "total_dependentes" }) if (d.TryGetValue(k, out var v) && v != null && v != DBNull.Value) d[k] = Convert.ToInt32(v);
    if (d.TryGetValue("salario", out var s) && s != null && s != DBNull.Value) d["salario"] = Convert.ToDouble(s);
    if (comDeps)
        d["dependentes"] = Query("SELECT * FROM dependentes WHERE funcionario_id = $id ORDER BY data_nascimento, nome", ("$id", id)).Select(MapDep).ToList();
    return d;
}
(Dictionary<string, object?>, Dictionary<string, string>) ValidarFuncionario(JsonElement inp, int? ignorarId)
{
    var erros = new Dictionary<string, string>();
    var nome = StrOrNull(inp, "nome");
    if (nome == null || nome.Length < 3) erros["nome"] = "Informe o nome completo (mÃ­nimo 3 caracteres).";
    var cpf = OnlyDigits(StrOrNull(inp, "cpf", 30));
    if (cpf.Length != 11 || !CpfValido(cpf)) erros["cpf"] = "CPF invÃ¡lido.";
    var nasc = StrOrNull(inp, "data_nascimento", 30);
    if (!DataValida(nasc)) erros["data_nascimento"] = "Data de nascimento invÃ¡lida (use AAAA-MM-DD).";
    else if (string.CompareOrdinal(nasc, Hoje()) > 0) erros["data_nascimento"] = "A data de nascimento nÃ£o pode estar no futuro.";
    else { var idade = IdadeEm(nasc!); if (idade < 16 || idade > 100) erros["data_nascimento"] = $"Idade deve estar entre 16 e 100 anos (calculada: {idade})."; }
    var email = (StrOrNull(inp, "email") ?? "").ToLowerInvariant();
    if (email.Length == 0 || !System.Text.RegularExpressions.Regex.IsMatch(email, @"^[^\s@]+@[^\s@]+\.[^\s@]+$")) erros["email"] = "E-mail invÃ¡lido.";
    var depto = GetInt(inp, "departamento_id");
    if (depto == null || depto <= 0) { erros["departamento_id"] = "Selecione o departamento."; depto = null; }
    else if (Scalar("SELECT 1 FROM departamentos WHERE id = $id", ("$id", depto)) == null) erros["departamento_id"] = "Departamento nÃ£o encontrado.";
    var cargo = GetInt(inp, "cargo_id");
    if (cargo == null || cargo <= 0) { erros["cargo_id"] = "Selecione o cargo."; cargo = null; }
    else
    {
        var cd = Scalar("SELECT departamento_id FROM cargos WHERE id = $id", ("$id", cargo));
        if (cd == null) erros["cargo_id"] = "Cargo nÃ£o encontrado.";
        else if (depto != null && Convert.ToInt32(cd) != depto) erros["cargo_id"] = "O cargo selecionado nÃ£o pertence ao departamento escolhido.";
    }
    var salario = GetDouble(inp, "salario");
    if (salario == null || salario < 0) erros["salario"] = "SalÃ¡rio invÃ¡lido.";
    var admissao = StrOrNull(inp, "data_admissao", 30);
    if (!DataValida(admissao)) erros["data_admissao"] = "Data de admissÃ£o invÃ¡lida (use AAAA-MM-DD).";
    else if (string.CompareOrdinal(admissao, Hoje()) > 0) erros["data_admissao"] = "A data de admissÃ£o nÃ£o pode estar no futuro.";
    var status = (StrOrNull(inp, "status", 20) ?? "ATIVO").ToUpperInvariant();
    if (!statusValidos.Contains(status)) erros["status"] = "Status invÃ¡lido (ATIVO, FERIAS, AFASTADO ou DESLIGADO).";
    var uf = StrOrNull(inp, "uf", 2);
    if (uf != null) { uf = uf.ToUpperInvariant(); if (!System.Text.RegularExpressions.Regex.IsMatch(uf, "^[A-Z]{2}$")) erros["uf"] = "UF invÃ¡lida."; }
    var cep = OnlyDigits(StrOrNull(inp, "cep", 20)); if (cep.Length == 0) cep = null;
    if (cep != null && cep.Length != 8) erros["cep"] = "CEP deve ter 8 dÃ­gitos.";
    if (cpf.Length == 11 && Convert.ToInt32(Scalar("SELECT COUNT(*) FROM funcionarios WHERE cpf = $cpf AND id <> $id", ("$cpf", cpf), ("$id", ignorarId ?? 0))) > 0)
        erros["cpf"] = "JÃ¡ existe um funcionÃ¡rio cadastrado com este CPF.";
    if (email.Length > 0 && Convert.ToInt32(Scalar("SELECT COUNT(*) FROM funcionarios WHERE lower(email) = $e AND id <> $id", ("$e", email), ("$id", ignorarId ?? 0))) > 0)
        erros["email"] = "JÃ¡ existe um funcionÃ¡rio cadastrado com este e-mail.";
    var dados = new Dictionary<string, object?>
    {
        ["nome"] = nome, ["cpf"] = cpf, ["data_nascimento"] = nasc, ["email"] = email,
        ["telefone"] = StrOrNull(inp, "telefone", 30), ["celular"] = StrOrNull(inp, "celular", 30), ["cep"] = cep,
        ["logradouro"] = StrOrNull(inp, "logradouro"), ["numero"] = StrOrNull(inp, "numero", 20), ["complemento"] = StrOrNull(inp, "complemento", 80),
        ["bairro"] = StrOrNull(inp, "bairro", 80), ["cidade"] = StrOrNull(inp, "cidade", 80), ["uf"] = uf,
        ["departamento_id"] = depto ?? 0, ["cargo_id"] = cargo ?? 0, ["salario"] = Math.Round(salario ?? 0, 2, MidpointRounding.AwayFromZero),
        ["data_admissao"] = admissao, ["status"] = status, ["observacoes"] = StrOrNull(inp, "observacoes", 1000)
    };
    return (dados, erros);
}
int InserirFuncionario(Dictionary<string, object?> d)
{
    using var con = Open();
    using (var tx = con.BeginTransaction())
    {
        using var cmd = Cmd(con, @"INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular, cep, logradouro, numero,
               complemento, bairro, cidade, uf, departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes)
            VALUES ($mat, $nome, $cpf, $nasc, $email, $tel, $cel, $cep, $log, $num, $comp, $bairro, $cidade, $uf, $dep, $cargo, $sal, $adm, $dem, $st, $obs); SELECT last_insert_rowid();",
            ("$mat", "TMP-" + Guid.NewGuid().ToString("N")[..12]), ("$nome", d["nome"]), ("$cpf", d["cpf"]), ("$nasc", d["data_nascimento"]), ("$email", d["email"]),
            ("$tel", d["telefone"]), ("$cel", d["celular"]), ("$cep", d["cep"]), ("$log", d["logradouro"]), ("$num", d["numero"]), ("$comp", d["complemento"]),
            ("$bairro", d["bairro"]), ("$cidade", d["cidade"]), ("$uf", d["uf"]), ("$dep", d["departamento_id"]), ("$cargo", d["cargo_id"]), ("$sal", d["salario"]),
            ("$adm", d["data_admissao"]), ("$dem", (string?)d["status"] == "DESLIGADO" ? Hoje() : null), ("$st", d["status"]), ("$obs", d["observacoes"]));
        cmd.Transaction = tx;
        var id = Convert.ToInt32(cmd.ExecuteScalar());
        using var upd = Cmd(con, "UPDATE funcionarios SET matricula = $m WHERE id = $id", ("$m", "F" + id.ToString("D5")), ("$id", id));
        upd.Transaction = tx; upd.ExecuteNonQuery();
        tx.Commit();
        return id;
    }
}
(Dictionary<string, object?>, Dictionary<string, string>) ValidarDependente(JsonElement inp, int? ignorarId)
{
    var erros = new Dictionary<string, string>();
    var nome = StrOrNull(inp, "nome");
    if (nome == null || nome.Length < 2) erros["nome"] = "Informe o nome do dependente.";
    var nasc = StrOrNull(inp, "data_nascimento", 30);
    if (!DataValida(nasc)) erros["data_nascimento"] = "Data de nascimento invÃ¡lida (use AAAA-MM-DD).";
    else if (string.CompareOrdinal(nasc, Hoje()) > 0) erros["data_nascimento"] = "A data de nascimento nÃ£o pode estar no futuro.";
    else if (IdadeEm(nasc!) > 110) erros["data_nascimento"] = "Data de nascimento improvÃ¡vel (mais de 110 anos).";
    var parentesco = (StrOrNull(inp, "parentesco", 20) ?? "").ToUpperInvariant();
    if (!parentescos.Contains(parentesco)) erros["parentesco"] = "Parentesco invÃ¡lido.";
    var cpf = OnlyDigits(StrOrNull(inp, "cpf", 30)); if (cpf.Length == 0) cpf = null!;
    if (cpf != null)
    {
        if (!CpfValido(cpf)) erros["cpf"] = "CPF do dependente invÃ¡lido.";
        else if (Convert.ToInt32(Scalar("SELECT COUNT(*) FROM dependentes WHERE cpf = $cpf AND id <> $id", ("$cpf", cpf), ("$id", ignorarId ?? 0))) > 0)
            erros["cpf"] = "JÃ¡ existe um dependente cadastrado com este CPF.";
    }
    var dados = new Dictionary<string, object?>
    {
        ["nome"] = nome, ["data_nascimento"] = nasc, ["parentesco"] = parentesco, ["cpf"] = cpf,
        ["deficiente"] = GetBool(inp, "deficiente") ? 1 : 0, ["estudante"] = GetBool(inp, "estudante") ? 1 : 0
    };
    return (dados, erros);
}
static int? GetInt(JsonElement e, string name)
{
    if (!TryGet(e, name, out var v)) return null;
    if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n)) return n;
    if (v.ValueKind == JsonValueKind.String && int.TryParse(v.GetString(), out var s)) return s;
    return null;
}
static double? GetDouble(JsonElement e, string name)
{
    if (!TryGet(e, name, out var v)) return null;
    if (v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var n)) return n;
    if (v.ValueKind == JsonValueKind.String && double.TryParse(v.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d)) return d;
    return null;
}
static bool GetBool(JsonElement e, string name)
{
    if (!TryGet(e, name, out var v)) return false;
    return v.ValueKind switch { JsonValueKind.True => true, JsonValueKind.Number => v.TryGetInt32(out var n) && n != 0, JsonValueKind.String => v.GetString() is "1" or "true" or "True", _ => false };
}
static string GetStr(JsonElement e, string name)
{
    if (!TryGet(e, name, out var v) || v.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined) return "";
    return v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : v.ToString();
}
static object? ParseJsonOrNull(object? v)
{
    if (v == null || v == DBNull.Value) return null;
    try { using var doc = JsonDocument.Parse(v.ToString()!); return JsonSerializer.Deserialize<Dictionary<string, object?>>(doc.RootElement.GetRawText()); }
    catch { return null; }
}

sealed class ApiEx : Exception
{
    public int Status { get; }
    public Dictionary<string, object?>? Extra { get; }
    public ApiEx(int status, string message, Dictionary<string, object?>? extra = null) : base(message) { Status = status; Extra = extra; }
}

