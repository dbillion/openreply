import type { SocialPlatform } from "@/lib/social/meta";

export interface SocialCommentEvent {
  platform: SocialPlatform;
  accountId: string;
  interactionId: string;
  parentId: string;
  text: string;
  authorId: string;
  authorName?: string;
}

export interface FacebookMessengerEvent {
  pageId: string;
  senderId: string;
  messageId: string;
  text: string;
}

interface SocialWebhookValue {
  id?: string;
  comment_id?: string;
  reply_id?: string;
  post_id?: string;
  parent_id?: string;
  thread_id?: string;
  media_id?: string;
  message?: string;
  text?: string;
  verb?: string;
  item?: string;
  owner_id?: string;
  user_id?: string;
  username?: string;
  root_post?: { owner_id?: string; id?: string };
  replied_to?: { id?: string };
  from?: { id?: string; name?: string; username?: string };
}

interface SocialWebhookPayload {
  object?: string;
  target_id?: string;
  values?: { field?: string; value?: SocialWebhookValue };
  entry?: Array<{
    id?: string;
    changes?: Array<{ field?: string; value?: SocialWebhookValue }>;
  }>;
}

interface MessengerWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    messaging?: Array<{
      sender?: { id?: string };
      message?: { text?: string; mid?: string; is_echo?: boolean };
    }>;
  }>;
}

export function parseSocialCommentEvents(payload: unknown): SocialCommentEvent[] {
  const body = payload as SocialWebhookPayload;
  const events: SocialCommentEvent[] = [];

  // Threads uses its own flat webhook envelope (values.field/values.value),
  // unlike the entry[].changes[] envelope used by Page and Instagram webhooks.
  if (body?.values?.field && body.values.value) {
    const value = body.values.value;
    if (body.values.field === "replies") {
      const interactionId = value.id;
      const accountId = value.root_post?.owner_id;
      const parentId = value.root_post?.id ?? value.replied_to?.id ?? body.target_id;
      const authorId = value.owner_id ?? value.user_id ?? value.username;
      if (interactionId && accountId && parentId && authorId && String(authorId) !== String(accountId)) {
        events.push({ platform: "THREADS", accountId: String(accountId), interactionId: String(interactionId), parentId: String(parentId), text: String(value.text ?? ""), authorId: String(authorId), authorName: value.username });
      }
    } else if (body.values.field === "mentions") {
      const interactionId = value.id;
      const accountId = body.target_id;
      const parentId = value.replied_to?.id ?? value.id;
      const authorId = value.owner_id ?? value.user_id ?? value.username;
      if (interactionId && accountId && parentId && authorId && String(authorId) !== String(accountId)) {
        events.push({ platform: "THREADS", accountId: String(accountId), interactionId: String(interactionId), parentId: String(parentId), text: String(value.text ?? ""), authorId: String(authorId), authorName: value.username });
      }
    }
    return events;
  }
  if (!Array.isArray(body?.entry)) return events;

  for (const entry of body.entry) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (body.object === "page" && change.field === "feed") {
        if (value.item !== "comment" || value.verb !== "add") continue;
        const interactionId = value.comment_id ?? value.id;
        const parentId = value.post_id ?? value.parent_id;
        const authorId = value.from?.id;
        if (!entry.id || !interactionId || !parentId || !authorId || authorId === entry.id) continue;
        events.push({ platform: "FACEBOOK_PAGE", accountId: entry.id, interactionId: String(interactionId), parentId: String(parentId), text: String(value.message ?? ""), authorId: String(authorId), authorName: value.from?.name });
      }
      if (body.object === "threads" && (change.field === "replies" || change.field === "mentions")) {
        const interactionId = value.id ?? value.reply_id;
        const parentId = value.media_id ?? value.parent_id ?? value.thread_id;
        const authorId = value.from?.id ?? value.user_id;
        if (!entry.id || !interactionId || !parentId || !authorId || authorId === entry.id) continue;
        events.push({ platform: "THREADS", accountId: entry.id, interactionId: String(interactionId), parentId: String(parentId), text: String(value.text ?? ""), authorId: String(authorId), authorName: value.from?.username });
      }
    }
  }
  return events;
}

export function parseFacebookMessengerEvents(payload: unknown): FacebookMessengerEvent[] {
  const body = payload as MessengerWebhookPayload;
  if (body?.object !== "page" || !Array.isArray(body.entry)) return [];
  const events: FacebookMessengerEvent[] = [];
  for (const entry of body.entry) {
    for (const messaging of entry.messaging ?? []) {
      const senderId = messaging.sender?.id;
      const text = messaging.message?.text?.trim();
      const messageId = messaging.message?.mid;
      if (!entry.id || !senderId || !text || !messageId || messaging.message?.is_echo || senderId === entry.id) continue;
      events.push({ pageId: entry.id, senderId, messageId, text });
    }
  }
  return events;
}
