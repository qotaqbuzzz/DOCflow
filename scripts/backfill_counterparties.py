#!/usr/bin/env python3
"""Backfill counterparty master from existing legal contract parties and flat records."""
from src.agents.counterparty_loader import upsert_counterparty
from src.agents.counterparty_mapper import from_accounting, from_bank_payment, from_legal_party
from src.models.database import SessionLocal, init_db
from src.models.legal_trade import LegalContractParty, LegalTradeContract
from src.models.orm import AccountingInvoice, BankPayment


def backfill(db) -> dict:
    stats = {"legal_parties": 0, "accounting": 0, "bank": 0, "linked": 0}
    for party in db.query(LegalContractParty).all():
        payload = party.requisites_json or {
            "role": party.role,
            "legal_name": party.name,
            "bin": party.bin,
            "address": party.address,
            "country": party.country,
            "bank_account": party.bank_account,
            "bank_name": party.bank_name,
            "contact_email": party.contact_email,
            "vendor_number": party.vendor_number,
        }
        if not (payload.get("legal_name") or payload.get("name") or payload.get("bin")):
            continue
        contract = db.query(LegalTradeContract).filter(LegalTradeContract.id == party.contract_id).first()
        cp_id = upsert_counterparty(
            db,
            contract.tenant_id if contract else party.contract.tenant_id,
            from_legal_party(payload),
            source_meta={
                "extraction_id": contract.extraction_id if contract else None,
                "source_category": "legal",
                "source_role": party.role,
            },
        )
        if not party.counterparty_id:
            party.counterparty_id = cp_id
            stats["linked"] += 1
        stats["legal_parties"] += 1

    for inv in db.query(AccountingInvoice).all():
        for role in ("seller", "buyer"):
            profile = from_accounting(inv.fields_json or {}, role)
            if (profile.get("identity") or {}).get("legal_name") or (profile.get("tax_registration") or {}).get("bin"):
                upsert_counterparty(
                    db, inv.tenant_id, profile,
                    source_meta={"extraction_id": inv.extraction_id, "source_category": "accounting", "source_role": role},
                )
                stats["accounting"] += 1

    for pay in db.query(BankPayment).all():
        profile = from_bank_payment(pay.fields_json or {})
        if (profile.get("identity") or {}).get("legal_name") or (profile.get("tax_registration") or {}).get("bin"):
            upsert_counterparty(
                db, pay.tenant_id, profile,
                source_meta={"extraction_id": pay.extraction_id, "source_category": "bank", "source_role": "counterparty"},
            )
            stats["bank"] += 1

    db.commit()
    return stats


def main():
    init_db()
    db = SessionLocal()
    try:
        stats = backfill(db)
        print("Backfill complete:", stats)
    finally:
        db.close()


if __name__ == "__main__":
    main()
