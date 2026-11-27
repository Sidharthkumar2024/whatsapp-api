CREATE TABLE "CustomerAccountProfile" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT,
  "mobileNumber" TEXT,
  "whatsappNumber" TEXT,
  "contactEmail" TEXT
);

CREATE TABLE "CustomerInvoiceProfile" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "gstin" TEXT NOT NULL
);
