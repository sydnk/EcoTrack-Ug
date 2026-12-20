import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


Role = Literal["resident", "collector", "organization", "admin"]
SignupRole = Literal["resident", "collector", "organization"]
WasteCategory = Literal["organic", "plastic", "paper", "glass", "metal", "ewaste", "mixed", "textile"]
ClassificationSource = Literal["manual", "cnn"]
PickupStatus = Literal["pending", "assigned", "collected", "issue", "cancelled"]


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=7, max_length=32)
    email: str | None = Field(default=None, max_length=254)
    password: str = Field(min_length=12, max_length=128)
    role: SignupRole
    division: str | None = Field(default=None, max_length=32)
    zone: str | None = Field(default=None, max_length=120)
    cooperative_name: str | None = Field(default=None, max_length=160)
    vehicle_type: str | None = Field(default=None, max_length=80)
    organization_name: str | None = Field(default=None, max_length=160)
    job_title: str | None = Field(default=None, max_length=120)
    access_reason: str | None = Field(default=None, max_length=4000)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 2:
            raise ValueError("Enter your full name.")
        return value

    @field_validator("phone")
    @classmethod
    def normalize_phone(cls, value: str) -> str:
        value = re.sub(r"[\s()-]", "", value)
        if not re.fullmatch(r"\+?[0-9]{7,15}", value):
            raise ValueError("Enter a valid phone number.")
        return value

    @field_validator(
        "email",
        "division",
        "zone",
        "cooperative_name",
        "vehicle_type",
        "organization_name",
        "job_title",
        "access_reason",
    )
    @classmethod
    def strip_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address.")
        return value

    @model_validator(mode="after")
    def validate_role_fields(self) -> "RegisterRequest":
        if self.role in {"resident", "collector"} and not self.division:
            raise ValueError("A division is required for this account type.")
        if self.role == "organization":
            if not self.email:
                raise ValueError("An email address is required for organizations.")
            if not self.organization_name or not self.access_reason:
                raise ValueError("Organization name and access reason are required.")
        return self


class LoginRequest(BaseModel):
    identity: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    role: Role

    @field_validator("identity")
    @classmethod
    def clean_identity(cls, value: str) -> str:
        return value.strip()


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    full_name: str
    phone: str
    email: str | None
    role: str
    approval_status: str
    division: str | None
    zone: str | None
    cooperative_name: str | None
    vehicle_type: str | None
    organization_name: str | None
    job_title: str | None


class AuthResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserResponse


class RegistrationResponse(BaseModel):
    message: str
    approval_status: str
    user: UserResponse


class PickupResponse(BaseModel):
    id: str
    waste_category: str
    classification_source: str
    predicted_label: str | None
    confidence: float | None
    model_version: str | None
    address: str
    division: str
    zone: str | None
    scheduled_at: str
    status: str
    resident_note: str | None
    resident_name: str
    resident_phone: str
    photo_url: str | None
    created_at: str


class PickupStatusUpdate(BaseModel):
    status: Literal["assigned", "collected", "issue"]
    message: str | None = Field(default=None, max_length=1000)


class WasteClassificationResponse(BaseModel):
    predicted_label: str
    waste_category: WasteCategory
    confidence: float = Field(ge=0, le=1)
    model_version: str


class NotificationResponse(BaseModel):
    id: str
    request_id: str | None
    kind: str
    title: str
    body: str
    actor_name: str | None
    is_read: bool
    created_at: datetime


class NotificationReadResponse(BaseModel):
    updated_count: int


class PickupMessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)

    @field_validator("body")
    @classmethod
    def clean_body(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a message.")
        return value


class PickupMessageResponse(BaseModel):
    id: str
    request_id: str
    sender_id: str
    sender_name: str
    body: str
    created_at: datetime
