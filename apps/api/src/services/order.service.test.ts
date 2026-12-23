import { Prisma } from "@nexaflow/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createOrder, listOrders, setOrderStatus } from "./order.service";

const mocks = vi.hoisted(() => ({
  findContact: vi.fn(),
  findContacts: vi.fn(),
  findOrders: vi.fn(),
  countProducts: vi.fn(),
  findOrder: vi.fn(),
  createOrder: vi.fn(),
  updateOrder: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const db = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...db,
    prisma: {
      contact: { findFirst: mocks.findContact, findMany: mocks.findContacts },
      catalogProduct: { count: mocks.countProducts },
      order: { findFirst: mocks.findOrder, findMany: mocks.findOrders, create: mocks.createOrder, update: mocks.updateOrder },
    },
  };
});
vi.mock("./flow/flowTrigger.service", () => ({
  dispatchFlowTriggers: mocks.dispatchFlowTriggers,
}));

const item = { title: "Manual service", unitPrice: 500, quantity: 2 };
const order = {
  id: "order-a",
  tenantId: "tenant-a",
  status: "PLACED",
  paymentRef: null,
  contactId: null,
  currency: "INR",
  subtotal: 1000,
  total: 1000,
  note: null,
  createdAt: new Date("2026-11-09T01:00:00Z"),
  updatedAt: new Date("2026-11-09T01:00:01Z"),
  items: [{ ...item, id: "line-a", productId: null }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createOrder.mockResolvedValue(order);
  mocks.findOrder.mockResolvedValue(order);
});

describe("createOrder", () => {
  it("keeps manual lines with null or omitted references", async () => {
    const result = await createOrder("tenant-a", {
      contactId: null,
      items: [item, { ...item, productId: null }],
    });

    expect(mocks.findContact).not.toHaveBeenCalled();
    expect(mocks.countProducts).not.toHaveBeenCalled();
    expect(mocks.createOrder).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: "tenant-a",
        contactId: null,
        total: 2000,
        items: { create: [{ ...item, productId: null }, { ...item, productId: null }] },
      }),
    }));
    expect(result.items[0]).toMatchObject({ ...item, productId: null });
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("validates a same-tenant contact and checks each distinct catalog product once", async () => {
    mocks.findContact.mockResolvedValue({ id: "contact-a" });
    mocks.countProducts.mockResolvedValue(1);
    mocks.createOrder.mockResolvedValue({ ...order, contactId: "contact-a" });
    const catalogLine = { ...item, productId: "product-a" };

    await createOrder("tenant-a", { contactId: "contact-a", items: [catalogLine, catalogLine, item] });

    expect(mocks.findContact).toHaveBeenCalledWith({
      where: { id: "contact-a", tenantId: "tenant-a" },
      select: { id: true },
    });
    expect(mocks.countProducts).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", id: { in: ["product-a"] } },
    });
    expect(mocks.createOrder).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        contactId: "contact-a",
        items: { create: [catalogLine, catalogLine, { ...item, productId: null }] },
      }),
    }));
    await vi.waitFor(() => expect(mocks.dispatchFlowTriggers).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      contactId: "contact-a",
      trigger: "order_created",
      initialVars: {
        order: { id: order.id, status: "PLACED", previousStatus: null, totalMinor: 1000, currency: "INR" },
      },
    }));
  });

  it("rejects an order referencing another tenant's contact", async () => {
    mocks.findContact.mockResolvedValue(null);

    await expect(createOrder("tenant-b", { contactId: "contact-a", items: [item] }))
      .rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });

    expect(mocks.findContact).toHaveBeenCalledWith({
      where: { id: "contact-a", tenantId: "tenant-b" },
      select: { id: true },
    });
    expect(mocks.createOrder).not.toHaveBeenCalled();
  });

  it("rejects a mixed basket when one catalog product is outside the tenant", async () => {
    mocks.countProducts.mockResolvedValue(1);

    await expect(createOrder("tenant-b", {
      items: [{ ...item, productId: "product-b" }, { ...item, productId: "product-a" }],
    })).rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });

    expect(mocks.countProducts).toHaveBeenCalledWith({
      where: { tenantId: "tenant-b", id: { in: ["product-b", "product-a"] } },
    });
    expect(mocks.createOrder).not.toHaveBeenCalled();
  });
});

describe("setOrderStatus", () => {
  it("uses the original status and payment snapshot in the atomic update", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, contactId: "contact-a" });
    mocks.updateOrder.mockResolvedValue({ ...order, contactId: "contact-a", status: "PAID", paymentRef: "payment-a" });

    await expect(setOrderStatus("tenant-a", order.id, "PAID", "payment-a"))
      .resolves.toMatchObject({ status: "PAID", paymentRef: "payment-a" });

    expect(mocks.updateOrder).toHaveBeenCalledWith({
      where: {
        id: order.id,
        tenantId: "tenant-a",
        status: "PLACED",
        paymentRef: null,
        updatedAt: order.updatedAt,
      },
      data: { status: "PAID", paymentRef: "payment-a" },
      include: { items: true },
    });
    expect(mocks.findOrder).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(mocks.dispatchFlowTriggers).toHaveBeenCalledWith({
      tenantId: "tenant-a",
      contactId: "contact-a",
      trigger: "order_status_changed",
      initialVars: {
        order: { id: order.id, status: "PAID", previousStatus: "PLACED", totalMinor: 1000, currency: "INR" },
      },
    }));
  });

  it("returns 409 when the order changed between the read and write", async () => {
    mocks.updateOrder.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("record not found", {
      code: "P2025",
      clientVersion: "test",
    }));

    await expect(setOrderStatus("tenant-a", order.id, "CANCELLED"))
      .rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("preserves an explicit payment reference edit at the same status", async () => {
    mocks.findOrder.mockResolvedValue({ ...order, contactId: "contact-a", paymentRef: "old-ref" });
    mocks.updateOrder.mockResolvedValue({ ...order, contactId: "contact-a" });

    await setOrderStatus("tenant-a", order.id, "PLACED", null);

    expect(mocks.updateOrder).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: "PLACED", paymentRef: "old-ref" }),
      data: { status: "PLACED", paymentRef: null },
    }));
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("preserves 404 for an order outside the tenant and 400 for an invalid transition", async () => {
    mocks.findOrder
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...order, status: "SHIPPED" });

    await expect(setOrderStatus("tenant-b", order.id, "PAID"))
      .rejects.toMatchObject({ statusCode: 404 });
    await expect(setOrderStatus("tenant-a", order.id, "PAID"))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.updateOrder).not.toHaveBeenCalled();
  });
});

describe("order list", () => {
  it("names the customer from the same tenant, and only when asked", async () => {
    mocks.findOrders.mockResolvedValue([{ ...order, contactId: "contact-a" }, order]);
    mocks.findContacts.mockResolvedValue([{ id: "contact-a", name: "Priya" }]);
    const named = await listOrders("tenant-a", true);
    expect(named.map((row) => row.contactName)).toEqual(["Priya", null]);
    expect(mocks.findContacts).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", id: { in: ["contact-a"] } } }));
    mocks.findContacts.mockClear();
    expect((await listOrders("tenant-a"))[0]).not.toHaveProperty("contactName");
    expect(mocks.findContacts).not.toHaveBeenCalled();
  });
});
