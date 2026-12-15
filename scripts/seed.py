#!/usr/bin/env python3
"""Gera o banco SQLite compartilhado (data/empresa.sqlite) com dados fictícios.

Uso: python scripts/seed.py
Determinístico (seed 42). Dados 100% fictícios (LGPD): nomes/CPFs/emails gerados.
"""
import hashlib
import os
import random
import secrets
import sqlite3
import unicodedata
from datetime import date, timedelta
from pathlib import Path

from faker import Faker

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "empresa.sqlite"
SCHEMA = ROOT / "spec" / "schema.sqlite.sql"

fake = Faker("pt_BR")
Faker.seed(42)
rnd = random.Random(42)

PBKDF2_ITER = 120_000


def hash_senha(senha: str, salt: str | None = None) -> str:
    """Formato: pbkdf2_sha256$<iteracoes>$<salt_hex>$<hash_hex> (stdlib em todas as stacks)."""
    salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", senha.encode(), bytes.fromhex(salt), PBKDF2_ITER)
    return f"pbkdf2_sha256${PBKDF2_ITER}${salt}${dk.hex()}"


def so_digitos(s: str) -> str:
    return "".join(c for c in s if c.isdigit())


def cpf_valido_base() -> str:
    n = [rnd.randint(0, 9) for _ in range(9)]
    for _ in range(2):
        peso = len(n) + 1
        soma = sum(v * (peso - i) for i, v in enumerate(n))
        dv = (soma * 10) % 11
        n.append(0 if dv == 10 else dv)
    return "".join(map(str, n))


def ascii_slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return "".join(c if c.isalnum() else "." for c in s.lower()).strip(".")


def main() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    # Não apagamos o arquivo (as stacks podem estar com ele aberto): o schema faz DROP/CREATE das tabelas.
    con = sqlite3.connect(DB_PATH, timeout=15)
    con.executescript(SCHEMA.read_text(encoding="utf-8"))

    departamentos = [
        ("Tecnologia", "TEC", "CC-1001"), ("Recursos Humanos", "RH", "CC-1002"),
        ("Financeiro", "FIN", "CC-1003"), ("Comercial", "COM", "CC-1004"),
        ("Operações", "OPS", "CC-1005"), ("Jurídico", "JUR", "CC-1006"),
    ]
    con.executemany("INSERT INTO departamentos(nome, sigla, centro_custo) VALUES (?,?,?)", departamentos)
    depto_id = {sigla: i + 1 for i, (_, sigla, _) in enumerate(departamentos)}

    cargos = [
        (depto_id["TEC"], "Desenvolvedor Júnior", "JUNIOR", 3500, 5500),
        (depto_id["TEC"], "Desenvolvedor Pleno", "PLENO", 5500, 8500),
        (depto_id["TEC"], "Desenvolvedor Sênior", "SENIOR", 8500, 13000),
        (depto_id["TEC"], "Arquiteto de Software", "ESPECIALISTA", 12000, 18000),
        (depto_id["RH"], "Analista de RH", "PLENO", 3800, 6200),
        (depto_id["RH"], "Coordenador de RH", "GESTOR", 7000, 10000),
        (depto_id["FIN"], "Analista Financeiro", "PLENO", 4000, 6500),
        (depto_id["FIN"], "Controller", "GESTOR", 9000, 14000),
        (depto_id["COM"], "Executivo de Vendas", "PLENO", 3500, 7000),
        (depto_id["COM"], "Gerente Comercial", "GESTOR", 9000, 13000),
        (depto_id["OPS"], "Analista de Operações", "JUNIOR", 3000, 4500),
        (depto_id["OPS"], "Especialista em Processos", "SENIOR", 7000, 10000),
        (depto_id["JUR"], "Advogado", "SENIOR", 8000, 12000),
        (depto_id["JUR"], "Assistente Jurídico", "JUNIOR", 3000, 4500),
    ]
    con.executemany(
        "INSERT INTO cargos(departamento_id, titulo, nivel, salario_base_min, salario_base_max) VALUES (?,?,?,?,?)",
        cargos,
    )
    cargo_rows = con.execute("SELECT id, departamento_id, salario_base_min, salario_base_max FROM cargos").fetchall()
    cargos_por_depto: dict[int, list[tuple]] = {}
    for cid, did, smin, smax in cargo_rows:
        cargos_por_depto.setdefault(did, []).append((cid, smin, smax))

    hoje = date.today()
    usados_cpf, usados_email, usados_tel = set(), set(), set()
    func_ids: list[tuple[int, date]] = []

    N_FUNC = 84
    for i in range(1, N_FUNC + 1):
        did = rnd.choice(list(depto_id.values()))
        cid, smin, smax = rnd.choice(cargos_por_depto[did])
        # idade 21..60
        idade = rnd.randint(21, 60)
        nasc = hoje - timedelta(days=idade * 365 + rnd.randint(0, 364))
        admissao = hoje - timedelta(days=rnd.randint(30, 365 * 4))
        # status
        r = rnd.random()
        if r < 0.70:
            status, demissao = "ATIVO", None
        elif r < 0.80:
            status, demissao = "FERIAS", None
        elif r < 0.86:
            status, demissao = "AFASTADO", None
        else:
            status = "DESLIGADO"
            demissao = admissao + timedelta(days=rnd.randint(30, max(31, (hoje - admissao).days)))
            if demissao > hoje:
                demissao = hoje - timedelta(days=rnd.randint(1, 20))
        excluido = None
        if status == "DESLIGADO" and rnd.random() < 0.55:
            excluido = (hoje - timedelta(days=rnd.randint(1, 60))).isoformat() + " 10:00:00"

        nome = fake.name()
        if rnd.random() < 0.35:
            nome = nome.upper()
        while True:
            cpf = cpf_valido_base()
            if cpf not in usados_cpf:
                usados_cpf.add(cpf)
                break
        while True:
            email = f"{ascii_slug(nome).split('.')[0]}.{ascii_slug(nome).split('.')[-1]}{i:02d}@empresa.local"
            if email not in usados_email:
                usados_email.add(email)
                break
        while True:
            ddd = rnd.choice(["11", "21", "31", "41", "51", "61", "71", "81"])
            celular = f"({ddd}) 9{rnd.randint(1000, 9999)}-{rnd.randint(1000, 9999)}"
            if celular not in usados_tel:
                usados_tel.add(celular)
                break
        telefone = f"({ddd}) {rnd.randint(2000, 3999)}-{rnd.randint(1000, 9999)}"
        salario = round(rnd.uniform(smin, smax), 2)
        logradouro = fake.street_name()
        numero = str(rnd.randint(10, 2500))
        bairro = fake.bairro()
        cidade = fake.city()
        uf = rnd.choice(["SP", "RJ", "MG", "ES", "RS", "PR", "BA", "PE"])
        cep = f"{rnd.randint(10000, 98999)}-{rnd.randint(100, 999)}"
        obs = rnd.choice([None, None, None, "Funcionário destaque do último trimestre.", "Trabalha em regime híbrido.", "Possui flexibilidade de horário."])
        con.execute(
            """INSERT INTO funcionarios(matricula, nome, cpf, data_nascimento, email, telefone, celular,
                   cep, logradouro, numero, complemento, bairro, cidade, uf,
                   departamento_id, cargo_id, salario, data_admissao, data_demissao, status, observacoes, excluido_em)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (f"F{i:05d}", nome, cpf, nasc.isoformat(), email, telefone, celular,
             cep, logradouro, numero, rnd.choice([None, "Apto 101", "Apto 202", "Casa 2", "Bloco B"]), bairro, cidade, uf,
             did, cid, salario, admissao.isoformat(),
             demissao.isoformat() if demissao else None, status, obs, excluido),
        )
        func_ids.append((i, nasc))

    parentescos = ["FILHO", "FILHA", "CONJUGE", "COMPANHEIRO", "ENTEADO", "ENTEADA", "PAI", "MAE", "OUTRO"]
    total_dep = 0
    for fid, nasc_func in func_ids:
        if rnd.random() > 0.62:
            continue
        n_dep = rnd.choices([1, 2, 3], weights=[5, 4, 1])[0]
        for _ in range(n_dep):
            par = rnd.choices(parentescos, weights=[26, 24, 18, 8, 4, 4, 5, 6, 5])[0]
            if par in ("FILHO", "FILHA", "ENTEADO", "ENTEADA"):
                dnasc = hoje - timedelta(days=rnd.randint(200, 17 * 365))
            elif par in ("PAI", "MAE"):
                dnasc = nasc_func - timedelta(days=rnd.randint(18 * 365, 30 * 365))
            else:
                dnasc = nasc_func - timedelta(days=rnd.randint(-4 * 365, 4 * 365))
            if dnasc >= hoje:
                dnasc = hoje - timedelta(days=rnd.randint(300, 4000))
            con.execute(
                """INSERT INTO dependentes(funcionario_id, nome, data_nascimento, parentesco, cpf, deficiente, estudante)
                   VALUES (?,?,?,?,?,?,?)""",
                (fid, fake.name(), dnasc.isoformat(), par,
                 cpf_valido_base() if par not in ("FILHO", "FILHA", "ENTEADO", "ENTEADA") and rnd.random() < 0.5 else None,
                 1 if rnd.random() < 0.06 else 0, 1 if par in ("FILHO", "FILHA", "ENTEADO", "ENTEADA") and rnd.random() < 0.7 else 0),
            )
            total_dep += 1

    usuarios = [
        ("Administrador", "admin@empresa.local", "Admin@123", "ADMIN"),
        ("Analista de RH", "rh@empresa.local", "Rh@12345", "RH"),
        ("Consulta", "leitor@empresa.local", "Leitor@123", "LEITOR"),
    ]
    for nome, email, senha, papel in usuarios:
        con.execute("INSERT INTO usuarios(nome, email, senha_hash, papel) VALUES (?,?,?,?)",
                    (nome, email, hash_senha(senha), papel))

    con.commit()
    # sane check
    q = lambda s: con.execute(s).fetchone()[0]
    print("OK ->", DB_PATH)
    print("  funcionarios:", q("SELECT COUNT(*) FROM funcionarios"),
          "| dependentes:", q("SELECT COUNT(*) FROM dependentes"),
          "| departamentos:", q("SELECT COUNT(*) FROM departamentos"),
          "| cargos:", q("SELECT COUNT(*) FROM cargos"))
    print("  usuarios:")
    for nome, email, senha, papel in usuarios:
        print(f"    {email} / {senha} ({papel})")
    con.close()


if __name__ == "__main__":
    main()
