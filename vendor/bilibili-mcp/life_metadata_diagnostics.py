"""Privacy-safe, strictly bounded Bilibili video-detail failure evidence.

Do not persist platform exception text: it can contain request URLs or credentials.
The response is a read failure, never a video/watch receipt and never permission
for a second platform request.
"""
import re

_LIMIT = {-509, -352, -412, 412, 429}
_AUTH = {-101, -111, -401, -403}
_NOT_FOUND = {-404, 404}


def _integer(value):
    if isinstance(value, bool):
        return None
    try:
        number = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if -99999 <= number <= 99999 and number != 0 else None


def _http_status(value):
    number = _integer(value)
    return number if number is not None and 100 <= number <= 599 else None


def _exception_codes(error):
    """Separate SDK business codes from explicit HTTP status evidence.

    Walk only a bounded, cycle-safe exception chain. An exception can carry
    both a business code and a transport status; neither implies the other.
    """
    business = http = None
    seen = set()
    current = error
    for _ in range(4):
        if current is None or id(current) in seen:
            break
        seen.add(id(current))
        if business is None:
            business = _integer(getattr(current, 'code', None))
        response = getattr(current, 'response', None)
        for value in (getattr(current, 'status_code', None), getattr(current, 'status', None),
                      getattr(response, 'status_code', None), getattr(response, 'status', None)):
            status = _http_status(value)
            if http is None and status is not None:
                http = status
            # Some SDK versions expose a negative business code in status_code.
            elif business is None:
                number = _integer(value)
                if number is not None and number < 0:
                    business = number
        if http is None or business is None:
            raw = str(current)[:250]
            if http is None:
                match = re.search(r'\bHTTP(?:\s+Error)?\s*[=:：]?\s*([1-5]\d{2})(?!\d)', raw, re.I)
                if match:
                    http = _http_status(match.group(1))
            if business is None:
                match = re.search(r'(?:\bcode\b|错误码|响应码)\s*[=:：]?\s*(-?\d{2,5})(?!\d)', raw, re.I)
                if match:
                    business = _integer(match.group(1))
        current = current.__cause__ or (None if current.__suppress_context__ else current.__context__)
    return business, http


def public_metadata_failure(error):
    """Generate a finite diagnostic envelope; never include raw exception data."""
    code, http = _exception_codes(error)
    kind = type(error).__name__.lower()
    if code in _LIMIT or http in (412, 429):
        category = 'metadata-rate-limited'
    elif code in _AUTH:
        category = 'metadata-account-unavailable'
    elif code in _NOT_FOUND or http == 404:
        category = 'metadata-api-error'
    elif isinstance(error, (TimeoutError,)) or 'timeout' in kind:
        category = 'metadata-timeout'
    elif any(token in kind for token in ('network', 'connection', 'transport', 'clienterror')):
        category = 'metadata-api-error'
    elif 'credential' in kind or 'permission' in kind:
        category = 'metadata-account-unavailable'
    else:
        category = 'metadata-api-error'
    return {'ok': False, 'failureCode': category, 'diagnosticOrigin': 'python-bili-video-info',
            'platformCode': code if code is not None else 0,
            'httpStatus': http if http is not None else 0,
            'failureLayer': 'platform' if code is not None or http is not None else 'python-adapter'}
