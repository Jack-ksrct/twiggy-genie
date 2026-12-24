"""Combined restaurant checkout, with a fixed kitchen clock and isolated accounts."""

import unittest
from datetime import datetime
from unittest.mock import patch

from .test_api import IST, api, client, login


class GroupedTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(
            patch.object(
                api, "now", return_value=datetime(2026, 12, 21, 19, tzinfo=IST)
            )
        )
        self.auth = login(city="Chennai", diet="nonveg", budget=5000)
        self.first = {"restaurant_id": "R120", "dish_id": "D2991", "quantity": 1}
        self.second = {"restaurant_id": "R090", "dish_id": "D2229", "quantity": 1}

    def request(self, path, body=None, status=200, method="POST"):
        res = client.request(method, "/api/" + path, headers=self.auth, json=body)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def add(self, line, status=200):
        return self.request("cart?grouped=true", line, status)

    def me(self):
        return self.request("me", method="GET")

    def test_pre_upgrade_partial_mcp_quote_requires_fresh_consent(self):
        token = api.provision(api.Profile(city="Chennai", diet="nonveg", budget=5000))[
            "token"
        ]
        with api.store.transaction(token, "mcp") as session:
            api.add_to_cart(api.Line(**self.first), session)
            api.add_to_cart(api.Line(**self.second), session, grouped=True)
            old = api.preview_order(session, grouped=False)
            old["web"] = False
            self.assertEqual(len(old["receipt"]["items"]), 1)

        with api.store.transaction(token, "mcp") as session:
            with self.assertRaises(api.HTTPException) as error:
                api.checkout(session, old["confirmation_id"], False)
            self.assertEqual(error.exception.detail, "BILL_CHANGED")
            self.assertEqual(len(api.basket_items(session)), 2)
            self.assertTrue(api.mcp_grouped(session, False))

    def test_one_bill_and_atomic_checkout(self):
        self.add(self.first)
        bill = self.add(self.second)
        self.assertEqual(bill, self.me()["basket"])
        self.assertEqual(bill["delivery_paise"], 4000)
        self.assertEqual(bill["total_paise"], 51880)
        self.assertEqual(sum(d["total_paise"] for d in bill["deliveries"]), 51880)
        self.assertEqual(
            bill["estimated_minutes"],
            max(d["estimated_minutes"] for d in bill["deliveries"]),
        )
        quote = self.request("preview?grouped=true")
        self.assertEqual(quote["receipt"], bill)
        key = {"confirmation_id": quote["confirmation_id"]}
        self.request("orders", key, 409)
        self.request("approve", key)
        order = self.request("orders", key)
        self.assertEqual(order["receipt"], bill)
        order_id = order["order_id"]
        self.assertEqual(self.request("orders", key)["order_id"], order_id)
        state = self.me()
        self.assertEqual((state["cart"]["items"], state["drafts"]), ([], []))
        self.assertEqual(len(state["orders"]), 1)
        self.assertEqual(
            self.request("orders/" + order_id + "/cancel")["status"], "CANCELLED"
        )

    def test_edit_reprices_only_the_selected_line_and_invalidates_review(self):
        self.add(self.first)
        combined = self.add(self.second)
        quote = self.request("preview?grouped=true")
        change = dict(
            self.second, quantity=2, grouped=True, version=combined["version"]
        )
        updated = self.request("cart", change, method="PATCH")
        self.assertEqual([d["quantity"] for d in updated["items"]], [1, 2])
        self.assertEqual(updated["total_paise"], 80440)
        self.request("cart", change, 409, "PATCH")
        self.request("approve", {"confirmation_id": quote["confirmation_id"]}, 409)
        remaining = self.request(
            "cart",
            dict(self.first, quantity=0, grouped=True, version=updated["version"]),
            method="PATCH",
        )
        self.assertEqual(remaining["total_paise"], 59120)
        self.assertEqual(self.me()["cart"], remaining)

    def test_aggregate_hard_cap_and_exact_search_budget_confirmation(self):
        auth = self.auth
        self.auth = login(city="Chennai", diet="nonveg", budget=500)
        self.add(self.first)
        self.add(self.second, 409)
        self.assertEqual(len(self.me()["cart"]["items"]), 1)
        self.auth = auth
        self.request("limits", {"cap": 31000}, method="PUT")
        initial = self.add(self.first)
        self.add(self.second, 409)
        edit = {
            "version": initial["version"],
            "grouped": True,
            "items": [self.first, self.second],
        }
        self.request("cart", dict(edit, approved_total_paise=51879), 409, "PUT")
        bill = self.request(
            "cart", dict(edit, approved_total_paise=51880), method="PUT"
        )
        self.assertEqual(bill["conflicts"], [])
        self.assertEqual(self.request("preview?grouped=true")["receipt"], bill)

    def test_one_unavailable_kitchen_stops_entire_order(self):
        self.add(self.first)
        self.add(self.second)
        key = {
            "confirmation_id": self.request("preview?grouped=true")["confirmation_id"]
        }
        self.request("approve", key)
        with patch.dict(api.restaurants["R090"], is_open=False):
            self.request("orders", key, 409)
        self.assertEqual(len(self.me()["basket"]["items"]), 2)
        self.assertFalse(self.me()["orders"])

    def test_high_value_uses_combined_total(self):
        self.add(dict(self.first, quantity=6))
        self.add(dict(self.second, quantity=4))
        q = self.request("preview?grouped=true")
        self.assertTrue(
            all(d["total_paise"] < 200000 for d in q["receipt"]["deliveries"])
        )
        key = {"confirmation_id": q["confirmation_id"]}
        self.assertTrue(self.request("approve", key)["second_confirmation"])
        self.assertTrue(self.request("orders", key)["second_confirmation"])
        self.request("approve", dict(key, extra=True))
        self.assertTrue(self.request("orders", dict(key, extra=True))["order_id"])
