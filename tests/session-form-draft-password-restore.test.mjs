import assert from "node:assert/strict";
import test from "node:test";
import { restoreSessionFormDraft } from "../lib/session-form-draft.ts";

test("restoreSessionFormDraft never restores input type=password regardless of name", () => {
  const form = {
    elements: [
      { tagName: "INPUT", name: "pin", type: "password", value: "" },
      { tagName: "INPUT", name: "title", type: "text", value: "" },
    ],
  };

  restoreSessionFormDraft(form, {
    pin: "1234",
    title: "Minha Viagem",
  });

  assert.equal(form.elements[0].value, "", "Input type='password' must remain empty");
  assert.equal(form.elements[1].value, "Minha Viagem", "Non-sensitive input should be restored normally");
});

test("restoreSessionFormDraft never restores sensitive credentials, tokens or OTP regardless of input type", () => {
  const form = {
    elements: [
      { tagName: "INPUT", name: "current_password", type: "password", value: "" },
      { tagName: "INPUT", name: "new_passwd", type: "text", value: "" },
      { tagName: "INPUT", name: "auth_token", type: "text", value: "" },
      { tagName: "INPUT", name: "client_secret", type: "text", value: "" },
      { tagName: "INPUT", name: "authorization_header", type: "text", value: "" },
      { tagName: "INPUT", name: "one-time-code", type: "text", value: "" },
      { tagName: "INPUT", name: "login_otp", type: "text", value: "" },
      { tagName: "INPUT", name: "receipt_pdf", type: "file", value: "" },
      { tagName: "TEXTAREA", name: "api_secret_key", value: "" },
      { tagName: "INPUT", name: "destination", type: "text", value: "" },
    ],
  };

  restoreSessionFormDraft(form, {
    current_password: "supersecretpassword",
    new_passwd: "newsecretpassword",
    auth_token: "eyJhbGciOi...",
    client_secret: "sk_live_12345",
    authorization_header: "Bearer token",
    "one-time-code": "654321",
    login_otp: "123456",
    receipt_pdf: "/malicious/path.pdf",
    api_secret_key: "private_key_data",
    destination: "Florianópolis",
  });

  for (let i = 0; i < 9; i += 1) {
    assert.equal(form.elements[i].value, "", `Sensitive field '${form.elements[i].name}' must not be restored`);
  }
  assert.equal(form.elements[9].value, "Florianópolis", "Non-sensitive field must be restored normally");
});

