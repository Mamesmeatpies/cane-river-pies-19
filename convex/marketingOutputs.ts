import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getLegacyAdminAccess, verifyAdminAccess } from "./adminAccess";

const publishedPlatformValidator = v.union(v.literal("instagram"), v.literal("facebook"));

export const marketingOutputFields = {
  title: v.string(),
  channelLabel: v.string(),
  body: v.string(),
  shortPost: v.optional(v.string()),
  hashtags: v.optional(v.array(v.string())),
  assetHint: v.string(),
  selectedAssets: v.array(v.string()),
  status: v.union(v.literal("draft"), v.literal("approved"), v.literal("scheduled"), v.literal("posted")),
  publishAt: v.optional(v.string()),
  publishedPlatforms: v.optional(v.array(publishedPlatformValidator)),
  publishHistory: v.optional(
    v.array(
      v.object({
        platform: publishedPlatformValidator,
        externalId: v.string(),
        publishedAt: v.number(),
      })
    )
  ),
  lastPublishError: v.optional(v.string()),
  lastPublishAttemptAt: v.optional(v.number()),
};

export const listForAdmin = query({
  args: {
    adminKey: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const access = getLegacyAdminAccess(args.adminKey);

    if (access !== "granted") {
      return {
        access,
        outputs: [],
      };
    }

    const limit = Math.min(Math.max(args.limit ?? 100, 1), 250);
    const outputs = await ctx.db
      .query("marketingOutputs")
      .withIndex("by_updatedAt")
      .order("desc")
      .take(limit);

    return {
      access,
      outputs,
    };
  },
});

export const listLatestInternal = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 250);

    return await ctx.db
      .query("marketingOutputs")
      .withIndex("by_updatedAt")
      .order("desc")
      .take(limit);
  },
});

export const getPublishPayloadInternal = internalQuery({
  args: {
    id: v.id("marketingOutputs"),
  },
  handler: async (ctx, args) => {
    const output = await ctx.db.get(args.id);

    if (!output) {
      return null;
    }

    const sourceDraft = output.sourceDraftId ? await ctx.db.get(output.sourceDraftId) : null;
    const assetUploads = await Promise.all(
      (sourceDraft?.assetUploads ?? []).map(async (asset) => ({
        ...asset,
        url: await ctx.storage.getUrl(asset.storageId),
      }))
    );

    return {
      output,
      sourceDraft: sourceDraft
        ? {
            ...sourceDraft,
            assetUploads,
          }
        : null,
    };
  },
});

export const saveGeneratedFromPackInternal = internalMutation({
  args: {
    packId: v.id("marketingGeneratedPacks"),
    provider: v.string(),
    runLabel: v.string(),
    socialDrafts: v.array(
      v.object({
        title: v.string(),
        sourceId: v.optional(v.id("marketingDrafts")),
        sourceType: v.string(),
        channelLabel: v.string(),
        caption: v.string(),
        shortPost: v.string(),
        hashtags: v.array(v.string()),
        assetHint: v.string(),
      })
    ),
    weeklyNote: v.union(
      v.null(),
      v.object({
        title: v.string(),
        body: v.string(),
        recapPost: v.string(),
        followUps: v.array(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const draft of args.socialDrafts) {
      await ctx.db.insert("marketingOutputs", {
        packId: args.packId,
        kind: "social",
        sourceDraftId: draft.sourceId,
        title: draft.title,
        channelLabel: draft.channelLabel,
        body: draft.caption,
        shortPost: draft.shortPost,
        hashtags: draft.hashtags,
        assetHint: draft.assetHint,
        selectedAssets: [],
        sourceType: draft.sourceType,
        status: "draft",
        provider: args.provider,
        runLabel: args.runLabel,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (args.weeklyNote) {
      await ctx.db.insert("marketingOutputs", {
        packId: args.packId,
        kind: "weekly-note",
        title: args.weeklyNote.title,
        channelLabel: "Website Notes / Email",
        body: args.weeklyNote.body,
        shortPost: args.weeklyNote.recapPost,
        hashtags: [],
        assetHint: "Use the strongest mix of brand, hero, kitchen, and product images that support the weekly story.",
        selectedAssets: [],
        sourceType: "weekly-update",
        status: "draft",
        provider: args.provider,
        runLabel: args.runLabel,
        createdAt: now,
        updatedAt: now,
      });
    }

    return null;
  },
});

export const updateForAdmin = mutation({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
    id: v.id("marketingOutputs"),
    output: v.object(marketingOutputFields),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
      };
    }

    await ctx.db.patch(args.id, {
      ...args.output,
      updatedAt: Date.now(),
    });

    return {
      access,
    };
  },
});

export const recordPublishResultInternal = internalMutation({
  args: {
    id: v.id("marketingOutputs"),
    targetPlatforms: v.array(publishedPlatformValidator),
    publishedPlatforms: v.array(publishedPlatformValidator),
    publishHistory: v.array(
      v.object({
        platform: publishedPlatformValidator,
        externalId: v.string(),
        publishedAt: v.number(),
      })
    ),
    lastPublishError: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const output = await ctx.db.get(args.id);

    if (!output) {
      throw new Error("Marketing output not found.");
    }

    const mergedPlatforms = Array.from(new Set([...(output.publishedPlatforms ?? []), ...args.publishedPlatforms]));
    const mergedHistory = [...(output.publishHistory ?? []), ...args.publishHistory];
    const nextStatus = args.targetPlatforms.every((platform) => mergedPlatforms.includes(platform)) ? "posted" : "approved";

    await ctx.db.patch(args.id, {
      status: nextStatus,
      publishedPlatforms: mergedPlatforms,
      publishHistory: mergedHistory,
      lastPublishError: args.lastPublishError,
      lastPublishAttemptAt: Date.now(),
      updatedAt: Date.now(),
    });

    if (output.sourceDraftId) {
      await ctx.db.patch(output.sourceDraftId, {
        approvalStatus: "approved",
        updatedAt: Date.now(),
      });
    }

    return {
      status: nextStatus,
      publishedPlatforms: mergedPlatforms,
    };
  },
});
