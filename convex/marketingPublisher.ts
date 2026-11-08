import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { getMarketingAssetPublicUrl } from "../shared/marketingAssets";
import { verifyAdminAccess } from "./adminAccess";

type SocialPlatform = "instagram" | "facebook";

const publicSiteUrl = (process.env.PUBLIC_SITE_URL ?? "https://www.mamescanerivermeatpies.com").replace(/\/$/, "");
const graphApiVersion = process.env.META_GRAPH_API_VERSION ?? "v23.0";
const notificationEmail = process.env.RESEND_TO_EMAIL ?? "mamesmeatpies@gmail.com";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const textToHtml = (value: string) => escapeHtml(value).replace(/\n/g, "<br />");

const sendResendEmail = async ({
  to,
  subject,
  text,
  replyTo,
  html,
}: {
  to: string[];
  subject: string;
  text: string;
  replyTo: string;
  html?: string;
}) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    throw new Error("Resend is missing RESEND_API_KEY or RESEND_FROM_EMAIL.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to,
      subject,
      text,
      html: html ?? `<div style="font-family:Arial,sans-serif;line-height:1.5">${textToHtml(text)}</div>`,
      reply_to: replyTo,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Resend email failed: ${response.status} ${errorText}`);
  }
};

const getRequestedPlatforms = (channelLabel: string): SocialPlatform[] => {
  const normalized = channelLabel.toLowerCase();
  const platforms: SocialPlatform[] = [];

  if (normalized.includes("instagram")) {
    platforms.push("instagram");
  }

  if (normalized.includes("facebook")) {
    platforms.push("facebook");
  }

  return platforms;
};

const buildCaption = (body: string, hashtags?: string[]) =>
  [body.trim(), hashtags && hashtags.length > 0 ? hashtags.join(" ") : ""].filter(Boolean).join("\n\n");

const getMetaCredentialStatus = () => ({
  pageId: Boolean(process.env.META_PAGE_ID),
  pageAccessToken: Boolean(process.env.META_PAGE_ACCESS_TOKEN),
  instagramBusinessAccountId: Boolean(process.env.META_INSTAGRAM_BUSINESS_ACCOUNT_ID),
});

const resolveSelectedAssetUrl = (
  selectedAsset: string,
  sourceDraft: {
    assetUploads?: Array<{
      storageId: Id<"_storage">;
      url?: string | null;
    }>;
  } | null
) => {
  if (selectedAsset.startsWith("upload:")) {
    const storageId = selectedAsset.replace("upload:", "") as Id<"_storage">;
    return sourceDraft?.assetUploads?.find((asset) => asset.storageId === storageId)?.url ?? null;
  }

  if (/^https?:\/\//i.test(selectedAsset)) {
    return selectedAsset;
  }

  return getMarketingAssetPublicUrl(publicSiteUrl, selectedAsset);
};

const readPayload = async (response: Response) => {
  const payload = await response.json().catch(async () => ({ error: { message: await response.text() } }));

  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `${response.status} ${response.statusText}`);
  }

  return payload;
};

export const requestApprovalForAdmin = action({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
    id: v.id("marketingOutputs"),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
        message: "That admin password did not match.",
      };
    }

    const payload = await ctx.runQuery(internal.marketingOutputs.getPublishPayloadInternal, {
      id: args.id,
    });

    if (!payload) {
      throw new Error("Marketing output not found.");
    }

    if (payload.output.kind !== "social") {
      throw new Error("Only social drafts can be sent for final social approval.");
    }

    const requestedPlatforms = getRequestedPlatforms(payload.output.channelLabel);

    if (requestedPlatforms.length === 0) {
      throw new Error("This draft is not tagged for Instagram or Facebook auto-posting.");
    }

    const selectedAssetUrls = payload.output.selectedAssets
      .map((asset) => resolveSelectedAssetUrl(asset, payload.sourceDraft))
      .filter((asset): asset is string => Boolean(asset));

    const credentialStatus = getMetaCredentialStatus();
    const subject = `Final approval needed: ${payload.output.title}`;
    const bodyLines = [
      "Final approval requested before social auto-posting.",
      "",
      `Title: ${payload.output.title}`,
      `Channels: ${payload.output.channelLabel}`,
      `Requested platforms: ${requestedPlatforms.join(", ")}`,
      `Current status: ${payload.output.status}`,
      payload.output.publishAt ? `Publish date: ${payload.output.publishAt}` : "Publish date: Not set",
      "",
      "Meta credential check:",
      `- META_PAGE_ID: ${credentialStatus.pageId ? "configured" : "missing"}`,
      `- META_PAGE_ACCESS_TOKEN: ${credentialStatus.pageAccessToken ? "configured" : "missing"}`,
      `- META_INSTAGRAM_BUSINESS_ACCOUNT_ID: ${credentialStatus.instagramBusinessAccountId ? "configured" : "missing"}`,
      `- META_GRAPH_API_VERSION: ${graphApiVersion}`,
      "",
      "Selected asset URLs:",
      ...(selectedAssetUrls.length > 0 ? selectedAssetUrls : ["- None resolved"]),
      "",
      "Caption preview:",
      buildCaption(payload.output.body, payload.output.hashtags),
      "",
      "No social post has been sent yet. Reply with approval after confirming copy, assets, and credentials.",
    ];

    const html = `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#2a211c">
        <h2 style="margin:0 0 16px">Final approval needed before social auto-post</h2>
        <p><strong>Title:</strong> ${escapeHtml(payload.output.title)}</p>
        <p><strong>Channels:</strong> ${escapeHtml(payload.output.channelLabel)}</p>
        <p><strong>Requested platforms:</strong> ${escapeHtml(requestedPlatforms.join(", "))}</p>
        <p><strong>Current status:</strong> ${escapeHtml(payload.output.status)}</p>
        <p><strong>Publish date:</strong> ${escapeHtml(payload.output.publishAt ?? "Not set")}</p>
        <h3 style="margin:24px 0 8px">Meta credential check</h3>
        <ul>
          <li>META_PAGE_ID: ${credentialStatus.pageId ? "configured" : "missing"}</li>
          <li>META_PAGE_ACCESS_TOKEN: ${credentialStatus.pageAccessToken ? "configured" : "missing"}</li>
          <li>META_INSTAGRAM_BUSINESS_ACCOUNT_ID: ${credentialStatus.instagramBusinessAccountId ? "configured" : "missing"}</li>
          <li>META_GRAPH_API_VERSION: ${escapeHtml(graphApiVersion)}</li>
        </ul>
        <h3 style="margin:24px 0 8px">Selected asset URLs</h3>
        <ul>
          ${(selectedAssetUrls.length > 0 ? selectedAssetUrls : ["None resolved yet."])
            .map((asset) => `<li>${escapeHtml(asset)}</li>`)
            .join("")}
        </ul>
        <h3 style="margin:24px 0 8px">Caption preview</h3>
        <div style="white-space:pre-wrap;border:1px solid #eadbc8;border-radius:12px;padding:16px;background:#fffaf3">${textToHtml(
          buildCaption(payload.output.body, payload.output.hashtags)
        )}</div>
        <p style="margin-top:24px"><strong>No social post has been sent yet.</strong> Reply with approval after confirming copy, assets, and credentials.</p>
      </div>
    `;

    await sendResendEmail({
      to: [notificationEmail],
      subject,
      text: bodyLines.join("\n"),
      replyTo: notificationEmail,
      html,
    });

    return {
      access,
      message: "Final approval email sent to mamesmeatpies@gmail.com. No post was sent.",
    };
  },
});

const postFacebookPhoto = async (imageUrl: string, caption: string) => {
  const pageId = process.env.META_PAGE_ID;
  const accessToken = process.env.META_PAGE_ACCESS_TOKEN;

  if (!pageId || !accessToken) {
    throw new Error("Facebook auto-posting is missing META_PAGE_ID or META_PAGE_ACCESS_TOKEN.");
  }

  const response = await fetch(`https://graph.facebook.com/${graphApiVersion}/${pageId}/photos`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      url: imageUrl,
      caption,
      published: "true",
      access_token: accessToken,
    }),
  });

  const payload = await readPayload(response);
  return payload.post_id ?? payload.id;
};

const postInstagramPhoto = async (imageUrl: string, caption: string) => {
  const instagramAccountId = process.env.META_INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const accessToken = process.env.META_PAGE_ACCESS_TOKEN;

  if (!instagramAccountId || !accessToken) {
    throw new Error("Instagram auto-posting is missing META_INSTAGRAM_BUSINESS_ACCOUNT_ID or META_PAGE_ACCESS_TOKEN.");
  }

  const createResponse = await fetch(`https://graph.facebook.com/${graphApiVersion}/${instagramAccountId}/media`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      image_url: imageUrl,
      caption,
      access_token: accessToken,
    }),
  });

  const createPayload = await readPayload(createResponse);

  const publishResponse = await fetch(`https://graph.facebook.com/${graphApiVersion}/${instagramAccountId}/media_publish`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      creation_id: createPayload.id,
      access_token: accessToken,
    }),
  });

  const publishPayload = await readPayload(publishResponse);
  return publishPayload.id;
};

export const publishApprovedForAdmin = action({
  args: {
    adminKey: v.optional(v.string()),
    accessToken: v.optional(v.string()),
    id: v.id("marketingOutputs"),
  },
  handler: async (ctx, args) => {
    const { access } = await verifyAdminAccess(args);

    if (access !== "granted") {
      return {
        access,
        status: "approved" as const,
        message: "That admin password did not match.",
      };
    }

    const payload = await ctx.runQuery(internal.marketingOutputs.getPublishPayloadInternal, {
      id: args.id,
    });

    if (!payload) {
      throw new Error("Marketing output not found.");
    }

    if (payload.output.kind !== "social") {
      throw new Error("Only social drafts can be auto-posted.");
    }

    const requestedPlatforms = getRequestedPlatforms(payload.output.channelLabel);

    if (requestedPlatforms.length === 0) {
      throw new Error("This draft is not tagged for Instagram or Facebook auto-posting.");
    }

    const alreadyPublished = new Set(payload.output.publishedPlatforms ?? []);
    const targetPlatforms = requestedPlatforms.filter((platform) => !alreadyPublished.has(platform));

    if (targetPlatforms.length === 0) {
      return {
        access,
        status: payload.output.status,
        message: `This draft was already posted to ${requestedPlatforms.join(" and ")}.`,
      };
    }

    const primaryAssetUrl = payload.output.selectedAssets
      .map((asset) => resolveSelectedAssetUrl(asset, payload.sourceDraft))
      .find((asset): asset is string => Boolean(asset));

    if (!primaryAssetUrl) {
      throw new Error("The selected photo could not be resolved to a public URL for posting.");
    }

    const caption = buildCaption(payload.output.body, payload.output.hashtags);
    const successes: Array<{ platform: SocialPlatform; externalId: string; publishedAt: number }> = [];
    const failures: string[] = [];

    for (const platform of targetPlatforms) {
      try {
        const externalId =
          platform === "facebook"
            ? await postFacebookPhoto(primaryAssetUrl, caption)
            : await postInstagramPhoto(primaryAssetUrl, caption);

        successes.push({
          platform,
          externalId,
          publishedAt: Date.now(),
        });
      } catch (error) {
        failures.push(`${platform}: ${error instanceof Error ? error.message : "Unknown publish error."}`);
      }
    }

    const publishState = await ctx.runMutation(internal.marketingOutputs.recordPublishResultInternal, {
      id: args.id,
      targetPlatforms: requestedPlatforms,
      publishedPlatforms: successes.map((item) => item.platform),
      publishHistory: successes,
      lastPublishError: failures.length > 0 ? failures.join(" | ") : undefined,
    });

    if (successes.length === 0) {
      throw new Error(failures.join(" | "));
    }

    const postedLabels = successes.map((item) => item.platform.charAt(0).toUpperCase() + item.platform.slice(1));

    return {
      access,
      status: publishState.status,
      message:
        failures.length > 0
          ? `Posted to ${postedLabels.join(", ")}. ${failures.join(" | ")}`
          : `Posted to ${postedLabels.join(", ")} and marked as Posted.`,
    };
  },
});
