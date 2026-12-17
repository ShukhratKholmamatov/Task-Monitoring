import { describe, expect, it } from "vitest";
import { ApiError, errorMessage, qs } from "./api";

describe("qs", () => {
  it("drops empty values and joins arrays", () => {
    expect(qs({ status: ["new", "in_progress"], q: "", page: 2, mine: false, x: null, y: undefined })).toBe("?status=new%2Cin_progress&page=2");
  });

  it("returns an empty string when nothing is set", () => {
    expect(qs()).toBe("");
    expect(qs({ q: "" })).toBe("");
  });
});

describe("errorMessage", () => {
  it("prefers the server detail, then field errors, then the fallback", () => {
    expect(errorMessage(new ApiError(409, { detail: "Status changed", code: "stale" }), "x")).toBe("Status changed");
    expect(errorMessage(new ApiError(400, { title: ["Required."], due_at: "Bad date" }), "x")).toBe("Required. Bad date");
    expect(errorMessage(new ApiError(0, null), "Offline")).toBe("Offline");
    expect(errorMessage(new Error("boom"), "Failed")).toBe("Failed");
  });
});
