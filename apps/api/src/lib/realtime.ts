import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import { createClient } from "redis";
import { authService, isAccessSessionCurrent, type AccessSessionIdentity } from "../services/auth.service";
import { conversationViewers } from "../services/conversationAccess";
import { maskPhonesDeep } from "../middleware/privacy";
import { getAuthContext } from "./redis";
import { getAllowedWebOrigins } from "./webOrigins";
import { assertCustomerOriginTenant, browserOriginAccess, getCustomerWebOrigin, setCustomerWebOrigin } from "./customerWebOrigin";
import { isPlatformSessionActive, platformSessionIdleSeconds, readPlatformSession } from "../services/platformSession.service";

// ----------------------------------------------------------------------------
// Realtime layer (T-100). Socket.io attached to the same HTTP server as
// Express. JWT-authenticated on connection; clients are auto-joined to
// tenant and user rooms. Conversation events use only the rooms of users
// who can currently read that conversation. A Redis
// pub/sub adapter ensures emit() reaches clients connected to any replica.
//
// Clients connect with the access token as either a query parameter
// (`?token=...`) or via the `auth` payload in socket.io-client. The same
// JWT verification the HTTP routes use applies — no separate WS auth
// surface.
// ----------------------------------------------------------------------------

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const REDIS_CLUSTER_URLS = process.env.REDIS_CLUSTER_URLS;

export type RealtimeEvent =
  | "message:received"
  | "message:sent"
  | "message:status"
  | "conversation:assigned"
  | "conversation:updated"
  | "lead:created"
  | "appointment:booked"
  | "form:submitted"
  | "whatsapp-call:refresh";

interface AuthedSocketData extends AccessSessionIdentity {
  role: string;
  tenantId: string | null;
  platformSessionId?: string;
  expiresAt?: number;
}

let io: SocketIOServer | null = null;
let pubClient: ReturnType<typeof createClient> | null = null;
let subClient: ReturnType<typeof createClient> | null = null;

function tenantUserRoom(tenantId: string, userId: string) {
  return `tenant:${tenantId}:user:${userId}`;
}

function accountSessionRoom(userId: string, authSessionVersion = 0) {
  return `auth-account:${userId}:${authSessionVersion}`;
}

async function buildRedisAdapter() {
  // socket.io's adapter wants two duplicate clients (one publisher, one
  // subscriber). On cluster, both seed nodes from REDIS_CLUSTER_URLS.
  function build() {
    if (REDIS_CLUSTER_URLS) {
      // node-redis v4 cluster client returns a different shape than the
      // single client and the adapter doesn't support it directly. Document
      // the limitation: pub/sub goes through a regular client even when
      // queries route through cluster. This is the recommended pattern in
      // the socket.io docs.
      console.warn(
        "[realtime] REDIS_CLUSTER_URLS set but socket.io adapter uses single-node REDIS_URL for pub/sub.",
      );
    }
    return createClient({ url: REDIS_URL });
  }
  pubClient = build();
  subClient = pubClient.duplicate();
  pubClient.on("error", (err) => console.error("[realtime:pub]", err));
  subClient.on("error", (err) => console.error("[realtime:sub]", err));
  await Promise.all([pubClient.connect(), subClient.connect()]);
  return createAdapter(pubClient, subClient);
}

export async function attachRealtime(server: HttpServer): Promise<void> {
  if (io) return;

  const staticOrigins = getAllowedWebOrigins();
  io = new SocketIOServer(server, {
    cors: {
      origin(origin, callback) {
        void browserOriginAccess(origin, staticOrigins).then(({ allowed }) => callback(null, allowed), callback);
      },
      credentials: true,
    },
    allowRequest(req, callback) {
      void browserOriginAccess(req.headers.origin, staticOrigins).then((access) => {
        if (access.allowed) {
          if (access.scope) setCustomerWebOrigin(req, access.scope);
          callback(null, true);
        } else {
          callback("Browser origin is not allowed", false);
        }
      }, () => callback("Browser origin could not be verified", false));
    },
    path: "/realtime",
  });

  try {
    const adapter = await buildRedisAdapter();
    io.adapter(adapter);
  } catch (err) {
    console.warn(
      "[realtime] Redis pub/sub adapter unavailable; running in single-process mode:",
      (err as Error).message,
    );
  }

  io.use(async (socket: Socket, next: (err?: Error) => void) => {
    try {
      const token =
        (socket.handshake.auth?.token as string | undefined) ??
        (socket.handshake.query?.token as string | undefined);
      if (!token) {
        return next(new Error("Missing access token"));
      }
      const payload = authService.verifyAccessToken(token);
      if (!await isAccessSessionCurrent(payload)) {
        return next(new Error("Session has been revoked"));
      }
      const cookieVersion = (payload.actorUserId ? payload.actorAuthSessionVersion : payload.authSessionVersion) ?? 0;
      if (payload.platformSessionId && !await isPlatformSessionActive(payload.platformSessionId, payload.actorUserId ?? payload.userId, cookieVersion)) {
        return next(new Error("Browser session has expired"));
      }

      // Re-validate via the cached auth context so suspended users + tenants
      // can't open new WS connections (HTTP middleware already does this for
      // requests; same gate here for sockets).
      const ctx = await getAuthContext(payload.userId);
      if (ctx && (ctx.userStatus !== "ACTIVE" || (ctx.tenantStatus && ctx.tenantStatus !== "ACTIVE"))) {
        return next(new Error("Account or tenant is not active"));
      }
      const scope = getCustomerWebOrigin(socket.request);
      if (scope && !ctx) return next(new Error("Account could not be verified"));
      await assertCustomerOriginTenant(scope, ctx?.tenantId);

      const data: AuthedSocketData = {
        userId: payload.userId,
        role: payload.role,
        tenantId: ctx ? ctx.tenantId : (payload.tenantId ?? null),
        platformSessionId: payload.platformSessionId,
        authSessionVersion: payload.authSessionVersion,
        actorUserId: payload.actorUserId,
        actorAuthSessionVersion: payload.actorAuthSessionVersion,
        expiresAt: payload.exp ? payload.exp * 1000 : undefined,
      };
      // socket.data is `any` on the socket.io type; assign directly rather
      // than via a cast-LHS expression so this stays a normal LHS.
      socket.data = data;
      next();
    } catch (err) {
      next(new Error((err as Error).message || "Authentication failed"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const data = socket.data as AuthedSocketData;
    void (async () => {
      const authRooms = [accountSessionRoom(data.userId, data.authSessionVersion)];
      if (data.actorUserId) authRooms.push(accountSessionRoom(data.actorUserId, data.actorAuthSessionVersion));
      if (data.platformSessionId) authRooms.push(`platform-session:${data.platformSessionId}`);
      // Join revocation rooms first so a reset or logout racing the handshake
      // either disconnects the socket or fails the recheck before it sees data.
      await socket.join(authRooms);
      if (!await isAccessSessionCurrent(data) || !socket.connected) {
        socket.disconnect(true);
        return;
      }
      if (data.platformSessionId) {
        const cookieVersion = (data.actorUserId ? data.actorAuthSessionVersion : data.authSessionVersion) ?? 0;
        if (!await isPlatformSessionActive(data.platformSessionId, data.actorUserId ?? data.userId, cookieVersion) || !socket.connected) {
          socket.disconnect(true);
          return;
        }
      }
      if (data.platformSessionId) {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        socket.once("disconnect", () => clearTimeout(idleTimer));
        const checkIdle = async () => {
          if (!socket.connected) return;
          const session = await readPlatformSession(data.platformSessionId!);
          if (!socket.connected) return;
          if (!session || session.userId !== (data.actorUserId ?? data.userId)) { socket.disconnect(true); return; }
          const remaining = session.lastActivityAt! + platformSessionIdleSeconds() * 1000 - Date.now();
          idleTimer = setTimeout(() => { void checkIdle().catch(() => socket.disconnect(true)); }, Math.max(1, remaining));
          idleTimer.unref();
        };
        await checkIdle();
        if (!socket.connected) return;
      }
      if (data.expiresAt) {
        const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, data.expiresAt - Date.now()));
        expiry.unref();
        socket.once("disconnect", () => clearTimeout(expiry));
      }
      if (data.tenantId) {
        await socket.join(`tenant:${data.tenantId}`);
        await socket.join(tenantUserRoom(data.tenantId, data.userId));
        if (!data.actorUserId) await socket.join(`whatsapp-call:${data.tenantId}:${data.userId}`);
      }
      await socket.join(`user:${data.userId}`);
      if (process.env.REALTIME_LOG_CONNECTIONS === "true") {
        console.log(
          `[realtime] connect user=${data.userId} tenant=${data.tenantId ?? "(none)"} id=${socket.id}`,
        );
      }
    })().catch(() => socket.disconnect(true));
  });
}

export function disconnectPlatformSession(id: string): void {
  io?.in(`platform-session:${id}`).disconnectSockets(true);
}

export function disconnectAccountSessionVersion(userId: string, authSessionVersion: number): void {
  io?.in(accountSessionRoom(userId, authSessionVersion)).disconnectSockets(true);
}

export function emitToTenant(
  tenantId: string,
  event: RealtimeEvent,
  payload: Record<string, unknown>,
): void {
  if (!io) return;
  io.to(`tenant:${tenantId}`).emit(event, payload);
}

export function emitToConversation(
  tenantId: string,
  conversationId: string,
  event: RealtimeEvent,
  payload: Record<string, unknown>,
): void {
  const server = io;
  if (!server) return;
  void conversationViewers(tenantId, conversationId)
    .then((viewers) => {
      if (viewers.length === 0 || io !== server) return;
      const unmaskedRooms: string[] = [];
      const maskedRooms: string[] = [];
      for (const { id, maskPhone } of viewers) {
        (maskPhone ? maskedRooms : unmaskedRooms).push(tenantUserRoom(tenantId, id));
      }
      if (unmaskedRooms.length) server.to(unmaskedRooms).emit(event, payload);
      if (maskedRooms.length) server.to(maskedRooms).emit(event, maskPhonesDeep(payload));
    })
    .catch((error) => console.warn("[realtime] conversation audience lookup failed", error));
}

export function emitToUser(
  userId: string,
  event: RealtimeEvent,
  payload: Record<string, unknown>,
): void {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export async function closeRealtime(): Promise<void> {
  if (io) {
    await new Promise<void>((resolve) => io!.close(() => resolve()));
    io = null;
  }
  await Promise.allSettled([
    pubClient?.quit().catch(() => undefined),
    subClient?.quit().catch(() => undefined),
  ]);
  pubClient = null;
  subClient = null;
}

export function isRealtimeAttached(): boolean {
  return io !== null;
}

export function realtimeConnectionCount(): number {
  return io?.engine.clientsCount ?? 0;
}

/** Dedicated direct-session room: impersonated Support sockets never join. No SDP or PII. */
export function emitWhatsAppCallRefresh(tenantId: string, userId: string): void {
  io?.to(`whatsapp-call:${tenantId}:${userId}`).emit("whatsapp-call:refresh", {});
}
