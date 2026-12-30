import { Form, useActionData, useLoaderData } from "react-router";
import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";

export const loader = async ({ request }) => {
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export const action = async ({ request }) => {
  const errors = loginErrorMessage(await login(request));

  return {
    errors,
  };
};

// Shown outside Shopify, so it is a plain page without Shopify's own parts.
export default function Auth() {
  const loaderData = useLoaderData();
  const actionData = useActionData();
  const { errors } = actionData || loaderData;

  return (
    <main style={{ maxWidth: 420, margin: "12vh auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 24, margin: "0 0 20px" }}>Log in to JustConsignIn</h1>
      <Form method="post" style={{ display: "grid", gap: 10 }}>
        <label htmlFor="shop" style={{ fontWeight: 600 }}>Your store&apos;s Shopify address</label>
        <span id="shop-help" style={{ color: "#555", fontSize: 14 }}>It ends in .myshopify.com</span>
        <input id="shop" name="shop" type="text" autoComplete="on" autoCapitalize="none" spellCheck="false" aria-describedby="shop-help" aria-invalid={Boolean(errors.shop)} style={{ fontSize: 16, padding: "12px 14px", border: "1px solid #888", borderRadius: 10 }} />
        {errors.shop && <p role="alert" style={{ color: "#b3261e", margin: 0 }}>{errors.shop}</p>}
        <button type="submit" style={{ fontSize: 16, fontWeight: 600, padding: "12px 14px", border: 0, borderRadius: 10, background: "#4b2bd6", color: "#fff", cursor: "pointer" }}>Log in</button>
      </Form>
    </main>
  );
}
