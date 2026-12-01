from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

# Simple structural check; deliverability is verified later by email verification.
Email = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    ),
]
Password = Annotated[str, StringConstraints(min_length=12, max_length=128)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
DigitsId = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{1,10}$")]
JoinCode = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]

AccountType = Literal["dispatcher", "driver", "both"]


class OrganizationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    usdot_number: DigitsId
    mc_number: DigitsId | None = None


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    password: Password
    full_name: Name
    phone: Phone | None = None
    account_type: AccountType
    organization: OrganizationCreate | None = Field(
        default=None, description="Required for dispatcher and both."
    )
    join_code: JoinCode | None = Field(default=None, description="Required for driver.")

    @model_validator(mode="after")
    def check_account_type_fields(self) -> Self:
        if self.account_type in ("dispatcher", "both"):
            if self.organization is None:
                raise ValueError("organization is required for dispatcher and both accounts")
            if self.join_code is not None:
                raise ValueError("join_code is only used for driver accounts")
        else:
            if self.join_code is None:
                raise ValueError("join_code is required for driver accounts")
            if self.organization is not None:
                raise ValueError("organization is only used for dispatcher and both accounts")
        return self


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Email
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Name


class PasswordChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    new_password: Password


class OrganizationSummary(BaseModel):
    id: int
    name: str


class MeResponse(BaseModel):
    id: int
    email: str
    full_name: str
    phone: str | None
    preferred_language: str
    organization: OrganizationSummary
    roles: list[str]
    permissions: list[str]


class RegisterResponse(BaseModel):
    status: Literal["active", "pending"]
    user: MeResponse | None = Field(
        default=None, description="Present when the account is active and logged in."
    )
