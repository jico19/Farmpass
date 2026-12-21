from unittest.mock import patch

import pytest

from apps.ocr.providers import OCRProviderError


@pytest.fixture(autouse=True)
def isolate_external_ocr_precheck():
    """Prevent permit tests from making live external HTTP calls to OCR.space or Gemini.

    Tests that exercise OCR pre-check behavior can apply their own inner ``patch(...)``
    to return deterministic extracted fields.
    """
    with patch(
        "apps.ocr.precheck._extract_tier1_ocrspace",
        side_effect=OCRProviderError("External OCR disabled in permit test suite"),
    ), patch(
        "apps.ocr.precheck._extract_tier2_gemini",
        side_effect=OCRProviderError("External Gemini disabled in permit test suite"),
    ):
        yield
