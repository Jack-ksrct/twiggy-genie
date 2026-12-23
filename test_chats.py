"""Signed-in chat history on the isolated PostgreSQL test database."""

import unittest
from uuid import uuid4

from test_api import client, login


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
            "password": str(uuid4()),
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

    def test_only_registered_owner_can_see_or_change_a_thread(self):
        self.post("append", self.chat)
        other = token(
            client.post(
                "/api/signup",
                json={
                    "email": f"{uuid4()}@example.test",
                    "password": str(uuid4()),
                    "profile": self.profile,
                },
            )
        )
        self.assertEqual(self.post("list", {}, auth=other)["threads"], [])
        guest = login()
        external = token(client.post("/api/eval/token", json=self.profile))
        for action, body in [
            ("append", self.chat),
            ("delete", self.key),
            ("read", self.key),
        ]:
            self.post(action, body, 404, other)
            self.post(action, body, 403, guest)
            self.post(action, body, 401, external)
        self.post("list", {}, 403, guest)
        self.post("list", {"owner": "different"}, 422)
        self.assertEqual(len(self.post("read", self.key)["messages"]), 2)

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
