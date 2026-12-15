#!/usr/bin/env python3
"""funcionarios-lab | API Python (Flask + sqlite3 stdlib, sem ORM).

Mesmo contrato /api/v1 da stack de referência PHP.
Porta padrão: 5000 (env PORT). Banco: data/empresa.sqlite (env LAB_DB_PATH).
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from flask import Flask, g, jsonify, request

STACK = "flask"
ROOT = Path(__file__).resolve().parent.parent.parent
DB_PATH = os.environ.get("LAB_DB_PATH", str(ROOT / "data" / "empresa.sqlite"))
SECRET = os.environ.get("JWT_SECRET", "funcionarios-lab-secret-2026").encode()
STATUS_VALIDOS = ["ATIVO", "FERIAS", "AFASTADO", "DESLIGADO"]
PARENTESCOS = ["FILHO", "FILHA", "CONJUGE", "COMPANHEIRO", "ENTEADO", "ENTEADA", "PAI", "MAE", "OUTRO"]

app = Flask(__name__)
app.json.ensure_ascii = False


class ApiError(Exception):
    def __init__(self, status, mensagem, extra=None):
        super().__init__(mensagem)
        self.status = status
        self.mensagem = mensagem
        self.extra = extra or {}


@app.errorhandler(ApiError)
def handle_api_error(e):
    return jsonify({"erro": e.mensagem, **e.extra}), e.status


@app.errorhandler(404)
def handle_404(e):
    return jsonify({"erro": f"Rota não encontrada: {request.method} {request.path}"}), 404


@app.errorhandler(Exception)
def handle_any(e):
    if isinstance(e, ApiError):
        return jsonify({"erro": e.mensagem, **e.extra}), e.status
    app.logger.exception("erro interno")
    return jsonify({"erro": f"Erro interno: {e}"}), 500


# ----------------------------- banco -----------------------------
def db() -> sqlite3.Connection:
    if "db" not in g:
        con = sqlite3.connect(DB_PATH, timeout=5)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        con.execute("PRAGMA busy_timeout = 5000")
        g.db = con
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    con = g.pop("db", None)
    if con is not None:
        con.close()


def one(sql, params=()):
    return db().execute(sql, params).fetchone()


def many(sql, params=()):
    return db().execute(sql, params).fetchall()


# ----------------------------- helpers -----------------------------
def hoje() -> str:
    return date.today().isoformat()


def only_digits(v) -> str:
    return re.sub(r"\D+", "", str(v or ""))


def str_or_null(v, maxlen=160):
    if v is None:
        return None
    s = str(v).strip()
    return s[:maxlen] if s else None


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64url_dec(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def jwt_encode(payload: dict) -> str:
    h = b64url(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    b = b64url(json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode())
    sig = b64url(hmac.new(SECRET, f"{h}.{b}".encode(), hashlib.sha256).digest())
    return f"{h}.{b}.{sig}"


def jwt_decode(token: str):
    parts = token.split(".")
    if len(parts) != 3:
        return None
    h, b, s = parts
    expected = b64url(hmac.new(SECRET, f"{h}.{b}".encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expected, s):
        return None
    try:
        payload = json.loads(b64url_dec(b))
    except Exception:
        return None
    if not isinstance(payload, dict) or int(payload.get("exp", 0)) < int(time.time()):
        return None
    return payload


def pbkdf2_check(senha: str, stored: str) -> bool:
    p = str(stored).split("$")
    if len(p) != 4 or p[0] != "pbkdf2_sha256":
        return False
    try:
        salt = bytes.fromhex(p[2])
    except ValueError:
        return False
    calc = hashlib.pbkdf2_hmac("sha256", senha.encode(), salt, int(p[1]), 32).hex()
    return hmac.compare_digest(calc, p[3])


def cpf_valido(cpf) -> bool:
    c = only_digits(cpf)
    if len(c) != 11 or len(set(c)) == 1:
        return False
    for t in (9, 10):
        soma = sum(int(c[i]) * ((t + 1) - i) for i in range(t))
        dv = (soma * 10) % 11
        dv = 0 if dv == 10 else dv
        if int(c[t]) != dv:
            return False
    return True


def data_valida(s) -> bool:
    if not isinstance(s, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        return False
    try:
        return datetime.strptime(s, "%Y-%m-%d").date().isoformat() == s
    except ValueError:
        return False


def idade_em(nasc: str) -> int:
    n = datetime.strptime(nasc, "%Y-%m-%d").date()
    h = date.today()
    return h.year - n.year - ((h.month, h.day) < (n.month, n.day))


def map_func(r) -> dict:
    d = dict(r)
    for k in ("id", "departamento_id", "cargo_id", "idade", "total_dependentes"):
        if d.get(k) is not None:
            d[k] = int(d[k])
    if d.get("salario") is not None:
        d["salario"] = float(d["salario"])
    return d


def map_dep(r) -> dict:
    d = dict(r)
    for k in ("id", "funcionario_id", "deficiente", "estudante"):
        d[k] = int(d[k])
    d["idade"] = idade_em(d["data_nascimento"])
    return d


def auth(*roles):
    def deco(fn):
        def wrapper(*args, **kwargs):
            header = request.headers.get("Authorization", "")
            m = re.match(r"^Bearer\s+(.+)$", header, re.I)
            if not m:
                raise ApiError(401, "Token de autenticação ausente.")
            payload = jwt_decode(m.group(1).strip())
            if payload is None:
                raise ApiError(401, "Token inválido ou expirado.")
            if roles and payload.get("papel") not in roles:
                raise ApiError(403, f"Acesso negado para o seu perfil ({payload.get('papel')}).")
            g.user = payload
            return fn(*args, **kwargs)
        wrapper.__name__ = fn.__name__
        return wrapper
    return deco


@app.before_request
def handle_options():
    if request.method == "OPTIONS":
        return "", 204


@app.after_request
def add_cors(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    return resp


def body_json() -> dict:
    raw = request.get_data(as_text=True)
    if not raw or not raw.strip():
        return {}
    try:
        data = json.loads(raw)
    except Exception:
        raise ApiError(400, "JSON inválido no corpo da requisição.")
    if not isinstance(data, dict):
        raise ApiError(400, "JSON inválido no corpo da requisição.")
    return data


def buscar_funcionario(fid: int, com_deps=False):
    f = one("SELECT * FROM vw_funcionarios_completo WHERE id = ?", (fid,))
    if not f:
        return None
    out = map_func(f)
    if com_deps:
        out["dependentes"] = [map_dep(r) for r in many("SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome", (fid,))]
    return out


def validar_funcionario(inp: dict, ignorar_id=None):
    erros = {}
    nome = str_or_null(inp.get("nome"), 160)
    if not nome or len(nome) < 3:
        erros["nome"] = "Informe o nome completo (mínimo 3 caracteres)."
    cpf = only_digits(inp.get("cpf"))
    if len(cpf) != 11 or not cpf_valido(cpf):
        erros["cpf"] = "CPF inválido."
    nasc = inp.get("data_nascimento")
    if not data_valida(nasc):
        erros["data_nascimento"] = "Data de nascimento inválida (use AAAA-MM-DD)."
    elif nasc > hoje():
        erros["data_nascimento"] = "A data de nascimento não pode estar no futuro."
    else:
        idade = idade_em(nasc)
        if idade < 16 or idade > 100:
            erros["data_nascimento"] = f"Idade deve estar entre 16 e 100 anos (calculada: {idade})."
    email = (str_or_null(inp.get("email"), 160) or "").lower()
    if not email or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        erros["email"] = "E-mail inválido."
    try:
        depto = int(inp.get("departamento_id"))
    except (TypeError, ValueError):
        depto = None
    if not depto or depto <= 0:
        erros["departamento_id"] = "Selecione o departamento."
        depto = None
    elif not one("SELECT 1 FROM departamentos WHERE id = ?", (depto,)):
        erros["departamento_id"] = "Departamento não encontrado."
    try:
        cargo = int(inp.get("cargo_id"))
    except (TypeError, ValueError):
        cargo = None
    if not cargo or cargo <= 0:
        erros["cargo_id"] = "Selecione o cargo."
        cargo = None
    else:
        c = one("SELECT departamento_id FROM cargos WHERE id = ?", (cargo,))
        if not c:
            erros["cargo_id"] = "Cargo não encontrado."
        elif depto and int(c["departamento_id"]) != depto:
            erros["cargo_id"] = "O cargo selecionado não pertence ao departamento escolhido."
    salario = inp.get("salario")
    try:
        salario_num = float(salario)
        if salario is None or salario == "" or isinstance(salario, bool) or salario_num < 0:
            raise ValueError
    except (TypeError, ValueError):
        salario_num = None
        erros["salario"] = "Salário inválido."
    admissao = inp.get("data_admissao")
    if not data_valida(admissao):
        erros["data_admissao"] = "Data de admissão inválida (use AAAA-MM-DD)."
    elif admissao > hoje():
        erros["data_admissao"] = "A data de admissão não pode estar no futuro."
    status = str(inp.get("status") or "ATIVO").upper()
    if status not in STATUS_VALIDOS:
        erros["status"] = "Status inválido (ATIVO, FERIAS, AFASTADO ou DESLIGADO)."
    uf = str_or_null(inp.get("uf"), 2)
    if uf:
        uf = uf.upper()
        if not re.fullmatch(r"[A-Z]{2}", uf):
            erros["uf"] = "UF inválida."
    cep = only_digits(inp.get("cep")) or None
    if cep and len(cep) != 8:
        erros["cep"] = "CEP deve ter 8 dígitos."
    if cpf and one("SELECT id FROM funcionarios WHERE cpf = ? AND id <> ?", (cpf, ignorar_id or 0)):
        erros["cpf"] = "Já existe um funcionário cadastrado com este CPF."
    if email and one("SELECT id FROM funcionarios WHERE lower(email) = ? AND id <> ?", (email, ignorar_id or 0)):
        erros["email"] = "Já existe um funcionário cadastrado com este e-mail."
    dados = {
        "nome": nome, "cpf": cpf, "data_nascimento": nasc, "email": email,
        "telefone": str_or_null(inp.get("telefone"), 30), "celular": str_or_null(inp.get("celular"), 30), "cep": cep,
        "logradouro": str_or_null(inp.get("logradouro")), "numero": str_or_null(inp.get("numero"), 20),
        "complemento": str_or_null(inp.get("complemento"), 80), "bairro": str_or_null(inp.get("bairro"), 80),
        "cidade": str_or_null(inp.get("cidade"), 80), "uf": uf or None, "departamento_id": depto, "cargo_id": cargo,
        "salario": round(salario_num, 2) if salario_num is not None else 0, "data_admissao": admissao, "status": status,
        "observacoes": str_or_null(inp.get("observacoes"), 1000),
    }
    return dados, erros


def inserir_funcionario(d: dict) -> int:
    con = db()
    cur = con.execute(
        """INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular, cep, logradouro, numero,
               complemento, bairro, cidade, uf, departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        ("TMP-" + secrets.token_hex(6), d["nome"], d["cpf"], d["data_nascimento"], d["email"], d["telefone"], d["celular"],
         d["cep"], d["logradouro"], d["numero"], d["complemento"], d["bairro"], d["cidade"], d["uf"], d["departamento_id"],
         d["cargo_id"], d["salario"], d["data_admissao"], hoje() if d["status"] == "DESLIGADO" else None, d["status"], d["observacoes"]),
    )
    fid = int(cur.lastrowid)
    con.execute("UPDATE funcionarios SET matricula = ? WHERE id = ?", (f"F{fid:05d}", fid))
    con.commit()
    return fid


def validar_dependente(inp: dict, ignorar_id=None):
    erros = {}
    nome = str_or_null(inp.get("nome"), 160)
    if not nome or len(nome) < 2:
        erros["nome"] = "Informe o nome do dependente."
    nasc = inp.get("data_nascimento")
    if not data_valida(nasc):
        erros["data_nascimento"] = "Data de nascimento inválida (use AAAA-MM-DD)."
    elif nasc > hoje():
        erros["data_nascimento"] = "A data de nascimento não pode estar no futuro."
    elif idade_em(nasc) > 110:
        erros["data_nascimento"] = "Data de nascimento improvável (mais de 110 anos)."
    parentesco = str(inp.get("parentesco") or "").upper()
    if parentesco not in PARENTESCOS:
        erros["parentesco"] = "Parentesco inválido."
    cpf = only_digits(inp.get("cpf")) or None
    if cpf:
        if not cpf_valido(cpf):
            erros["cpf"] = "CPF do dependente inválido."
        elif one("SELECT id FROM dependentes WHERE cpf = ? AND id <> ?", (cpf, ignorar_id or 0)):
            erros["cpf"] = "Já existe um dependente cadastrado com este CPF."
    dados = {"nome": nome, "data_nascimento": nasc, "parentesco": parentesco, "cpf": cpf,
             "deficiente": 1 if inp.get("deficiente") else 0, "estudante": 1 if inp.get("estudante") else 0}
    return dados, erros


# ----------------------------- rotas públicas -----------------------------
@app.get("/api/v1/health")
def health():
    one("SELECT 1")
    return jsonify({"status": "ok", "stack": STACK, "versao": "1.0", "banco": "sqlite", "hora": datetime.now().astimezone().isoformat()})


@app.post("/api/v1/auth/login")
def login():
    inp = body_json()
    email = str(inp.get("email") or "").strip().lower()
    senha = str(inp.get("senha") or "")
    u = one("SELECT * FROM usuarios WHERE lower(email) = ? AND ativo = 1", (email,))
    if not u or not pbkdf2_check(senha, u["senha_hash"]):
        raise ApiError(401, "Credenciais inválidas.")
    now = int(time.time())
    payload = {"sub": int(u["id"]), "nome": u["nome"], "email": u["email"], "papel": u["papel"], "iat": now, "exp": now + 7200, "stack": STACK}
    return jsonify({"token": jwt_encode(payload), "usuario": {"id": int(u["id"]), "nome": u["nome"], "email": u["email"], "papel": u["papel"]}})


# ----------------------------- rotas autenticadas -----------------------------
@app.get("/api/v1/auth/me")
@auth()
def me():
    return jsonify({"usuario": {"id": g.user["sub"], "nome": g.user["nome"], "email": g.user["email"], "papel": g.user["papel"]}})


@app.get("/api/v1/departamentos")
@auth()
def departamentos():
    rows = many("""SELECT d.id, d.nome, d.sigla, d.centro_custo, d.ativo,
                   (SELECT COUNT(*) FROM funcionarios f WHERE f.departamento_id = d.id AND f.excluido_em IS NULL) AS total_funcionarios
                   FROM departamentos d ORDER BY d.nome""")
    return jsonify({"dados": [{**dict(r), "id": int(r["id"]), "ativo": int(r["ativo"]), "total_funcionarios": int(r["total_funcionarios"])} for r in rows]})


@app.get("/api/v1/cargos")
@auth()
def cargos():
    sql = """SELECT c.id, c.titulo, c.nivel, c.salario_base_min, c.salario_base_max, c.departamento_id, d.nome AS departamento_nome
             FROM cargos c JOIN departamentos d ON d.id = c.departamento_id"""
    params = []
    if request.args.get("departamento_id"):
        sql += " WHERE c.departamento_id = ?"
        params.append(int(request.args["departamento_id"]))
    sql += " ORDER BY d.nome, c.titulo"
    out = []
    for r in many(sql, params):
        d = dict(r)
        d["id"] = int(d["id"]); d["departamento_id"] = int(d["departamento_id"])
        d["salario_base_min"] = float(d["salario_base_min"])
        d["salario_base_max"] = float(d["salario_base_max"]) if d["salario_base_max"] is not None else None
        out.append(d)
    return jsonify({"dados": out})


@app.get("/api/v1/funcionarios")
@auth()
def listar_funcionarios():
    q = request.args
    where, params = [], []
    excluidos = q.get("excluidos", "0") == "1"
    where.append("v.excluido_em IS NOT NULL" if excluidos else "v.excluido_em IS NULL")
    busca = (q.get("busca") or "").strip()
    if busca:
        like = f"%{busca}%"
        dig = only_digits(busca)
        where.append("(v.nome LIKE ? OR v.email LIKE ? OR v.matricula LIKE ? OR REPLACE(REPLACE(REPLACE(v.cpf,'.',''),'-',''),' ','') LIKE ?)")
        params += [like, like, like, f"%{dig or busca}%"]
    if q.get("departamento_id"):
        where.append("v.departamento_id = ?"); params.append(int(q["departamento_id"]))
    if q.get("cargo_id"):
        where.append("v.cargo_id = ?"); params.append(int(q["cargo_id"]))
    if q.get("status"):
        where.append("v.status = ?"); params.append(q["status"].upper())
    if q.get("idade_min"):
        where.append("v.idade >= ?"); params.append(int(q["idade_min"]))
    if q.get("idade_max"):
        where.append("v.idade <= ?"); params.append(int(q["idade_max"]))
    where_sql = "WHERE " + " AND ".join(where)
    ordem_map = {"nome": "v.nome", "data_nascimento": "v.data_nascimento", "idade": "v.idade", "salario": "v.salario",
                 "data_admissao": "v.data_admissao", "status": "v.status", "id": "v.id", "matricula": "v.matricula"}
    ordenar = ordem_map.get(q.get("ordenar", "nome"), "v.nome")
    ordem = "DESC" if (q.get("ordem", "asc").lower() == "desc") else "ASC"
    try:
        por_pagina = max(1, min(100, int(q.get("por_pagina", 10))))
    except ValueError:
        por_pagina = 10
    try:
        pagina = max(1, int(q.get("pagina", 1)))
    except ValueError:
        pagina = 1
    total = int(one(f"SELECT COUNT(*) AS n FROM vw_funcionarios_completo v {where_sql}", params)["n"])
    rows = many(f"SELECT v.* FROM vw_funcionarios_completo v {where_sql} ORDER BY {ordenar} {ordem}, v.id ASC LIMIT ? OFFSET ?",
                params + [por_pagina, (pagina - 1) * por_pagina])
    return jsonify({"dados": [map_func(r) for r in rows],
                    "paginacao": {"pagina": pagina, "por_pagina": por_pagina, "total": total, "total_paginas": (total + por_pagina - 1) // por_pagina}})


@app.post("/api/v1/funcionarios")
@auth("ADMIN", "RH")
def criar_funcionario():
    d, erros = validar_funcionario(body_json())
    if erros:
        raise ApiError(422, "Erro de validação", {"detalhes": erros})
    fid = inserir_funcionario(d)
    return jsonify({"funcionario": buscar_funcionario(fid, True), "mensagem": "Funcionário cadastrado com sucesso."}), 201


@app.get("/api/v1/funcionarios/<int:fid>")
@auth()
def obter_funcionario(fid):
    f = buscar_funcionario(fid, True)
    if not f:
        raise ApiError(404, "Funcionário não encontrado.")
    return jsonify({"funcionario": f})


@app.route("/api/v1/funcionarios/<int:fid>", methods=["PUT", "PATCH"])
@auth("ADMIN", "RH")
def atualizar_funcionario(fid):
    atual = one("SELECT * FROM funcionarios WHERE id = ?", (fid,))
    if not atual:
        raise ApiError(404, "Funcionário não encontrado.")
    if atual["excluido_em"] is not None:
        raise ApiError(409, "Funcionário está na lixeira. Restaure antes de editar.")
    d, erros = validar_funcionario(body_json(), fid)
    if erros:
        raise ApiError(422, "Erro de validação", {"detalhes": erros})
    demissao = (atual["data_demissao"] or hoje()) if d["status"] == "DESLIGADO" else None
    con = db()
    con.execute("""UPDATE funcionarios SET nome=?, cpf=?, data_nascimento=?, email=?, telefone=?, celular=?, cep=?, logradouro=?, numero=?,
        complemento=?, bairro=?, cidade=?, uf=?, departamento_id=?, cargo_id=?, salario=?, data_admissao=?, data_demissao=?,
        status=?, observacoes=?, atualizado_em=datetime('now','localtime') WHERE id=?""",
        (d["nome"], d["cpf"], d["data_nascimento"], d["email"], d["telefone"], d["celular"], d["cep"], d["logradouro"], d["numero"],
         d["complemento"], d["bairro"], d["cidade"], d["uf"], d["departamento_id"], d["cargo_id"], d["salario"], d["data_admissao"],
         demissao, d["status"], d["observacoes"], fid))
    con.commit()
    return jsonify({"funcionario": buscar_funcionario(fid, True), "mensagem": "Funcionário atualizado com sucesso."})


@app.delete("/api/v1/funcionarios/<int:fid>")
@auth("ADMIN", "RH")
def excluir_funcionario(fid):
    f = one("SELECT * FROM funcionarios WHERE id = ?", (fid,))
    if not f or f["excluido_em"] is not None:
        raise ApiError(404, "Funcionário não encontrado.")
    n = int(one("SELECT COUNT(*) AS n FROM dependentes WHERE funcionario_id = ?", (fid,))["n"])
    if n > 0:
        raise ApiError(409, f"Não é possível excluir: o funcionário possui {n} dependente(s) cadastrado(s). Remova os dependentes antes.", {"dependentes": n})
    con = db()
    con.execute("UPDATE funcionarios SET excluido_em = datetime('now','localtime'), atualizado_em = datetime('now','localtime') WHERE id = ?", (fid,))
    con.commit()
    return jsonify({"mensagem": "Funcionário enviado para a lixeira (soft delete).", "id": fid})


@app.post("/api/v1/funcionarios/<int:fid>/restaurar")
@auth("ADMIN", "RH")
def restaurar_funcionario(fid):
    if not one("SELECT id FROM funcionarios WHERE id = ?", (fid,)):
        raise ApiError(404, "Funcionário não encontrado.")
    con = db()
    con.execute("UPDATE funcionarios SET excluido_em = NULL, atualizado_em = datetime('now','localtime') WHERE id = ?", (fid,))
    con.commit()
    return jsonify({"mensagem": "Funcionário restaurado com sucesso.", "funcionario": buscar_funcionario(fid, True)})


@app.get("/api/v1/funcionarios/<int:fid>/dependentes")
@auth()
def listar_dependentes(fid):
    if not buscar_funcionario(fid):
        raise ApiError(404, "Funcionário não encontrado.")
    return jsonify({"dados": [map_dep(r) for r in many("SELECT * FROM dependentes WHERE funcionario_id = ? ORDER BY data_nascimento, nome", (fid,))]})


@app.post("/api/v1/funcionarios/<int:fid>/dependentes")
@auth("ADMIN", "RH")
def criar_dependente(fid):
    f = one("SELECT id, excluido_em FROM funcionarios WHERE id = ?", (fid,))
    if not f:
        raise ApiError(404, "Funcionário não encontrado.")
    if f["excluido_em"] is not None:
        raise ApiError(409, "Funcionário está na lixeira.")
    d, erros = validar_dependente(body_json())
    if erros:
        raise ApiError(422, "Erro de validação", {"detalhes": erros})
    con = db()
    cur = con.execute("INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante) VALUES (?,?,?,?,?,?,?)",
                      (fid, d["nome"], d["data_nascimento"], d["parentesco"], d["cpf"], d["deficiente"], d["estudante"]))
    con.commit()
    dep = one("SELECT * FROM dependentes WHERE id = ?", (int(cur.lastrowid),))
    return jsonify({"dependente": map_dep(dep), "mensagem": "Dependente cadastrado com sucesso."}), 201


@app.route("/api/v1/dependentes/<int:did>", methods=["PUT", "PATCH"])
@auth("ADMIN", "RH")
def atualizar_dependente(did):
    if not one("SELECT id FROM dependentes WHERE id = ?", (did,)):
        raise ApiError(404, "Dependente não encontrado.")
    d, erros = validar_dependente(body_json(), did)
    if erros:
        raise ApiError(422, "Erro de validação", {"detalhes": erros})
    con = db()
    con.execute("UPDATE dependentes SET nome=?, data_nascimento=?, parentesco=?, cpf=?, deficiente=?, estudante=? WHERE id=?",
                (d["nome"], d["data_nascimento"], d["parentesco"], d["cpf"], d["deficiente"], d["estudante"], did))
    con.commit()
    return jsonify({"dependente": map_dep(one("SELECT * FROM dependentes WHERE id = ?", (did,))), "mensagem": "Dependente atualizado com sucesso."})


@app.delete("/api/v1/dependentes/<int:did>")
@auth("ADMIN", "RH")
def excluir_dependente(did):
    if not one("SELECT id FROM dependentes WHERE id = ?", (did,)):
        raise ApiError(404, "Dependente não encontrado.")
    con = db()
    con.execute("DELETE FROM dependentes WHERE id = ?", (did,))
    con.commit()
    return jsonify({"mensagem": "Dependente removido com sucesso.", "id": did})


@app.get("/api/v1/dashboard")
@auth()
def dashboard():
    t = one("""SELECT COUNT(*) AS total_funcionarios,
        SUM(CASE WHEN status='ATIVO' THEN 1 ELSE 0 END) AS ativos, SUM(CASE WHEN status='FERIAS' THEN 1 ELSE 0 END) AS ferias,
        SUM(CASE WHEN status='AFASTADO' THEN 1 ELSE 0 END) AS afastados, SUM(CASE WHEN status='DESLIGADO' THEN 1 ELSE 0 END) AS desligados,
        ROUND(AVG(idade), 1) AS idade_media, ROUND(AVG(salario), 2) AS salario_medio
        FROM vw_funcionarios_completo WHERE excluido_em IS NULL""")
    dep = int(one("SELECT COUNT(*) AS n FROM dependentes d JOIN funcionarios f ON f.id = d.funcionario_id WHERE f.excluido_em IS NULL")["n"])
    excluidos = int(one("SELECT COUNT(*) AS n FROM funcionarios WHERE excluido_em IS NOT NULL")["n"])
    aniv = [{**dict(r), "id": int(r["id"]), "dia": int(r["dia"])} for r in many("SELECT id, nome, dia, departamento_nome, data_nascimento FROM vw_aniversariantes_mes ORDER BY dia")]
    por_depto = [{"departamento_id": int(r["departamento_id"]), "departamento": r["departamento"], "sigla": r["sigla"], "quantidade": int(r["quantidade"]), "salario_medio": float(r["salario_medio"])}
                 for r in many("SELECT departamento_id, departamento, sigla, quantidade, salario_medio FROM vw_headcount_departamento ORDER BY quantidade DESC, departamento")]
    por_cargo = [{"cargo": r["cargo"], "quantidade": int(r["quantidade"])} for r in many(
        "SELECT c.titulo AS cargo, COUNT(f.id) AS quantidade FROM cargos c LEFT JOIN funcionarios f ON f.cargo_id = c.id AND f.excluido_em IS NULL GROUP BY c.id, c.titulo ORDER BY quantidade DESC, cargo")]
    por_status = [{"status": r["status"], "quantidade": int(r["quantidade"])} for r in many("SELECT status, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY status ORDER BY quantidade DESC")]
    por_faixa = [{"faixa": r["faixa"], "quantidade": int(r["quantidade"])} for r in many("SELECT faixa, quantidade FROM vw_faixa_etaria ORDER BY faixa")]
    adm = [{"mes": r["mes"], "quantidade": int(r["quantidade"])} for r in many("SELECT strftime('%Y-%m', data_admissao) AS mes, COUNT(*) AS quantidade FROM funcionarios WHERE excluido_em IS NULL GROUP BY mes ORDER BY mes")][-12:]
    return jsonify({
        "total_funcionarios": int(t["total_funcionarios"]), "ativos": int(t["ativos"]), "ferias": int(t["ferias"]), "afastados": int(t["afastados"]),
        "desligados": int(t["desligados"]), "excluidos": excluidos, "total_dependentes": dep, "idade_media": float(t["idade_media"]),
        "salario_medio": float(t["salario_medio"]), "aniversariantes_mes": aniv, "por_departamento": por_depto, "por_cargo": por_cargo,
        "por_status": por_status, "por_faixa_etaria": por_faixa, "admissoes_por_mes": adm,
    })


@app.get("/api/v1/auditoria")
@auth("ADMIN", "RH")
def auditoria():
    where, params = [], []
    if request.args.get("tabela"):
        where.append("tabela = ?"); params.append(request.args["tabela"])
    if request.args.get("registro_id"):
        where.append("registro_id = ?"); params.append(int(request.args["registro_id"]))
    limite = max(1, min(200, int(request.args.get("limite", 30))))
    sql = "SELECT * FROM auditoria " + ("WHERE " + " AND ".join(where) if where else "") + f" ORDER BY id DESC LIMIT {limite}"
    out = []
    for r in many(sql, params):
        d = dict(r)
        d["id"] = int(d["id"]); d["registro_id"] = int(d["registro_id"]) if d["registro_id"] is not None else None
        d["dados_anteriores"] = json.loads(d["dados_anteriores"]) if d["dados_anteriores"] else None
        d["dados_novos"] = json.loads(d["dados_novos"]) if d["dados_novos"] else None
        out.append(d)
    return jsonify({"dados": out})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="127.0.0.1", port=port, threaded=True, debug=False)
