import secrets, subprocess
from pathlib import Path
import psycopg

root = Path(__file__).resolve().parent
private = root / "private"
private.mkdir(exist_ok=True)
data = private / "cluster"
bin = root / "deps/node_modules/@embedded-postgres/windows-x64/native/bin"


def secret(name):
    path = private / name
    if not path.exists():
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


admin = secret("admin")
pwd = secret("app")
if not (data / "PG_VERSION").exists():
    subprocess.run(
        [
            bin / "initdb.exe",
            "-D",
            data,
            "-U",
            "postgres",
            "--auth=scram-sha-256",
            "--encoding=UTF8",
            "--locale=C",
            "--pwfile",
            private / "admin",
        ],
        check=True,
    )
if subprocess.run([bin / "pg_ctl.exe", "status", "-D", data]).returncode:
    subprocess.run(
        [
            bin / "pg_ctl.exe",
            "start",
            "-D",
            data,
            "-l",
            private / "pg.log",
            "-o",
            "-p 55432 -h 127.0.0.1",
            "-w",
        ],
        check=True,
    )
with psycopg.connect(
    host="127.0.0.1",
    port=55432,
    user="postgres",
    password=admin,
    dbname="postgres",
    autocommit=True,
) as db:
    if not db.execute("select 1 from pg_roles where rolname='twiggy'").fetchone():
        db.execute(
            psycopg.sql.SQL("create role twiggy login password {}").format(
                psycopg.sql.Literal(pwd)
            )
        )
    for name in ("twiggy", "twiggy_test", "twiggy_eval"):
        if not db.execute(
            "select 1 from pg_database where datname=%s", (name,)
        ).fetchone():
            db.execute(
                psycopg.sql.SQL("create database {} owner twiggy").format(
                    psycopg.sql.Identifier(name)
                )
            )
print("Postgres ready")
