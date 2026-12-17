from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.views import exception_handler as drf_exception_handler


class Conflict(APIException):
    """The resource changed since the client last saw it (e.g. a duplicate approval)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "This item was already processed or changed by someone else. Reload and try again."
    default_code = "conflict"


class WorkflowError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "This action is not allowed in the current state."
    default_code = "workflow_error"


def exception_handler(exc, context):
    if isinstance(exc, DjangoValidationError):
        exc = ValidationError(exc.message_dict if hasattr(exc, "message_dict") else exc.messages)
    response = drf_exception_handler(exc, context)
    if response is None and isinstance(exc, DjangoPermissionDenied):
        from rest_framework.response import Response

        return Response({"detail": str(exc) or "Permission denied"}, status=403)
    if response is not None and isinstance(response.data, dict) and "code" not in response.data:
        code = getattr(exc, "default_code", None)
        if code and not isinstance(exc, ValidationError):
            response.data["code"] = code
    return response
