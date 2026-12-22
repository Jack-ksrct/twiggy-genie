"""Start the project-local Windows PostgreSQL instance."""

import secrets
import subprocess
from pathlib import Path

import ntsecuritycon
import psycopg
import win32api
import win32security as security

root = Path(__file__).resolve().parent
private = root / "private"
data = private / "cluster"
bin = root / "deps/node_modules/@embedded-postgres/windows-x64/native/bin"


def protect_local_files():
    """Do not inherit broad workspace access on database credentials or data."""
    token = security.OpenProcessToken(
        win32api.GetCurrentProcess(), ntsecuritycon.TOKEN_QUERY
    )
    user = security.GetTokenInformation(token, security.TokenUser)[0]
    trusted = (
        user,
        security.CreateWellKnownSid(security.WinLocalSystemSid),
        security.CreateWellKnownSid(security.WinBuiltinAdministratorsSid),
    )
    private.mkdir(exist_ok=True)
    # Only touch this instance. Refuse redirected directories and shared files.
    paths = [private, private / "admin", private / "app", data, private / "pg.log"]
    for path in paths:
        if path.is_symlink() or path.is_junction():
            raise RuntimeError(f"Unexpected link under the local database: {path.name}")
        if not path.exists():
            continue
        if path.is_file() and path.stat().st_nlink != 1:
            raise RuntimeError(f"Unexpected shared file: {path.name}")
        owner = security.GetNamedSecurityInfo(
            str(path), security.SE_FILE_OBJECT, security.OWNER_SECURITY_INFORMATION
        ).GetSecurityDescriptorOwner()
        if owner != user:
            raise RuntimeError("Run Twiggy as the Windows user who owns its database.")

    info = security.DACL_SECURITY_INFORMATION

    def matches_acl(target, expected):
        desc = security.GetNamedSecurityInfo(str(target), security.SE_FILE_OBJECT, info)
        current = desc.GetSecurityDescriptorDacl()
        return (
            desc.GetSecurityDescriptorControl()[0] & security.SE_DACL_PROTECTED
            and current is not None
            and current.GetAceCount() == expected.GetAceCount()
            and all(
                current.GetAce(i) == expected.GetAce(i)
                for i in range(expected.GetAceCount())
            )
        )

    for path in paths:
        if not path.exists():
            continue
        flags = (
            (security.OBJECT_INHERIT_ACE | security.CONTAINER_INHERIT_ACE)
            if path.is_dir()
            else 0
        )
        acl = security.ACL()
        for sid in trusted:
            acl.AddAccessAllowedAceEx(
                security.ACL_REVISION, flags, ntsecuritycon.FILE_ALL_ACCESS, sid
            )

        if not matches_acl(path, acl):
            security.SetNamedSecurityInfo(
                str(path),
                security.SE_FILE_OBJECT,
                info | security.PROTECTED_DACL_SECURITY_INFORMATION,
                None,
                None,
                acl,
                None,
            )
            if not matches_acl(path, acl):
                raise RuntimeError("Could not restrict local database permissions.")


def secret(name):
    path = private / name
    if not path.exists():
        with path.open("x", encoding="ascii") as output:
            output.write(secrets.token_hex(32))
    return path.read_text().strip()


protect_local_files()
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
if subprocess.run([bin / "pg_ctl.exe", "status", "-D", data], check=False).returncode:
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
