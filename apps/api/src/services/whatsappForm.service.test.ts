import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  remove: vi.fn(),
  sync: vi.fn(),
  attributes: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    customAttribute: { findMany: mocks.attributes },
    whatsAppForm: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      updateMany: mocks.updateMany,
      delete: mocks.remove,
    },
  },
}));

// Publishing calls the Meta Flows API; stub it to "not configured" so these
// unit tests cover the local publish path (Meta sync is tested separately).
vi.mock("./whatsappFlowsApi.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./whatsappFlowsApi.service")>()),
  syncFormToMeta: mocks.sync,
}));

import { MetaFormPublicationUnconfirmed } from "./whatsappFlowsApi.service";
import {
  createForm,
  deleteForm,
  normalizeQuestions,
  normalizeScreens,
  setFormStatus,
  updateForm,
  validateForm,
  type FormQuestion,
} from "./whatsappForm.service";
import { buildFlowJson } from "./whatsappFlowJson";
import { FORM_STARTERS } from "../../../../apps/web/src/lib/formStarters";

describe("complete form library server validation", () => {
  it.each(FORM_STARTERS)("renders the $name starter through the real form validators", (starter) => {
    const screens = starter.screens ? normalizeScreens(starter.screens) : undefined;
    const questions = screens?.flatMap(screen => screen.questions) ?? normalizeQuestions(starter.questions);
    expect(validateForm(starter.name, questions)).toEqual([]);
    const json = buildFlowJson({ name: starter.name, description: starter.description, questions, screens });
    expect(json.screens.length).toBeGreaterThan(0);
    expect(json.screens[json.screens.length - 1].terminal).toBe(true);
    expect(JSON.stringify(json)).not.toContain("undefined");
    expect(mocks.sync).not.toHaveBeenCalled();
  });
});

describe("Nexadly software-service form drafts", () => {
  const bundle = JSON.parse(readFileSync(new URL("../fixtures/nexadly-drafts/drafts.json", import.meta.url), "utf8")) as {
    forms: Array<{ name: string; description: string; screens: Array<{ id: string; title: string; buttonLabel: string; questions: unknown }> }>;
  };
  it.each(bundle.forms)("validates and renders $name without publishing", (form) => {
    const screens = normalizeScreens(form.screens);
    const questions = screens.flatMap(screen => screen.questions);
    expect(validateForm(form.name, questions)).toEqual([]);
    expect(questions.some(question => question.type === "PASSWORD")).toBe(false);
    const json = buildFlowJson({ ...form, screens, questions });
    expect(json.screens.map(screen => screen.id)).toEqual(screens.map(screen => screen.id));
    expect(json.screens.at(-1)?.terminal).toBe(true);
    expect(JSON.stringify(json)).not.toContain("undefined");
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

function dbForm(overrides: Record<string, unknown> = {}) {
  return {
    id: "f1",
    tenantId: "t1",
    name: "Lead form",
    description: null,
    status: "DRAFT",
    questions: [],
    metaFlowId: null,
    createdAt: new Date("2026-06-27T00:00:00.000Z"),
    updatedAt: new Date("2026-06-27T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sync.mockResolvedValue({ skipped: "not_configured" });
});

const questions = [{ id: "q1", type: "SHORT_ANSWER", label: "Name", required: true }];

function formStore(initial = dbForm({ questions })) {
  let current = initial;
  type Where = {
    id: string;
    tenantId: string;
    metaFlowId?: string | null;
    status?: string | { in: string[] };
    AND?: { status: string };
    updatedAt?: Date;
    questions?: { equals: unknown };
  };
  const matches = (where: Where) =>
    where.id === current.id && where.tenantId === current.tenantId &&
    (!("metaFlowId" in where) || where.metaFlowId === current.metaFlowId) &&
    (!where.status || (typeof where.status === "string" ? where.status === current.status : where.status.in.includes(current.status))) &&
    (!where.AND || where.AND.status === current.status) &&
    (!where.updatedAt || where.updatedAt.getTime() === current.updatedAt.getTime()) &&
    (!where.questions || JSON.stringify(where.questions.equals) === JSON.stringify(current.questions));
  const apply = (data: Record<string, unknown>) => {
    current = { ...current, ...data, updatedAt: new Date(current.updatedAt.getTime() + 1) };
    return current;
  };
  mocks.findFirst.mockImplementation(({ where }) => matches(where) ? current : null);
  mocks.update.mockImplementation(async ({ where, data }) => {
    if (!matches(where)) throw { code: "P2025" };
    return apply(data);
  });
  mocks.updateMany.mockImplementation(async ({ where, data }) => {
    if (!matches(where)) return { count: 0 };
    apply(data);
    return { count: 1 };
  });
  mocks.remove.mockImplementation(async ({ where }) => {
    if (!matches(where)) throw { code: "P2025" };
    return current;
  });
  return () => current;
}

describe("normalizeQuestions", () => {
  it("drops unknown types and gives choice questions an options array", () => {
    const qs = normalizeQuestions([
      { type: "short_answer", label: " Name " },
      { type: "BOGUS", label: "x" },
      { type: "DROPDOWN", label: "City", options: ["A", "a", "B", ""] },
      { type: "NUMBER", label: "Age", options: ["ignored"] },
    ]);
    expect(qs.map((q) => q.type)).toEqual(["SHORT_ANSWER", "DROPDOWN", "NUMBER"]);
    expect(qs[0].label).toBe("Name");
    expect(qs[0].id).toBeTruthy();
    expect(qs[1].options).toEqual(["A", "B"]); // deduped, blanks dropped
    expect(qs[2].options).toBeUndefined(); // non-choice has no options
  });
});

describe("validateForm", () => {
  const q = (over: Partial<FormQuestion> = {}): FormQuestion => ({
    id: "q",
    type: "SHORT_ANSWER",
    label: "Name",
    required: false,
    ...over,
  });

  it("passes a valid form", () => {
    expect(validateForm("Lead", [q()])).toEqual([]);
  });
  it("refuses to ask for card, bank, ID or one-time code details", () => {
    const ask = (label: string) => validateForm("Lead", [{ id: "q", type: "SHORT_ANSWER", label, required: true }]);
    for (const label of ["Aadhaar number", "Credit card number", "Enter the OTP", "PAN card", "Bank account details"]) expect(ask(label)[0]).toMatch(/does not allow/);
    for (const label of ["Loyalty card number", "Last 4 digits of your credit card number", "Pan size", "Describe the issue. Do not share an OTP", "Order number"]) expect(ask(label)).toEqual([]);
  });

  it("requires a name and at least one question", () => {
    const errs = validateForm("", []);
    expect(errs).toContain("Form name is required.");
    expect(errs).toContain("Add at least one question.");
  });
  it("flags a missing label and choice questions with <2 options", () => {
    const errs = validateForm("Lead", [
      q({ label: "" }),
      q({ type: "DROPDOWN", label: "City", options: ["only"] }),
    ]);
    expect(errs.some((e) => /Question 1 needs a label/.test(e))).toBe(true);
    expect(errs.some((e) => /at least 2 options/.test(e))).toBe(true);
  });
});

describe("createForm / updateForm / setFormStatus", () => {
  it("normalizes questions on create", async () => {
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbForm(a.data));
    const f = await createForm("t1", {
      name: "Lead",
      questions: [{ type: "EMAIL", label: "Email" }, { type: "NOPE" }],
    });
    expect(f.questions).toHaveLength(1);
    expect(f.questions[0].type).toBe("EMAIL");
  });

  it("editing a locally published form reverts it to DRAFT", async () => {
    formStore(dbForm({ status: "PUBLISHED" }));
    const f = await updateForm("t1", "f1", { questions: [{ type: "SHORT_ANSWER", label: "Q" }] });
    expect(f.status).toBe("DRAFT");
  });

  it("saves an explicit, compatible mapping to a contact attribute in the same tenant", async () => {
    mocks.attributes.mockResolvedValue([{ id: "preferred_date", type: "DATE" }]);
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbForm(a.data));
    const questions = [{ id: "date", type: "DATE", label: "Preferred date", contactAttributeId: "preferred_date" }];
    const saved = await createForm("t1", { name: "Booking", questions });
    expect(saved.questions).toMatchObject(questions);
    expect(mocks.attributes).toHaveBeenCalledWith({
      where: { tenantId: "t1", appliesTo: "CONTACT", id: { in: ["preferred_date"] } },
      select: { id: true, type: true },
    });
  });

  it("rejects missing, incompatible and repeated mappings before saving", async () => {
    const mapping = { id: "date", type: "DATE", label: "Preferred date", contactAttributeId: "date_field" };
    mocks.attributes.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "date_field", type: "TEXT" }]);
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(createForm("t1", { name: "Booking", questions: [mapping] })).rejects.toThrow("compatible contact custom field");
    }
    await expect(createForm("t1", { name: "Booking", questions: [mapping, { ...mapping, id: "second" }] }))
      .rejects.toThrow("only one question");
    await expect(createForm("t1", { name: "Booking", questions: [mapping, { ...mapping, contactAttributeId: undefined }] }))
      .rejects.toThrow("unique response keys");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("blocks publishing a draft whose mapping target disappeared, and unlocks it for correction", async () => {
    formStore(dbForm({ questions: [{ ...questions[0], contactAttributeId: "deleted" }] }));
    mocks.attributes.mockResolvedValue([]);
    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow("compatible contact custom field");
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "DRAFT" } }));
  });

  it("keeps screen order in storage, protects it from a legacy writer, and publishes the same screens", async () => {
    const form = formStore();
    const second = { id: "slot", type: "DATE", label: "Preferred date", required: true };
    const screens = [{ id: "DETAILS", title: "Details", questions }, { id: "BOOKING", title: "Booking", questions: [second] }];
    await expect(updateForm("t1", "f1", { screens })).resolves.toMatchObject({ screens, questions: [...questions, second] });
    expect(form().questions).toEqual({ screens });
    await expect(updateForm("t1", "f1", { questions })).rejects.toMatchObject({ statusCode: 409 });
    await expect(updateForm("t2", "f1", { screens })).rejects.toMatchObject({ statusCode: 404 });
    await expect(setFormStatus("t1", "f1", true)).resolves.toMatchObject({ screens, status: "PUBLISHED" });
    expect(mocks.sync).toHaveBeenCalledWith("t1", expect.objectContaining({ screens }));
  });

  it("prevents publishing when two screens would overwrite one answer key", async () => {
    const screens = [
      { id: "DETAILS", title: "Details", questions: [{ ...questions[0], id: "answer-one" }] },
      { id: "BOOKING", title: "Booking", questions: [{ ...questions[0], id: "answer_one" }] },
    ];
    const form = formStore(dbForm({ questions: { screens } }));
    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow(/shares a response key/);
    expect(form().status).toBe("DRAFT");
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("keeps a legacy draft editable when two questions would share a response key", async () => {
    const form = formStore(dbForm({ questions: [
      { ...questions[0], id: "first-name", label: "First name" },
      { ...questions[0], id: "first_name", label: "Full name" },
    ] }));

    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow(/shares a response key/);
    expect(form().status).toBe("DRAFT");
    expect(mocks.sync).not.toHaveBeenCalled();

    await updateForm("t1", "f1", { questions });
    await expect(setFormStatus("t1", "f1", true)).resolves.toMatchObject({ status: "PUBLISHED" });
  });

  it("refuses to publish an invalid form", async () => {
    const form = formStore(dbForm({ questions: [] }));
    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow(/at least one question/i);
    expect(form().status).toBe("DRAFT");
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("publishes locally and can later publish a new Meta asset", async () => {
    formStore();
    await expect(setFormStatus("t1", "f1", true)).resolves.toMatchObject({ status: "PUBLISHED", metaFlowId: null });
    mocks.sync.mockResolvedValueOnce({ metaFlowId: "meta-new" });
    await expect(setFormStatus("t1", "f1", true)).resolves.toMatchObject({ status: "PUBLISHED", metaFlowId: "meta-new" });
    expect(mocks.sync).toHaveBeenLastCalledWith("t1", expect.objectContaining({ questions }));
  });

  it.each(["PUBLISHED", "DRAFT"])("protects a Meta-linked %s and its original questions", async (status) => {
    const form = formStore(dbForm({ status, metaFlowId: "meta-existing", questions }));

    await expect(updateForm("t1", "f1", { name: "Wrong" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(deleteForm("t1", "f1")).rejects.toMatchObject({ statusCode: 409 });
    await expect(setFormStatus("t1", "f1", false)).rejects.toMatchObject({ statusCode: 409 });
    if (status === "PUBLISHED") {
      await expect(setFormStatus("t1", "f1", true)).resolves.toMatchObject({ metaFlowId: "meta-existing" });
    } else {
      await expect(setFormStatus("t1", "f1", true)).rejects.toMatchObject({ statusCode: 409 });
    }

    expect(form()).toMatchObject({ status, name: "Lead form", metaFlowId: "meta-existing", questions });
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("holds a tenant-scoped publication claim through the Meta response", async () => {
    const form = formStore();
    let finishSync!: (value: { metaFlowId: string }) => void;
    const providerResult = new Promise<{ metaFlowId: string }>((resolve) => { finishSync = resolve; });
    mocks.sync.mockReturnValueOnce(providerResult);
    const publish = setFormStatus("t1", "f1", true);
    await vi.waitFor(() => expect(mocks.sync).toHaveBeenCalledTimes(1));

    try {
      expect(form().status).toBe("PUBLISHING");
      await expect(updateForm("t1", "f1", { questions: [] })).rejects.toMatchObject({ statusCode: 409 });
      await expect(setFormStatus("t1", "f1", true)).rejects.toMatchObject({ statusCode: 409 });
      await expect(setFormStatus("t1", "f1", false)).rejects.toMatchObject({ statusCode: 409 });
      await expect(deleteForm("t1", "f1")).rejects.toMatchObject({ statusCode: 409 });
      await expect(updateForm("t2", "f1", { name: "Foreign" })).rejects.toMatchObject({ statusCode: 404 });
    } finally {
      finishSync({ metaFlowId: "meta-new" });
    }

    await expect(publish).resolves.toMatchObject({ status: "PUBLISHED", metaFlowId: "meta-new", questions });
    expect(mocks.sync).toHaveBeenCalledTimes(1);
  });

  it("releases the claim after a Meta rejection and keeps the draft editable", async () => {
    const form = formStore();
    mocks.sync.mockRejectedValueOnce(new Error("Meta rejected the form"));

    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow("Meta rejected the form");
    expect(form()).toMatchObject({ status: "DRAFT", metaFlowId: null, questions });
    await expect(updateForm("t1", "f1", { name: "Try again" })).resolves.toMatchObject({ name: "Try again" });
  });

  it("keeps the original locked and retains the Meta ID when publication is unconfirmed", async () => {
    const form = formStore();
    mocks.sync.mockRejectedValueOnce(new MetaFormPublicationUnconfirmed("meta-maybe-published"));

    await expect(setFormStatus("t1", "f1", true)).rejects.toMatchObject({ statusCode: 502 });
    expect(form()).toMatchObject({ status: "PUBLISHING", metaFlowId: "meta-maybe-published", questions });
    await expect(updateForm("t1", "f1", { questions: [] })).rejects.toMatchObject({ statusCode: 409 });
    await expect(setFormStatus("t1", "f1", true)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.sync).toHaveBeenCalledTimes(1);
  });
});
