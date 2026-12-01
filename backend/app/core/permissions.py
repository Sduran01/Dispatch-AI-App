"""Role-to-permission mapping.

Permissions are defined in code for the MVP (requirements §6). Routes check
permissions, never role names, so this mapping can move to the database later
without changing routes. Driver permissions are a subset of dispatcher
permissions; a user with several roles receives the union.
"""

from enum import StrEnum


class Permission(StrEnum):
    ORGANIZATION_MANAGE = "organization.manage"
    MEMBERS_MANAGE = "members.manage"
    TRUCKS_MANAGE = "trucks.manage"
    DRIVERS_MANAGE = "drivers.manage"
    # Without loads.view_all, a user sees only loads assigned to their own driver
    # record, and never the rate (driver data scope).
    LOADS_VIEW_ALL = "loads.view_all"
    LOADS_CREATE = "loads.create"
    LOADS_UPDATE = "loads.update"
    LOADS_ASSIGN = "loads.assign"
    LOADS_DELETE = "loads.delete"
    # Without documents.view_all, a user sees documents they uploaded and documents
    # shared with them (linked to their own driver record), except dispatcher-only
    # types (driver data scope; see repositories/documents.py VISIBLE).
    DOCUMENTS_VIEW_ALL = "documents.view_all"
    DOCUMENTS_UPLOAD = "documents.upload"
    DOCUMENTS_MANAGE = "documents.manage"


# Document types only users with documents.view_all may see or upload, however they
# are linked: rate confirmations show the rate (requirements §6, Documents).
DISPATCHER_ONLY_DOC_TYPES = frozenset({"rate_confirmation"})


ROLE_PERMISSIONS: dict[str, frozenset[Permission]] = {
    "dispatcher": frozenset(Permission),
    "driver": frozenset({Permission.DOCUMENTS_UPLOAD}),
}


def permissions_for(roles: list[str]) -> frozenset[Permission]:
    granted: set[Permission] = set()
    for role in roles:
        granted |= ROLE_PERMISSIONS.get(role, frozenset())
    return frozenset(granted)
