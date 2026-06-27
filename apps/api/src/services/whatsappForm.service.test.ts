import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    whatsAppForm: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
  },
}));

// Publishing calls the Meta Flows API; stub it to "not configured" so these
// unit tests cover the local publish path (Meta sync is tested separately).
vi.mock("./whatsappFlowsApi.service", () => ({
  syncFormToMeta: vi.fn().mockResolvedValue({ skipped: "not_configured" }),
}));

import {
  createForm,
  normalizeQuestions,
  setFormStatus,
  updateForm,
  validateForm,
  type FormQuestion,
} from "./whatsappForm.service";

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

beforeEach(() => vi.clearAllMocks());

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

  it("editing questions reverts the form to DRAFT", async () => {
    mocks.findFirst.mockResolvedValue(dbForm({ status: "PUBLISHED" }));
    mocks.update.mockImplementation((a: { data: Record<string, unknown> }) =>
      dbForm({ ...a.data }),
    );
    const f = await updateForm("t1", "f1", { questions: [{ type: "SHORT_ANSWER", label: "Q" }] });
    expect(f.status).toBe("DRAFT");
  });

  it("refuses to publish an invalid form", async () => {
    mocks.findFirst.mockResolvedValue(dbForm({ questions: [] }));
    await expect(setFormStatus("t1", "f1", true)).rejects.toThrow(/at least one question/i);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("publishes a valid form", async () => {
    mocks.findFirst.mockResolvedValue(
      dbForm({ questions: [{ id: "q1", type: "SHORT_ANSWER", label: "Name", required: true }] }),
    );
    mocks.update.mockImplementation((a: { data: Record<string, unknown> }) => dbForm({ ...a.data }));
    const f = await setFormStatus("t1", "f1", true);
    expect(f.status).toBe("PUBLISHED");
  });
});
