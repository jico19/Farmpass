from django.http import FileResponse, HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.api.utils import parse_date_range_strings
from apps.documents.report_drafter import get_report_draft
from apps.documents.services import (
    generate_barangay_distribution_csv,
    generate_formal_government_report_pdf,
    generate_inspector_logs_csv,
    generate_permit_issuance_csv,
    generate_revenue_collection_csv,
)


def _date_tag(start_date, end_date):
    if str(start_date) == str(end_date):
        return str(start_date)
    return f"{start_date}_to_{end_date}"


class ReportViewSet(viewsets.ViewSet):
    """
    Statistical & operational report endpoints for Agri Officers only.
    All reports accept optional start_date and end_date query params (YYYY-MM-DD).
    Defaults to today when not provided.
    """

    permission_classes = [IsAuthenticated]

    def _require_agri(self, request, message="Only Agri officers can generate reports."):
        if request.user.role != "Agri":
            return Response({"error": message}, status=status.HTTP_403_FORBIDDEN)
        return None

    def _parse_date_range(self, request):
        """Parse start_date and end_date from query params. Defaults to today."""
        start_date_str = request.query_params.get("start_date")
        end_date_str = request.query_params.get("end_date")

        try:
            start_date, end_date = parse_date_range_strings(start_date_str, end_date_str)
            return start_date, end_date, None
        except ValidationError as e:
            return (
                None,
                None,
                Response(
                    {"error": e.detail[0] if isinstance(e.detail, list) else e.detail},
                    status=status.HTTP_400_BAD_REQUEST,
                ),
            )

    def _csv_response(self, csv_output, filename):
        response = HttpResponse(csv_output.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

    @action(detail=False, methods=["get"], url_path="draft")
    def get_draft(self, request):
        """
        Returns the full statistical/operational report payload for interactive preview
        and optional narrative review prior to PDF export.
        """
        denied = self._require_agri(request, "Only Agri officers can draft reports.")
        if denied:
            return denied

        report_type = request.query_params.get("report_type", "permit_issuance")
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error

        try:
            report_data = get_report_draft(
                report_type=report_type,
                start_date=start_date,
                end_date=end_date,
                requesting_user=request.user,
            )
            return Response(report_data, status=status.HTTP_200_OK)
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response(
                {"error": f"Failed to generate report data: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=False, methods=["post"], url_path="export-formal-pdf")
    def export_formal_pdf(self, request):
        """
        Generates a formatted statistical/operational PDF from the reviewed report payload.
        Recomputes authoritative database metrics/tables/charts when report_type and dates
        are provided, while honoring reviewed edits to executive_summary, findings, and
        recommendations.
        """
        denied = self._require_agri(request)
        if denied:
            return denied

        payload = request.data
        if not payload or not isinstance(payload, dict):
            return Response(
                {"error": "Report payload is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            report_type = payload.get("report_type")
            start_str = payload.get("start_date") or (payload.get("period") or {}).get("start_date")
            end_str = payload.get("end_date") or (payload.get("period") or {}).get("end_date")

            if report_type and start_str and end_str:
                start_date, end_date = parse_date_range_strings(str(start_str), str(end_str))
                authoritative = get_report_draft(
                    report_type=report_type,
                    start_date=start_date,
                    end_date=end_date,
                    requesting_user=request.user,
                )
                # Preserve officer-reviewed narrative fields while keeping statistical data authoritative
                if isinstance(payload.get("executive_summary"), str) and payload["executive_summary"].strip():
                    authoritative["executive_summary"] = payload["executive_summary"].strip()
                if isinstance(payload.get("findings"), list):
                    authoritative["findings"] = [str(f).strip() for f in payload["findings"] if str(f).strip()]
                if isinstance(payload.get("recommendations"), list):
                    authoritative["recommendations"] = [
                        str(r).strip() for r in payload["recommendations"] if str(r).strip()
                    ]
                report_data = authoritative
                tag = _date_tag(start_date, end_date)
            else:
                report_data = payload
                today_str = timezone.localdate().strftime("%Y-%m-%d")
                tag = _date_tag(start_str or today_str, end_str or start_str or today_str)

            pdf_buffer = generate_formal_government_report_pdf(report_data)
            slug = str(report_data.get("report_type") or "report").upper()
            filename = f"FarmPass_{slug}_Report_{tag}.pdf"
            return FileResponse(pdf_buffer, as_attachment=True, filename=filename)
        except ValidationError as e:
            return Response(
                {"error": e.detail[0] if isinstance(e.detail, list) else e.detail},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response(
                {"error": f"Failed to generate PDF report: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=False, methods=["get"], url_path="permit-issuance/pdf")
    def permit_issuance_pdf(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        report_data = get_report_draft("permit_issuance", start_date, end_date, requesting_user=request.user)
        pdf_buffer = generate_formal_government_report_pdf(report_data)
        filename = f"FarmPass_Permit_Issuance_Report_{_date_tag(start_date, end_date)}.pdf"
        return FileResponse(pdf_buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=["get"], url_path="permit-issuance/csv")
    def permit_issuance_csv(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        csv_output = generate_permit_issuance_csv(start_date=start_date, end_date=end_date)
        return self._csv_response(csv_output, f"FarmPass_Permit_Issuance_{_date_tag(start_date, end_date)}.csv")

    @action(detail=False, methods=["get"], url_path="barangay-distribution/pdf")
    def barangay_distribution_pdf(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        report_data = get_report_draft("barangay_distribution", start_date, end_date, requesting_user=request.user)
        pdf_buffer = generate_formal_government_report_pdf(report_data)
        filename = f"FarmPass_Barangay_Distribution_Report_{_date_tag(start_date, end_date)}.pdf"
        return FileResponse(pdf_buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=["get"], url_path="barangay-distribution/csv")
    def barangay_distribution_csv(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        csv_output = generate_barangay_distribution_csv(start_date=start_date, end_date=end_date)
        return self._csv_response(csv_output, f"FarmPass_Barangay_Distribution_{_date_tag(start_date, end_date)}.csv")

    @action(detail=False, methods=["get"], url_path="inspector-logs/pdf")
    def inspector_logs_pdf(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        report_data = get_report_draft("inspector_logs", start_date, end_date, requesting_user=request.user)
        pdf_buffer = generate_formal_government_report_pdf(report_data)
        filename = f"FarmPass_Field_Inspection_Audit_{_date_tag(start_date, end_date)}.pdf"
        return FileResponse(pdf_buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=["get"], url_path="inspector-logs/csv")
    def inspector_logs_csv(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        csv_output = generate_inspector_logs_csv(start_date=start_date, end_date=end_date)
        return self._csv_response(csv_output, f"FarmPass_Field_Inspection_Logs_{_date_tag(start_date, end_date)}.csv")

    @action(detail=False, methods=["get"], url_path="revenue-collection/pdf")
    def revenue_collection_pdf(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        report_data = get_report_draft("revenue_collection", start_date, end_date, requesting_user=request.user)
        pdf_buffer = generate_formal_government_report_pdf(report_data)
        filename = f"FarmPass_Revenue_Collection_Report_{_date_tag(start_date, end_date)}.pdf"
        return FileResponse(pdf_buffer, as_attachment=True, filename=filename)

    @action(detail=False, methods=["get"], url_path="revenue-collection/csv")
    def revenue_collection_csv(self, request):
        denied = self._require_agri(request)
        if denied:
            return denied
        start_date, end_date, error = self._parse_date_range(request)
        if error:
            return error
        csv_output = generate_revenue_collection_csv(start_date=start_date, end_date=end_date)
        return self._csv_response(csv_output, f"FarmPass_Revenue_Collection_{_date_tag(start_date, end_date)}.csv")
