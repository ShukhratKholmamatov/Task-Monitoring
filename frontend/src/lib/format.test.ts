import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { addDays, dayDiff, dueInfo, fmtDate, fmtSize, fmtTime, fromLocalInput, isoDay, relTime, toLocalInput, weekStart } from "./format";

beforeAll(async () => {
  await i18n.changeLanguage("uz");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("division time zone (Asia/Tashkent, UTC+5)", () => {
  it("puts late-evening UTC instants on the next Tashkent day", () => {
    expect(isoDay("2026-03-31T19:30:00Z")).toBe("2026-04-01");
    expect(isoDay("2026-03-31T18:59:00Z")).toBe("2026-03-31");
  });

  it("formats times in Tashkent regardless of the machine zone", () => {
    expect(fmtTime("2026-06-10T04:05:00Z")).toBe("09:05");
  });

  it("round-trips datetime-local values", () => {
    const iso = fromLocalInput("2030-06-28T18:00");
    expect(iso).toBe("2030-06-28T18:00:00+05:00");
    expect(toLocalInput(iso)).toBe("2030-06-28T18:00");
    expect(fromLocalInput("")).toBeNull();
  });
});

describe("calendar-day arithmetic", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(dayDiff("2026-12-25", "2027-01-04")).toBe(10);
  });

  it("starts weeks on Monday", () => {
    expect(weekStart("2026-12-17")).toBe("2026-12-14"); // Thursday
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
});

describe("Uzbek phrasing (browsers lack uz Intl data)", () => {
  it("uses Uzbek month names", () => {
    expect(fmtDate("2025-02-03", { year: true })).toBe("3 fev 2025");
  });

  it("phrases relative times without Intl", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
    expect(relTime("2026-12-17T09:59:30Z")).toBe("hozirgina");
    expect(relTime("2026-12-17T09:20:00Z")).toBe("40 daqiqa oldin");
    expect(relTime("2026-12-17T05:00:00Z")).toBe("5 soat oldin");
    expect(relTime("2026-12-16T08:00:00Z")).toBe("kecha");
    expect(relTime("2026-12-13T08:00:00Z")).toBe("4 kun oldin");
  });
});

describe("dueInfo", () => {
  const now = new Date("2026-12-17T07:00:00Z"); // 12:00 in Tashkent

  it("trusts the server overdue flag and counts days", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(dueInfo({ due_at: "2026-12-14T13:00:00Z", status: "in_progress", is_overdue: true })).toEqual({ text: "3 kun kechikdi", tone: "danger" });
  });

  it("counts hours when overdue today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(dueInfo({ due_at: "2026-12-17T04:00:00Z", status: "in_progress", is_overdue: true })).toEqual({ text: "3 soat kechikdi", tone: "danger" });
  });

  it("does not call a past deadline overdue unless the server says so", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(dueInfo({ due_at: "2026-12-17T04:00:00Z", status: "under_review", is_overdue: false }).tone).toBe("warning");
  });

  it("labels completed tasks on time or late", () => {
    expect(dueInfo({ due_at: "2026-12-10T13:00:00Z", status: "completed", completed_at: "2026-12-10T12:00:00Z" }).tone).toBe("success");
    expect(dueInfo({ due_at: "2026-12-10T13:00:00Z", status: "completed", completed_at: "2026-12-11T12:00:00Z" }).tone).toBe("warning");
  });

  it("handles tasks without a deadline", () => {
    expect(dueInfo({ due_at: null, status: "new" })).toEqual({ text: "Muddatsiz", tone: "muted" });
    expect(dueInfo({ due_at: null, status: "new", task_type: "permanent" })).toEqual({ text: "Doimiy", tone: "muted" });
  });

  it("uses tomorrow and N-days phrasing ahead of the deadline", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(dueInfo({ due_at: "2026-12-18T13:00:00Z", status: "new" }).text).toBe("Ertaga");
    expect(dueInfo({ due_at: "2026-12-22T13:00:00Z", status: "new" }).text).toBe("5 kun qoldi");
  });
});

it("formats file sizes", () => {
  expect(fmtSize(512)).toBe("512 B");
  expect(fmtSize(2048)).toBe("2 KB");
  expect(fmtSize(5 * 1024 * 1024)).toBe("5.0 MB");
});
