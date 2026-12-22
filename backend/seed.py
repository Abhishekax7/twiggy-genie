import json
from pathlib import Path
from app.database import Base, engine, SessionLocal
from app.models import Restaurant, Dish

DATA_DIR = Path(__file__).parent / "data"

def seed():
    print("Creating tables...")
    Base.metadata.create_all(bind=engine)

    restaurants = json.loads((DATA_DIR / "restaurants.json").read_text())
    dishes = json.loads((DATA_DIR / "dishes.json").read_text())

    db = SessionLocal()
    try:
        r_count = 0
        for r in restaurants:
            obj = Restaurant(
                id=r["id"],
                name=r["name"],
                city=r["city"],
                cuisine=r["cuisine"],
                description=r.get("description", ""),
                lat=float(r["lat"]),
                lng=float(r["lng"]),
                rating=float(r["rating"]),
                open_hours=r.get("open_hours", "10:00-23:00"),
                is_open=bool(r.get("is_open", True)),
                price_band=int(r.get("price_band", 2)),
            )
            db.merge(obj)
            r_count += 1
        db.commit()

        d_count = 0
        for d in dishes:
            obj = Dish(
                id=d["id"],
                restaurant_id=d["restaurant_id"],
                name=d["name"],
                veg_type=d["veg_type"],
                jain_friendly=bool(d.get("jain_friendly", False)),
                spice_level=int(d.get("spice_level", 1)),
                allergens=d.get("allergens", []),
                price=float(d["price"]),
                prep_minutes=int(d.get("prep_minutes", 15)),
                rating=float(d.get("rating", 4.0)),
            )
            db.merge(obj)
            d_count += 1
        db.commit()

        print(f"Seeded {r_count} restaurants and {d_count} dishes successfully!")
    finally:
        db.close()

if __name__ == "__main__":
    seed()
