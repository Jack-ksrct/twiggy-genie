"""Invitation and checkout integration tests against isolated Postgres."""

import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from unittest.mock import patch

from tests.python.test_api import IST, api, client, login

DOSA = {"restaurant_id": "R001", "dish_id": "D0001", "quantity": 1}
SWEET = {"restaurant_id": "R007", "dish_id": "D0151", "quantity": 1}


class GroupTests(unittest.TestCase):
    def setUp(self):
        clock = patch.object(
            api, "now", return_value=datetime(2026, 12, 21, 19, tzinfo=IST)
        )
        self.clock = clock.start()
        self.addCleanup(clock.stop)
        self.host = login()

    def start(self):
        self.version = client.get("/api/me", headers=self.host).json()["cart"][
            "version"
        ]
        response = client.post(
            "/api/group/create", json={"version": self.version}, headers=self.host
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.code = response.json()["code"]
        self.assertEqual(len(self.code), 32)
        self.invite = {"code": self.code, "participant": "A" * 32}
        return response.json()

    def edit(self, revision, line=SWEET, **changes):
        args = self.invite | line | {"revision": revision, "name": "Sam"} | changes
        return client.post("/api/group/edit", json=args)

    def manage(self, action, revision, headers=None, **changes):
        args = {"code": self.code, "revision": revision, "version": self.version}
        return client.post(
            "/api/group/host/" + action,
            json=args | changes,
            headers=headers if headers is not None else self.host,
        )

    def test_import_once_reprices_and_invalidates_preview(self):
        client.post("/api/cart", headers=self.host, json=DOSA).raise_for_status()
        quote = client.post("/api/preview", headers=self.host).json()
        self.start()
        original = self.code
        self.assertEqual(self.start()["code"], original)
        self.assertEqual(self.manage("import", 0).json()["detail"], "GROUP_EMPTY")
        shared = self.edit(0, quantity=2).json()
        self.assertEqual(shared["total_paise"], 71095)
        self.assertEqual(shared["delivery_paise"], 4000)
        self.assertEqual(shared["items"][0]["guest"], "Host")
        self.assertTrue(shared["items"][1]["mine"])
        self.assertFalse(shared["items"][0]["mine"])
        self.assertNotIn("participant", str(shared))
        self.assertFalse(
            {"address", "lat", "email", "owner", "profile", "allowed", "cap"}
            & shared.keys()
        )
        self.assertEqual(self.manage("import", 0).json()["detail"], "GROUP_CHANGED")
        result = self.manage("import", 1)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["total_paise"], 71095)
        self.assertEqual([d["quantity"] for d in result.json()["items"]], [1, 2])
        self.assertEqual(self.manage("import", 1).status_code, 404)
        self.assertEqual(
            client.post("/api/group/browse", json=self.invite).status_code, 404
        )
        stale = client.post(
            "/api/approve",
            headers=self.host,
            json={"confirmation_id": quote["confirmation_id"]},
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(
            client.get("/api/me", headers=self.host).json()["basket"]["total_paise"],
            71095,
        )

    def test_guest_ownership_quantities_and_host_moderation(self):
        self.start()
        first = self.edit(0).json()
        self.assertEqual(
            self.edit(1, participant="B" * 32, quantity=0).status_code, 409
        )
        both = self.edit(1, participant="B" * 32, quantity=2).json()
        self.assertEqual([d["mine"] for d in both["items"]], [False, True])
        self.assertEqual(both["delivery_paise"], 2000)
        self.assertEqual(self.edit(2, quantity=98).json()["detail"], "QUANTITY_LIMIT")
        one = self.manage("remove", 2, line_id=first["items"][0]["id"]).json()
        self.assertEqual([d["quantity"] for d in one["items"]], [2])
        self.assertEqual(
            self.edit(3, participant="B" * 32, quantity=0).json()["items"], []
        )
        self.assertEqual(self.edit(4, quantity=100).status_code, 422)
        self.assertEqual(
            self.edit(4, name=" HOST ").json()["items"][0]["guest"], "Guest"
        )

    def test_invitation_is_not_host_authorization(self):
        self.start()
        stranger = login()
        for action in ("import", "sync", "remove", "close"):
            self.assertEqual(self.manage(action, 0, headers=stranger).status_code, 404)
            self.assertEqual(self.manage(action, 0, headers={}).status_code, 401)
        self.assertEqual(self.edit(0, restaurant_id="R001").status_code, 422)
        self.assertEqual(self.edit(0, price=0).status_code, 422)
        self.assertEqual(self.manage("close", 0).status_code, 200)
        self.assertEqual(self.edit(0).status_code, 404)
        self.assertIsNone(client.get("/api/group/current", headers=self.host).json())
        self.start()
        with api.store.database().connection() as db:
            db.execute(
                "update group_shares set expires_at=now()-interval '1 second' where code=%s",
                (self.code,),
            )
        self.assertEqual(self.edit(0).status_code, 404)
        self.assertEqual(self.manage("import", 0).status_code, 404)

    def test_host_change_requires_sync_and_shared_dish_merges(self):
        self.start()
        self.edit(0, DOSA).raise_for_status()
        added = client.post("/api/cart", headers=self.host, json=DOSA).json()
        self.assertEqual(self.manage("import", 1).json()["detail"], "STALE_CART")
        self.version = added["version"]
        self.assertEqual(self.manage("import", 1).json()["detail"], "HOST_CHANGED")
        self.assertFalse(self.manage("sync", 1).json()["changed"])
        cart = self.manage("import", 2).json()
        self.assertEqual(len(cart["items"]), 1)
        self.assertEqual(cart["items"][0]["quantity"], 2)
        self.assertEqual(cart["delivery_paise"], 2000)

    def test_limits_hours_and_live_allergen_check(self):
        self.host = login(budget=300)
        self.start()
        self.assertEqual(self.edit(0, quantity=2).json()["detail"], "BUDGET_EXCEEDED")
        self.assertEqual(self.edit(0, DOSA).json()["detail"], "RESTRICTED")
        self.edit(0).raise_for_status()
        self.clock.return_value = datetime(2026, 12, 21, 2, tzinfo=IST)
        self.assertEqual(
            self.edit(1, participant="B" * 32).json()["detail"], "UNAVAILABLE"
        )
        self.assertEqual(self.manage("import", 1).status_code, 409)
        self.clock.return_value = datetime(2026, 12, 21, 19, tzinfo=IST)
        profile = {"city": "Bengaluru", "diet": "veg", "allergens": ["dairy"]}
        change = client.put(
            "/api/profile",
            json={"version": self.version, "profile": profile},
            headers=self.host,
        ).json()
        self.version = change["cart"]["version"]
        self.assertEqual(self.manage("import", 1).status_code, 409)
        self.assertFalse(self.manage("sync", 1).json()["items"][0]["available"])
        self.assertEqual(self.edit(2, quantity=0).json()["items"], [])
        self.assertEqual(self.edit(3).json()["detail"], "RESTRICTED")

    def test_menu_variants_and_guest_name_after_reopening(self):
        self.start()
        self.edit(0).raise_for_status()
        self.edit(1, participant="B" * 32).raise_for_status()
        self.edit(2, DOSA, name="  New   Sam ").raise_for_status()
        reopened = client.post(
            "/api/group/browse", json=self.invite | {"restaurant_id": "R007"}
        ).json()
        self.assertEqual(
            [i["guest"] for i in reopened["items"]], ["New Sam", "Sam", "New Sam"]
        )
        variants = {
            (d["rating"], d["prep_minutes"])
            for d in reopened["menu"]
            if d["name"] == "Rasmalai"
        }
        self.assertEqual(variants, {(3.1, 12), (3.2, 15)})

    def test_simultaneous_writes_and_imports_have_one_winner(self):
        self.start()
        with ThreadPoolExecutor(max_workers=2) as pool:
            edits = list(pool.map(lambda key: self.edit(0, participant=key * 32), "AB"))
            self.assertEqual(sorted(r.status_code for r in edits), [200, 409])
            imports = list(pool.map(lambda _: self.manage("import", 1), range(2)))
            self.assertEqual(sorted(r.status_code for r in imports), [200, 404])
        self.assertEqual(
            client.get("/api/cart", headers=self.host).json()["items"][0]["quantity"], 1
        )
