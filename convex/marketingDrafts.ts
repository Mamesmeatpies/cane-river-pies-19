import { internalQuery, mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getLegacyAdminAccess, verifyAdminAccess } from "./adminAccess";

export const marketingDraftFields = {
  title: v.string(),
  type: v.union(
    v.literal("product"),
    v.literal("event"),
    v.literal("promotion"),
    v.literal("testimonial"),
    v.literal("founder-story"),
    v.literal("weekly-update")
  ),
  summary: v.string(),
  facts: v.string(),
  cta: v.optional(v.string()),
  channels: v.array(v.string()),
  assetLinks: v.optional(v.array(v.string())),
  assetUploads: v.optional(
    v.array(
      v.object({
        storageId: v.id("_storage"),
        fileName: v.string(),
        contentType: v.optional(v.string()),
      })
    )
  ),
  priority: v.union(v.literal("high"), v.literal("medium"), v.literal("low")),
  publishBy: v.optional(v.string()),
  approvalStatus: v.union(v.literal("draft"), v.literal("ready"), v.literal("approved"), v.literal("scheduled")),
  notes: v.optional(v.string()),
};

const withAssetUrls = async <
  T extends {
    assetUploads?: Array<{ storageId: string; fileName: string; contentType?: string }>;
  },
>(
  ctx: { storage: { getUrl: (storageId: string) => Promise<string | null> } },
  draft: T
) => {
  const assetUploads = await Promise.all(
    (draft.assetUploads ?? []).map(async (asset: { storageId: string; fileName: string; contentType?: string }) => ({
      ...asset,
      url: await ctx.storage.getUrl(asset.storageId),
    }))
  );

  return {
    ...draft,
    assetUploads,
  };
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
        drafts: [],
      };
    }

    const limit = Math.min(Math.max(args.limit ?? 100, 1), 250);
    const drafts = await ctx.db
      .query("marketingDrafts")
      .withIndex("by_updatedAt")
      .order("desc")
      .take(limit);

    return {
      access,
      drafts: await Promise.all(drafts.map((draft) => withAssetUrls(ctx, draft))),
    };
  },
});

export const listLatestInternal = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 250);

    const drafts = await ctx.db
      .query("marketingDrafts")
      .withIndex("by_updatedAt")
      .order("desc")
      .take(limit);

    return await Promise.all(drafts.map((draft) => withAssetUrls(ctx, draft)));
  },
});

export const generateUploadUrlForAdmin = mutation({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
        uploadUrl: null,
      };
    }

    return {
      access,
      uploadUrl: await ctx.storage.generateUploadUrl(),
    };
  },
});

export const createForAdmin = mutation({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
    draft: v.object(marketingDraftFields),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
        draftId: null,
      };
    }

    const now = Date.now();
    const draftId = await ctx.db.insert("marketingDrafts", {
      ...args.draft,
      createdAt: now,
      updatedAt: now,
    });

    return {
      access,
      draftId,
    };
  },
});

export const updateForAdmin = mutation({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
    id: v.id("marketingDrafts"),
    draft: v.object(marketingDraftFields),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
      };
    }

    await ctx.db.patch(args.id, {
      ...args.draft,
      updatedAt: Date.now(),
    });

    return {
      access,
    };
  },
});
