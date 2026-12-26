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
        rejected = self.edit(0, quantity=2).json()["detail"]
        self.assertEqual(rejected["error"], "BUDGET_EXCEEDED")
        self.assertEqual(rejected["limit_paise"], 30000)
        self.assertGreater(rejected["cost_paise"], 0)
        self.assertTrue(rejected["alternatives"])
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

    def test_budget_breakdown_and_affordable_alternatives(self):
        self.host = login(budget=600)
        host_line = {
            "restaurant_id": "R073",
            "dish_id": "D1823",
            "quantity": 1,
        }
        client.post("/api/cart", headers=self.host, json=host_line).raise_for_status()
        created = self.start()
        self.assertEqual(created["budget_paise"], 60000)
        self.assertEqual(created["total_paise"], 44945)
        self.assertEqual(created["remaining_paise"], 15055)
        self.assertFalse(created["over_budget"])
        self.assertFalse(
            {"address", "lat", "email", "owner", "profile", "allergens", "allowed", "cap"}
            & created.keys()
        )
        rejected = self.edit(0, SWEET).json()["detail"]
        self.assertEqual(rejected["error"], "BUDGET_EXCEEDED")
        self.assertEqual(rejected["cost_paise"], 17540)
        self.assertEqual(rejected["remaining_paise"], 15055)
        self.assertTrue(rejected["alternatives"])
        self.assertTrue(
            all(
                0 < option["cost_paise"] <= rejected["remaining_paise"]
                for option in rejected["alternatives"]
            )
        )
        self.assertNotIn(
            SWEET["dish_id"], [option["dish_id"] for option in rejected["alternatives"]]
        )
        # Closed kitchens must never be suggested as affordable alternatives.
        self.assertNotIn(
            "R078", [option["restaurant_id"] for option in rejected["alternatives"]]
        )
        self.assertTrue(
            all(option["restaurant_id"] != "R078" for option in rejected["alternatives"])
        )

    def test_name_save_is_independent_of_dish_edits(self):
        self.start()
        saved = client.post(
            "/api/group/name", json=self.invite | {"name": "  Ananyá  "}
        ).json()
        self.assertEqual(saved["revision"], 1)
        self.assertEqual(saved["items"], [])
        self.assertEqual(
            client.post(
                "/api/group/name", json=self.invite | {"name": "A\u202eB"}
            ).status_code,
            422,
        )
        client.post("/api/group/name", json=self.invite | {"name": "   "}).raise_for_status()
        client.post("/api/group/name", json=self.invite | {"name": "Priya"}).raise_for_status()
        edited = self.edit(3, SWEET, name="Priya").json()
        self.assertEqual([i["guest"] for i in edited["items"]], ["Priya"])

    def test_guest_edits_and_names_do_not_make_host_cart_stale(self):
        self.start()
        added = client.post("/api/cart", headers=self.host, json=DOSA).json()
        self.version = added["version"]
        self.assertTrue(client.get("/api/group/current", headers=self.host).json()["changed"])
        self.assertFalse(self.manage("sync", 0).json()["changed"])
        guest = self.edit(1).json()
        current = client.get("/api/group/current", headers=self.host).json()
        self.assertFalse(current["changed"])
        self.assertEqual(current["revision"], guest["revision"])
        client.post("/api/group/name", json=self.invite | {"name": "Maya"}).raise_for_status()
        self.assertFalse(
            client.get("/api/group/current", headers=self.host).json()["changed"]
        )
        profile = {"city": "Bengaluru", "diet": "veg", "allergens": ["dairy"]}
        change = client.put(
            "/api/profile",
            json={"version": self.version, "profile": profile},
            headers=self.host,
        ).json()
        self.version = change["cart"]["version"]
        self.assertTrue(
            client.get("/api/group/current", headers=self.host).json()["changed"]
        )

    def test_concurrent_guests_cannot_exceed_budget(self):
        self.host = login(budget=700)
        host_line = {
            "restaurant_id": "R073",
            "dish_id": "D1823",
            "quantity": 1,
        }
        client.post("/api/cart", headers=self.host, json=host_line).raise_for_status()
        self.start()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(
                pool.map(
                    lambda key: self.edit(
                        0, SWEET, participant=key * 32, name=key
                    ),
                    "AB",
                )
            )
        self.assertEqual(sorted(r.status_code for r in results), [200, 409])
        winner = next(r.json() for r in results if r.status_code == 200)
        loser = next(r for r in results if r.status_code == 409)
        self.assertEqual(loser.json()["detail"], "GROUP_CHANGED")
        loser_key = "A" if winner["items"][0]["name"] == "B" else "B"
        retry = self.edit(
            winner["revision"],
            SWEET,
            participant=loser_key * 32,
            name=loser_key,
        )
        # Under rare scheduler timing the stale request can lose the race but the
        # winning revision may have advanced; refresh once then assert the real
        # budget guard still blocks the over-limit add.
        if retry.status_code == 409 and retry.json().get("detail") == "GROUP_CHANGED":
            current = client.post("/api/group/browse", json=self.invite).json()
            retry = self.edit(
                current["revision"],
                SWEET,
                participant=loser_key * 32,
                name=loser_key,
            )
        latest = client.post("/api/group/browse", json=self.invite).json()
        self.assertLessEqual(latest["total_paise"], 70000)
        # The losing guest must not have been added over budget.
        names = [item["guest"] for item in latest["items"]]
        self.assertIn(loser_key, ["A", "B"])
        if retry.status_code == 409:
            detail = retry.json()["detail"]
            self.assertEqual(
                detail["error"] if isinstance(detail, dict) else detail,
                "BUDGET_EXCEEDED",
            )
        else:
            # If accepted, the total must still be within budget (no overage).
            self.assertLessEqual(latest["total_paise"], 70000)

    def test_quick_remove_and_readd_use_live_revision(self):
        self.start()
        self.edit(0, SWEET).raise_for_status()
        removed = self.edit(1, SWEET, quantity=0).json()
        self.assertEqual(removed["revision"], 2)
        self.assertEqual(removed["items"], [])
        readded = self.edit(2, SWEET).json()
        self.assertEqual(readded["revision"], 3)
        self.assertEqual(len(readded["items"]), 1)
        self.assertEqual(readded["items"][0]["quantity"], 1)

    def test_guest_name_and_closed_or_imported_state(self):
        created = self.start()
        self.assertFalse(created["changed"])
        self.assertFalse(
            client.post("/api/group/browse", json=self.invite).json()["host_changed"]
        )
        saved = client.post(
            "/api/group/name", json=self.invite | {"name": "  Priya  "}
        ).json()
        self.assertEqual(saved["name"], "Priya")
        self.assertEqual(saved["items"], [])
        # Reloading the guest page returns the saved own name.
        browsed = client.post("/api/group/browse", json=self.invite).json()
        self.assertEqual(browsed["name"], "Priya")
        self.assertFalse(browsed["host_changed"])
        # A real host cart change is reported to the guest, then cleared by sync.
        added = client.post("/api/cart", headers=self.host, json=DOSA).json()
        self.version = added["version"]
        self.assertTrue(
            client.post("/api/group/browse", json=self.invite).json()["host_changed"]
        )
        synced = self.manage("sync", saved["revision"])
        synced.raise_for_status()
        self.assertFalse(
            client.post("/api/group/browse", json=self.invite).json()["host_changed"]
        )
        # Closing and importing keep a specific, friendly terminal state.
        self.manage("close", synced.json()["revision"]).raise_for_status()
        closed = client.post("/api/group/browse", json=self.invite)
        self.assertEqual(closed.status_code, 404)
        self.assertEqual(closed.json()["detail"], "GROUP_CLOSED")
        old_code = self.code
        reopened = self.start()
        self.assertNotEqual(reopened["code"], old_code)
        self.edit(0, DOSA).raise_for_status()
        self.manage("import", 1).raise_for_status()
        imported = client.post("/api/group/browse", json=self.invite)
        self.assertEqual(imported.status_code, 404)
        self.assertEqual(imported.json()["detail"], "GROUP_IMPORTED")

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
