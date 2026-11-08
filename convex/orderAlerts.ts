import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

const OVERDUE_NOTIFICATION_EMAIL = "mamesmeatpies@gmail.com";
const publicSiteUrl = (process.env.PUBLIC_SITE_URL ?? "https://www.mamescanerivermeatpies.com").replace(/\/$/, "");

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const formatDueDate = (timestamp: number) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));

export const notifyOverdueOrders = internalAction({
  args: {},
  handler: async (ctx) => {
    let backfill = await ctx.runMutation(internal.orders.backfillDueDatesInternal, {});

    while (backfill.hasMore) {
      backfill = await ctx.runMutation(internal.orders.backfillDueDatesInternal, {});
    }

    const now = Date.now();
    const overdueOrders = await ctx.runQuery(internal.orders.listOverdueForNotificationInternal, {
      now,
      limit: 100,
    });

    if (overdueOrders.length === 0) {
      return { notified: 0 };
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;

    if (!apiKey || !from) {
      throw new Error("Resend is missing RESEND_API_KEY or RESEND_FROM_EMAIL.");
    }

    const orderLines = overdueOrders
      .map((order) => `${order.name} — $${order.total.toFixed(2)} — due ${formatDueDate(order.dueAt!)}`)
      .join("\n");
    const orderRows = overdueOrders
      .map(
        (order) =>
          `<tr><td style="padding:8px;border-bottom:1px solid #eadbc8">${escapeHtml(order.name)}</td>` +
          `<td style="padding:8px;border-bottom:1px solid #eadbc8">$${order.total.toFixed(2)}</td>` +
          `<td style="padding:8px;border-bottom:1px solid #eadbc8">${escapeHtml(formatDueDate(order.dueAt!))}</td></tr>`
      )
      .join("");

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [OVERDUE_NOTIFICATION_EMAIL],
        reply_to: OVERDUE_NOTIFICATION_EMAIL,
        subject: `${overdueOrders.length} order${overdueOrders.length === 1 ? " is" : "s are"} overdue`,
        text: `The following orders have been open longer than 24 hours:\n\n${orderLines}\n\nReview fulfillment: ${publicSiteUrl}/admin`,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#2a211c"><h2>Overdue fulfillment orders</h2><p>The following orders have been open longer than 24 hours.</p><table style="border-collapse:collapse;width:100%"><thead><tr><th style="padding:8px;text-align:left">Customer</th><th style="padding:8px;text-align:left">Total</th><th style="padding:8px;text-align:left">Due</th></tr></thead><tbody>${orderRows}</tbody></table><p><a href="${publicSiteUrl}/admin">Review fulfillment</a></p></div>`,
      }),
    });

    if (!response.ok) {
      throw new Error(`Resend overdue email failed: ${response.status} ${await response.text()}`);
    }

    await ctx.runMutation(internal.orders.markOverdueNoticesSentInternal, {
      ids: overdueOrders.map((order) => order._id),
      sentAt: now,
    });

    return { notified: overdueOrders.length };
  },
});
