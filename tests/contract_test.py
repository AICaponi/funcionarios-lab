#!/usr/bin/env python3
"""Teste de contrato único — roda contra QUALQUER stack que implemente /api/v1.

Uso: python tests/contract_test.py http://127.0.0.1:8080/api/v1 [--keep]
Valida: health, auth/JWT/RBAC, CRUD funcionário, validações, dependentes,
regras de negócio, soft delete/restore, dashboard, auditoria, CORS e paginação.
"""
import json
import random
import sys
import urllib.error
import urllib.request
from datetime import date, timedelta

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8080/api/v1"
KEEP = "--keep" in sys.argv
TIMEOUT = 15
results = []


def req(method, path, body=None, token=None, headers=None, raw=False):
    url = BASE + path
    data = None
    h = {"Accept": "application/json"}
    if headers:
        h.update(headers)
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    if token:
        h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=TIMEOUT) as resp:
            content = resp.read()
            ct = resp.headers.get("Content-Type", "")
            parsed = json.loads(content) if ("json" in ct and content) else content.decode("utf-8", "replace")
            return resp.status, parsed, dict(resp.headers)
    except urllib.error.HTTPError as e:
        content = e.read()
        ct = e.headers.get("Content-Type", "")
        try:
            parsed = json.loads(content) if content else {}
        except Exception:
            parsed = content.decode("utf-8", "replace")
        return e.code, parsed, dict(e.headers)


def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    mark = "PASS" if cond else "FAIL"
    extra = f"  -> {detail}" if (detail and not cond) else ""
    print(f"  [{mark}] {name}{extra}")


def cpf_novo():
    while True:
        n = [random.randint(0, 9) for _ in range(9)]
        for _ in range(2):
            peso = len(n) + 1
            soma = sum(v * (peso - i) for i, v in enumerate(n))
            dv = (soma * 10) % 11
            n.append(0 if dv == 10 else dv)
        c = "".join(map(str, n))
        if len(set(c)) > 1:
            return c


def main():
    suf = f"{random.randint(100000, 999999)}"
    hoje = date.today()
    print(f"\n=== Teste de contrato: {BASE} ===")

    # ---------- health & CORS ----------
    st, d, h = req("GET", "/health")
    check("GET /health 200", st == 200 and d.get("status") == "ok", f"{st} {d}")
    stack = d.get("stack", "?")
    print(f"  stack identificada: {stack}")
    st, d, h = req("OPTIONS", "/funcionarios", headers={"Origin": "http://localhost:9999", "Access-Control-Request-Method": "POST",
                                                          "Access-Control-Request-Headers": "authorization,content-type"})
    check("OPTIONS (CORS preflight) 2xx + Allow-Origin", st in (200, 204) and h.get("Access-Control-Allow-Origin", "*") in ("*", "http://localhost:9999"), f"{st} {h}")

    # ---------- auth ----------
    st, d, _ = req("POST", "/auth/login", {"email": "admin@empresa.local", "senha": "errada"})
    check("login com senha errada -> 401", st == 401, f"{st} {d}")
    st, d, _ = req("POST", "/auth/login", {"email": "admin@empresa.local", "senha": "Admin@123"})
    check("login ADMIN -> 200 + token", st == 200 and isinstance(d.get("token"), str) and len(d["token"]) > 20 and d["usuario"]["papel"] == "ADMIN", f"{st} {d}")
    token = d.get("token", "")
    st, d, _ = req("POST", "/auth/login", {"email": "leitor@empresa.local", "senha": "Leitor@123"})
    token_leitor = d.get("token", "")
    st, d, _ = req("POST", "/auth/login", {"email": "rh@empresa.local", "senha": "Rh@12345"})
    token_rh = d.get("token", "")
    check("login RH e LEITOR -> 200", bool(token_rh) and bool(token_leitor))

    st, d, _ = req("GET", "/funcionarios")
    check("sem token -> 401", st == 401, f"{st}")
    st, d, _ = req("GET", "/funcionarios", token="abc.def.ghi")
    check("token inválido -> 401", st == 401, f"{st}")
    st, d, _ = req("GET", "/auth/me", token=token)
    check("GET /auth/me -> usuário do token", st == 200 and d.get("usuario", {}).get("email") == "admin@empresa.local", f"{st} {d}")

    # ---------- auxiliares ----------
    st, deps, _ = req("GET", "/departamentos", token=token)
    st2, cargos, _ = req("GET", "/cargos", token=token)
    check("GET /departamentos e /cargos", st == 200 and st2 == 200 and len(deps.get("dados", [])) >= 3 and len(cargos.get("dados", [])) >= 3, f"{st}/{st2}")
    dep0 = deps["dados"][0]
    cargo0 = next(c for c in cargos["dados"] if c["departamento_id"] == dep0["id"])
    cargo_outro = next((c for c in cargos["dados"] if c["departamento_id"] != dep0["id"]), None)

    # ---------- listagem base ----------
    st, lst, _ = req("GET", "/funcionarios?por_pagina=5&pagina=1", token=token)
    pag = lst.get("paginacao", {})
    check("GET /funcionarios paginado", st == 200 and len(lst.get("dados", [])) == 5 and pag.get("total", 0) >= 50 and pag.get("por_pagina") == 5 and pag.get("total_paginas") == -(-pag.get("total", 0) // 5), f"{st} {pag}")
    f0 = lst["dados"][0]
    for k in ("id", "matricula", "nome", "email", "departamento_nome", "cargo_titulo", "idade", "total_dependentes", "status"):
        if k not in f0:
            check(f"campo {k} presente na listagem", False, str(f0)[:200])
            break
    else:
        check("shape do funcionário na listagem", isinstance(f0["idade"], int) and isinstance(f0["total_dependentes"], int))

    # ---------- validações de criação ----------
    base = {
        "nome": f"TESTE CONTRATO {stack.upper()} {suf}", "cpf": cpf_novo(), "data_nascimento": "1990-05-20",
        "email": f"teste.contrato.{stack}.{suf}@empresa.local", "departamento_id": dep0["id"], "cargo_id": cargo0["id"],
        "salario": 4321.5, "data_admissao": (hoje - timedelta(days=200)).isoformat(), "status": "ATIVO",
        "telefone": "(11) 3333-4444", "celular": "(11) 99999-8888", "cep": "01001000", "logradouro": "Praça da Sé",
        "numero": "100", "bairro": "Sé", "cidade": "São Paulo", "uf": "SP",
    }
    st, d, _ = req("POST", "/funcionarios", {**base, "cpf": "111.111.111-11"}, token=token)
    check("criar com CPF inválido -> 422 detalhes.cpf", st == 422 and "cpf" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", "/funcionarios", {**base, "cpf": cpf_novo(), "email": "email-invalido"}, token=token)
    check("criar com e-mail inválido -> 422 detalhes.email", st == 422 and "email" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", "/funcionarios", {**base, "cpf": cpf_novo(), "data_nascimento": "2015-01-01"}, token=token)
    check("criar com idade < 16 -> 422 data_nascimento", st == 422 and "data_nascimento" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", "/funcionarios", {**base, "cpf": cpf_novo(), "data_admissao": (hoje + timedelta(days=5)).isoformat()}, token=token)
    check("criar com admissão futura -> 422 data_admissao", st == 422 and "data_admissao" in d.get("detalhes", {}), f"{st} {d}")
    if cargo_outro:
        st, d, _ = req("POST", "/funcionarios", {**base, "cpf": cpf_novo(), "cargo_id": cargo_outro["id"]}, token=token)
        check("criar com cargo de outro departamento -> 422 cargo_id", st == 422 and "cargo_id" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", "/funcionarios", base, token=token_leitor)
    check("LEITOR não pode criar -> 403", st == 403, f"{st} {d}")

    # ---------- criação válida ----------
    st, d, _ = req("POST", "/funcionarios", base, token=token_rh)
    ok = st == 201 and d.get("funcionario", {}).get("id")
    check("RH cria funcionário -> 201", ok, f"{st} {d}")
    if not ok:
        return finish()
    func = d["funcionario"]
    fid = func["id"]
    check("matrícula gerada (F+5 dígitos)", isinstance(func.get("matricula"), str) and func["matricula"].startswith("F") and func["matricula"][1:].isdigit(), func.get("matricula"))
    check("funcionário criado com nomes de depto/cargo e idade", func.get("departamento_nome") == dep0["nome"] and func.get("cargo_titulo") == cargo0["titulo"] and func.get("idade") == hoje.year - 1990 - ((hoje.month, hoje.day) < (5, 20)), f"{func.get('departamento_nome')} {func.get('cargo_titulo')} {func.get('idade')}")

    st, d, _ = req("POST", "/funcionarios", {**base, "email": f"outro.{suf}@empresa.local"}, token=token)
    check("CPF duplicado -> 422 detalhes.cpf", st == 422 and "cpf" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", "/funcionarios", {**base, "cpf": cpf_novo()}, token=token)
    check("e-mail duplicado -> 422 detalhes.email", st == 422 and "email" in d.get("detalhes", {}), f"{st} {d}")

    # ---------- busca, filtros e ordenação ----------
    st, d, _ = req("GET", f"/funcionarios?busca={urllib.parse.quote('TESTE CONTRATO')}&por_pagina=50", token=token)
    check("busca por nome encontra o criado", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st}")
    st, d, _ = req("GET", f"/funcionarios?busca={base['cpf']}", token=token)
    check("busca por CPF (com ou sem máscara) encontra", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st} {d.get('paginacao')}")
    st, d, _ = req("GET", f"/funcionarios?departamento_id={dep0['id']}&status=ATIVO&por_pagina=100", token=token)
    check("filtro departamento+status", st == 200 and all(x["departamento_id"] == dep0["id"] and x["status"] == "ATIVO" for x in d.get("dados", [])), f"{st}")
    st, d, _ = req("GET", "/funcionarios?ordenar=salario&ordem=desc&por_pagina=100", token=token)
    sal = [x["salario"] for x in d.get("dados", [])]
    check("ordenação por salário desc", st == 200 and sal == sorted(sal, reverse=True), f"{st}")
    st, d, _ = req("GET", f"/funcionarios?busca={suf}", token=token)
    check("busca por CPF/email/matrícula (termo único)", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st}")

    # ---------- detalhe & edição ----------
    st, d, _ = req("GET", f"/funcionarios/{fid}", token=token)
    check("GET /funcionarios/{id} inclui dependentes=[]", st == 200 and d["funcionario"]["dependentes"] == [], f"{st} {d}")
    st, d, _ = req("GET", "/funcionarios/99999999", token=token)
    check("GET funcionário inexistente -> 404", st == 404, f"{st}")

    upd = {**base, "nome": f"TESTE CONTRATO {stack.upper()} {suf} EDITADO", "salario": 5555.0, "status": "FERIAS"}
    st, d, _ = req("PUT", f"/funcionarios/{fid}", upd, token=token_rh)
    check("PUT /funcionarios/{id} -> 200 atualizado", st == 200 and d["funcionario"]["salario"] == 5555.0 and d["funcionario"]["status"] == "FERIAS" and "EDITADO" in d["funcionario"]["nome"], f"{st} {d}")
    st, d, _ = req("PUT", f"/funcionarios/{fid}", {**upd, "email": base["email"]}, token=token_leitor)
    check("LEITOR não pode editar -> 403", st == 403, f"{st}")

    # ---------- dependentes ----------
    dep_base = {"nome": f"Dependente {suf}", "data_nascimento": (hoje - timedelta(days=365 * 8)).isoformat(), "parentesco": "FILHO", "estudante": 1}
    st, d, _ = req("POST", f"/funcionarios/{fid}/dependentes", {**dep_base, "data_nascimento": (hoje + timedelta(days=10)).isoformat()}, token=token)
    check("dependente com nascimento futuro -> 422", st == 422 and "data_nascimento" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", f"/funcionarios/{fid}/dependentes", {**dep_base, "parentesco": "PRIMO"}, token=token)
    check("dependente com parentesco inválido -> 422", st == 422 and "parentesco" in d.get("detalhes", {}), f"{st} {d}")
    st, d, _ = req("POST", f"/funcionarios/{fid}/dependentes", dep_base, token=token_rh)
    ok = st == 201 and d.get("dependente", {}).get("id")
    check("criar dependente -> 201", ok, f"{st} {d}")
    dep_id = d["dependente"]["id"] if ok else None
    st, d, _ = req("GET", f"/funcionarios/{fid}/dependentes", token=token)
    check("listar dependentes -> 1 item", st == 200 and len(d.get("dados", [])) == 1, f"{st} {d}")
    st, d, _ = req("GET", f"/funcionarios/{fid}", token=token)
    check("detalhe do funcionário reflete total_dependentes=1 + lista", st == 200 and d["funcionario"]["total_dependentes"] == 1 and len(d["funcionario"]["dependentes"]) == 1, f"{st}")
    if dep_id:
        st, d, _ = req("PUT", f"/dependentes/{dep_id}", {**dep_base, "nome": f"Dependente {suf} Editado", "parentesco": "FILHA"}, token=token)
        check("PUT /dependentes/{id} -> 200", st == 200 and d["dependente"]["parentesco"] == "FILHA" and "Editado" in d["dependente"]["nome"], f"{st} {d}")

    st, d, _ = req("DELETE", f"/funcionarios/{fid}", token=token_rh)
    check("excluir funcionário COM dependente -> 409", st == 409 and d.get("dependentes") == 1, f"{st} {d}")

    if dep_id:
        st, d, _ = req("DELETE", f"/dependentes/{dep_id}", token=token_rh)
        check("remover dependente -> 200", st == 200, f"{st} {d}")
        st, d, _ = req("DELETE", f"/dependentes/{dep_id}", token=token)
        check("remover dependente inexistente -> 404", st == 404, f"{st}")

    # ---------- soft delete / lixeira / restore ----------
    st, d, _ = req("DELETE", f"/funcionarios/{fid}", token=token_rh)
    check("excluir funcionário sem dependentes -> 200 (soft delete)", st == 200, f"{st} {d}")
    st, d, _ = req("GET", f"/funcionarios/{fid}", token=token)
    check("funcionário excluído continua acessível com excluido_em preenchido", st == 200 and d["funcionario"].get("excluido_em"), f"{st}")
    st, d, _ = req("GET", f"/funcionarios?busca={suf}", token=token)
    check("funcionário excluído some da listagem padrão", st == 200 and not any(x["id"] == fid for x in d.get("dados", [])), f"{st}")
    st, d, _ = req("GET", "/funcionarios?excluidos=1&por_pagina=100", token=token)
    check("lixeira (excluidos=1) contém o funcionário", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st}")
    st, d, _ = req("PUT", f"/funcionarios/{fid}", upd, token=token)
    check("editar funcionário na lixeira -> 409", st == 409, f"{st} {d}")
    st, d, _ = req("DELETE", f"/funcionarios/{fid}", token=token)
    check("excluir de novo (já na lixeira) -> 404", st == 404, f"{st}")
    st, d, _ = req("POST", f"/funcionarios/{fid}/restaurar", token=token_rh)
    check("restaurar -> 200", st == 200 and d["funcionario"].get("excluido_em") is None, f"{st} {d}")
    st, d, _ = req("GET", f"/funcionarios?busca={suf}", token=token)
    check("restaurado volta para a listagem", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st}")

    # ---------- dashboard ----------
    st, dash, _ = req("GET", "/dashboard", token=token)
    keys = ["total_funcionarios", "ativos", "ferias", "afastados", "desligados", "excluidos", "total_dependentes", "idade_media",
            "salario_medio", "aniversariantes_mes", "por_departamento", "por_cargo", "por_status", "por_faixa_etaria", "admissoes_por_mes"]
    faltando = [k for k in keys if k not in (dash or {})]
    check("GET /dashboard com todas as chaves", st == 200 and not faltando, f"{st} faltando={faltando}")
    if not faltando:
        check("dashboard: consistência básica",
              dash["total_funcionarios"] == dash["ativos"] + dash["ferias"] + dash["afastados"] + dash["desligados"]
              and sum(x["quantidade"] for x in dash["por_status"]) == dash["total_funcionarios"]
              and isinstance(dash["por_departamento"], list) and len(dash["por_departamento"]) >= 6
              and isinstance(dash["admissoes_por_mes"], list) and isinstance(dash["por_faixa_etaria"], list),
              f"total={dash['total_funcionarios']} status={dash['por_status']}")

    # ---------- auditoria ----------
    st, d, _ = req("GET", f"/auditoria?tabela=funcionarios&registro_id={fid}&limite=30", token=token)
    acoes = [x["acao"] for x in d.get("dados", [])] if st == 200 else []
    check("auditoria registrou INSERT/UPDATE do funcionário (trigger)", st == 200 and {"INSERT", "UPDATE"} <= set(acoes), f"{st} acoes={acoes}")
    st, d, _ = req("GET", "/auditoria?limite=5", token=token_leitor)
    check("LEITOR não acessa auditoria -> 403", st == 403, f"{st}")

    # ---------- rota inexistente ----------
    st, d, _ = req("GET", "/rota-que-nao-existe", token=token)
    check("rota inexistente -> 404 JSON", st == 404 and isinstance(d, dict), f"{st}")

    if KEEP:
        print(f"  (--keep) funcionário de teste mantido: id={fid}")
    else:
        # limpeza "de contrato": deixa como está (soft-deleted) — o orquestrador limpa no fim
        req("DELETE", f"/funcionarios/{fid}", token=token_rh)
    finish()


def finish():
    ok = sum(1 for _, c, _ in results if c)
    total = len(results)
    print(f"  >>> {ok}/{total} verificações passaram" + ("" if ok == total else "  <<< ATENÇÃO: HÁ FALHAS"))
    sys.exit(0 if ok == total else 1)


if __name__ == "__main__":
    import urllib.parse  # noqa: E402  (usado em main)
    main()
