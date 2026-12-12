export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

export async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: {
      Accept: "application/json",
      ...(body == null ? {} : { "Content-Type": "application/json" }),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || "Request failed", response.status, data.fields || {});
  return data;
}

let metaPromise;
export function meta() {
  if (!metaPromise) metaPromise = api("/api/meta");
  return metaPromise;
}

export async function teamOptions(blankLabel) {
  const { teams } = await api("/api/teams");
  return [{ value: "", label: blankLabel }, ...teams.map((team) => ({ value: String(team.id), label: team.name }))];
}
