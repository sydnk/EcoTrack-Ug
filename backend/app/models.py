import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, String, Text, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


def new_id() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('resident', 'collector', 'organization', 'admin')",
            name="ck_users_role",
        ),
        CheckConstraint(
            "approval_status IN ('pending', 'approved', 'rejected')",
            name="ck_users_approval_status",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    approval_status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    division: Mapped[str | None] = mapped_column(String(32))
    zone: Mapped[str | None] = mapped_column(String(120))
    cooperative_name: Mapped[str | None] = mapped_column(String(160))
    vehicle_type: Mapped[str | None] = mapped_column(String(80))
    organization_name: Mapped[str | None] = mapped_column(String(160))
    job_title: Mapped[str | None] = mapped_column(String(120))
    access_reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    resident_requests: Mapped[list["PickupRequest"]] = relationship(
        back_populates="resident",
        foreign_keys="PickupRequest.resident_id",
    )
    assigned_requests: Mapped[list["PickupRequest"]] = relationship(
        back_populates="collector",
        foreign_keys="PickupRequest.collector_id",
    )


class PickupRequest(Base):
    __tablename__ = "pickup_requests"
    __table_args__ = (
        CheckConstraint(
            "waste_category IN ('organic', 'plastic', 'paper', 'glass', 'metal', 'ewaste', 'mixed', 'textile')",
            name="ck_pickup_requests_category",
        ),
        CheckConstraint(
            "classification_source IN ('manual', 'demo', 'cnn')",
            name="ck_pickup_requests_classification_source",
        ),
        CheckConstraint(
            "status IN ('pending', 'assigned', 'collected', 'issue', 'cancelled')",
            name="ck_pickup_requests_status",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="ck_pickup_requests_confidence",
        ),
        Index("ix_pickup_requests_status_created", "status", "created_at"),
        Index("ix_pickup_requests_resident_created", "resident_id", "created_at"),
        Index("ix_pickup_requests_collector_status", "collector_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    resident_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    collector_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    waste_category: Mapped[str] = mapped_column(String(20), nullable=False)
    classification_source: Mapped[str] = mapped_column(
        String(20), nullable=False, default="manual", server_default="manual"
    )
    predicted_label: Mapped[str | None] = mapped_column(String(80))
    confidence: Mapped[float | None] = mapped_column(Float)
    model_version: Mapped[str | None] = mapped_column(String(80))
    photo_storage_key: Mapped[str | None] = mapped_column(String(512))
    address: Mapped[str] = mapped_column(String(255), nullable=False)
    division: Mapped[str] = mapped_column(String(32), nullable=False)
    zone: Mapped[str | None] = mapped_column(String(120))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    resident_note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        nullable=False,
        server_default=func.current_timestamp(),
        onupdate=func.current_timestamp(),
    )

    resident: Mapped[User] = relationship(
        back_populates="resident_requests",
        foreign_keys=[resident_id],
    )
    collector: Mapped[User | None] = relationship(
        back_populates="assigned_requests",
        foreign_keys=[collector_id],
    )
    status_events: Mapped[list["PickupStatusEvent"]] = relationship(
        back_populates="pickup_request",
        cascade="all, delete-orphan",
        order_by="PickupStatusEvent.created_at",
    )
    messages: Mapped[list["PickupMessage"]] = relationship(
        back_populates="pickup_request",
        cascade="all, delete-orphan",
        order_by="PickupMessage.created_at",
    )


class PickupStatusEvent(Base):
    __tablename__ = "pickup_status_events"
    __table_args__ = (Index("ix_pickup_status_events_request_created", "request_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    request_id: Mapped[str] = mapped_column(
        ForeignKey("pickup_requests.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    from_status: Mapped[str | None] = mapped_column(String(20))
    to_status: Mapped[str] = mapped_column(String(20), nullable=False)
    message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp()
    )

    pickup_request: Mapped[PickupRequest] = relationship(back_populates="status_events")


class PickupMessage(Base):
    __tablename__ = "pickup_messages"
    __table_args__ = (Index("ix_pickup_messages_request_created", "request_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    request_id: Mapped[str] = mapped_column(
        ForeignKey("pickup_requests.id", ondelete="CASCADE"), nullable=False
    )
    sender_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp()
    )

    pickup_request: Mapped[PickupRequest] = relationship(back_populates="messages")
    sender: Mapped[User] = relationship()


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notifications_recipient_read_created", "recipient_id", "is_read", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    recipient_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    request_id: Mapped[str | None] = mapped_column(
        ForeignKey("pickup_requests.id", ondelete="CASCADE")
    )
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.current_timestamp()
    )

    recipient: Mapped[User] = relationship(foreign_keys=[recipient_id])
    actor: Mapped[User | None] = relationship(foreign_keys=[actor_id])
    pickup_request: Mapped[PickupRequest | None] = relationship()
