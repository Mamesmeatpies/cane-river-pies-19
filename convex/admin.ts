import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifyWorkOSAdminAccess } from "./adminAccess";

export const getInboxForAdmin = action({
  args: {
    accessToken: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    try {
      const auth = await verifyWorkOSAdminAccess(args.accessToken);

      if (auth.access !== "granted") {
        return {
          access: auth.access,
          user: auth.user,
          messages: [],
          directMessages: [],
          orders: [],
          products: [],
          marketingDrafts: [],
          marketingGeneratedPacks: [],
          marketingOutputs: [],
          analytics: null,
        };
      }

      await ctx.runMutation(internal.products.seedDefaultsInternal, {});

      const limit = Math.min(Math.max(args.limit ?? 100, 1), 1000);
      const [messages, directMessages, orders, products, marketingDrafts, marketingGeneratedPacks, marketingOutputs, analytics] = await Promise.all([
        ctx.runQuery(internal.contactMessages.listLatestInternal, { limit }),
        ctx.runQuery(internal.directMessages.listLatestInternal, { limit }),
        ctx.runQuery(internal.orders.listLatestInternal, { limit }),
        ctx.runQuery(internal.products.listAllInternal, {}),
        ctx.runQuery(internal.marketingDrafts.listLatestInternal, { limit: 250 }),
        ctx.runQuery(internal.marketingGenerator.listLatestGeneratedPacksInternal, { limit: 20 }),
        ctx.runQuery(internal.marketingOutputs.listLatestInternal, { limit: 250 }),
        ctx.runQuery(internal.analytics.summaryInternal, {}),
      ]);
      return {
        access: auth.access,
        user: auth.user,
        messages,
        directMessages,
        orders,
        products,
        marketingDrafts,
        marketingGeneratedPacks,
        marketingOutputs,
        analytics,
      };
    } catch {
      return {
        access: "denied" as const,
        user: null,
        messages: [],
        directMessages: [],
        orders: [],
        products: [],
        marketingDrafts: [],
        marketingGeneratedPacks: [],
        marketingOutputs: [],
        analytics: null,
      };
    }
  },
});
