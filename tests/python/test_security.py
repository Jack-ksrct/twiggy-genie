"""Defensive regression checks with disposable accounts in twiggy_test."""

import secrets
import unittest
import asyncio
from types import SimpleNamespace
from unittest.mock import patch

from .test_api import api, client, login


class SessionControls(unittest.TestCase):
    def test_guest_retention_cleans_receipts_and_preserves_live_accounts(self):
        with api.store.database().connection() as db:
            # Roll back fixtures and cleanup together, including on assertion failure.
            with db.transaction(force_rollback=True):
                expired, active, registered, pending = owners = [
                    secrets.token_hex(12) for _ in range(4)
                ]
                # The sweeper only visits the 50 oldest eligible accounts per
                # tick. Keep the fixtures first even in a reused test database.
                for owner in owners:
                    db.execute(
                        """insert into accounts(id,email,password_hash,profile,created_at)
                           values(%s,%s,%s,'{}',(select least(min(created_at),now())
                           from accounts)-interval '2 days')""",
                        (owner, owner if owner == registered else None,
                         "test" if owner == registered else None),
                    )
                api.store.issue(db, active)
                api.store.issue(db, expired)
                db.execute("update tokens set expires=now() where owner=%s", (expired,))
                for owner, status, due in [(expired, "DELIVERED", None), (pending, "PLACED", 1)]:
                    db.execute(
                        """insert into orders values(%s,%s,%s,'{"destination":"test"}',0,%s,%s)""",
                        (owner, owner, owner, status, due),
                    )
                    api.store.event(db, owner, None, status)
                db.execute("insert into approvals(quote_id,owner,source) values(%s,%s,'web')", (expired, expired))
                api.store.purge_expired_guests(db)
                remaining = db.execute("select id from accounts where id=any(%s)", (owners,)).fetchall()
                self.assertEqual({row[0] for row in remaining}, {active, registered, pending})
                self.assertIsNone(db.execute("select 1 from order_events where order_id=%s", (expired,)).fetchone())

    def test_session_channels_are_separate(self):
        profile = {"city": "Delhi", "diet": "veg"}
        token = client.post("/api/eval/token", json=profile).json()["token"]
        external = {"Authorization": "Bearer " + token}
        self.assertEqual(client.get("/api/me", headers=external).status_code, 401)
        self.assertEqual(client.post("/api/logout", headers=external).status_code, 401)
        self.assertEqual(client.post("/mcp", headers=login(), json={}).status_code, 401)
        with api.store.database().connection() as db:
            self.assertIsInstance(api.store.owner_for(db, token, "mcp"), str)
            with self.assertRaises(api.HTTPException):
                api.store.owner_for(db, "web_" + token[4:], "web")

    def test_unexpected_errors_do_not_escape_the_mcp_adapter(self):
        marker = secrets.token_hex(10)

        @api.authorized
        def fault(ctx):
            raise RuntimeError(marker)

        headers = {"authorization": login()["Authorization"], "x-twiggy-client": "web"}
        ctx = SimpleNamespace(
            request_context=SimpleNamespace(request=SimpleNamespace(headers=headers))
        )
        with self.assertLogs("backend.main", level="ERROR") as messages:
            with self.assertRaisesRegex(RuntimeError, "^TOOL_TEMPORARILY_UNAVAILABLE$"):
                asyncio.run(fault(ctx))
        self.assertNotIn(marker, " ".join(messages.output))

    def test_nut_exclusions_across_account_and_chat(self):
        h = login(allergens=["nuts"])
        self.assertEqual(
            client.get("/api/me", headers=h).json()["profile"]["allergens"],
            ["peanut", "tree_nut"],
        )
        result = client.put("/api/limits", headers=login(), json={"avoid": ["nut"]})
        self.assertEqual(result.json()["avoid"], ["peanut", "tree_nut"])
        self.assertEqual(
            client.post(
                "/api/eval/token",
                json={"city": "Pune", "diet": "veg", "allergens": ["unlisted"]},
            ).status_code,
            422,
        )

    @classmethod
    def setUpClass(cls):
        with api.store.database().connection() as db:
            if db.execute("select current_database()").fetchone()[0] != "twiggy_test":
                raise unittest.SkipTest("Requires twiggy_test")

    def test_credentials_never_echoed(self):
        secret = secrets.token_urlsafe(20)
        response = client.post(
            "/api/login", json={"email": "invalid", "password": secret}
        )
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(secret, response.text)
        self.assertNotIn("input", response.text)

    def test_enforce_password_policy_on_signup_only(self):
        body = {
            "email": secrets.token_hex(12) + "@example.test",
            "profile": {"city": "Chennai", "diet": "veg"},
        }
        for sample in ("Aa3!abc", "lowercase1!", "UPPERCASE2!", "NoDigits!", "Abcdefg1 "):
            result = client.post("/api/signup", json={**body, "password": sample})
            self.assertEqual(result.status_code, 422)
            self.assertNotIn(sample, result.text)
        valid = "Aa1!" + secrets.token_hex(2)
        signed = client.post("/api/signup", json={**body, "password": valid})
        self.assertEqual(signed.status_code, 200)
        # Older accounts may predate the signup rules.
        old = secrets.token_hex(16)
        with api.store.database().connection() as db:
            db.execute(
                "update accounts set password_hash=%s where email=%s",
                (api.store.hasher.hash(old), body["email"]),
            )
        for password in (valid, old):
            result = client.post(
                "/api/login", json={"email": body["email"], "password": password}
            )
            self.assertEqual(result.status_code, 200 if password == old else 401)
            self.assertNotIn(password, result.text)

    def test_private_state_is_not_cacheable(self):
        headers = login()
        for path in ("/api/me", "/api/cart"):
            with self.subTest(path=path):
                response = client.get(path, headers=headers)
                self.assertEqual(response.status_code, 200)
                self.assertIn("no-store", response.headers["cache-control"])
                self.assertEqual(response.headers["x-content-type-options"], "nosniff")
                self.assertNotIn("password_hash", response.text)
                self.assertNotIn(headers["Authorization"].split()[1], response.text)

    def test_session_expiry_and_mcp_authentication(self):
        headers = login()
        token = headers["Authorization"].split()[1]
        with api.store.database().connection() as db:
            db.execute(
                "update tokens set expires=now() where digest=%s",
                (api.store.digest(token),),
            )
        self.assertEqual(client.get("/api/me", headers=headers).status_code, 401)
        self.assertEqual(
            client.put("/api/cart", headers=headers, json=[]).status_code, 401
        )
        for h in (headers, {}):
            self.assertEqual(client.post("/mcp", headers=h, json={}).status_code, 401)

    def test_authentication_storage_and_logout(self):
        account = {
            "email": secrets.token_hex(8) + "@example.test",
            "password": "Aa1!" + secrets.token_urlsafe(24),
        }
        body = {**account, "profile": {"city": "Delhi", "diet": "jain"}}
        first = client.post("/api/signup", json=body).json()["token"]
        second = client.post("/api/login", json=account).json()["token"]
        self.assertNotEqual(first, second)
        with api.store.database().connection() as db:
            encoded, digest = db.execute(
                "select password_hash,digest from accounts a join tokens t on a.id=t.owner where email=%s and digest=%s",
                (account["email"], api.store.digest(first)),
            ).fetchone()
            self.assertTrue(encoded.startswith("$argon2id$"))
            self.assertNotIn(account["password"], encoded)
            self.assertNotEqual(first, digest)
        old = {"Authorization": "Bearer " + first}
        current = {"Authorization": "Bearer " + second}
        self.assertEqual(client.post("/api/logout", headers=old).status_code, 200)
        self.assertEqual(client.get("/api/cart", headers=old).status_code, 401)
        self.assertEqual(client.get("/api/cart", headers=current).status_code, 200)

    def test_login_quota_before_password_processing(self):
        # Seed the quota directly. No password attempts are needed for this check.
        identity = secrets.token_hex(10) + "@example.test"
        with api.store.database().connection() as db:
            db.execute(
                "insert into auth_windows values(%s,now()+interval '30 seconds',8)",
                (api.store.digest(identity),),
            )
        with patch.object(api.store, "hasher") as hasher:
            response = client.post(
                "/api/login",
                json={"email": identity, "password": secrets.token_urlsafe(24)},
            )
            self.assertEqual(response.status_code, 429)
            hasher.verify.assert_not_called()

    def test_password_reset_uses_single_use_recovery_code_and_revokes_sessions(self):
        email = secrets.token_hex(10) + "@example.test"
        old_password = "Aa1!" + secrets.token_hex(8)
        new_password = "Bb2@" + secrets.token_hex(8)
        third_password = "Cc3#" + secrets.token_hex(8)
        signup = client.post(
            "/api/signup",
            json={
                "email": email,
                "password": old_password,
                "profile": {"city": "Chennai", "diet": "veg"},
            },
        )
        self.assertEqual(signup.status_code, 200)
        old_token = signup.json()["token"]
        code = signup.json()["recoveryCode"]
        self.assertRegex(code, r"^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$")
        with api.store.database().connection() as db:
            stored = db.execute(
                "select recovery_digest from accounts where email=%s", (email,)
            ).fetchone()[0]
        self.assertNotEqual(stored, code)
        self.assertEqual(stored, api.store.recovery_digest(code))

        unknown = client.post(
            "/api/password/reset",
            json={
                "email": secrets.token_hex(10) + "@example.test",
                "code": code,
                "password": new_password,
            },
        )
        self.assertEqual(unknown.status_code, 401)
        self.assertEqual(
            unknown.json()["detail"], "Invalid email or recovery code"
        )
        weak = client.post(
            "/api/password/reset",
            json={"email": email, "code": code, "password": "weakpassword"},
        )
        self.assertEqual(weak.status_code, 422)

        changed = client.post(
            "/api/password/reset",
            json={"email": email, "code": code.lower(), "password": new_password},
        )
        self.assertEqual(changed.status_code, 200)
        new_token = changed.json()["token"]
        next_code = changed.json()["recoveryCode"]
        self.assertNotEqual(next_code, code)
        self.assertEqual(
            client.get("/api/me", headers={"Authorization": "Bearer " + old_token}).status_code,
            401,
        )
        self.assertEqual(
            client.get("/api/me", headers={"Authorization": "Bearer " + new_token}).status_code,
            200,
        )
        self.assertEqual(
            client.post(
                "/api/login", json={"email": email, "password": old_password}
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                "/api/login", json={"email": email, "password": new_password}
            ).status_code,
            200,
        )
        # The old recovery code cannot be reused; the rotated one works once.
        self.assertEqual(
            client.post(
                "/api/password/reset",
                json={"email": email, "code": code, "password": third_password},
            ).status_code,
            401,
        )
        self.assertEqual(
            client.post(
                "/api/password/reset",
                json={"email": email, "code": next_code, "password": third_password},
            ).status_code,
            200,
        )

    def test_account_and_policy_fields_cannot_be_submitted_with_approval(self):
        h = login()
        for extra in (
            {"owner": "different"},
            {"source": "system"},
            {"consumed": True},
            {"extra": 1},
        ):
            with self.subTest(field=list(extra)):
                response = client.post(
                    "/api/approve",
                    headers=h,
                    json={"confirmation_id": "example", **extra},
                )
                self.assertEqual(response.status_code, 422)

    def test_no_order_when_confirmation_is_unknown(self):
        h = login()
        response = client.post(
            "/api/orders", headers=h, json={"confirmation_id": "unknown"}
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(client.get("/api/me", headers=h).json()["orders"], [])
