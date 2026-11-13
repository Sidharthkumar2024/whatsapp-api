import { beforeEach, describe, expect, it, vi } from "vitest";
import { previewConnectedContactSheet, previewPublicContactSheet } from "./contactSheetPreview.service";

const mocks = vi.hoisted(() => ({ request: vi.fn(), integration: vi.fn(), credential: vi.fn() }));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: { integration: { findFirst: mocks.integration } },
}));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: mocks.request }));
vi.mock("./integrationCredential.service", () => ({ getConnectorCredential: mocks.credential }));

const shared = "https://docs.google.com/spreadsheets/d/example_sheet_123456/edit#gid=42";
const published = "https://docs.google.com/spreadsheets/d/e/published_sheet_123456/pubhtml?gid=15";
const goodCsv = { status: 200, contentType: "text/csv; charset=utf-8", body: '\uFEFFName,Phone\r\n"Pat, Example",+12025550101' };

beforeEach(() => vi.resetAllMocks());

describe("shared contact sheets", () => {
  it("derives a Google CSV download URL from the sheet ID and tab, and reads quoted cells", async () => {
    mocks.request.mockResolvedValue(goodCsv);
    await expect(previewPublicContactSheet(shared)).resolves.toEqual({ rows: [["Name", "Phone"], ["Pat, Example", "+12025550101"]] });
    expect(mocks.request).toHaveBeenCalledWith("https://docs.google.com/spreadsheets/d/example_sheet_123456/export?format=csv&gid=42", expect.objectContaining({
      headers: { accept: "text/csv" }, maxResponseBytes: 2 * 1024 * 1024, redirect: "manual",
    }));
  });

  it("uses the public export endpoint for published links and allows Google's Sheets CDN redirect", async () => {
    const redirect = "https://doc-a1b2-spreadsheets.googleusercontent.com/export/path";
    mocks.request.mockResolvedValueOnce({ status: 302, location: redirect }).mockResolvedValueOnce(goodCsv);
    await previewPublicContactSheet(published);
    expect(mocks.request.mock.calls.map(([url]) => url)).toEqual([
      "https://docs.google.com/spreadsheets/d/e/published_sheet_123456/pub?output=csv&gid=15&single=true", redirect,
    ]);
  });

  it.each([
    "http://docs.google.com/spreadsheets/d/example_sheet_123456/edit",
    "https://docs.google.com@evil.example/spreadsheets/d/example_sheet_123456/edit",
    "https://evil.example/spreadsheets/d/example_sheet_123456/edit",
    "https://docs.google.com/spreadsheets/d/example_sheet_123456/edit?gid=not-a-tab",
  ])("rejects unsafe links before making a request (%s)", async (url) => {
    await expect(previewPublicContactSheet(url)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("rejects login HTML and refuses redirects outside the Sheets CDN", async () => {
    mocks.request.mockResolvedValueOnce({ status: 302, location: "https://accounts.google.com/ServiceLogin" });
    await expect(previewPublicContactSheet(shared)).rejects.toThrow("private sheet");
    expect(mocks.request).toHaveBeenCalledTimes(1);
    mocks.request.mockResolvedValueOnce({ status: 200, contentType: "text/html", body: "<html>Log in</html>" });
    await expect(previewPublicContactSheet(shared)).rejects.toThrow("private sheet");
  });

  it("rejects oversized rows rather than silently dropping part of the import", async () => {
    mocks.request.mockResolvedValueOnce({ ...goodCsv, body: `Phone\n${"+12025550101\n".repeat(1_001)}` });
    await expect(previewPublicContactSheet(shared)).rejects.toThrow("1,000 data rows");
    mocks.request.mockResolvedValueOnce({ ...goodCsv, body: null });
    await expect(previewPublicContactSheet(shared)).rejects.toThrow("too large");
  });
});

describe("private contact sheets", () => {
  it("limits credential lookup to the workspace and a connected Google Sheets OAuth record", async () => {
    mocks.integration.mockResolvedValue(null);
    await expect(previewConnectedContactSheet("workspace", "other-tenant-connection")).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.integration).toHaveBeenCalledWith({
      where: { id: "other-tenant-connection", tenantId: "workspace", provider: "GOOGLE_SHEETS", authMethod: "OAUTH", status: "CONNECTED" },
      select: { id: true },
    });
    expect(mocks.credential).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("reads formatted rows with a fixed Google API destination and never follows a credentialed redirect", async () => {
    mocks.integration.mockResolvedValue({ id: "connection" });
    mocks.credential.mockResolvedValue({ provider: "GOOGLE_SHEETS", token: "fixture", config: { spreadsheetId: "example_sheet_123456" } });
    mocks.request.mockResolvedValueOnce({ status: 200, body: JSON.stringify({ values: [["Phone"], ["+12025550101"]] }) });
    await expect(previewConnectedContactSheet("workspace", "connection", "Contacts!A1:A2")).resolves.toEqual({ rows: [["Phone"], ["+12025550101"]] });
    expect(mocks.credential).toHaveBeenCalledWith("workspace", "connection");
    expect(mocks.request).toHaveBeenCalledWith("https://sheets.googleapis.com/v4/spreadsheets/example_sheet_123456/values/Contacts!A1%3AA2?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE", expect.objectContaining({
      headers: { accept: "application/json", authorization: "Bearer fixture" }, redirect: "manual",
    }));
    mocks.request.mockResolvedValueOnce({ status: 302, location: "https://evil.example" });
    await expect(previewConnectedContactSheet("workspace", "connection")).rejects.toThrow("could not read");
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });
});
