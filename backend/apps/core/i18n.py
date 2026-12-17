"""Server-side strings for messages that leave the web UI (Telegram, e-mail, reports).

In-app notifications are stored as (kind, params) and translated by the frontend.
"""

MESSAGES = {
    "task_assigned": {
        "uz": "Sizga yangi vazifa biriktirildi: {title}",
        "ru": "Вам назначена новая задача: {title}",
        "en": "A new task was assigned to you: {title}",
    },
    "task_updated": {"uz": "Vazifa yangilandi: {title}", "ru": "Задача обновлена: {title}", "en": "Task updated: {title}"},
    "deadline_soon": {
        "uz": "Muddat yaqinlashmoqda ({when}): {title}",
        "ru": "Приближается срок ({when}): {title}",
        "en": "Deadline approaching ({when}): {title}",
    },
    "deadline_overdue": {
        "uz": "Vazifa muddati o‘tdi: {title}",
        "ru": "Срок задачи истёк: {title}",
        "en": "Task is overdue: {title}",
    },
    "comment_added": {"uz": "Yangi izoh: {title}", "ru": "Новый комментарий: {title}", "en": "New comment: {title}"},
    "mentioned": {"uz": "Sizni izohda eslatishdi: {title}", "ru": "Вас упомянули: {title}", "en": "You were mentioned: {title}"},
    "document_uploaded": {"uz": "Hujjat yuklandi: {title}", "ru": "Загружен документ: {title}", "en": "Document uploaded: {title}"},
    "result_submitted": {
        "uz": "Natija topshirildi: {title}",
        "ru": "Результат отправлен: {title}",
        "en": "Result submitted: {title}",
    },
    "review_requested": {
        "uz": "Tekshiruv so‘raldi: {title}",
        "ru": "Запрошена проверка: {title}",
        "en": "Review requested: {title}",
    },
    "approval_requested": {
        "uz": "Tasdiqlashingiz kutilmoqda: {title}",
        "ru": "Ожидает вашего утверждения: {title}",
        "en": "Awaiting your approval: {title}",
    },
    "changes_requested": {
        "uz": "Qayta ishlashga qaytarildi: {title}",
        "ru": "Возвращено на доработку: {title}",
        "en": "Returned for corrections: {title}",
    },
    "result_rejected": {"uz": "Natija rad etildi: {title}", "ru": "Результат отклонён: {title}", "en": "Result rejected: {title}"},
    "result_approved": {"uz": "Natija tasdiqlandi: {title}", "ru": "Результат утверждён: {title}", "en": "Result approved: {title}"},
    "extension_requested": {
        "uz": "Muddatni uzaytirish so‘raldi: {title}",
        "ru": "Запрошено продление срока: {title}",
        "en": "Deadline extension requested: {title}",
    },
    "extension_approved": {
        "uz": "Muddat uzaytirildi: {title}",
        "ru": "Продление срока одобрено: {title}",
        "en": "Deadline extension approved: {title}",
    },
    "extension_rejected": {
        "uz": "Muddatni uzaytirish rad etildi: {title}",
        "ru": "Продление срока отклонено: {title}",
        "en": "Deadline extension rejected: {title}",
    },
    "plan_submitted": {
        "uz": "Haftalik ish reja topshirildi: {name}",
        "ru": "Недельный план отправлен: {name}",
        "en": "Weekly plan submitted: {name}",
    },
    "plan_approved": {
        "uz": "Haftalik ish rejangiz tasdiqlandi",
        "ru": "Ваш недельный план утверждён",
        "en": "Your weekly plan was approved",
    },
    "plan_changes": {
        "uz": "Haftalik ish rejaga tuzatish kiritish so‘raldi",
        "ru": "Запрошены изменения в недельном плане",
        "en": "Adjustments requested for your weekly plan",
    },
    "document_approval": {
        "uz": "Hujjat tasdiqlash uchun yuborildi: {title}",
        "ru": "Документ отправлен на утверждение: {title}",
        "en": "Document sent for approval: {title}",
    },
    "document_decided": {
        "uz": "Hujjat bo‘yicha qaror qabul qilindi: {title}",
        "ru": "По документу принято решение: {title}",
        "en": "A decision was made on a document: {title}",
    },
    "checkpoint_due": {
        "uz": "Doimiy vazifa bo‘yicha hisobot vaqti: {title}",
        "ru": "Время отчёта по постоянной обязанности: {title}",
        "en": "Checkpoint report due: {title}",
    },
    "delegated": {
        "uz": "Vazifalar vaqtincha sizga o‘tkazildi ({name})",
        "ru": "Задачи временно переданы вам ({name})",
        "en": "Tasks were temporarily delegated to you ({name})",
    },
    "generic": {
        "uz": "TRACKING’da sizga tegishli yangilik bor",
        "ru": "В TRACKING есть обновление для вас",
        "en": "You have a new update in TRACKING",
    },
    "open_link": {"uz": "Ochish", "ru": "Открыть", "en": "Open"},
    "daily_summary": {
        "uz": "Assalomu alaykum!\n\nBugungi bo‘lim holati:\n\n{due_today} ta vazifa bugun yakunlanishi kerak.\n"
        "{overdue} ta vazifaning muddati o‘tgan.\n{awaiting} ta vazifa tasdiqlashingizni kutmoqda.\n"
        "{docs} ta yangi hujjat yuklandi.",
        "ru": "Здравствуйте!\n\nСостояние отдела на сегодня:\n\nЗадач со сроком сегодня: {due_today}.\n"
        "Просрочено: {overdue}.\nОжидают вашего утверждения: {awaiting}.\nНовых документов: {docs}.",
        "en": "Good morning!\n\nDivision status today:\n\n{due_today} tasks are due today.\n{overdue} tasks are overdue.\n"
        "{awaiting} tasks await your approval.\n{docs} new documents were uploaded.",
    },
    "daily_summary_employee": {
        "uz": "Assalomu alaykum!\n\nBugun: {due_today} ta vazifa muddati tugaydi, {overdue} ta vazifa muddati o‘tgan, "
        "{returned} ta vazifa qayta ishlashga qaytarilgan.",
        "ru": "Здравствуйте!\n\nСегодня: срок по {due_today} задачам, просрочено {overdue}, возвращено на доработку {returned}.",
        "en": "Good morning!\n\nToday: {due_today} tasks due, {overdue} overdue, {returned} returned for corrections.",
    },
    "weekly_summary": {
        "uz": "Haftalik xulosa: {completed} ta vazifa bajarildi, {active} ta faol, {overdue} ta muddati o‘tgan.",
        "ru": "Итоги недели: выполнено {completed}, активных {active}, просрочено {overdue}.",
        "en": "Weekly summary: {completed} completed, {active} active, {overdue} overdue.",
    },
}


def t(key, lang="uz", **params):
    entry = MESSAGES.get(key) or MESSAGES["generic"]
    text = entry.get(lang) or entry["uz"]
    try:
        return text.format(**params)
    except (KeyError, IndexError):
        return text
