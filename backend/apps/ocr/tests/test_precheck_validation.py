from datetime import date, datetime
from unittest.mock import patch

import pytest
from django.core.cache import cache

from apps.ocr.precheck import (
    ApplicationContext,
    OriginContext,
    PrecheckFileItem,
    get_cached_precheck_extraction,
    precheck_application_documents,
)
from apps.ocr.providers import OCRProviderError
from apps.ocr.validators import (
    barangays_match,
    destinations_match,
    evaluate_document_validation,
    names_match,
    normalize_barangay,
)


@pytest.fixture(autouse=True)
def clear_cache():
    cache.clear()
    yield
    cache.clear()


class TestLenientMatchers:
    @pytest.mark.parametrize(
        'extracted,declared,expected',
        [
            ('BRGY. JANAGDONG 1', 'Janagdong 1', True),
            ('Barangay Lutucan I', 'Lutucan 1st', True),
            ('Pob. 2', 'Poblacion 2', True),
            ('Brgy. Sta. Catalina Sur', 'Santa Catalina Sur', True),
            ('LUTUCAM 1ST', 'Lutucan 1st', True),  # 1-char OCR typo
            ('Brgy. Janagdong 2', 'Janagdong 1', False),  # different zone number
            ('Brgy. Concepcion', 'Lutucan 1st', False),
            ('Poblacion 10', 'Poblacion 1', False),
        ],
    )
    def test_barangays_match(self, extracted, declared, expected):
        assert barangays_match(extracted, declared) is expected

    def test_normalize_barangay_strips_prefixes_and_ordinals(self):
        assert normalize_barangay('Brgy. Lutucan 1st, Sariaya, Quezon') == 'LUTUCAN 1'
        assert normalize_barangay('Barangay Pob. III') == 'POBLACION 3'

    @pytest.mark.parametrize(
        'extracted,candidates,expected',
        [
            ('DARREL C. AÑONUEVO', ['Darrel Anonuevo'], True),
            ('ANONUEVO, DARREL', ['Darrel Anonuevo'], True),
            ('Juan M. Dela Cruz', ['Juan Dela Cruz'], True),
            ('RICHELE BABIA', ['Richelle Babia'], True),  # minor OCR typo
            ('Maria Santos', ['Juan Dela Cruz'], False),
            ('Pedro Reyes', ['Juan Reyes'], False),  # different first name
            ('Someone Else', [''], True),  # empty candidate -> never false-reject
        ],
    )
    def test_names_match(self, extracted, candidates, expected):
        assert names_match(extracted, candidates) is expected

    @pytest.mark.parametrize(
        'extracted,declared,expected',
        [
            ('Lucban Slaughterhouse', 'Brgy. Ayuti, Lucban, Quezon', True),
            ('Metro Manila', 'Metro Manila', True),
            ('Batangas City', 'Lucena, Quezon', False),
            ('', 'Lucena, Quezon', True),
        ],
    )
    def test_destinations_match(self, extracted, declared, expected):
        assert destinations_match(extracted, declared) is expected


class TestEvaluateDocumentValidation:
    def test_cis_separates_conflicts_from_unreadable_warnings(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Juan Dela Cruz',
        )
        origin_ctx = OriginContext(
            index=0,
            barangay_name='Lutucan 1st',
            number_of_pigs=10,
            source_farmer_name='Pedro Santos',
        )

        # Unreadable / null fields -> warnings only, zero conflicts
        result = evaluate_document_validation(
            'cis',
            {
                'number_of_animals': None,
                'barangay': None,
                'origin': None,
                'shipment_date': None,
                'destination': None,
                'proprietor_name': None,
            },
            origin=origin_ctx,
            application=app_ctx,
        )
        assert result['conflicts'] == {}
        assert 'number_of_animals' in result['warnings']
        assert 'shipment_date' in result['warnings']

    def test_cis_flags_all_confident_conflicts(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Juan Dela Cruz',
        )
        origin_ctx = OriginContext(
            index=0,
            barangay_name='Lutucan 1st',
            number_of_pigs=10,
            source_farmer_name='Pedro Santos',
        )

        result = evaluate_document_validation(
            'cis',
            {
                'number_of_animals': 15,
                'barangay': 'Concepcion',
                'origin': 'Brgy. Concepcion, Sariaya',
                'shipment_date': '2026-05-20',
                'destination': 'Batangas City',
                'proprietor_name': 'Maria Reyes',
            },
            origin=origin_ctx,
            application=app_ctx,
        )
        assert set(result['conflicts'].keys()) == {
            'number_of_animals',
            'barangay',
            'shipment_date',
            'destination',
            'proprietor_name',
        }

    def test_endorsement_checks_count_barangay_and_names(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Richelle Babia',
        )
        origin_ctx = OriginContext(
            index=0,
            barangay_name='Janagdong 1',
            number_of_pigs=12,
            source_farmer_name='Antonino Razon',
        )

        # Clean match (with middle initials & Brgy prefix)
        ok = evaluate_document_validation(
            'endorsement_cert',
            {
                'number_of_animals': 12,
                'barangay': 'BRGY. JANAGDONG I',
                'hauler_name': 'RICHELLE T. BABIA',
                'raiser_name': 'ANTONINO M. RAZON',
                'official_name': 'TEODORO VALDEZ',
            },
            origin=origin_ctx,
            application=app_ctx,
        )
        assert ok['conflicts'] == {}
        assert ok['warnings'] == {}

        # Mismatched raiser & barangay
        bad = evaluate_document_validation(
            'endorsement_cert',
            {
                'number_of_animals': 8,
                'barangay': 'Brgy. Talaan',
                'hauler_name': 'RICHELLE T. BABIA',
                'raiser_name': 'CARLOS MENDOZA',
                'official_name': None,
            },
            origin=origin_ctx,
            application=app_ctx,
        )
        assert set(bad['conflicts'].keys()) == {'number_of_animals', 'barangay', 'raiser_name'}
        assert 'official_name' in bad['warnings']

    def test_handlers_license_expired_and_name_conflict(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Juan Dela Cruz',
        )
        with patch('apps.ocr.validators.datetime') as clock:
            clock.today.return_value = datetime(2026, 12, 1)
            result = evaluate_document_validation(
                'handlers_license',
                {
                    'registration_number': '2025-DARFO-IV-A-0001',
                    'name_of_applicant': 'MARIA SANTOS',
                    'business_name': 'Santos Hog Trading',
                    'address': 'Sariaya, Quezon',
                    'date_of_issuance': 'October 28, 2025',
                    'date_of_expiration': 'October 28, 2026',
                },
                application=app_ctx,
            )
        assert set(result['conflicts'].keys()) == {'date_of_expiration', 'name_of_applicant'}


class TestPrecheckApplicationDocuments:
    def test_concurrent_precheck_returns_glanceable_issues_and_caches_extraction(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Juan Dela Cruz',
        )
        origins = {
            0: OriginContext(
                index=0,
                barangay_name='Lutucan 1st',
                number_of_pigs=10,
                source_farmer_name='Pedro Santos',
            )
        }
        items = [
            PrecheckFileItem(
                key='origin_0_cis',
                doc_type='cis',
                filename='cis.jpg',
                file_bytes=b'fake-cis-bytes-1',
                label='CIS — Brgy. Lutucan 1st',
                origin_index=0,
            ),
            PrecheckFileItem(
                key='origin_0_endorsement_cert',
                doc_type='endorsement_cert',
                filename='endorsement.jpg',
                file_bytes=b'fake-endorsement-bytes-1',
                label='Endorsement Certificate — Brgy. Lutucan 1st',
                origin_index=0,
            ),
        ]

        cis_extracted = {
            'number_of_animals': 15,
            'barangay': 'Concepcion',
            'origin': 'Brgy. Concepcion, Sariaya',
            'shipment_date': '2026-05-10',
            'destination': 'Lucban, Quezon',
            'proprietor_name': 'Juan Dela Cruz',
        }
        endorsement_extracted = {
            'number_of_animals': 10,
            'barangay': 'Lutucan 1st',
            'hauler_name': 'Juan Dela Cruz',
            'raiser_name': 'Pedro Santos',
            'official_name': 'Punong Barangay',
        }

        def fake_tier1(file_bytes, filename, doc_type):
            if doc_type == 'cis':
                return cis_extracted, 'ocrspace'
            return endorsement_extracted, 'ocrspace'

        def fake_tier2(file_bytes, filename, doc_type):
            if doc_type == 'cis':
                return cis_extracted, 'gemini'
            return endorsement_extracted, 'gemini'

        with patch('apps.ocr.precheck._extract_tier1_ocrspace', side_effect=fake_tier1) as m1, \
             patch('apps.ocr.precheck._extract_tier2_gemini', side_effect=fake_tier2) as m2:
            res = precheck_application_documents(items, app_ctx, origins)

            assert res['valid'] is False
            assert res['message'] is not None
            assert len(res['issues']) == 1
            issue = res['issues'][0]
            assert issue['document_type'] == 'cis'
            assert issue['document_label'] == 'CIS — Brgy. Lutucan 1st'
            assert issue['origin_index'] == 0
            assert set(issue['fields']) == {'Pig Count', 'Barangay'}
            assert m1.call_count == 2
            # Gemini only ran on CIS (which had conflicts), not on clean endorsement
            assert m2.call_count == 1

            # Second run with corrected origin data hits cache — 0 additional OCR calls
            corrected_origins = {
                0: OriginContext(
                    index=0,
                    barangay_name='Concepcion',
                    number_of_pigs=15,
                    source_farmer_name='Pedro Santos',
                )
            }
            res2 = precheck_application_documents([items[0]], app_ctx, corrected_origins)
            assert res2['valid'] is True
            assert m1.call_count == 2
            assert m2.call_count == 1
            assert get_cached_precheck_extraction('cis', res['results'][0]['sha256']) is not None

    def test_precheck_fails_open_when_ocr_providers_unavailable(self):
        app_ctx = ApplicationContext(
            destination='Lucban, Quezon',
            transport_date=date(2026, 5, 10),
            farmer_name='Juan Dela Cruz',
        )
        origins = {
            0: OriginContext(
                index=0,
                barangay_name='Lutucan 1st',
                number_of_pigs=10,
                source_farmer_name='Pedro Santos',
            )
        }
        items = [
            PrecheckFileItem(
                key='origin_0_cis',
                doc_type='cis',
                filename='cis.jpg',
                file_bytes=b'unreadable-image-bytes',
                label='CIS — Brgy. Lutucan 1st',
                origin_index=0,
            )
        ]

        with patch('apps.ocr.precheck._extract_tier1_ocrspace', side_effect=OCRProviderError('timeout')), \
             patch('apps.ocr.precheck._extract_tier2_gemini', side_effect=OCRProviderError('quota')):
            res = precheck_application_documents(items, app_ctx, origins)

        assert res['valid'] is True
        assert res['issues'] == []
