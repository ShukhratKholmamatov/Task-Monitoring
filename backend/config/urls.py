from django.db import connection
from django.http import JsonResponse
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.accounts import views as acc
from apps.core import views as core
from apps.documents import views as docs
from apps.planning import views as plan
from apps.reports import views as rep
from apps.tasks import views as tasks

router = DefaultRouter(trailing_slash=True)
router.register("tasks", tasks.TaskViewSet, basename="task")
router.register("recurring-templates", tasks.RecurringTemplateViewSet, basename="recurring")
router.register("labels", tasks.LabelViewSet, basename="label")


def health(request):
    with connection.cursor() as c:
        c.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


api = [
    # auth & accounts
    path("auth/csrf/", acc.CsrfView.as_view()),
    path("auth/login/", acc.LoginView.as_view()),
    path("auth/logout/", acc.LogoutView.as_view()),
    path("auth/me/", acc.MeView.as_view()),
    path("auth/password/", acc.ChangePasswordView.as_view()),
    path("auth/sessions/", acc.SessionsView.as_view()),
    path("auth/2fa/", acc.TotpView.as_view()),
    path("auth/invitation/", acc.AcceptInvitationView.as_view()),
    path("auth/password-reset/", acc.PasswordResetRequestView.as_view()),
    path("auth/password-reset/confirm/", acc.PasswordResetConfirmView.as_view()),
    path("users/", acc.UsersView.as_view()),
    path("users/<int:pk>/", acc.UserDetailView.as_view()),
    path("users/<int:pk>/activation/", acc.UserActivationView.as_view()),
    path("users/<int:pk>/reset-link/", acc.UserResetLinkView.as_view()),
    path("invitations/", acc.InvitationsView.as_view()),
    path("invitations/<int:pk>/revoke/", acc.InvitationRevokeView.as_view()),
    path("delegations/", acc.DelegationsView.as_view()),
    path("delegations/<int:pk>/end/", acc.DelegationEndView.as_view()),
    # tasks (router) + nested resources
    path("checklist-items/<int:pk>/", tasks.ChecklistItemView.as_view()),
    path("comments/<int:pk>/", tasks.CommentView.as_view()),
    path("deadline-extensions/<int:pk>/decide/", tasks.ExtensionDecisionView.as_view()),
    path("checkpoints/<int:pk>/<str:op>/", tasks.CheckpointView.as_view()),
    # documents
    path("documents/", docs.DocumentListView.as_view()),
    path("documents/<str:key>/", docs.DocumentDetailView.as_view()),
    path("documents/<str:key>/versions/", docs.DocumentVersionsView.as_view()),
    path("documents/<str:key>/<str:op>/", docs.DocumentActionView.as_view()),
    path("document-versions/<int:pk>/download/", docs.DownloadView.as_view()),
    path("document-versions/<int:pk>/decide/", docs.VersionDecisionView.as_view()),
    # weekly planning
    path("weekly-plans/", plan.WeeklyPlansView.as_view()),
    path("weekly-plans/<int:pk>/", plan.WeeklyPlanDetailView.as_view()),
    path("weekly-plans/<int:pk>/items/", plan.WeeklyPlanItemsView.as_view()),
    path("weekly-plans/<int:pk>/closing/", plan.WeeklyClosingView.as_view()),
    path("weekly-plans/<int:pk>/<str:op>/", plan.WeeklyPlanActionView.as_view()),
    path("weekly-plan-items/<int:pk>/", plan.WeeklyPlanItemView.as_view()),
    # workspace
    path("dashboard/", rep.DashboardView.as_view()),
    path("team/", rep.TeamView.as_view()),
    path("team/<int:pk>/", rep.TeamMemberView.as_view()),
    path("calendar/", rep.CalendarView.as_view()),
    path("analytics/", rep.AnalyticsView.as_view()),
    path("reports/", rep.ReportsView.as_view()),
    path("reports/<int:pk>/download/", rep.ReportDownloadView.as_view()),
    path("approvals/", core.ApprovalsView.as_view()),
    path("notifications/", core.NotificationsView.as_view()),
    path("notifications/unread/", core.UnreadCountView.as_view()),
    path("settings/", core.SettingsView.as_view()),
    path("audit/", core.AuditView.as_view()),
    path("saved-views/", core.SavedViewsView.as_view()),
    path("saved-views/<int:pk>/", core.SavedViewDetail.as_view()),
    path("search/", core.SearchView.as_view()),
    path("telegram/link/", core.TelegramLinkView.as_view()),
    path("telegram/webhook/", core.TelegramWebhookView.as_view()),
    path("", include(router.urls)),
]

urlpatterns = [
    path("api/health/", health),
    path("api/v1/", include(api)),
]
