"""Account and guest history on the isolated PostgreSQL test database."""

import unittest
from uuid import uuid4

from .test_api import api, client, login


def token(response):
    return {"Authorization": "Bearer " + response.json()["token"]}


def new_chat(text):
    return {
        "id": str(uuid4()),
        "create": True,
        "messages": [
            {"id": str(uuid4()), "author": "user", "text": text},
            {
                "id": str(uuid4()),
                "author": "genie",
                "text": "My picks",
                "details": "Idli · ₹140",
            },
        ],
    }


class ChatHistoryTests(unittest.TestCase):
    def setUp(self):
        self.credentials = {
            "email": f"{uuid4()}@example.test",
            "password": "Aa1!" + str(uuid4()),
        }
        self.profile = {"city": "Chennai", "diet": "all"}
        self.auth = token(
            client.post(
                "/api/signup", json={**self.credentials, "profile": self.profile}
            )
        )
        self.chat = new_chat("Something under ₹300")
        self.key = {"id": self.chat["id"]}

    def post(self, action, body, status=200, auth=None):
        response = client.post(
            "/api/chat/" + action, json=body, headers=auth or self.auth
        )
        self.assertEqual(response.status_code, status, response.text)
        return response.json()

    def test_old_menu_hours_come_from_the_current_catalog(self):
        self.chat["messages"][1]["details"] = (
            "Pav Bhaji (Large) · Royal Darbar 61 · ₹139.70\n"
            "Kung Pao Chicken (Large) · Urban Point 120 · ₹213.20\n"
            "Test · Unknown kitchen · ₹1"
        )
        self.post("append", self.chat)
        self.assertEqual(
            self.post("read", self.key)["hours"],
            {"Royal Darbar 61": "10:00-23:00", "Urban Point 120": "18:00-02:00"},
        )

    def test_persists_through_new_chat_logout_and_relogin(self):
        self.post("append", self.chat)
        self.post("append", self.chat)
        self.post("reset", {"version": 0})
        other = new_chat("Lunch")
        self.post("append", other)
        client.post("/api/logout", headers=self.auth)
        self.post("read", self.key, 401)
        self.auth = token(client.post("/api/login", json=self.credentials))
        result = self.post("list", {})
        self.assertEqual(
            [t["title"] for t in result["threads"]], ["Lunch", "Something under ₹300"]
        )
        rows = self.post("read", self.key)["messages"]
        self.assertEqual([r["author"] for r in rows], ["user", "genie"])
        self.assertEqual(rows[1]["details"], "Idli · ₹140")
        self.post(
            "append", {**self.key, "messages": new_chat("More please")["messages"]}
        )
        self.assertEqual(self.post("list", {})["threads"][0]["id"], self.key["id"])
        self.assertEqual(len(self.post("read", self.key)["messages"]), 4)
        self.post("delete", self.key)
        self.post("read", self.key, 404)
        self.post("append", dict(self.chat, create=False), 404)
        self.assertEqual(len(self.post("list", {})["threads"]), 1)
        self.assertEqual(
            client.get("/api/me", headers=self.auth).json()["cart"]["version"], 1
        )

    def test_only_the_web_owner_can_see_or_change_a_thread(self):
        self.post("append", self.chat)
        other = token(
            client.post(
                "/api/signup",
                json={
                    "email": f"{uuid4()}@example.test",
                    "password": "Aa1!" + str(uuid4()),
                    "profile": self.profile,
                },
            )
        )
        self.assertEqual(self.post("list", {}, auth=other)["threads"], [])
        another = login()
        external = token(client.post("/api/eval/token", json=self.profile))
        for action, body in [
            ("append", self.chat),
            ("delete", self.key),
            ("read", self.key),
        ]:
            self.post(action, body, 404, other)
            self.post(action, body, 404, another)
            self.post(action, body, 401, external)
        self.assertEqual(
            self.post("list", {"query": "Idli"}, auth=another)["threads"], []
        )
        self.post("list", {}, 401, external)
        self.post("list", {"owner": "different"}, 422)
        self.assertEqual(len(self.post("read", self.key)["messages"]), 2)

    def legacy_guest(self, *threads):
        # Model an existing browser cookie from the release before mandatory login.
        headers = login()
        for thread in threads:
            self.post("append", thread, auth=headers)
        with api.store.database().connection() as db:
            owner = api.store.owner_for(db, headers["Authorization"].split()[1])
            db.execute(
                "update accounts set email=null,password_hash=null where id=%s",
                (owner,),
            )
        return headers

    def test_web_guest_creation_and_old_cookies_cannot_open_the_app(self):
        self.assertEqual(client.post("/api/guest", json=self.profile).status_code, 404)
        guest = self.legacy_guest(self.chat)
        for path in ("/api/me", "/api/session", "/api/cart"):
            self.assertEqual(client.get(path, headers=guest).status_code, 403)
        self.post("list", {}, 403, guest)
        self.post("append", new_chat("New message"), 403, guest)
        self.post("read", self.key, 403, guest)
        self.post("delete", self.key, 403, guest)

    def test_guest_can_keep_multiple_chats_without_moving_profile_on_login(self):
        guest = self.legacy_guest(self.chat, new_chat("Dinner"))
        self.post("append", new_chat("Breakfast"))
        bad = dict(self.credentials, password=str(uuid4()))
        self.assertEqual(
            client.post("/api/login", json=bad, headers=guest).status_code, 401
        )
        self.post("list", {}, 403, guest)
        self.assertEqual(len(self.post("list", {})["threads"]), 1)
        auth = token(client.post("/api/login", json=self.credentials, headers=guest))
        self.post("list", {}, 401, guest)
        self.assertEqual(len(self.post("list", {}, auth=auth)["threads"]), 3)
        self.assertEqual(
            client.get("/api/me", headers=auth).json()["profile"]["city"], "Chennai"
        )
        self.assertEqual(
            self.post("read", self.key)["messages"][0]["text"], "Something under ₹300"
        )
        self.assertEqual(
            client.post("/api/login", json=self.credentials, headers=guest).status_code,
            409,
        )

    def test_only_a_guest_can_be_imported_and_signup_is_atomic(self):
        body = dict(
            self.credentials, email=f"{uuid4()}@example.test", profile=self.profile
        )
        self.post("append", self.chat)
        external = token(client.post("/api/eval/token", json=self.profile))
        for headers in (external, self.auth):
            self.assertEqual(
                client.post("/api/signup", json=body, headers=headers).status_code, 409
            )
        other = new_chat("Supper")
        guest = self.legacy_guest(other)
        auth = token(client.post("/api/signup", json=body, headers=guest))
        self.post("list", {}, 401, guest)
        self.post("read", self.key, 404, auth)
        self.assertEqual(
            self.post("list", {}, auth=auth)["threads"][0]["id"], other["id"]
        )
        self.assertEqual(self.post("list", {})["threads"][0]["id"], self.key["id"])

    def test_search_includes_older_messages_and_menu_details_and_is_literal(self):
        self.post("append", self.chat)
        for i in range(31):
            other = new_chat(f"Dinner {i}")
            other["messages"][1]["details"] = "Dosa"
            self.post("append", other)
        for query in ("iDlI", "  ₹300 ", "₹140"):
            matches = self.post("list", {"query": query})["threads"]
            self.assertEqual([row["id"] for row in matches], [self.key["id"]])
        self.assertEqual(self.post("list", {"query": "%"})["threads"], [])
        self.post("list", {"query": "X" * 101}, 422)
        page = self.post("list", {"query": "Dosa"})
        self.assertEqual(
            len(
                self.post("list", {"query": "Dosa", "before": page["before"]})[
                    "threads"
                ]
            ),
            1,
        )

    def test_no_checkout_fields_and_no_invalid_content(self):
        for extra in [
            {"confirmation_id": "no"},
            {"picks": []},
            {"text": ""},
            {"text": "x" * 2001},
            {"text": "a\x00b"},
        ]:
            invalid = dict(self.chat["messages"][0], **extra)
            self.post("append", dict(self.chat, messages=[invalid]), 422)
        self.assertEqual(self.post("list", {})["threads"], [])

    def test_earlier_messages_and_older_threads_have_stable_cursors(self):
        for i in range(31):
            self.post("append", new_chat(str(i)))
        recent = self.post("list", {})
        self.assertEqual(len(recent["threads"]), 30)
        older = self.post("list", {"before": recent["before"]})
        self.assertEqual([t["title"] for t in older["threads"]], ["0"])
        self.assertIsNone(older["before"])
        for i in range(31):
            self.post("append", dict(self.chat, messages=new_chat(str(i))["messages"]))
        page = self.post("read", self.key)
        first = self.post("read", {**self.key, "before": page["before"]})
        prompts = [
            r["text"]
            for r in first["messages"] + page["messages"]
            if r["author"] == "user"
        ]
        self.assertEqual(prompts, [str(i) for i in range(31)])
        self.assertIsNone(first["before"])
