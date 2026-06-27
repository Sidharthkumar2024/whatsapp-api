-- Contact groups (Contacts → Groups) + membership join.
CREATE TABLE "ContactGroup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ContactGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactGroup_tenantId_name_key" ON "ContactGroup"("tenantId", "name");
CREATE INDEX "ContactGroup_tenantId_idx" ON "ContactGroup"("tenantId");

CREATE TABLE "ContactGroupMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContactGroupMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactGroupMember_groupId_contactId_key" ON "ContactGroupMember"("groupId", "contactId");
CREATE INDEX "ContactGroupMember_groupId_idx" ON "ContactGroupMember"("groupId");
CREATE INDEX "ContactGroupMember_contactId_idx" ON "ContactGroupMember"("contactId");
CREATE INDEX "ContactGroupMember_tenantId_idx" ON "ContactGroupMember"("tenantId");
