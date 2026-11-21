export const blueTickName = "WhatsApp Blue Tick assistance";
const total = 4_000_000;
const gstBps = 1_800;
const subtotal = Math.round(total * 10_000 / (10_000 + gstBps));

export const blueTickOffer = {
  amountInPaisa: total,
  subtotalInPaisa: subtotal,
  taxInPaisa: total - subtotal,
  currency: "INR",
} as const;
