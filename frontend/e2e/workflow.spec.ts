/**
 * Main end-to-end scenario (product brief §65) against the real backend and a fresh seeded database.
 * Seed users (development only): director, malika (Employee 1), javohir (Employee 2), zarina (unauthorized).
 */
import { expect, test, type Browser, type Page } from "@playwright/test";

const PASSWORD = "Tracking2026!";
const DIRECTOR = "director@tracking.local";
const EMP1 = "malika@tracking.local"; // Malika Yusupova
const EMP2 = "javohir@tracking.local"; // Javohir Tursunov
const OUTSIDER = "zarina@tracking.local";

const pdf = (text: string) => ({ name: "natija.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF`) });

async function login(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Kirish" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  return page;
}

/** Authenticated JSON call from inside the page (session cookie + CSRF header), i.e. the real API. */
async function apiCall<T = unknown>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = document.cookie.match(/tracking_csrftoken=([^;]+)/)?.[1] ?? "";
      const r = await fetch(`/api/v1/${path}`, {
        method,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRFToken": decodeURIComponent(token) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await r.text();
      return { status: r.status, data: text ? JSON.parse(text) : null };
    },
    { method, path, body },
  );
}

const resultInput = (page: Page) => page.locator('div:has(> div > h3:has-text("Natija hujjatlari")) input[type=file]');

test("director → executor → supervisor → director workflow with corrections, reporting and access control", async ({ browser }) => {
  const title = `E2E choraklik tahlil ${Date.now()}`;

  // 1–6. Director creates the task, assigns Employee 1, Employee 2 as supervisor, deadline, supporting document.
  const director = await login(browser, DIRECTOR);
  const before = (await apiCall<{ counts: { completed: number } }>(director, "GET", "dashboard/")).data.counts.completed;
  await director.keyboard.press("n");
  const dialog = director.getByRole("dialog");
  await dialog.locator("#t-title").fill(title);
  await dialog.locator("#t-exec").selectOption({ label: "Malika Yusupova — Bosh mutaxassis" });
  await dialog.locator("#t-due").fill("2030-06-28T18:00");
  await dialog.getByRole("button", { name: "Qo‘shimcha sozlamalar" }).click();
  await dialog.locator("#t-sup").selectOption({ label: "Javohir Tursunov — Yetakchi mutaxassis" });
  await dialog.locator("#t-cl").fill("Ma’lumotlarni yig‘ish\nJadvalni tayyorlash");
  await dialog.locator('input[type=file]').setInputFiles({ name: "topshiriq.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% brief\n%%EOF") });
  await dialog.getByRole("button", { name: "Yaratish" }).click();
  await expect(director).toHaveURL(/\/tasks\/TRK-\d{4}-\d{5}$/);
  const code = director.url().split("/").pop()!;
  await expect(director.getByRole("heading", { name: title })).toBeVisible();
  await expect(director.getByText("topshiriq", { exact: true })).toBeVisible(); // supporting doc linked

  // 7–11. Employee 1 adds it to the weekly plan, starts, completes the checklist, uploads a result, submits.
  const emp1 = await login(browser, EMP1);
  const plan = (await apiCall<{ id: number }>(emp1, "GET", "weekly-plans/")).data;
  expect((await apiCall(emp1, "POST", `weekly-plans/${plan.id}/items/`, { task: code })).status).toBe(201);
  await emp1.goto(`/tasks/${code}`);
  await emp1.getByRole("button", { name: "Ishni boshlash" }).click();
  await expect(emp1.getByText("Bajarilmoqda").first()).toBeVisible();
  for (const box of await emp1.getByRole("checkbox").all()) {
    await box.click();
    await expect(box).toHaveAttribute("aria-checked", "true");
  }
  await expect(emp1.getByText("2 / 2 band bajarildi").first()).toBeVisible();
  await resultInput(emp1).setInputFiles(pdf("v1"));
  await expect(emp1.getByText("natija", { exact: true })).toBeVisible();
  await emp1.getByRole("button", { name: "Natijani topshirish" }).click();
  await emp1.getByRole("dialog").getByRole("button", { name: "Natijani topshirish" }).click();
  await expect(emp1.getByText("Tekshiruvda").first()).toBeVisible();

  // 12–13. Employee 2 (supervisor) reviews and requests corrections.
  const emp2 = await login(browser, EMP2);
  await emp2.goto(`/tasks/${code}`);
  await emp2.getByRole("button", { name: "Qayta ishlashga qaytarish" }).click();
  await emp2.getByRole("dialog").locator("#wf-text").fill("Jadvalda 3-chorak ustuni yetishmayapti.");
  await emp2.getByRole("dialog").getByRole("button", { name: "Qayta ishlashga qaytarish" }).click();
  await expect(emp2.getByText("Qayta ishlashga yuborilgan").first()).toBeVisible();

  // 14–15. Employee 1 sees the reason, uploads a corrected version (v2) and resubmits.
  await emp1.reload();
  await expect(emp1.getByText("Jadvalda 3-chorak ustuni yetishmayapti.").first()).toBeVisible();
  await emp1.locator('li:has-text("natija")').getByRole("button", { name: "Yangi versiya yuklash" }).click();
  await emp1.locator('li:has-text("natija") input[type=file]').setInputFiles(pdf("v2 corrected"));
  await expect(emp1.getByRole("button", { name: "v2" })).toBeVisible();
  await emp1.getByRole("button", { name: "Natijani topshirish" }).click();
  await emp1.getByRole("dialog").getByRole("button", { name: "Natijani topshirish" }).click();
  await expect(emp1.getByText("Tekshiruvda").first()).toBeVisible();

  // 16. Employee 2 accepts.
  await emp2.reload();
  await emp2.getByRole("button", { name: "Natijani qabul qilish" }).first().click();
  await emp2.getByRole("dialog").getByRole("button", { name: "Natijani qabul qilish" }).click();
  await expect(emp2.getByText("Tasdiqlash kutilmoqda").first()).toBeVisible();

  // 17–18. Director approves the final submission; the task is completed.
  await director.reload();
  await director.getByRole("button", { name: "Natijani tasdiqlash" }).click();
  await director.getByRole("dialog").getByRole("button", { name: "Natijani tasdiqlash" }).click();
  await expect(director.getByText("Bajarilgan").first()).toBeVisible();

  const task = (await apiCall<{ status: string; submissions: { number: number; decision: string; documents: { number: number }[] }[] }>(director, "GET", `tasks/${code}/`)).data;
  expect(task.status).toBe("completed");
  const subs = [...task.submissions].sort((a, b) => a.number - b.number);
  expect(subs.map((s) => s.decision)).toEqual(["changes_requested", "approved"]);
  expect(subs[0].documents[0].number).toBe(1); // original submission preserved with v1
  expect(subs[1].documents[0].number).toBe(2); // approval references exactly v2

  // 19. Dashboard updates.
  const after = (await apiCall<{ counts: { completed: number } }>(director, "GET", "dashboard/")).data.counts.completed;
  expect(after).toBe(before + 1);

  // 20. Weekly plan progress reflects the linked task.
  const plan2 = (await apiCall<{ items: { task: { code: string } | null; effective_state: string }[] }>(emp1, "GET", "weekly-plans/")).data;
  expect(plan2.items.find((i) => i.task?.code === code)?.effective_state).toBe("done");

  // 21. Director generates a report through the UI.
  await director.goto("/reports");
  const download = director.waitForEvent("download");
  await director.getByRole("button", { name: "Hisobot yaratish" }).click();
  expect((await download).suggestedFilename()).toMatch(/^division_.*\.pdf$/);

  // 22. Audit history contains the workflow.
  const taskId = (task as unknown as { id: number }).id;
  const audit = (await apiCall<{ results: { action: string; resource_id: string }[] }>(director, "GET", `audit/?q=${taskId}`)).data.results;
  const actions = audit.filter((a) => a.resource_id === String(taskId)).map((a) => a.action);
  expect(actions).toContain("task.create");
  expect(actions).toContain("task.status");
  expect(actions).toContain("task.approve");

  // 23–24. An unauthorized employee tries to open a restricted document: denied in UI and API.
  const docs = (await apiCall<{ results: { code: string; visibility: string; current_version: { id: number } }[] }>(director, "GET", "documents/?page_size=200")).data.results;
  const secret = docs.find((d) => d.visibility === "restricted")!;
  expect(secret).toBeTruthy();
  const outsider = await login(browser, OUTSIDER);
  await outsider.goto(`/documents/${secret.code}`);
  await expect(outsider.getByText("Hujjat topilmadi yoki sizda ruxsat yo‘q")).toBeVisible();
  expect((await apiCall(outsider, "GET", `document-versions/${secret.current_version.id}/download/`)).status).toBe(404);
});
