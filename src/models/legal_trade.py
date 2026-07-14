"""Normalized legal trade contract models (purchase & sales of goods)."""
import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy import JSON
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.config import settings
from src.models.database import Base


def _legal_args():
    return {} if settings.dev_mode else {"schema": "legal"}


class LegalTradeContract(Base):
    __tablename__ = "legal_trade_contracts"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False, index=True)
    extraction_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("extractions.id"))
    contract_number: Mapped[str | None] = mapped_column(String(100), index=True)
    contract_date: Mapped[date | None] = mapped_column(Date)
    operation_type: Mapped[str | None] = mapped_column(String(20))
    contract_subtype: Mapped[str | None] = mapped_column(String(30))
    tender_number: Mapped[str | None] = mapped_column(String(50))
    commodity_group: Mapped[str | None] = mapped_column(String(100))
    total_amount: Mapped[float | None] = mapped_column(Float)
    currency: Mapped[str] = mapped_column(String(10), default="KZT")
    incoterms: Mapped[str | None] = mapped_column(String(20))
    payment_method: Mapped[str | None] = mapped_column(String(50))
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_until: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="active")
    language: Mapped[str | None] = mapped_column(String(5))
    fields_json: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    parties: Mapped[list["LegalContractParty"]] = relationship(back_populates="contract", cascade="all, delete-orphan")
    lines: Mapped[list["LegalContractLine"]] = relationship(back_populates="contract", cascade="all, delete-orphan")
    deadlines: Mapped[list["LegalContractDeadline"]] = relationship(back_populates="contract", cascade="all, delete-orphan")
    conditions: Mapped[list["LegalContractCondition"]] = relationship(back_populates="contract", cascade="all, delete-orphan")
    payment_terms: Mapped[list["LegalPaymentTerm"]] = relationship(back_populates="contract", cascade="all, delete-orphan")


class LegalContractParty(Base):
    __tablename__ = "legal_contract_parties"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("legal_trade_contracts.id"), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[str | None] = mapped_column(String(255))
    bin: Mapped[str | None] = mapped_column(String(12))
    iin: Mapped[str | None] = mapped_column(String(12))
    rnn: Mapped[str | None] = mapped_column(String(20))
    address: Mapped[str | None] = mapped_column(Text)
    country: Mapped[str | None] = mapped_column(String(100))
    bank_account: Mapped[str | None] = mapped_column(String(34))
    bank_name: Mapped[str | None] = mapped_column(String(255))
    contact_email: Mapped[str | None] = mapped_column(String(255))
    vendor_number: Mapped[str | None] = mapped_column(String(50))
    counterparty_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("counterparties.id")
    )
    requisites_json: Mapped[dict] = mapped_column(JSON, default=dict)

    contract: Mapped["LegalTradeContract"] = relationship(back_populates="parties")


class LegalContractLine(Base):
    __tablename__ = "legal_contract_lines"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("legal_trade_contracts.id"), nullable=False)
    line_no: Mapped[int] = mapped_column(Integer, default=1)
    commodity: Mapped[str | None] = mapped_column(String(100))
    grade_class: Mapped[str | None] = mapped_column(String(50))
    quantity: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(20))
    unit_price: Mapped[float | None] = mapped_column(Float)
    line_amount: Mapped[float | None] = mapped_column(Float)
    currency: Mapped[str | None] = mapped_column(String(10))
    origin_country: Mapped[str | None] = mapped_column(String(100))
    delivery_point: Mapped[str | None] = mapped_column(String(255))
    specifications_json: Mapped[dict] = mapped_column(JSON, default=dict)

    contract: Mapped["LegalTradeContract"] = relationship(back_populates="lines")


class LegalContractDeadline(Base):
    __tablename__ = "legal_contract_deadlines"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("legal_trade_contracts.id"), nullable=False)
    deadline_type: Mapped[str] = mapped_column(String(30), nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date)
    due_date_end: Mapped[date | None] = mapped_column(Date)
    description: Mapped[str | None] = mapped_column(Text)

    contract: Mapped["LegalTradeContract"] = relationship(back_populates="deadlines")


class LegalContractCondition(Base):
    __tablename__ = "legal_contract_conditions"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("legal_trade_contracts.id"), nullable=False)
    condition_type: Mapped[str] = mapped_column(String(30), nullable=False)
    text: Mapped[str | None] = mapped_column(Text)
    value: Mapped[str | None] = mapped_column(String(255))

    contract: Mapped["LegalTradeContract"] = relationship(back_populates="conditions")


class LegalPaymentTerm(Base):
    __tablename__ = "legal_payment_terms"
    __table_args__ = _legal_args()

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("legal_trade_contracts.id"), nullable=False)
    tranche_no: Mapped[int] = mapped_column(Integer, default=1)
    amount_pct: Mapped[float | None] = mapped_column(Float)
    amount_value: Mapped[float | None] = mapped_column(Float)
    currency: Mapped[str | None] = mapped_column(String(10))
    days_after_event: Mapped[int | None] = mapped_column(Integer)
    trigger_event: Mapped[str | None] = mapped_column(String(100))

    contract: Mapped["LegalTradeContract"] = relationship(back_populates="payment_terms")
