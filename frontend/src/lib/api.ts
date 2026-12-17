/** Thin fetch wrapper: session cookie auth + Django CSRF header. All permission checks live on the server. */

const BASE = "/api/v1/";

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, data: unknown, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.status = status;
    this.data = data;
  }
  /** Field errors as { field: "message" } for forms. */
  get fields(): Record<string, string> {
    const out: Record<string, string> = {};
    if (this.data && typeof this.data === "object") {
      for (const [k, v] of Object.entries(this.data as Record<string, unknown>)) {
        if (k === "detail" || k === "code") continue;
        out[k] = Array.isArray(v) ? String(v[0]) : typeof v === "object" ? JSON.stringify(v) : String(v);
      }
    }
    return out;
  }
  get detail(): string | undefined {
    const d = (this.data as { detail?: unknown })?.detail;
    return typeof d === "string" ? d : undefined;
  }
}

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

let csrfPromise: Promise<void> | null = null;
export async function ensureCsrf(force = false) {
  if (!force && readCookie("tracking_csrftoken")) return;
  if (!csrfPromise || force) {
    csrfPromise = fetch(BASE + "auth/csrf/", { credentials: "same-origin" }).then(() => undefined);
  }
  await csrfPromise;
}

type Query = Record<string, string | number | boolean | null | undefined | (string | number)[]>;

export function qs(params?: Query): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    sp.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = sp.toString();
  return s ? "?" + s : "";
}

export async function request<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
  opts: { query?: Query; onUploadProgress?: (pct: number) => void } = {},
): Promise<T> {
  const url = BASE + path.replace(/^\//, "") + qs(opts.query);
  const unsafe = !["GET", "HEAD"].includes(method);
  if (unsafe) await ensureCsrf();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (unsafe) headers["X-CSRFToken"] = readCookie("tracking_csrftoken") ?? "";
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

  if (isForm && opts.onUploadProgress) {
    return xhrUpload<T>(method, url, body as FormData, headers, opts.onUploadProgress);
  }

  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });
  return handle<T>(res);
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    if (res.status === 401 || (res.status === 403 && isAuthError(data))) {
      window.dispatchEvent(new CustomEvent("tracking:unauthorized"));
    }
    throw new ApiError(res.status, data, (data as { detail?: string })?.detail);
  }
  return data as T;
}

function isAuthError(data: unknown) {
  const code = (data as { code?: string })?.code;
  return code === "not_authenticated" || code === "authentication_failed";
}

function xhrUpload<T>(method: string, url: string, body: FormData, headers: Record<string, string>, onProgress: (p: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.withCredentials = true;
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data: unknown = xhr.responseText;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not json */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, data, (data as { detail?: string })?.detail));
    };
    xhr.onerror = () => reject(new ApiError(0, null, "Network error"));
    xhr.send(body);
  });
}

export const api = {
  get: <T = unknown>(path: string, query?: Query) => request<T>("GET", path, undefined, { query }),
  post: <T = unknown>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  patch: <T = unknown>(path: string, body: unknown) => request<T>("PATCH", path, body),
  put: <T = unknown>(path: string, body: unknown) => request<T>("PUT", path, body),
  del: <T = unknown>(path: string, body?: unknown) => request<T>("DELETE", path, body),
  upload: <T = unknown>(path: string, form: FormData, onProgress?: (p: number) => void) =>
    request<T>("POST", path, form, { onUploadProgress: onProgress }),
};

/** Download through an authenticated request and hand the blob to the browser (no public URLs). */
export async function downloadFile(path: string, fallbackName = "download", query?: Query) {
  const res = await fetch(BASE + path.replace(/^\//, "") + qs(query), { credentials: "same-origin" });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename\*=UTF-8''([^;]+)/) ?? cd.match(/filename="?([^";]+)"?/);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.detail) return err.detail;
    const f = Object.values(err.fields);
    if (f.length) return f.join(" ");
    if (err.status === 0) return fallback;
  }
  return fallback;
}
