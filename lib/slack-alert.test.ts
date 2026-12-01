import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeSlackText, sendSlackAlert } from "./slack-alert";

const WEBHOOK = "https://hooks.slack.com/services/T000/B000/very-secret-token";
let logs: string[];

beforeEach(() => {
  logs = [];
  const record = (line: unknown) => logs.push(String(line));
  vi.spyOn(console, "info").mockImplementation(record);
  vi.spyOn(console, "warn").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  process.env.LOGIN_ALERT_SLACK_WEBHOOK_URL = WEBHOOK;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.LOGIN_ALERT_SLACK_WEBHOOK_URL;
});

describe("sendSlackAlert", () => {
  it("posts the text to the dedicated webhook", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendSlackAlert("hello", { alert: "test" })).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(WEBHOOK, expect.objectContaining({ method: "POST", body: JSON.stringify({ text: "hello" }) }));
  });

  it("does not use the GitHub Actions SLACK_WORKFLOW_URL", async () => {
    delete process.env.LOGIN_ALERT_SLACK_WEBHOOK_URL;
    process.env.SLACK_WORKFLOW_URL = "https://hooks.slack.com/workflows/other";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendSlackAlert("hello", { alert: "test" })).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs.join()).toContain("slack.not_configured");
    delete process.env.SLACK_WORKFLOW_URL;
  });

  it("logs HTTP and network failures without throwing or leaking the webhook URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("no", { status: 500 })).mockRejectedValueOnce(new Error("timeout")));

    await expect(sendSlackAlert("a", { alert: "test" })).resolves.toBe(false);
    await expect(sendSlackAlert("b", { alert: "test" })).resolves.toBe(false);

    expect(logs.filter((line) => line.includes("slack.send_failed"))).toHaveLength(2);
    expect(logs.join()).not.toContain("very-secret-token");
  });

  it("escapes Slack control characters", () => {
    expect(escapeSlackText("<!channel> & <https://evil|click>")).toBe("&lt;!channel&gt; &amp; &lt;https://evil|click&gt;");
  });
});
