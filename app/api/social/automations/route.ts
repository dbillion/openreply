import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { canManageWorkspace, getCurrentWorkspaceContext } from "@/lib/workspace-access";

const schema = z.object({
  socialAccountId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  targetPostId: z.string().trim().max(200).optional().nullable(),
  keywords: z.array(z.string().trim().min(1).max(50)).max(10).default([]),
  matchAnyWord: z.boolean().default(false),
  wholeWordMatch: z.boolean().default(true),
  publicReplyEnabled: z.boolean().default(true),
  publicReplyMessage: z.string().max(1000).optional().nullable(),
  privateReplyEnabled: z.boolean().default(false),
  privateReplyMessage: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().default(false),
}).strict().refine((value) => value.publicReplyEnabled || value.privateReplyEnabled, { message: "Enable at least one reply action" }).refine((value) => value.matchAnyWord || value.keywords.length > 0, { message: "Add at least one keyword or enable match any word", path: ["keywords"] }).refine((value) => !value.publicReplyEnabled || Boolean(value.publicReplyMessage?.trim()), { message: "A public reply message is required", path: ["publicReplyMessage"] }).refine((value) => !value.privateReplyEnabled || Boolean(value.privateReplyMessage?.trim()), { message: "A private reply message is required", path: ["privateReplyMessage"] });

export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const automations = await prisma.socialAutomation.findMany({
    where: { workspaceId: context.workspaceId },
    include: { socialAccount: { select: { id: true, platform: true, username: true, name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  return NextResponse.json({ success: true, data: automations });
}

export async function POST(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  if (!canManageWorkspace(context.role)) return NextResponse.json({ success: false, error: "Workspace admin required" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? "Invalid automation" }, { status: 400 });
  const data = parsed.data;
  const account = await prisma.socialAccount.findFirst({ where: { id: data.socialAccountId, workspaceId: context.workspaceId } });
  if (!account) return NextResponse.json({ success: false, error: "Social account not found in this workspace" }, { status: 404 });
  if (account.platform === "THREADS" && data.privateReplyEnabled) return NextResponse.json({ success: false, error: "Threads does not provide private messaging through this API. Use public replies." }, { status: 400 });
  const automation = await prisma.socialAutomation.create({
    data: {
      ...data,
      targetPostId: data.targetPostId || null,
      keywords: data.matchAnyWord ? [] : data.keywords,
      publicReplyMessage: data.publicReplyEnabled ? data.publicReplyMessage?.trim() ?? null : null,
      privateReplyMessage: data.privateReplyEnabled ? data.privateReplyMessage?.trim() ?? null : null,
      workspaceId: context.workspaceId,
    },
  });
  return NextResponse.json({ success: true, data: automation }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  if (!canManageWorkspace(context.role)) return NextResponse.json({ success: false, error: "Workspace admin required" }, { status: 403 });
  const body = await request.json().catch(() => null) as { id?: string; isActive?: boolean } | null;
  if (!body?.id || typeof body.isActive !== "boolean") return NextResponse.json({ success: false, error: "id and isActive are required" }, { status: 400 });
  const updated = await prisma.socialAutomation.updateMany({ where: { id: body.id, workspaceId: context.workspaceId }, data: { isActive: body.isActive } });
  if (!updated.count) return NextResponse.json({ success: false, error: "Automation not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}
