// Phase 3: Google Sheets CSV import — parser correctness and the
// header-mapped contact upsert flow.

vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));

import { createServer, type IncomingMessage, type RequestOptions, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  integrationFindFirst: vi.fn(),
  integrationUpdate: vi.fn(),
  contactFindUnique: vi.fn(),
  contactCreate: vi.fn(),
  contactUpdate: vi.fn(),
  lookup: vi.fn(),
  https: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    integration: {
      findFirst: mocks.integrationFindFirst,
      update: mocks.integrationUpdate,
    },
    contact: {
      findUnique: mocks.contactFindUnique,
      create: mocks.contactCreate,
      update: mocks.contactUpdate,
    },
  },
}));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.https }));

import { parseCsv, syncGoogleSheetContacts } from "./googleSheetsSync.service";

describe("parseCsv", () => {
  it("parses plain rows", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas and escaped quotes", () => {
    expect(parseCsv('name,note\n"K, Asha","said ""hi"""')).toEqual([
      ["name", "note"],
      ["K, Asha", 'said "hi"'],
    ]);
  });

  it("handles CRLF and skips blank lines", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("syncGoogleSheetContacts", () => {
  let server: Server;
  let origin: string;
  let body: string | Buffer;
  let status: number;
  let encoding: string | undefined;
  const paths: string[] = [];
  const address = { address: "93.184.216.34", family: 4 };

  beforeAll(async () => {
    server = createServer((request, response) => {
      paths.push(request.url!);
      switch (request.url) {
        case "/redirect-private":
          response.writeHead(302, { Location: `${origin}/private` }).end();
          return;
        case "/redirect-relative":
          response.writeHead(302, { Location: "/redirect-absolute" }).end();
          return;
        case "/redirect-absolute":
          response.writeHead(303, { Location: "https://export.example.test/data" }).end();
          return;
        case "/redirect-loop":
          response.writeHead(307, { Location: "/redirect-loop" }).end();
          return;
        case "/slow":
          response.write("name,phone\n");
          return;
        default:
          if (encoding) response.setHeader("Content-Encoding", encoding);
          response.writeHead(status).end(body);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const listener = server.address();
    if (!listener || typeof listener === "string") throw new Error("Loopback CSV fixture failed to start.");
    origin = `http://127.0.0.1:${listener.port}`;

    const { request } = await vi.importActual<typeof import("node:http")>("node:http");
    mocks.https.mockImplementation((url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void) => {
      const connectedAddress = vi.fn();
      options.lookup!(url.hostname, { all: true }, connectedAddress);
      expect(connectedAddress).toHaveBeenCalledWith(null, [address]);
      // Keep the fixture local while verifying the actual socket lookup is pinned.
      return request(`${origin}${url.pathname}${url.search}`, { ...options, lookup: undefined }, callback);
    });
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    vi.clearAllMocks();
    paths.length = 0;
    body = "name,phone\nAsha,+919999988888\n";
    status = 200;
    encoding = undefined;
    mocks.lookup.mockResolvedValue([address]);
    setCsvPath("/pub?output=csv");
    mocks.integrationUpdate.mockResolvedValue({});
    mocks.contactFindUnique.mockResolvedValue(null);
    mocks.contactCreate.mockResolvedValue({});
    mocks.contactUpdate.mockResolvedValue({});
  });

  function setCsvPath(path: string) {
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1",
      provider: "GOOGLE_SHEETS",
      config: { csvUrl: `https://docs.google.com${path}` },
    });
  }

  it("creates contacts from mapped columns", async () => {
    body = "Name,Phone,Email,Tags\nAsha,+91 99999 88888,asha@x.com,vip;lead\n,badphone,,\n";

    const result = await syncGoogleSheetContacts("t1", "int-1");

    expect(result).toEqual({ rows: 2, created: 1, updated: 0, skipped: 1 });
    expect(mocks.contactCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "t1",
        phoneNumber: "+919999988888",
        name: "Asha",
        email: "asha@x.com",
        tags: ["vip", "lead"],
        source: "GOOGLE_SHEETS",
      }),
    });
    // Success stamps lastSyncedAt and clears errors.
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CONNECTED", error: null }),
      }),
    );
  });

  it("merges tags into existing contacts", async () => {
    body = "phone,tags\n+919999988888,newsletter\n";
    mocks.contactFindUnique.mockResolvedValue({ id: "c-1", tags: ["vip"] });

    const result = await syncGoogleSheetContacts("t1", "int-1");

    expect(result.updated).toBe(1);
    expect(mocks.contactUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tags: ["vip", "newsletter"] }),
      }),
    );
  });

  it("400s when the sheet has no phone column", async () => {
    body = "name,email\nAsha,a@x.com\n";
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("marks the integration ERROR when the fetch fails", async () => {
    status = 404;
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "ERROR" }),
      }),
    );
  });

  it("rejects a redirect to a private address before requesting the target", async () => {
    setCsvPath("/redirect-private");
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toThrow(/only to public IP/i);
    expect(paths).toEqual(["/redirect-private"]);
    expect(mocks.contactCreate).not.toHaveBeenCalled();
  });

  it("follows public relative and cross-host redirects with a fresh pinned lookup", async () => {
    setCsvPath("/redirect-relative");
    body = gzipSync(body);
    encoding = "gzip";
    await expect(syncGoogleSheetContacts("t1", "int-1")).resolves.toMatchObject({ created: 1 });
    expect(paths).toEqual(["/redirect-relative", "/redirect-absolute", "/data"]);
    expect(mocks.lookup.mock.calls.map(([hostname]) => hostname)).toEqual([
      "docs.google.com", "docs.google.com", "export.example.test",
    ]);
  });

  it("rechecks DNS before following a redirect to the same hostname", async () => {
    setCsvPath("/redirect-relative");
    mocks.lookup.mockResolvedValueOnce([address]).mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toThrow(/only to public IP/i);
    expect(paths).toEqual(["/redirect-relative"]);
    expect(mocks.contactCreate).not.toHaveBeenCalled();
  });

  it("stops following a redirect loop", async () => {
    setCsvPath("/redirect-loop");
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toThrow(/redirected too many times/i);
    expect(paths).toHaveLength(6);
    expect(mocks.contactCreate).not.toHaveBeenCalled();
  });

  it.each(["plain", "gzip"])("rejects a %s UTF-8 body that expands beyond 5 MiB", async (format) => {
    body = `name,phone,note\nAsha,+919999988888,${"é".repeat(3 * 1024 * 1024)}`;
    if (format === "gzip") {
      body = gzipSync(body);
      encoding = "gzip";
    }
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toThrow(/5 MB import limit/i);
    expect(mocks.contactCreate).not.toHaveBeenCalled();
  });

  it.each(["dns", "body"])("stops waiting for the %s when the download deadline expires", async (stage) => {
    if (stage === "dns") mocks.lookup.mockImplementationOnce(() => new Promise(() => {}));
    else setCsvPath("/slow");
    const realTimeout = AbortSignal.timeout;
    const shortenTimeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(250));
    try {
      await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toThrow(/timed out/i);
      expect(paths).toEqual(stage === "dns" ? [] : ["/slow"]);
      expect(mocks.contactCreate).not.toHaveBeenCalled();
    } finally {
      shortenTimeout.mockRestore();
    }
  });

  it("400s when csvUrl is not configured", async () => {
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1",
      provider: "GOOGLE_SHEETS",
      config: {},
    });
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
