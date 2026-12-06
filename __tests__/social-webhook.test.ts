import { describe, expect, it } from "vitest";
import { parseFacebookMessengerEvents, parseSocialCommentEvents } from "@/lib/social/webhook";

describe("social webhook normalization", () => {
  it("normalizes Facebook Page comments and ignores Page-authored comments", () => {
    const events = parseSocialCommentEvents({
      object: "page",
      entry: [{ id: "page-1", changes: [
        { field: "feed", value: { item: "comment", verb: "add", comment_id: "c-1", post_id: "p-1", message: "INFO please", from: { id: "person-1", name: "Visitor" } } },
        { field: "feed", value: { item: "comment", verb: "add", comment_id: "c-2", post_id: "p-1", message: "own", from: { id: "page-1" } } },
        { field: "feed", value: { item: "status", verb: "add", post_id: "p-2", from: { id: "person-2" } } },
      ] }],
    });
    expect(events).toEqual([{ platform: "FACEBOOK_PAGE", accountId: "page-1", interactionId: "c-1", parentId: "p-1", text: "INFO please", authorId: "person-1", authorName: "Visitor" }]);
  });

  it("normalizes Threads replies and mentions", () => {
    const events = parseSocialCommentEvents({
      object: "threads",
      entry: [{ id: "threads-user", changes: [
        { field: "replies", value: { id: "reply-1", media_id: "thread-1", text: "INFO", from: { id: "visitor", username: "reader" } } },
        { field: "mentions", value: { id: "mention-1", media_id: "thread-2", text: "hello", from: { id: "another" } } },
      ] }],
    });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ platform: "THREADS", interactionId: "reply-1", parentId: "thread-1", authorName: "reader" });
  });

  it("normalizes the flat Threads webhook envelope used by Meta", () => {
    const events = parseSocialCommentEvents({
      app_id: "app-1",
      topic: "moderate",
      target_id: "root-thread-1",
      values: { field: "replies", value: { id: "reply-flat-1", username: "visitor", owner_id: "visitor-id", text: "INFO please", replied_to: { id: "root-thread-1" }, root_post: { id: "root-thread-1", owner_id: "threads-user" } } },
    });
    expect(events).toEqual([{ platform: "THREADS", accountId: "threads-user", interactionId: "reply-flat-1", parentId: "root-thread-1", text: "INFO please", authorId: "visitor-id", authorName: "visitor" }]);
  });

  it("drops Messenger echoes and malformed events", () => {
    const events = parseFacebookMessengerEvents({
      object: "page",
      entry: [{ id: "page-1", messaging: [
        { sender: { id: "person-1" }, message: { mid: "m-1", text: "INFO" } },
        { sender: { id: "page-1" }, message: { mid: "m-2", text: "echo", is_echo: true } },
        { sender: { id: "person-2" }, message: { mid: "m-3", attachments: [] } },
      ] }],
    });
    expect(events).toEqual([{ pageId: "page-1", senderId: "person-1", messageId: "m-1", text: "INFO" }]);
  });
});
