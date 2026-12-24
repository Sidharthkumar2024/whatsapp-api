import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  buildStarterCallFlow,
  validateCallGraph,
  type CallNode,
} from "./callFlowGraphCore";

// =====================================================================
// Call flows — CRUD for IVR routing graphs (CallFlow). The graph is validated
// (validateCallGraph) on every write so a saved flow is always runnable.
// Tenant-scoped; mirrors chatbot.service over a JSON-nodes model.
// =====================================================================

export interface CallFlowSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  assistantId: string | null;
  nodeCount: number;
  updatedAt: string;
}

export interface CallFlowDetail extends CallFlowSummary {
  nodes: CallNode[];
}

interface CallFlowRow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  assistantId: string | null;
  nodes: string;
  updatedAt: Date;
}

function parseNodes(json: string): CallNode[] {
  try {
    const p = JSON.parse(json);
    return Array.isArray(p) ? (p as CallNode[]) : [];
  } catch {
    return [];
  }
}

function summarize(row: CallFlowRow): CallFlowSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    assistantId: row.assistantId,
    nodeCount: parseNodes(row.nodes).length,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCallFlows(tenantId: string): Promise<CallFlowSummary[]> {
  const rows = await prisma.callFlow.findMany({
    where: { tenantId },
    orderBy: { updatedAt: "desc" },
  });
  return rows.map((r) => summarize(r as CallFlowRow));
}

async function findScoped(tenantId: string, id: string): Promise<CallFlowRow> {
  const row = await prisma.callFlow.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Call flow not found.");
  return row as CallFlowRow;
}

export async function getCallFlow(tenantId: string, id: string): Promise<CallFlowDetail> {
  const row = await findScoped(tenantId, id);
  return { ...summarize(row), nodes: parseNodes(row.nodes) };
}

export interface CallFlowInput {
  name?: string;
  description?: string | null;
  isActive?: boolean;
  assistantId?: string | null;
  nodes?: CallNode[];
}

function assertValidGraph(nodes: CallNode[]): void {
  const { valid, errors } = validateCallGraph(nodes);
  if (!valid) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Invalid call flow: ${errors.join("; ")}`);
  }
}

async function assertOwnAssistant(tenantId: string, assistantId?: string | null): Promise<void> {
  if (!assistantId) return;
  if (!(await prisma.callAssistant.findFirst({ where: { id: assistantId, tenantId }, select: { id: true } }))) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Call assistant not found.");
  }
}

export async function createCallFlow(
  tenantId: string,
  input: { name: string; description?: string | null; assistantId?: string | null; nodes?: CallNode[] },
): Promise<CallFlowDetail> {
  const nodes = input.nodes && input.nodes.length > 0 ? input.nodes : buildStarterCallFlow().nodes;
  assertValidGraph(nodes);
  await assertOwnAssistant(tenantId, input.assistantId);
  const row = await prisma.callFlow.create({
    data: {
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      assistantId: input.assistantId ?? null,
      nodes: JSON.stringify(nodes),
      isActive: false,
    },
  });
  return { ...summarize(row as CallFlowRow), nodes };
}

export async function updateCallFlow(
  tenantId: string,
  id: string,
  input: CallFlowInput,
): Promise<CallFlowDetail> {
  await findScoped(tenantId, id);
  await assertOwnAssistant(tenantId, input.assistantId);
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.assistantId !== undefined) data.assistantId = input.assistantId;
  if (input.nodes !== undefined) {
    assertValidGraph(input.nodes);
    data.nodes = JSON.stringify(input.nodes);
  }
  const row = await prisma.callFlow.update({ where: { id, tenantId }, data });
  return { ...summarize(row as CallFlowRow), nodes: parseNodes((row as CallFlowRow).nodes) };
}

export async function deleteCallFlow(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.callFlow.delete({ where: { id, tenantId } });
}
