import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";
import { getLegacyAdminAccess } from "./adminAccess";

export const createInternal = internalMutation({
  args: {
    name: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("contactMessages", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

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
        messages: [],
      };
    }

    const limit = Math.min(Math.max(args.limit ?? 100, 1), 1000);
    const messages = await ctx.db
      .query("contactMessages")
      .withIndex("by_createdAt")
      .order("desc")
      .take(limit);

    return {
      access,
      messages,
    };
  },
});

export const listLatestInternal = internalQuery({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 1000);

    return await ctx.db
      .query("contactMessages")
      .withIndex("by_createdAt")
      .order("desc")
      .take(limit);
  },
});
