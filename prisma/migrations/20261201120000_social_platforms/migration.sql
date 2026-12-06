CREATE TYPE "SocialPlatform" AS ENUM ('FACEBOOK_PAGE', 'THREADS');

CREATE TABLE "SocialAccount" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "platform" "SocialPlatform" NOT NULL,
  "platformAccountId" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "name" TEXT,
  "accessToken" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3),
  "webhookSubscribed" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SocialAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SocialAccount_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SocialAccount_platform_platformAccountId_key" ON "SocialAccount"("platform", "platformAccountId");
CREATE INDEX "SocialAccount_workspaceId_platform_idx" ON "SocialAccount"("workspaceId", "platform");

CREATE TABLE "SocialAutomation" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "socialAccountId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "targetPostId" TEXT,
  "keywords" TEXT[] NOT NULL,
  "matchAnyWord" BOOLEAN NOT NULL DEFAULT false,
  "wholeWordMatch" BOOLEAN NOT NULL DEFAULT true,
  "publicReplyEnabled" BOOLEAN NOT NULL DEFAULT true,
  "publicReplyMessage" TEXT,
  "privateReplyEnabled" BOOLEAN NOT NULL DEFAULT false,
  "privateReplyMessage" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SocialAutomation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SocialAutomation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SocialAutomation_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SocialAutomation_workspaceId_isActive_idx" ON "SocialAutomation"("workspaceId", "isActive");
CREATE INDEX "SocialAutomation_socialAccountId_targetPostId_idx" ON "SocialAutomation"("socialAccountId", "targetPostId");

CREATE TABLE "SocialInteractionLog" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "socialAccountId" TEXT NOT NULL,
  "automationId" TEXT NOT NULL,
  "interactionId" TEXT NOT NULL,
  "interactionType" TEXT NOT NULL,
  "messageText" TEXT,
  "matchedKeyword" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "publicReplySentAt" TIMESTAMP(3),
  "privateReplySentAt" TIMESTAMP(3),
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SocialInteractionLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SocialInteractionLog_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SocialInteractionLog_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SocialInteractionLog_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "SocialAutomation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SocialInteractionLog_automationId_interactionId_key" ON "SocialInteractionLog"("automationId", "interactionId");
CREATE INDEX "SocialInteractionLog_workspaceId_createdAt_idx" ON "SocialInteractionLog"("workspaceId", "createdAt");
CREATE INDEX "SocialInteractionLog_socialAccountId_interactionType_idx" ON "SocialInteractionLog"("socialAccountId", "interactionType");
