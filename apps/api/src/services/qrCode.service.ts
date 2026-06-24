import QRCode from "qrcode";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Click-to-WhatsApp QR codes (Marketing → QR Codes). Each row defines a wa.me
// deep link; the QR SVG is rendered on demand. buildWaMeUrl is pure + tested.
// =====================================================================

/** Pure: build a wa.me deep link from a phone number + optional prefilled text. */
export function buildWaMeUrl(phoneNumber: string, message?: string | null): string {
  const digits = phoneNumber.replace(/\D/g, "");
  const base = `https://wa.me/${digits}`;
  const text = (message ?? "").trim();
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export interface QrCodePublic {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  scanCount: number;
  waUrl: string;
  svg: string;
  createdAt: string;
  updatedAt: string;
}

interface QrCodeRow {
  id: string;
  name: string;
  phoneNumber: string;
  prefilledMessage: string | null;
  scanCount: number;
  createdAt: Date;
  updatedAt: Date;
}

async function toPublic(row: QrCodeRow): Promise<QrCodePublic> {
  const waUrl = buildWaMeUrl(row.phoneNumber, row.prefilledMessage);
  const svg = await QRCode.toString(waUrl, { type: "svg", margin: 1, width: 200 });
  return {
    id: row.id,
    name: row.name,
    phoneNumber: row.phoneNumber,
    prefilledMessage: row.prefilledMessage,
    scanCount: row.scanCount,
    waUrl,
    svg,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface QrCodeInput {
  name: string;
  phoneNumber: string;
  prefilledMessage?: string | null;
}

export async function createQrCode(tenantId: string, input: QrCodeInput): Promise<QrCodePublic> {
  const row = await prisma.qrCode.create({
    data: {
      tenantId,
      name: input.name.trim(),
      phoneNumber: input.phoneNumber.trim(),
      prefilledMessage: input.prefilledMessage?.trim() || null,
    },
  });
  return toPublic(row);
}

export async function listQrCodes(tenantId: string): Promise<QrCodePublic[]> {
  const rows = await prisma.qrCode.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" } });
  return Promise.all(rows.map(toPublic));
}

async function findScoped(tenantId: string, id: string): Promise<QrCodeRow> {
  const row = await prisma.qrCode.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "QR code not found.");
  }
  return row;
}

export async function getQrCode(tenantId: string, id: string): Promise<QrCodePublic> {
  return toPublic(await findScoped(tenantId, id));
}

export interface UpdateQrCodeInput {
  name?: string;
  phoneNumber?: string;
  prefilledMessage?: string | null;
}

export async function updateQrCode(
  tenantId: string,
  id: string,
  input: UpdateQrCodeInput,
): Promise<QrCodePublic> {
  await findScoped(tenantId, id);
  const data: Prisma.QrCodeUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.phoneNumber !== undefined) data.phoneNumber = input.phoneNumber.trim();
  if (input.prefilledMessage !== undefined) {
    data.prefilledMessage = input.prefilledMessage?.trim() || null;
  }
  const row = await prisma.qrCode.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteQrCode(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.qrCode.delete({ where: { id } });
}
