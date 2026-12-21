"""Defensive regression checks with disposable accounts in twiggy_test."""

import secrets
import unittest
from unittest.mock import patch

from test_api import api, client, login


class SessionControls(unittest.TestCase):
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
            "password": secrets.token_urlsafe(24),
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
