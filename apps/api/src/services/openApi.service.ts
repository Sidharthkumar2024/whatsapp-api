import { DEFAULT_API_KEY_RATE_LIMIT, PUBLIC_API_ERRORS } from "@nexaflow/shared";

interface BuildOpenApiSpecOptions {
  serverUrl: string;
}

const errorContent = {
  "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
};

/** Error responses with the documented codes for each status (ADR-088). */
function errorResponses(...statuses: number[]) {
  return Object.fromEntries(statuses.map((status) => {
    const codes = PUBLIC_API_ERRORS.filter((e) => e.status === status);
    const description = codes.map((e) => `${e.code}: ${e.meaning}`).join(" ");
    return [String(status), status === 429 ? { $ref: "#/components/responses/RateLimited" } : { description, content: errorContent }];
  }));
}

const numberIdProperty = {
  type: "string",
  description: "Send from this WhatsApp number (see GET /numbers). A key tied to a number can only use that one. Default: the key's number, else the account's main number.",
};

function paginatedResponse(schemaRef: string) {
  return {
    type: "object",
    required: ["success", "data", "pagination"],
    properties: {
      success: { type: "boolean", example: true },
      data: {
        type: "array",
        items: { $ref: schemaRef },
      },
      pagination: { $ref: "#/components/schemas/Pagination" },
    },
  };
}

function successResponse(schemaRef: string) {
  return {
    type: "object",
    required: ["success", "data"],
    properties: {
      success: { type: "boolean", example: true },
      data: { $ref: schemaRef },
    },
  };
}

function webhookReceiptResponse(description: string, duplicate: boolean) {
  return {
    description,
    content: {
      "application/json": {
        schema: successResponse("#/components/schemas/IncomingWebhookReceipt"),
        example: {
          success: true,
          data: {
            runId: "webhook_7cc6d5ce0033669db097e969546e26b8ee8b5d3f170b32e9c46a93b762ef91e3",
            duplicate,
          },
        },
      },
    },
  };
}

export function buildPublicOpenApiSpec(opts: BuildOpenApiSpecOptions) {
  const webhookErrorContent = {
    "application/json": { schema: { $ref: "#/components/schemas/ApiError" } },
  };

  return {
    openapi: "3.0.3",
    info: {
      title: "NexaFlow Public API",
      version: "1.0.0",
      description:
        "Tenant-scoped REST API for contacts, leads, conversations, messages, integration health, and automation events. " +
        `Each key has its own per-minute limit (${DEFAULT_API_KEY_RATE_LIMIT} by default); every response carries RateLimit-Policy, RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset. ` +
        "Errors return { success: false, error: { code, message } }; branch on code. The codes are listed under x-error-codes.",
    },
    servers: [{ url: opts.serverUrl.replace(/\/$/, "") }],
    "x-error-codes": PUBLIC_API_ERRORS,
    security: [{ bearerApiKey: [] }, { headerApiKey: [] }],
    tags: [
      { name: "Status", description: "API key and tenant health." },
      { name: "Contacts", description: "CRM contact management." },
      { name: "Leads", description: "Sales pipeline records." },
      { name: "Conversations", description: "WhatsApp conversation reads." },
      { name: "Messages", description: "Send templates and replies, and list the numbers a key can use." },
      { name: "Automation", description: "API-key authenticated flow events." },
    ],
    paths: {
      "/api/public/v1/flows/trigger": {
        post: {
          tags: ["Automation"],
          summary: "Start a chatbot flow for a contact",
          description: "Use a workspace API key that allows any WhatsApp number. Supply the ID of an existing contact or its phone number. A new phone number creates a contact. Each accepted call starts a new run. Use /flows/webhook for deduplicated webhook events.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["flowId"],
                  anyOf: [{ required: ["contactId"] }, { required: ["phoneNumber"] }],
                  properties: {
                    flowId: { type: "string", description: "Flow ID in this workspace." },
                    contactId: { type: "string", description: "Contact ID in this workspace. Takes precedence over the phone number." },
                    phoneNumber: { type: "string", example: "+919876543210" },
                    vars: { type: "object", additionalProperties: true, description: "Initial flow variables." },
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Flow started.", content: { "application/json": { schema: successResponse("#/components/schemas/FlowRunReceipt") } } },
            ...errorResponses(400, 401, 403, 404, 409, 429),
          },
        },
      },
      "/api/public/v1/flows/webhook": {
        post: {
          tags: ["Automation"],
          summary: "Queue a flow once per incoming webhook event",
          description: "Authenticate with a workspace API key that allows any WhatsApp number. Use one active flow ID or the exact name of an active Incoming webhook trigger. Reuse the event ID, contact ID and target on retries. The event ID is scoped to the account and target, and the original run and variables are reused while the run exists.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["eventId", "contactId"],
                  additionalProperties: false,
                  oneOf: [{ required: ["flowId"] }, { required: ["triggerName"] }],
                  properties: {
                    eventId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$", example: "booking-101" },
                    contactId: { type: "string", description: "ID of an existing contact in this account." },
                    flowId: { type: "string", description: "ID of an active flow in this account." },
                    triggerName: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$", description: "Exact, case-sensitive name of one active Incoming webhook trigger.", example: "new_booking" },
                    vars: { type: "object", additionalProperties: true, description: "Optional flow variables. The stored context is limited to 16 KiB." },
                  },
                },
              },
            },
          },
          responses: {
            "202": webhookReceiptResponse("Accepted and queued for the flow worker.", false),
            "200": webhookReceiptResponse("Replay of an accepted event. Returns the original run ID.", true),
            "400": { description: "Invalid body or variables exceed the context limit.", content: webhookErrorContent },
            "401": { description: "The API key is missing, invalid, or expired.", content: webhookErrorContent },
            "403": { description: "The account is inactive or read-only, or the key is bound to one number.", content: webhookErrorContent },
            "404": { description: "The tenant contact or active flow does not exist.", content: webhookErrorContent },
            "409": { description: "The event was already used for a different contact, or the name matches several active flows.", content: webhookErrorContent },
            "429": { $ref: "#/components/responses/RateLimited" },
          },
        },
      },
      "/api/public/v1/status": {
        get: {
          tags: ["Status"],
          summary: "Validate API key",
          responses: {
            "200": {
              description: "API key is valid.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Status"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/contacts": {
        get: {
          tags: ["Contacts"],
          summary: "List contacts",
          parameters: [
            { $ref: "#/components/parameters/Page" },
            { $ref: "#/components/parameters/Limit" },
            {
              name: "search",
              in: "query",
              schema: { type: "string", maxLength: 80 },
            },
            { name: "tag", in: "query", schema: { type: "string", maxLength: 40 } },
            { name: "optedOut", in: "query", schema: { type: "boolean" } },
          ],
          responses: {
            "200": {
              description: "Paginated contacts.",
              content: {
                "application/json": {
                  schema: paginatedResponse("#/components/schemas/Contact"),
                },
              },
            },
          },
        },
        post: {
          tags: ["Contacts"],
          summary: "Create contact",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ContactCreate" },
              },
            },
          },
          responses: {
            "201": {
              description: "Created contact.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Contact"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/contacts/{id}": {
        get: {
          tags: ["Contacts"],
          summary: "Get contact",
          parameters: [{ $ref: "#/components/parameters/Id" }],
          responses: {
            "200": {
              description: "Contact with recent leads and conversations.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Contact"),
                },
              },
            },
          },
        },
        patch: {
          tags: ["Contacts"],
          summary: "Update contact",
          description: "Setting optedIn to true requires a workspace API key because it can start automations on the primary number. Number-bound keys may still make other contact updates.",
          parameters: [{ $ref: "#/components/parameters/Id" }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ContactUpdate" },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated contact.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Contact"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/leads": {
        get: {
          tags: ["Leads"],
          summary: "List leads",
          parameters: [
            { $ref: "#/components/parameters/Page" },
            { $ref: "#/components/parameters/Limit" },
            {
              name: "status",
              in: "query",
              schema: { $ref: "#/components/schemas/LeadStatus" },
            },
            { name: "contactId", in: "query", schema: { type: "string" } },
          ],
          responses: {
            "200": {
              description: "Paginated leads.",
              content: {
                "application/json": {
                  schema: paginatedResponse("#/components/schemas/Lead"),
                },
              },
            },
          },
        },
        post: {
          tags: ["Leads"],
          summary: "Create lead",
          description: "Requires a workspace API key because lead creation can start automations on the primary number.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LeadCreate" },
              },
            },
          },
          responses: {
            "201": {
              description: "Created lead.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Lead"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/leads/{id}": {
        get: {
          tags: ["Leads"],
          summary: "Get lead",
          parameters: [{ $ref: "#/components/parameters/Id" }],
          responses: {
            "200": {
              description: "Lead with contact details.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Lead"),
                },
              },
            },
          },
        },
        patch: {
          tags: ["Leads"],
          summary: "Update lead",
          description: "Changing status requires a workspace API key because it can start primary-number automations. Number-bound keys may update other lead fields.",
          parameters: [{ $ref: "#/components/parameters/Id" }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/LeadUpdate" },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated lead.",
              content: {
                "application/json": {
                  schema: successResponse("#/components/schemas/Lead"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/conversations": {
        get: {
          tags: ["Conversations"],
          summary: "List conversations",
          description: "A key tied to one WhatsApp number only sees that number's conversations.",
          parameters: [
            { $ref: "#/components/parameters/Page" },
            { $ref: "#/components/parameters/Limit" },
            { name: "contactId", in: "query", schema: { type: "string" } },
            { name: "active", in: "query", schema: { type: "boolean" } },
          ],
          responses: {
            "200": {
              description: "Paginated conversations.",
              content: {
                "application/json": {
                  schema: paginatedResponse("#/components/schemas/Conversation"),
                },
              },
            },
          },
        },
      },
      "/api/public/v1/numbers": {
        get: {
          tags: ["Messages"],
          summary: "List the WhatsApp numbers this key can use",
          responses: {
            "200": {
              description: "Active numbers. A key tied to one number sees only that number.",
              content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, data: { type: "array", items: { $ref: "#/components/schemas/ApiNumber" } } } } } },
            },
            ...errorResponses(401, 429),
          },
        },
      },
      "/api/public/v1/messages/template": {
        post: {
          tags: ["Messages"],
          summary: "Send an approved template",
          description: "Works any time, inside or outside the 24-hour window. Creates the contact if the number is new.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["phoneNumber", "templateName"],
                  properties: {
                    phoneNumber: { type: "string", example: "+919876543210" },
                    templateName: { type: "string", maxLength: 120 },
                    languageCode: { type: "string", default: "en" },
                    bodyParams: { type: "array", items: { type: "string", maxLength: 1000 }, maxItems: 20 },
                    name: { type: "string", maxLength: 120, description: "Contact name if the number is new." },
                    wabaNumberId: numberIdProperty,
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Sent.", content: { "application/json": { schema: successResponse("#/components/schemas/SendResult") } } },
            ...errorResponses(400, 401, 402, 403, 404, 409, 429),
          },
        },
      },
      "/api/public/v1/templates/{templateId}/exact": {
        get: {
          tags: ["Messages"], summary: "Verify an exact body-only template for Chair Manage",
          description: "Requires an active operator-owned API key with campaign-send access, its verified primary Meta number and a currently approved Utility/Marketing body-only template. Reads Meta; never sends or changes approval. Proofs include the exact NEXADLY_EXACT_TEMPLATE_V1 hash tuple and should be verified immediately before use.",
          parameters: [
            { name: "templateId", in: "path", required: true, schema: { type: "string", maxLength: 191 } },
            { name: "wabaNumberId", in: "query", required: true, schema: { type: "string", maxLength: 191 } },
            { name: "language", in: "query", required: true, schema: { type: "string", example: "en_US" } },
          ],
          responses: { "200": { description: "Current exact proof. No recipient delivery is implied.", content: { "application/json": { schema: successResponse("#/components/schemas/ExactTemplateProof") } } }, ...errorResponses(400, 401, 403, 409, 429), "503": { description: "Meta verification unavailable; no send attempted.", content: errorContent } },
        },
      },
      "/api/public/v1/messages/template-exact": {
        post: {
          tags: ["Messages"], summary: "Conditionally submit one exact business-event template",
          description: "NEXADLY_EXACT_TEMPLATE_V1. Requires an existing contact with recorded WhatsApp consent, no opt-out, a matching current template proof and active primary Meta connection. The tenant/clientEventId is permanently reserved before provider I/O; altered replays conflict. ACCEPTED is provider acceptance, never delivery. SENDING/UNCERTAIN/CANCELLED do not authorize retry with another event ID. No text/media/footer/button input is supported.",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ExactTemplateSend" } } } },
          responses: {
            "202": { description: "Durable submission outcome; inspect status.", content: { "application/json": { schema: successResponse("#/components/schemas/ExactTemplateAttempt") } } },
            "200": { description: "Original immutable attempt on a matching replay; no new send.", content: { "application/json": { schema: successResponse("#/components/schemas/ExactTemplateAttempt") } } },
            ...errorResponses(400, 401, 402, 403, 409, 429), "503": { description: "Verification or reservation unavailable. Preserve the same event/request for reconciliation.", content: errorContent },
          },
        },
      },
      "/api/public/v1/messages/text": {
        post: {
          tags: ["Messages"],
          summary: "Send a text reply inside the 24-hour window",
          description: "Only for a contact whose latest message to this number is less than 24 hours old; otherwise 409 WINDOW_CLOSED (send a template instead).",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["phoneNumber", "text"],
                  additionalProperties: false,
                  properties: {
                    phoneNumber: { type: "string", example: "+919876543210" },
                    text: { type: "string", minLength: 1, maxLength: 4096 },
                    wabaNumberId: numberIdProperty,
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Sent.", content: { "application/json": { schema: successResponse("#/components/schemas/SendResult") } } },
            ...errorResponses(400, 401, 402, 403, 404, 409, 429),
          },
        },
      },
      "/api/public/v1/reminders/events": {
        post: {
          tags: ["Automation"],
          summary: "Send a reminder event",
          description: "Starts or stops event reminders (e.g. cart_abandoned starts an abandoned-cart reminder; order_placed stops it). Creates the contact if new. A repeated eventId returns 200 with duplicate: true.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["phoneNumber", "event"],
                  additionalProperties: false,
                  properties: {
                    phoneNumber: { type: "string", example: "+919876543210" },
                    event: { type: "string", pattern: "^[a-z][a-z0-9_]{0,39}$", example: "cart_abandoned" },
                    eventId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$" },
                    occurredAt: { type: "string", format: "date-time", description: "Within the last 7 days; default now." },
                    name: { type: "string", maxLength: 120 },
                    data: { type: "object", additionalProperties: { oneOf: [{ type: "string", maxLength: 300 }, { type: "number" }, { type: "boolean" }] }, description: "Up to 20 template values, e.g. checkout_url." },
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Recorded.", content: { "application/json": { schema: successResponse("#/components/schemas/ReminderEventReceipt") } } },
            "200": { description: "Already recorded with this eventId.", content: { "application/json": { schema: successResponse("#/components/schemas/ReminderEventReceipt") } } },
            ...errorResponses(400, 401, 403, 429),
          },
        },
      },
      "/api/public/v1/messages/{id}": {
        get: {
          tags: ["Messages"],
          summary: "Check an outbound WhatsApp message by its stored messageId",
          parameters: [{ $ref: "#/components/parameters/Id" }],
          responses: {
            "200": {
              description: "Latest stored delivery status in the key's number scope.",
              content: { "application/json": { schema: { type: "object", properties: {
                success: { type: "boolean" },
                data: { type: "object", properties: {
                  id: { type: "string" },
                  status: { type: "string", enum: ["PENDING", "SENT", "DELIVERED", "READ", "FAILED"] },
                  createdAt: { type: "string", format: "date-time" },
                  deliveredAt: { type: "string", format: "date-time", nullable: true },
                  readAt: { type: "string", format: "date-time", nullable: true },
                } },
              } } } },
            },
            "404": { description: "No matching message in this scope." },
          },
        },
      },
      "/api/public/v1/conversations/{id}/messages": {
        get: {
          tags: ["Conversations"],
          summary: "List conversation messages",
          parameters: [
            { $ref: "#/components/parameters/Id" },
            { $ref: "#/components/parameters/Page" },
            { $ref: "#/components/parameters/Limit" },
          ],
          responses: {
            "200": {
              description: "Paginated messages.",
              content: {
                "application/json": {
                  schema: paginatedResponse("#/components/schemas/Message"),
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerApiKey: {
          type: "http",
          scheme: "bearer",
          description: "Use the API key as a Bearer token.",
        },
        headerApiKey: {
          type: "apiKey",
          in: "header",
          name: "X-NexaFlow-API-Key",
        },
      },
      responses: {
        RateLimited: {
          description: "Too many requests (TOO_MANY_REQUESTS). Wait the seconds in Retry-After.",
          headers: {
            "Retry-After": { description: "Seconds until the key's one-minute window resets.", schema: { type: "integer", example: 12 } },
            "RateLimit-Policy": { description: "The key's limit, e.g. 120;w=60 (120 requests per 60 seconds).", schema: { type: "string" } },
            "RateLimit-Limit": { schema: { type: "integer" } },
            "RateLimit-Remaining": { schema: { type: "integer" } },
            "RateLimit-Reset": { description: "Seconds until the window resets.", schema: { type: "integer" } },
          },
          content: errorContent,
        },
      },
      parameters: {
        Id: {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string" },
        },
        Page: {
          name: "page",
          in: "query",
          schema: { type: "integer", minimum: 1, default: 1 },
        },
        Limit: {
          name: "limit",
          in: "query",
          schema: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        },
      },
      schemas: {
        FlowRunReceipt: {
          type: "object",
          required: ["runId"],
          properties: { runId: { type: "string" } },
        },
        IncomingWebhookReceipt: {
          type: "object",
          required: ["runId", "duplicate"],
          properties: {
            runId: { type: "string", pattern: "^webhook_[a-f0-9]{64}$" },
            duplicate: { type: "boolean", description: "Whether the event was already accepted." },
          },
        },
        ApiError: {
          type: "object",
          required: ["success", "error"],
          properties: {
            success: { type: "boolean", enum: [false] },
            error: {
              type: "object",
              required: ["code", "message"],
              properties: { code: { $ref: "#/components/schemas/ErrorCode" }, message: { type: "string" } },
            },
          },
        },
        Status: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            tenantId: { type: "string" },
            apiKeyId: { type: "string" },
            apiKeyName: { type: "string" },
            rateLimit: { type: "integer", description: "Requests per minute for this key." },
            wabaNumberId: { type: "string", nullable: true, description: "The only number this key may use, or null for any." },
            timestamp: { type: "string", format: "date-time" },
          },
        },
        ErrorCode: {
          type: "string",
          enum: [...new Set(PUBLIC_API_ERRORS.map((e) => e.code))],
        },
        ApiNumber: {
          type: "object",
          properties: {
            wabaNumberId: { type: "string" },
            label: { type: "string", nullable: true },
            phoneNumber: { type: "string", nullable: true },
            isMain: { type: "boolean" },
            isDefaultForKey: { type: "boolean" },
          },
        },
        ReminderEventReceipt: {
          type: "object",
          properties: {
            id: { type: "string", nullable: true },
            contactId: { type: "string" },
            duplicate: { type: "boolean" },
            startsReminders: { type: "integer", description: "Enabled reminders this event starts." },
            stopsReminders: { type: "integer", description: "Enabled reminders this event stops." },
          },
        },
        ExactTemplateProof: {
          type: "object", additionalProperties: false,
          required: ["contract", "origin", "providerTenantId", "apiKeyId", "numberId", "templateId", "metaTemplateId", "revision", "status", "category", "name", "language", "headerFormat", "body", "footer", "buttons", "contentSha256", "observedAt"],
          properties: {
            contract: { type: "string", enum: ["NEXADLY_EXACT_TEMPLATE_V1"] }, origin: { type: "string", enum: ["https://api.nexadly.com"] },
            providerTenantId: { type: "string" }, apiKeyId: { type: "string" }, numberId: { type: "string" }, templateId: { type: "string" }, metaTemplateId: { type: "string" }, revision: { type: "string" },
            status: { type: "string", enum: ["APPROVED"] }, category: { type: "string", enum: ["UTILITY", "MARKETING"] }, name: { type: "string" }, language: { type: "string" },
            headerFormat: { type: "string", enum: ["NONE"] }, body: { type: "string", maxLength: 1024 }, footer: { type: "string", enum: [""] }, buttons: { type: "array", maxItems: 0, items: { type: "object" } },
            contentSha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, observedAt: { type: "string", format: "date-time" },
          },
        },
        ExactTemplateSend: {
          type: "object", additionalProperties: false,
          required: ["wabaNumberId", "templateId", "language", "expectedRevision", "expectedContentSha256", "clientEventId", "expiresAt", "phoneNumber", "bodyParams"],
          properties: {
            wabaNumberId: { type: "string", maxLength: 191 }, templateId: { type: "string", maxLength: 191 }, language: { type: "string", example: "en_US" },
            expectedRevision: { type: "string", maxLength: 191 }, expectedContentSha256: { type: "string", pattern: "^[a-f0-9]{64}$" },
            clientEventId: { type: "string", pattern: "^[A-Za-z0-9_.:-]{1,191}$", description: "Stable business event ID, unique within the workspace across keys and numbers. Never regenerate it to retry an uncertain submission." },
            expiresAt: { type: "string", format: "date-time", description: "Original source expiry, in the future and no more than 24 hours ahead. Do not extend it on replay." },
            phoneNumber: { type: "string", pattern: "^\\+[1-9][0-9]{7,14}$" }, bodyParams: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 1000 }, description: "One nonblank value per contiguous positional body variable; control/format characters are rejected." },
          },
        },
        ExactTemplateAttempt: {
          type: "object", required: ["contract", "attemptId", "status", "duplicate", "delivered"],
          properties: { contract: { type: "string", enum: ["NEXADLY_EXACT_TEMPLATE_V1"] }, attemptId: { type: "string" }, status: { type: "string", enum: ["ACCEPTED", "SENDING", "UNCERTAIN", "CANCELLED"] }, duplicate: { type: "boolean" }, delivered: { type: "boolean", enum: [false] }, metaMessageId: { type: "string", description: "Only when the exact provider ID has been persisted." } },
        },
        SendResult: {
          type: "object",
          properties: {
            messageId: { type: "string" },
            metaMessageId: { type: "string" },
            contactId: { type: "string" },
            conversationId: { type: "string" },
            wabaNumberId: { type: "string", nullable: true },
          },
        },
        Pagination: {
          type: "object",
          properties: {
            page: { type: "integer" },
            limit: { type: "integer" },
            total: { type: "integer" },
            totalPages: { type: "integer" },
          },
        },
        LifecycleStage: {
          type: "string",
          enum: ["LEAD", "PROSPECT", "CUSTOMER", "REPEAT_CUSTOMER", "VIP", "CHURNED"],
        },
        LeadStatus: {
          type: "string",
          enum: [
            "NEW",
            "QUALIFIED",
            "NEGOTIATION",
            "PROPOSAL_SENT",
            "NEGOTIATION_FAILED",
            "CLOSED_WON",
            "CLOSED_LOST",
          ],
        },
        Contact: {
          type: "object",
          properties: {
            id: { type: "string" },
            phoneNumber: { type: "string", example: "+919876543210" },
            name: { type: "string" },
            email: { type: "string", nullable: true },
            tags: { type: "array", items: { type: "string" } },
            customFields: { type: "string", nullable: true },
            optedOut: { type: "boolean" },
            lifecycleStage: { $ref: "#/components/schemas/LifecycleStage" },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        ContactCreate: {
          type: "object",
          required: ["phoneNumber", "name"],
          properties: {
            phoneNumber: { type: "string", example: "+919876543210" },
            name: { type: "string", maxLength: 120 },
            email: { type: "string", format: "email" },
            tags: { type: "array", items: { type: "string" }, maxItems: 20 },
            customFields: { type: "object", additionalProperties: true },
          },
        },
        ContactUpdate: {
          type: "object",
          properties: {
            name: { type: "string", maxLength: 120 },
            email: { type: "string", format: "email", nullable: true },
            tags: { type: "array", items: { type: "string" }, maxItems: 20 },
            customFields: { type: "object", additionalProperties: true, nullable: true },
            optedOut: { type: "boolean" },
            lifecycleStage: { $ref: "#/components/schemas/LifecycleStage" },
          },
        },
        Lead: {
          type: "object",
          properties: {
            id: { type: "string" },
            contactId: { type: "string" },
            title: { type: "string" },
            description: { type: "string", nullable: true },
            status: { $ref: "#/components/schemas/LeadStatus" },
            value: { type: "number", nullable: true },
            probability: { type: "number", nullable: true },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        LeadCreate: {
          type: "object",
          required: ["contactId", "title"],
          properties: {
            contactId: { type: "string" },
            title: { type: "string", maxLength: 200 },
            description: { type: "string", maxLength: 2000 },
            value: { type: "number", minimum: 0 },
            probability: { type: "number", minimum: 0, maximum: 1 },
          },
        },
        LeadUpdate: {
          type: "object",
          properties: {
            title: { type: "string", maxLength: 200 },
            description: { type: "string", maxLength: 2000, nullable: true },
            status: { $ref: "#/components/schemas/LeadStatus" },
            value: { type: "number", minimum: 0, nullable: true },
            probability: { type: "number", minimum: 0, maximum: 1, nullable: true },
          },
        },
        Conversation: {
          type: "object",
          properties: {
            id: { type: "string" },
            contactId: { type: "string" },
            agentId: { type: "string", nullable: true },
            lastMessageAt: { type: "string", format: "date-time", nullable: true },
            isActive: { type: "boolean" },
            labels: { type: "array", items: { type: "string" } },
          },
        },
        Message: {
          type: "object",
          properties: {
            id: { type: "string" },
            conversationId: { type: "string" },
            direction: { type: "string", enum: ["INBOUND", "OUTBOUND"] },
            status: { type: "string", enum: ["PENDING", "SENT", "DELIVERED", "READ", "FAILED"] },
            content: { type: "string" },
            mediaUrl: { type: "string", nullable: true },
            createdAt: { type: "string", format: "date-time" },
          },
        },
      },
    },
  };
}
