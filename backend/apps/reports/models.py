from django.conf import settings
from django.db import models


class ReportExport(models.Model):
    class Format(models.TextChoices):
        XLSX = "xlsx", "Excel"
        PDF = "pdf", "PDF"
        DOCX = "docx", "Word"
        CSV = "csv", "CSV"

    report_type = models.CharField(max_length=30)
    format = models.CharField(max_length=5, choices=Format.choices)
    params = models.JSONField(default=dict)
    storage_path = models.CharField(max_length=300)
    file_name = models.CharField(max_length=200)
    size = models.PositiveBigIntegerField(default=0)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
