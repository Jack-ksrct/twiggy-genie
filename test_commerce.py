"""Commerce and consent invariants, exercised against the local test database."""

import os
import unittest
from datetime import datetime
from unittest.mock import patch

from fastapi.testclient import TestClient

from test_api import IST, api, client, login


class CommerceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if os.environ.get("TWIGGY_DB") != "twiggy_test" or (
            os.getenv("DATABASE_URL")
            and os.getenv("DATABASE_URL") != os.getenv("TWIGGY_TEST_URL")
        ):
            raise RuntimeError("These tests require an isolated twiggy_test database")
        with api.store.database().connection() as db:
            if db.execute("select current_database()").fetchone()[0] != "twiggy_test":
                raise RuntimeError("Wrong database for commerce tests")

    def setUp(self):
        self.enterContext(
            patch.object(
                api, "now", return_value=datetime(2026, 12, 21, 19, tzinfo=IST)
            )
        )
        self.headers = login()
        self.line = {"restaurant_id": "R001", "dish_id": "D0001", "quantity": 1}

    def post(self, path, body=None, expected=200):
        response = client.post("/api/" + path, headers=self.headers, json=body)
        self.assertEqual(response.status_code, expected, path)
        return response.json()

    def account(self):
        response = client.get("/api/me", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def preview(self):
        bill = self.post("cart", self.line)
        quote = self.post("preview")
        self.assertEqual(quote["receipt"], bill)
        return {"confirmation_id": quote["confirmation_id"]}

    def test_tradeoff_keeps_diet_and_checks_full_price_against_eta(self):
        profile = api.store.clean(
            api.Profile(city="Bengaluru", diet="veg", allergens=["peanut"], max_eta=30)
        )
        result = api.availability_bounds(
            profile, {"cap": 29999, "spice": 1}, 1, api.now()
        )
        self.assertEqual(result["fastest_in_budget"], 48)
        self.assertEqual(result["cheapest_on_time_paise"], 30560)
        self.assertEqual(profile.max_eta, 30)
        self.assertEqual(profile.allergens, ["peanut"])

    def test_serving_floor_includes_one_delivery_fee_and_respects_closing(self):
        profile = api.store.clean(api.Profile(city="Pune", diet="veg", budget=400))
        bounds = api.availability_bounds(profile, {}, 10, api.now())
        self.assertEqual(bounds["minimum_total_paise"], 98600)
        self.assertIsNone(bounds["fastest_in_budget"])
        closed = api.availability_bounds(profile, {}, 10, api.now().replace(hour=4))
        self.assertIsNone(closed["minimum_total_paise"])
        self.assertIsNone(closed["fastest_in_budget"])
        self.assertIsNone(closed["cheapest_on_time_paise"])

    def test_rejected_replacement_preserves_cart_and_quote(self):
        quote = self.preview()
        before = self.account()["cart"]
        cases = (
            ([dict(self.line, restaurant_id="R002")], 422),
            ([self.line, self.line], 422),
            ([self.line, dict(self.line, restaurant_id="R002", dish_id="D0026")], 409),
            ([dict(self.line, dish_id="D0002")], 409),  # Chicken on a veg profile
        )
        for lines, status in cases:
            with self.subTest(lines=lines):
                result = client.put("/api/cart", headers=self.headers, json=lines)
                self.assertEqual(result.status_code, status)
                self.assertEqual(self.account()["cart"], before)
        self.post("approve", quote)
        self.assertEqual(self.post("orders", quote)["receipt"], before)

    def test_quantity_requires_a_positive_integer_within_the_line_limit(self):
        for value in (True, "2", 1.5, 0, -1, 100):
            with self.subTest(value=value):
                self.post("cart", dict(self.line, quantity=value), 422)
        before = self.post("cart", dict(self.line, quantity=99))
        self.post("cart", self.line, 422)
        self.assertEqual(self.account()["cart"], before)

    def test_menu_and_cart_apply_the_same_diet_and_ingredient_checks(self):
        cases = (
            ({"diet": "jain"}, {"jain_friendly": True, "name": "Aloo Dosa"}),
            ({"diet": "veg"}, {"allergens": ["egg"]}),
            ({"diet": "eggetarian"}, {"veg_type": "nonveg"}),
            ({"allergens": ["kaju"]}, {"allergens": ["tree_nut"]}),
            ({"allergens": ["tree_nut"]}, {"name": "Cashew Dosa"}),
            ({"allergens": ["peanut"]}, {"allergens": None}),
            ({"allergens": ["soy"]}, {"allergens": ["unclassified"]}),
        )
        for profile, evidence in cases:
            with (
                self.subTest(profile=profile, evidence=evidence),
                patch.dict(api.dishes["D0001"], evidence),
            ):
                self.headers = login(**profile)
                menu = client.get("/api/restaurants/R001/menu", headers=self.headers)
                self.assertEqual(menu.status_code, 200)
                self.assertNotIn("D0001", {d["id"] for d in menu.json()})
                self.post("cart", self.line, 409)
                self.assertEqual(self.account()["cart"]["items"], [])

    def test_full_bill_at_budget_boundary(self):
        # ₹200 food + ₹20 delivery + ₹10 tax is exactly ₹230.
        with patch.dict(api.dishes["D0001"], price=200):
            self.headers = login(budget=230, exclusive=True)
            self.post("cart", self.line, 409)
            self.headers = login(budget=230)
            before = self.post("cart", self.line)
            self.assertEqual(before["total_paise"], 23000)
            self.post("cart", self.line, 409)
            self.assertEqual(self.account()["cart"], before)

    def test_request_limits_cannot_loosen_profile_limits(self):
        self.headers = login(
            diet="jain", budget=400, max_eta=10, allergens=["tree_nut"]
        )
        limits = {"diet": "nonveg", "cap": 100000, "eta": 30, "avoid": ["groundnut"]}
        response = client.put("/api/limits", headers=self.headers, json=limits)
        self.assertEqual(response.status_code, 200)
        self.post("cart", self.line, 409)  # Lacks Jain eligibility
        self.post("cart", dict(self.line, dish_id="D0003"), 409)  # Contains tree nuts
        with patch.dict(api.dishes["D0001"], jain_friendly=True):
            for change in (
                {"prep_minutes": 11},
                {"price": 400},
                {"allergens": ["peanut"]},
            ):
                with (
                    self.subTest(change=change),
                    patch.dict(api.dishes["D0001"], change),
                ):
                    self.post("cart", self.line, 409)
            self.post("cart", self.line)

    def test_checkout_rechecks_the_approved_meal(self):
        self.headers = login(allergens=["peanut"])
        quote = self.preview()
        self.post("approve", quote)
        changes = (
            (api.dishes["D0001"], {"price": 344}),
            (api.dishes["D0001"], {"prep_minutes": 15}),
            (api.dishes["D0001"], {"allergens": ["peanut"]}),
            (api.restaurants["R001"], {"is_open": False}),
            (api.restaurants["R001"], {"open_hours": "10:00-19:00"}),
        )
        for target, change in changes:
            with self.subTest(change=change), patch.dict(target, change):
                self.post("orders", quote, 409)
        self.assertEqual(self.account()["orders"], [])

    def test_decline_and_replacement_both_revoke_prior_consent(self):
        first = self.preview()
        self.post("approve", first)
        second = {"confirmation_id": self.post("preview")["confirmation_id"]}
        self.assertNotEqual(first, second)
        self.post("orders", first, 409)
        self.post("approve", second)
        self.post("decline")
        self.post("orders", second, 409)
        self.assertEqual(self.account()["orders"], [])

    def test_high_value_requires_two_ordered_approvals(self):
        self.line["quantity"] = 6
        quote = self.preview()
        extra = dict(quote, extra=True)
        self.post("approve", extra, 409)
        self.post("orders", extra, 409)
        for _ in range(2):
            self.assertTrue(self.post("approve", quote)["second_confirmation"])
        self.assertTrue(self.post("orders", extra)["second_confirmation"])
        self.assertEqual(self.account()["orders"], [])
        self.post("approve", extra)
        self.assertEqual(self.post("orders", quote)["status"], "PLACED")

    def test_failed_event_write_rolls_back_checkout_and_can_be_retried(self):
        quote = self.preview()
        self.post("approve", quote)
        before = self.account()
        # The order insert and approval update occur before the initial event.
        with patch.object(
            api.store, "event", side_effect=RuntimeError("test rollback")
        ):
            failed = TestClient(api.app, raise_server_exceptions=False).post(
                "/api/orders", headers=self.headers, json=quote
            )
        self.assertEqual(failed.status_code, 500)
        self.assertEqual(self.account(), before)
        with api.store.database().connection() as db:
            approval = db.execute(
                "select consumed from approvals where quote_id=%s",
                (quote["confirmation_id"],),
            ).fetchone()
        self.assertEqual(approval, (False,))
        order = self.post("orders", quote)
        self.assertEqual(order["receipt"], before["cart"])
        self.assertEqual(len(self.account()["orders"]), 1)
