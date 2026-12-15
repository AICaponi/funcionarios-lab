#!/usr/bin/env python3
"""Demonstração de interoperabilidade entre stacks (banco e JWT compartilhados).

O mesmo token emitido pelo PHP é aceito por todas as stacks; um registro criado em uma
stack é lido/alterado/excluído por outra.
Uso: python tests/cross_stack_test.py
"""
import json
import random
import sys
import urllib.error
import urllib.request

STACKS = {
    "php": "http://127.0.0.1:8080/api/v1",
    "node": "http://127.0.0.1:3001/api/v1",
    "flask": "http://127.0.0.1:5000/api/v1",
    "dotnet": "http://127.0.0.1:5080/api/v1",
    "java": "http://127.0.0.1:7070/api/v1",
}
falhas = 0


def req(stack, method, path, body=None, token=None):
    h = {"Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    if token:
        h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(STACKS[stack] + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read() or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, (json.loads(raw) if raw else {})


def check(nome, cond, det=""):
    global falhas
    print(f"  [{'PASS' if cond else 'FAIL'}] {nome}" + ("" if cond else f" -> {det}"))
    if not cond:
        falhas += 1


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
    print("=== Interoperabilidade entre stacks (mesmo banco + mesmo JWT) ===")
    st, d = req("php", "POST", "/auth/login", {"email": "admin@empresa.local", "senha": "Admin@123"})
    check("login feito no PHP", st == 200 and "token" in d, f"{st} {d}")
    token = d["token"]
    st, deps = req("php", "GET", "/departamentos", token=token)
    st2, cargos = req("php", "GET", "/cargos", token=token)
    dep = deps["dados"][0]
    cargo = next(c for c in cargos["dados"] if c["departamento_id"] == dep["id"])
    suf = random.randint(100000, 999999)
    novo = {"nome": f"CROSS STACK {suf}", "cpf": cpf_novo(), "data_nascimento": "1991-02-03", "email": f"cross.{suf}@empresa.local",
            "departamento_id": dep["id"], "cargo_id": cargo["id"], "salario": 7000, "data_admissao": "2025-01-15", "status": "ATIVO"}

    # token do PHP usado nas outras stacks (health/me)
    for s in STACKS:
        st, me = req(s, "GET", "/auth/me", token=token)
        check(f"token emitido pelo PHP é aceito em {s}", st == 200 and me.get("usuario", {}).get("email") == "admin@empresa.local", f"{st} {me}")

    # cria no Node
    st, d = req("node", "POST", "/funcionarios", novo, token=token)
    check("funcionário criado no Node (201)", st == 201 and d.get("funcionario", {}).get("id"), f"{st} {d}")
    fid = d["funcionario"]["id"]
    mat = d["funcionario"]["matricula"]

    # lê em todas as outras stacks
    for s in ("php", "flask", "dotnet", "java"):
        st, d = req(s, "GET", f"/funcionarios/{fid}", token=token)
        f = d.get("funcionario", {})
        check(f"lido no {s} (mesmo id/matrícula/nome)", st == 200 and f.get("id") == fid and f.get("matricula") == mat and f.get("nome") == novo["nome"], f"{st} {str(d)[:120]}")

    # dependente criado no Java
    st, d = req("java", "POST", f"/funcionarios/{fid}/dependentes", {"nome": "Dependente Cross", "data_nascimento": "2015-06-01", "parentesco": "FILHO"}, token=token)
    check("dependente criado no Java (201)", st == 201 and d.get("dependente", {}).get("id"), f"{st} {d}")
    dep_id = d.get("dependente", {}).get("id")

    # PHP e .NET enxergam o dependente
    for s in ("php", "dotnet"):
        st, d = req(s, "GET", f"/funcionarios/{fid}", token=token)
        check(f"{s} enxerga total_dependentes=1", st == 200 and d["funcionario"].get("total_dependentes") == 1, f"{st} {str(d)[:120]}")

    # exclusão bloqueada vista pelo Flask; remove dependente no .NET
    st, d = req("flask", "DELETE", f"/funcionarios/{fid}", token=token)
    check("Flask bloqueia exclusão (409) por causa do dependente criado no Java", st == 409 and d.get("dependentes") == 1, f"{st} {d}")
    st, d = req("dotnet", "DELETE", f"/dependentes/{dep_id}", token=token)
    check("dependente removido no .NET (200)", st == 200, f"{st} {d}")
    st, d = req("flask", "DELETE", f"/funcionarios/{fid}", token=token)
    check("funcionário excluído (soft delete) no Flask (200)", st == 200, f"{st} {d}")
    st, d = req("java", "GET", "/funcionarios?excluidos=1&por_pagina=100", token=token)
    check("Java enxerga o registro na lixeira", st == 200 and any(x["id"] == fid for x in d.get("dados", [])), f"{st}")

    # restaura no .NET e confere no Node; auditoria mostra as ações
    st, d = req("dotnet", "POST", f"/funcionarios/{fid}/restaurar", token=token)
    check("restaurado no .NET (200)", st == 200 and d["funcionario"].get("excluido_em") is None, f"{st} {d}")
    st, d = req("php", "GET", f"/funcionarios/{fid}", token=token)
    check("PHP confirma restauração", st == 200 and d["funcionario"].get("excluido_em") is None, f"{st}")
    st, d = req("php", "GET", f"/auditoria?tabela=funcionarios&registro_id={fid}&limite=30", token=token)
    acoes = sorted({x["acao"] for x in d.get("dados", [])}) if st == 200 else []
    check("auditoria (trigger SQLite) registrou INSERT e UPDATEs feitos por stacks diferentes", st == 200 and "INSERT" in acoes and "UPDATE" in acoes, f"{st} {acoes}")

    # deixa na lixeira para não poluir a listagem (o seed limpa tudo depois)
    req("php", "DELETE", f"/funcionarios/{fid}", token=token)
    print(f"  >>> {'TODAS AS VERIFICAÇÕES PASSARAM' if falhas == 0 else f'{falhas} FALHA(S)'}")
    sys.exit(0 if falhas == 0 else 1)


if __name__ == "__main__":
    main()
