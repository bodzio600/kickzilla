export type PaymentMode = "disabled" | "dry_run" | "stripe_test" | "stripe_live";

export function paymentConfig(env:NodeJS.ProcessEnv) {
  const environment = env.APP_ENV || "development";
  const mode = (env.PAYMENT_MODE || "disabled") as PaymentMode;
  if (!["production","development"].includes(environment) ||
      !["disabled","dry_run","stripe_test","stripe_live"].includes(mode))
    throw new Error("Check APP_ENV and PAYMENT_MODE.");
  const live = mode === "stripe_live";
  const stripe = live || mode === "stripe_test";
  const webhook = !!env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_");
  const ready = !stripe || (!!env.STRIPE_SECRET_KEY?.startsWith(live?"sk_live_":"sk_test_")
    && !!env.APP_URL && (!live || (environment==="production" && webhook &&
      env.APP_URL.startsWith("https://") && env.COOKIE_SECURE==="true")));
  const enabled = ready && mode!=="disabled" && (environment==="development" || live);
  const adminTestAccess = enabled && environment==="development" && mode==="stripe_test";
  return {environment,mode,enabled,live,stripe,adminTestAccess,webhook:stripe && webhook};
}
export const payments = paymentConfig(process.env);
