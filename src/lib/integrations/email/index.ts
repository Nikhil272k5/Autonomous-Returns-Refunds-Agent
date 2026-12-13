import { Resend } from "resend";
import { env } from "@/lib/env";

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailProvider {
  readonly name: "mock" | "resend";
  send(email: OutboundEmail): Promise<{ id: string }>;
}

export const mockEmail: EmailProvider = {
  name: "mock",
  async send(email) {
    // Do not log recipient address/body (PII): only metadata.
    console.info(
      JSON.stringify({ level: "info", msg: "mock email sent", subjectLength: email.subject.length }),
    );
    return { id: `mock_${Date.now()}` };
  },
};

export const resendEmail: EmailProvider = {
  name: "resend",
  async send(email) {
    const resend = new Resend(env().RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: env().EMAIL_FROM,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
    if (error) throw new Error(`Resend error: ${error.name}`);
    return { id: data?.id ?? "unknown" };
  },
};

export function emailProvider(): EmailProvider {
  return env().RESEND_API_KEY ? resendEmail : mockEmail;
}
