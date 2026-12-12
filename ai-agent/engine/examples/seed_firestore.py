"""Fill a Firestore database (the local emulator by default) with FAKE store data for testing.

    python examples/seed_firestore.py                  # emulator at localhost:8080
    python examples/seed_firestore.py --host localhost:8080 --project demo-agent-engine

Creates: products (300), stores (3) with an orders subcollection each, users (20, with a phone field you can mask).
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import random


def seed(client, n_products: int = 300) -> None:
    rnd = random.Random(42)
    categories = {"TV": ["Sony", "Samsung", "LG", "TCL"], "Laptop": ["Dell", "HP", "Lenovo", "Apple"], "Phone": ["Apple", "Samsung", "Xiaomi"], "Headphones": ["Sony", "Bose", "JBL"]}
    batch = client.batch()
    base = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
    for i in range(n_products):
        cat = rnd.choice(list(categories))
        brand = rnd.choice(categories[cat])
        ref = client.collection("products").document(f"p{i:04d}")
        batch.set(
            ref,
            {
                "name": f"{brand} {cat} {i}",
                "category": cat,
                "brand": brand,
                "price": round(rnd.uniform(50, 2500), 2),
                "stock": rnd.randint(0, 40),
                "active": rnd.random() > 0.1,
                "added_at": base + dt.timedelta(days=rnd.randint(0, 330)),
            },
        )
        if i % 400 == 399:
            batch.commit()
            batch = client.batch()
    batch.commit()

    for s in range(3):
        store = client.collection("stores").document(f"s{s}")
        store.set({"name": f"Store {s}", "city": ["Pune", "Mumbai", "Delhi"][s]})
        for o in range(25):
            store.collection("orders").document(f"o{s}{o:03d}").set(
                {
                    "product_id": f"p{rnd.randint(0, n_products - 1):04d}",
                    "qty": rnd.randint(1, 5),
                    "total": round(rnd.uniform(50, 5000), 2),
                    "created_at": base + dt.timedelta(days=rnd.randint(0, 340)),
                }
            )

    for u in range(20):
        client.collection("users").document(f"u{u:02d}").set({"name": f"User {u}", "email": f"user{u}@example.com", "phone": f"+91-90000{u:05d}"})


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="localhost:8080")
    ap.add_argument("--project", default="demo-agent-engine")
    args = ap.parse_args()
    os.environ["FIRESTORE_EMULATOR_HOST"] = args.host
    from google.auth.credentials import AnonymousCredentials
    from google.cloud import firestore

    seed(firestore.Client(project=args.project, credentials=AnonymousCredentials()))
    print("seeded")
